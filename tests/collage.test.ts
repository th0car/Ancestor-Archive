import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { layoutFaces } from "../src/collage/geometry.ts";

const exec = promisify(execFile);
const projectRoot = process.cwd();
const collageCli = path.join(projectRoot, "dist/collage/index.js");
const archiveCli = path.join(projectRoot, "dist/index.js");
const script = (name: string) => path.join(projectRoot, "scripts", name);

async function configure(root: string): Promise<typeof process.env> {
  const configPath = path.join(root, "config.json");
  await writeFile(
    configPath,
    JSON.stringify({
      paths: {
        archiveRoot: root,
        photos: "photos",
        exportData: "chosen-exports",
        persons: "people-data",
        site: "rendered-site",
        appAssets: path.join(projectRoot, "app-assets"),
      },
      layout: {
        collageAssets: "portraits",
        siteAssets: "content",
        sitePhotos: "pictures",
        sitePeople: "individuals",
        sitePhotoAssets: "images",
        sitePersonAssets: "portraits",
        siteAppAssets: "application",
        personMainImagesSuffix: "_Faces",
        wikiTreeLogo: "wikitree_logo.jpg",
      },
    }),
  );
  const env = { ...process.env, ANCESTOR_ARCHIVE_CONFIG: configPath };
  for (const key of [
    "ANCESTOR_ARCHIVE_ROOT",
    "ANCESTOR_ARCHIVE_EXPORT_DIR",
    "ANCESTOR_ARCHIVE_PERSONS_DIR",
    "ANCESTOR_ARCHIVE_PHOTOS_ROOT",
    "ANCESTOR_ARCHIVE_OUTPUT_DIR",
  ])
    delete env[key];
  return env;
}

async function createImage(root: string, id: string, withFaces: boolean): Promise<string> {
  const dir = path.join(root, "photos", id);
  await mkdir(dir, { recursive: true });
  const image = path.join(dir, `${id}.jpg`);
  await sharp({ create: { width: 400, height: 300, channels: 3, background: "#cccccc" } })
    .jpeg()
    .toFile(image);
  const tags = [
    "-overwrite_original",
    "-XMP-dc:Title=Test Photo",
    withFaces ? "-XMP-xmpRights:Owner=Test Owner" : "-XMP-photoshop:Source=Test Owner",
    "-XMP-dc:Description=Test description",
  ];
  if (withFaces) {
    tags.push(
      "-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=400,H=300,Unit=pixel},RegionList=[{Name=TM0001_test-person,Type=Face,Area={X=0.25,Y=0.5,W=0.2,H=0.3,Unit=normalized}},{Name=TF0002_test-person,Type=Face,Area={X=0.75,Y=0.5,W=0.2,H=0.3,Unit=normalized}}]}",
    );
  }
  await exec("exiftool", [...tags, image]);
  return image;
}

test("face layout follows the selected coordinate system and keeps crops in bounds", () => {
  const regions = [
    { Name: "left", Area: { x: 0.1, y: 0.25, w: 0.2, h: 0.2 } },
    { Name: "right", Area: { x: 0.9, y: 0.75, w: 0.2, h: 0.2 } },
  ];
  const standard = layoutFaces(regions, 400, 300, "standard", () => 10);
  const digikam = layoutFaces(regions, 400, 300, "digikam", () => 10);
  assert.deepEqual(
    standard.map((item) => item.region.Name),
    ["left", "right"],
  );
  assert.deepEqual(
    digikam.map((item) => item.region.Name),
    ["right", "left"],
  );
  assert.equal(standard[0].safeX, 0);
  assert.equal(standard[0].safeY, 39);
  assert.equal(digikam[1].safeX, 304);
  assert.equal(digikam[1].safeY, 189);
  assert.equal(standard[0].safeFaceW, 96);
  assert.equal(standard[0].safeFaceH, 72);
});

test("collage exports feed the site and imported scripts operate on disposable images", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-collage-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = await configure(root);
  const image = await createImage(root, "00001", true);
  await exec(process.execPath, [collageCli, "--photo", "00001", "--standard"], { env });
  const assets = path.join(root, "chosen-exports", "00001", "portraits");
  const data = JSON.parse(await readFile(path.join(assets, "00001_collage_data.json"), "utf8"));
  assert.equal(data.imageId, "00001");
  assert.equal(data.title, "Test Photo");
  assert.equal(data.owner, "Test Owner");
  assert.deepEqual(
    data.people.map((person: { personId: string }) => person.personId),
    ["TM0001_test-person", "TF0002_test-person"],
  );
  for (const name of [
    "00001_collage.png",
    "00001_collage_tn.jpg",
    "00001_tn.jpg",
    "00001_tn_01__TM0001_test-person.jpg",
    "00001_tn_02__TF0002_test-person.jpg",
  ])
    await access(path.join(assets, name));
  const exportedImage = path.join(root, "chosen-exports", "00001", "00001.jpg");
  const exportedTags = JSON.parse(
    (await exec("exiftool", ["-j", "-struct", "-RegionInfo", "-Title", exportedImage])).stdout,
  );
  assert.equal(exportedTags[0].Title, "Test Photo");
  assert.equal(exportedTags[0].RegionInfo.RegionList.length, 2);
  await writeFile(
    path.join(root, "chosen-exports", "00001", "00001_collage_data.json"),
    JSON.stringify({ ...data, title: "Outdated metadata" }),
  );

  const persons = path.join(root, "people-data");
  await mkdir(persons);
  await mkdir(path.join(persons, "TM_Faces"));
  await writeFile(path.join(persons, "TM_Faces", "TM0001.jpg"), "portrait");
  for (const prefix of ["TM", "TF", "NM", "NF", "EX", "CU"]) {
    const entries =
      prefix === "TM"
        ? {
            "TM0001_test-person": {
              fullName: "Test Person",
              wikitreeId: "Test-1",
              mainImage: "TM0001.jpg",
            },
          }
        : {};
    await writeFile(path.join(persons, `persons-${prefix}.json`), JSON.stringify(entries));
  }
  const site = path.join(root, "rendered-site");
  await exec(process.execPath, [archiveCli], { env });
  const photoPage = await readFile(path.join(site, "pictures", "00001.html"), "utf8");
  assert.match(photoPage, /Test Photo/);
  assert.match(photoPage, /TM0001/);
  assert.doesNotMatch(photoPage, /<strong>Place:<\/strong> null/);
  assert.match(photoPage, /\.\.\/content\/images\/00001\/portraits\/00001_collage\.png/);
  const index = await readFile(path.join(site, "index.html"), "utf8");
  assert.match(index, /pictures\/index\.html/);
  assert.match(index, /individuals\/index\.html/);
  await access(path.join(site, "content", "images", "00001", "portraits", "00001_collage.png"));
  await access(path.join(site, "individuals", "TM0001.html"));
  const personPage = await readFile(path.join(site, "individuals", "TM0001.html"), "utf8");
  assert.match(personPage, /\.\.\/content\/application\/wikitree_logo\.jpg/);
  await access(path.join(site, "content", "portraits", "TM0001", "TM0001.jpg"));
  await assert.rejects(
    exec(
      process.execPath,
      [path.join(projectRoot, "src/wikitree-update.ts"), "--wikitree", "Missing-1"],
      { env },
    ),
    /No person entry has wikitreeId Missing-1/,
  );
  await assert.rejects(
    exec(
      process.execPath,
      [path.join(projectRoot, "src/wikitree-update.ts"), "--person", "TF0002"],
      { env },
    ),
    /Person TF0002 was not found/,
  );
  await exec(process.execPath, [path.join(projectRoot, "src/wikitree-update.ts"), "--all"], {
    env,
  });
  const people = JSON.parse(await readFile(path.join(persons, "persons-TM.json"), "utf8"));
  assert.equal(people["TM0001_test-person"].calc_display_name, "Test Person");

  const exportsDir = path.join(root, "chosen-exports");
  await mkdir(path.join(exportsDir, "family"));
  await rename(path.join(exportsDir, "00001"), path.join(exportsDir, "family", "00001"));
  await exec(process.execPath, [archiveCli], { env });
  const nestedPhoto = await readFile(path.join(site, "pictures", "00001.html"), "utf8");
  assert.match(nestedPhoto, /\.\.\/content\/images\/family\/00001\/portraits\/00001_collage\.png/);
  const nestedPerson = await readFile(path.join(site, "individuals", "TM0001.html"), "utf8");
  assert.match(nestedPerson, /\.\.\/content\/images\/family\/00001\/portraits\/00001_tn\.jpg/);
  await cp(path.join(exportsDir, "family", "00001"), path.join(exportsDir, "00001"), {
    recursive: true,
  });
  await assert.rejects(exec(process.execPath, [archiveCli], { env }), /Duplicate photo ID 00001/);
  await access(path.join(site, "pictures", "00001.html"));

  await exec(process.execPath, [collageCli, image, "--digikam"], { env });
  const flipped = JSON.parse(await readFile(path.join(assets, "00001_collage_data.json"), "utf8"));
  assert.equal(flipped.people[0].personId, "TF0002_test-person");

  const tif = path.join(path.dirname(image), "00001.tif");
  await sharp(image).tiff().toFile(tif);
  await exec(script("metadata-copy-to-tif"), [path.dirname(image)], { env });
  await exec(script("metadata-copy-to-tif"), ["--photo", "00001"], { env });
  const copied = JSON.parse((await exec("exiftool", ["-j", "-struct", "-RegionInfo", tif])).stdout);
  assert.equal(copied[0].RegionInfo.RegionList.length, 2);
  await assert.rejects(
    exec(process.execPath, [collageCli, "--photo", "00001"], { env }),
    /Multiple matching images/,
  );
  await assert.rejects(
    exec(script("delete-face-region-metadata"), ["--photo", "00001"], { env }),
    /Multiple matching images/,
  );
  await exec(process.execPath, [collageCli, "--photo", "00001", "--extension", "jpg", "--xnview"], {
    env,
  });
  await exec(script("delete-face-region-metadata"), ["--photo", "00001", "--extension", "tif"], {
    env,
  });
  const cleared = JSON.parse(
    (await exec("exiftool", ["-j", "-struct", "-RegionInfo", tif])).stdout,
  );
  assert.equal(cleared[0].RegionInfo, undefined);
  const unchanged = JSON.parse(
    (await exec("exiftool", ["-j", "-struct", "-RegionInfo", image])).stdout,
  );
  assert.equal(unchanged[0].RegionInfo.RegionList.length, 2);
  const psd = path.join(path.dirname(image), "00001.psd");
  await exec("magick", [image, psd]);
  const sourceDepth = await exec("magick", ["identify", "-format", "%z", `${psd}[0]`]);
  await exec(script("psd-to-tif.sh"), ["--photo", "00001"], { env });
  const converted = await exec("magick", ["identify", "-format", "%w %h %m %z", tif]);
  assert.equal(converted.stdout, `400 300 TIFF ${sourceDepth.stdout}`);
});

test("collage supports photos without faces and rejects missing required metadata", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-collage-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = await configure(root);
  const image = await createImage(root, "00002", false);
  await exec(process.execPath, [collageCli, "--photo", "00002"], { env });
  const dataPath = path.join(
    root,
    "chosen-exports",
    "00002",
    "portraits",
    "00002_collage_data.json",
  );
  const data = JSON.parse(await readFile(dataPath, "utf8"));
  assert.deepEqual(data.people, []);

  const missing = await createImage(root, "00003", false);
  await exec("exiftool", [
    "-overwrite_original",
    "-XMP-dc:Title=",
    "-XMP-photoshop:Source=",
    missing,
  ]);
  await assert.rejects(
    exec(process.execPath, [collageCli, missing], { env }),
    /Required image metadata is missing/,
  );
  await assert.rejects(access(path.join(root, "chosen-exports", "00003")));
  await assert.rejects(
    exec(process.execPath, [collageCli, image, "--invalid"], { env }),
    /Unknown option/,
  );
  const failedImage = await createImage(root, "00004", false);
  const failedAssets = path.join(root, "chosen-exports", "00004", "portraits");
  await mkdir(path.join(failedAssets, "00004_tn.jpg"), { recursive: true });
  await assert.rejects(exec(process.execPath, [collageCli, failedImage], { env }));
  await assert.rejects(access(path.join(failedAssets, "00004_collage_data.json")));
  const configPath = path.join(root, "config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  config.paths.exportData = "photos";
  await writeFile(configPath, JSON.stringify(config));
  await assert.rejects(
    exec(process.execPath, [collageCli, "--photo", "00002"], { env }),
    /is the source image directory/,
  );
  await access(image);
  await assert.rejects(
    exec(process.execPath, [collageCli, "--photo", "../00002"], { env }),
    /Invalid photo ID/,
  );
  const photoRoot = path.join(root, "photos");
  await assert.rejects(
    exec(process.execPath, [archiveCli, "--photos", photoRoot, "--out", photoRoot], { env }),
    /overlaps source directory/,
  );
  const sourceLink = path.join(root, "source-link");
  await symlink(photoRoot, sourceLink);
  await assert.rejects(
    exec(process.execPath, [archiveCli, "--photos", photoRoot, "--out", sourceLink], { env }),
    /overlaps source directory/,
  );
  await access(image);
  const site = path.join(root, "rendered-site");
  await mkdir(site);
  const sentinel = path.join(site, "keep.txt");
  await writeFile(sentinel, "existing site");
  await assert.rejects(exec(process.execPath, [archiveCli], { env }), /Required file missing/);
  assert.equal(await readFile(sentinel, "utf8"), "existing site");
  await assert.rejects(
    exec(process.execPath, [archiveCli, "--concurrency", "0.5"], { env }),
    /--concurrency must be a positive integer/,
  );
});

test("configuration errors and environment overrides are explicit", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-config-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = await configure(root);
  const alternate = path.join(root, "alternate");
  await mkdir(path.join(alternate, "photos", "00001"), { recursive: true });
  const resolved = await exec(
    process.execPath,
    [path.join(projectRoot, "dist/photo-path-cli.js"), "directory", "00001"],
    { env: { ...env, ANCESTOR_ARCHIVE_ROOT: alternate } },
  );
  assert.equal(resolved.stdout.trim(), path.join(alternate, "photos", "00001"));
  const help = await exec(process.execPath, [archiveCli, "--help"], {
    env: { ...env, ANCESTOR_ARCHIVE_EXPORT_DIR: alternate },
  });
  assert.match(help.stdout, new RegExp(alternate));
  const configPath = path.join(root, "config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  config.paths.archiveRoot = "relative-data";
  await writeFile(configPath, JSON.stringify(config));
  await mkdir(path.join(root, "relative-data", "photos", "00002"), { recursive: true });
  const relative = await exec(
    process.execPath,
    [path.join(projectRoot, "dist/photo-path-cli.js"), "directory", "00002"],
    { env },
  );
  assert.equal(relative.stdout.trim(), path.join(root, "relative-data", "photos", "00002"));
  await writeFile(path.join(root, "config.json"), "{}");
  await assert.rejects(
    exec(process.execPath, [collageCli, "--photo", "00001"], { env }),
    /expected a paths object/,
  );
});
