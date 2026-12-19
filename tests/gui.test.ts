import test from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";

const exec = promisify(execFile);

test(
  "local GUI browses synthetic photos, saves people, and runs existing workflows",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-gui-"));
    const project = process.cwd();
    const photoDir = path.join(root, "photos", "00001");
    const persons = path.join(root, "persons");
    await mkdir(photoDir, { recursive: true });
    await mkdir(persons);
    const photo = path.join(photoDir, "00001.jpg");
    await sharp({ create: { width: 400, height: 300, channels: 3, background: "#cccccc" } })
      .jpeg()
      .toFile(photo);
    await exec("exiftool", [
      "-overwrite_original",
      "-XMP-dc:Title=GUI Test",
      "-XMP-xmpRights:Owner=Test Owner",
      "-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=400,H=300,Unit=pixel},RegionList=[{Name=TM0001_example,Type=Face,Area={X=0.5,Y=0.5,W=0.2,H=0.3,Unit=normalized}}]}",
      "-XMP-MP:RegionInfoMP={Regions=[{PersonDisplayName=Microsoft Person,Rectangle=0.1 0.2 0.3 0.4}]}",
      "-XMP-iptcExt:PersonInImage=IPTC Person",
      photo,
    ]);
    for (const prefix of ["TM", "TF", "NM", "NF", "EX", "CU"]) {
      const data =
        prefix === "TM"
          ? {
              TM0001_example: {
                fullName: "Example",
                yearOfBirth: null,
                wikitreeId: "Test-1",
                custom: { keep: true },
              },
            }
          : {};
      await writeFile(path.join(persons, `persons-${prefix}.json`), JSON.stringify(data));
    }
    const config = path.join(root, "config.json");
    await writeFile(
      config,
      JSON.stringify({
        paths: {
          archiveRoot: root,
          photos: "photos",
          exportData: "exports",
          persons: "persons",
          site: "site",
          appAssets: path.join(project, "app-assets"),
        },
        layout: {
          collageAssets: "collage_assets",
          siteAssets: "assets",
          sitePhotos: "photos",
          sitePeople: "people",
          sitePhotoAssets: "photos",
          sitePersonAssets: "persons",
          siteAppAssets: "app",
          personMainImagesSuffix: "_MainImages",
          wikiTreeLogo: "wikitree_logo.jpg",
        },
      }),
    );
    const probe = net.createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const address = probe.address();
    assert.ok(address && typeof address !== "string");
    const port = address.port;
    await new Promise<void>((resolve, reject) =>
      probe.close((error) => (error ? reject(error) : resolve())),
    );
    const mock = path.join(root, "mock-fetch.cjs");
    await writeFile(
      mock,
      `globalThis.fetch = async (input) =>
        new URL(input).searchParams.get("key") === "Imported-1"
          ? new Response(JSON.stringify([{ status: 0, person: {
              FirstName: "Proper", RealName: "Preferred", LastNameAtBirth: "Surname"
            } }]))
          : new Response(null, { status: 429, headers: { "Retry-After": "120" } });
      `,
    );
    const mockBin = path.join(root, "bin");
    const firefox = path.join(mockBin, "firefox");
    const firefoxLog = path.join(root, "firefox-args");
    await mkdir(mockBin);
    await writeFile(firefox, '#!/bin/sh\nprintf "%s\\n" "$@" > "$MOCK_FIREFOX_LOG"\n', {
      mode: 0o755,
    });
    const env = {
      ...process.env,
      ANCESTOR_ARCHIVE_CONFIG: config,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --require=${JSON.stringify(mock)}`,
      PATH: `${mockBin}${path.delimiter}${process.env.PATH ?? ""}`,
      MOCK_FIREFOX_LOG: firefoxLog,
    };
    for (const key of [
      "ANCESTOR_ARCHIVE_ROOT",
      "ANCESTOR_ARCHIVE_EXPORT_DIR",
      "ANCESTOR_ARCHIVE_PERSONS_DIR",
      "ANCESTOR_ARCHIVE_PHOTOS_ROOT",
      "ANCESTOR_ARCHIVE_OUTPUT_DIR",
    ])
      delete env[key];
    const child = spawn(
      process.execPath,
      [path.join(project, "dist/gui/index.js"), "--port", String(port)],
      {
        cwd: project,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill();
        await exited;
      }
      await rm(root, { recursive: true, force: true });
    });
    await new Promise<void>((resolve, reject) => {
      child.stdout.once("data", () => resolve());
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`GUI server exited early: ${code}`)));
    });
    const base = `http://127.0.0.1:${port}`;
    const html = await (await fetch(base)).text();
    const token = html.match(/name="archive-token" content="([^"]+)"/u)?.[1];
    assert.ok(token);
    assert.ok(
      html.includes(
        `id="open-site" href="${pathToFileURL(path.join(root, "site", "index.html")).href}"`,
      ),
    );
    const post = (route: string, value: unknown, origin = base, secret = token) =>
      fetch(`${base}${route}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin, "x-archive-token": secret },
        body: JSON.stringify(value),
      });

    assert.equal((await post("/api/run", { action: "site" }, "http://evil.example")).status, 403);
    assert.equal((await post("/api/run", { action: "site" }, base, "wrong")).status, 403);
    const noSite = await post("/api/open-site", {});
    assert.equal(noSite.status, 400);
    assert.match((await noSite.json()).error, /Generate the site first/u);
    await assert.rejects(access(firefoxLog));
    const listing = await (await fetch(`${base}/api/photos`)).json();
    assert.deepEqual(listing.photos, ["00001/00001.jpg"]);
    const details = await (await fetch(`${base}/api/photo?path=00001%2F00001.jpg`)).json();
    assert.equal(details.metadata["XMP-dc:Title"], "GUI Test");
    assert.ok(Object.keys(details.metadata).some((key) => /regioninfo/iu.test(key)));
    const preview = await fetch(`${base}/api/preview?path=00001%2F00001.jpg`);
    assert.equal(preview.status, 200);
    assert.equal((await sharp(Buffer.from(await preview.arrayBuffer())).metadata()).width, 400);
    const unreviewed = await post("/api/run", {
      action: "delete-faces",
      photo: "00001/00001.jpg",
    });
    assert.equal(unreviewed.status, 400);
    assert.match((await unreviewed.json()).error, /Review the current face tags/u);
    await sharp(photo).jpeg().toFile(path.join(photoDir, "clean.jpg"));
    const cleanReview = await (await fetch(`${base}/api/face-tags?path=00001%2Fclean.jpg`)).json();
    assert.deepEqual(cleanReview.groups, []);
    const noTags = await post("/api/run", {
      action: "delete-faces",
      photo: "00001/clean.jpg",
      faceTagRevision: cleanReview.revision,
    });
    assert.equal(noTags.status, 400);
    assert.match((await noTags.json()).error, /No removable/u);
    assert.equal((await fetch(`${base}/api/photo?path=..%2Foutside.jpg`)).status, 400);
    await writeFile(path.join(photoDir, "broken.jpg"), "not an image");
    const broken = await fetch(`${base}/api/photo?path=00001%2Fbroken.jpg`);
    assert.equal(broken.status, 400);
    await writeFile(path.join(photoDir, "broken.psd"), "not an image");
    const brokenPsd = await fetch(`${base}/api/photo?path=00001%2Fbroken.psd`);
    assert.equal(brokenPsd.status, 400);
    await writeFile(path.join(root, "outside.jpg"), "outside");
    await symlink(path.join(root, "outside.jpg"), path.join(photoDir, "linked.jpg"));
    const escaped = await fetch(`${base}/api/photo?path=00001%2Flinked.jpg`);
    assert.equal(escaped.status, 400);
    assert.match((await escaped.json()).error, /outside the configured photo directory/u);

    const personFile = path.join(persons, "persons-TM.json");
    const beforeLookup = await readFile(personFile, "utf8");
    const limited = await post("/api/run", { action: "update-person", personId: "TM0001" });
    assert.equal(limited.status, 400);
    const limitError = (await limited.json()).error as string;
    assert.match(limitError, /HTTP 429.*Retry-After: 120/u);
    assert.equal(limitError.match(/WikiTree rate-limited/gu)?.length, 1);
    assert.equal(await readFile(personFile, "utf8"), beforeLookup);

    const people = await (await fetch(`${base}/api/people`)).json();
    const person = people.people.find((entry: { key: string }) => entry.key === "TM0001_example");
    const save = {
      key: person.key,
      expectedRevision: person.revision,
      isNew: false,
      values: { fullName: "Changed" },
    };
    assert.equal((await post("/api/person", save)).status, 200);
    const stale = await post("/api/person", save);
    assert.equal(stale.status, 400);
    assert.match((await stale.json()).error, /changed since it was loaded/u);
    const file = JSON.parse(await readFile(path.join(persons, "persons-TM.json"), "utf8"));
    assert.deepEqual(file.TM0001_example.custom, { keep: true });
    assert.equal(file.TM0001_example.yearOfBirth, null);
    const updatedPeople = await (await fetch(`${base}/api/people`)).json();
    const added = await post("/api/person", {
      key: "TF0002_new",
      expectedRevision: updatedPeople.revisions.TF,
      isNew: true,
      values: { fullName: "New Person" },
    });
    assert.equal(added.status, 200);
    const duplicate = await post("/api/person", {
      key: "TF0002_duplicate",
      expectedRevision: (await (await fetch(`${base}/api/people`)).json()).revisions.TF,
      isNew: true,
      values: { fullName: "Duplicate" },
    });
    assert.match((await duplicate.json()).error, /already exists/u);

    const gedcomFile = path.join(root, "import.ged");
    await writeFile(
      gedcomFile,
      `0 HEAD
1 CHAR UTF-8
0 @IMPORT@ INDI
1 NAME New /Arrival/
1 BIRT
2 DATE 1900
2 PLAC Sweden
0 @ENRICH@ INDI
1 NAME Enriched /Arrival/
0 TRLR
`,
    );
    const importRequest = {
      action: "import-person",
      gedcomId: "@IMPORT@",
      prefix: "TM",
      gedcomFile,
      wikiTreeId: "",
    };
    assert.equal((await post("/api/run", importRequest, "http://evil.example")).status, 403);
    const missingImport = await post("/api/run", { ...importRequest, gedcomId: "@MISSING@" });
    assert.equal(missingImport.status, 400);
    assert.match((await missingImport.json()).error, /was not found/u);
    const beforeImport = await readFile(personFile, "utf8");
    const failedImport = await post("/api/run", { ...importRequest, wikiTreeId: "Limited-1" });
    assert.equal(failedImport.status, 400);
    assert.match((await failedImport.json()).error, /HTTP 429/u);
    assert.equal(await readFile(personFile, "utf8"), beforeImport);
    const imported = await post("/api/run", importRequest);
    assert.equal(imported.status, 200);
    const importResult = await imported.json();
    assert.equal(importResult.personKey, "TM0002_new-arrival-1900");
    const afterImport = await readFile(personFile, "utf8");
    assert.deepEqual(JSON.parse(afterImport)[importResult.personKey], {
      fullName: "New Arrival",
      yearOfBirth: 1900,
      placeOfBirth: "Sweden",
      gedcomId: "IMPORT",
      wikitreeId: "",
      mainImage: "",
      calc_display_name: "New Arrival",
    });
    const repeatedImport = await post("/api/run", importRequest);
    assert.equal(repeatedImport.status, 400);
    assert.match((await repeatedImport.json()).error, /Possible duplicate/u);
    assert.equal(await readFile(personFile, "utf8"), afterImport);
    const enriched = await post("/api/run", {
      ...importRequest,
      gedcomId: "@ENRICH@",
      wikiTreeId: "Imported-1",
    });
    assert.equal(enriched.status, 200);
    const enrichedKey = (await enriched.json()).personKey;
    const enrichedEntry = JSON.parse(await readFile(personFile, "utf8"))[enrichedKey];
    assert.equal(enrichedEntry.wikitreeId, "Imported-1");
    assert.equal(enrichedEntry.calc_display_name, "Preferred Surname");
    assert.equal((await post("/api/run", { ...importRequest, gedcomFile: 42 })).status, 400);
    const beforeRename = await (await fetch(`${base}/api/people`)).json();
    const movedKey = "NF0001_renamed";
    const moved = await post("/api/person", {
      key: movedKey,
      originalKey: enrichedKey,
      expectedRevision: beforeRename.revisions.TM,
      targetExpectedRevision: beforeRename.revisions.NF,
      isNew: false,
      values: {},
    });
    assert.equal(moved.status, 200, JSON.stringify(await moved.json()));
    assert.equal(Object.hasOwn(JSON.parse(await readFile(personFile, "utf8")), enrichedKey), false);
    assert.deepEqual(
      JSON.parse(await readFile(path.join(persons, "persons-NF.json"), "utf8"))[movedKey],
      enrichedEntry,
    );

    await copyFile(photo, path.join(photoDir, "00001.JPG"));
    const collage = await post("/api/run", {
      action: "collage",
      photo: "00001/00001.JPG",
      coordinates: "standard",
    });
    assert.equal(collage.status, 200, JSON.stringify(await collage.json()));
    await access(path.join(root, "exports", "00001", "collage_assets", "00001_collage_data.json"));
    const site = await post("/api/run", { action: "site" });
    assert.equal(site.status, 200, JSON.stringify(await site.json()));
    await access(path.join(root, "site", "photos", "00001.html"));
    const opened = await post("/api/open-site", {});
    assert.equal(opened.status, 200, JSON.stringify(await opened.json()));
    assert.deepEqual((await readFile(firefoxLog, "utf8")).trim().split("\n"), [
      "--new-window",
      pathToFileURL(path.join(root, "site", "index.html")).href,
    ]);
    await writeFile(firefox, "#!/bin/sh\nexit 17\n");
    const failedOpen = await post("/api/open-site", {});
    assert.equal(failedOpen.status, 400);
    assert.match((await failedOpen.json()).error, /Firefox exited with exit code 17/u);
    const updateAll = await post("/api/run", { action: "update-all" });
    assert.equal(updateAll.status, 200, JSON.stringify(await updateAll.json()));

    const tif = path.join(photoDir, "00001.tif");
    await sharp(photo).tiff().toFile(tif);
    const unsafeTif = path.join(photoDir, "unsafe.tif");
    await symlink(path.join(root, "outside.jpg"), unsafeTif);
    const unsafeCopy = await post("/api/run", {
      action: "copy-metadata",
      photo: "00001/00001.jpg",
    });
    assert.equal(unsafeCopy.status, 400);
    assert.match((await unsafeCopy.json()).error, /outside the configured photo directory/u);
    await rm(unsafeTif);
    const copy = await post("/api/run", { action: "copy-metadata", photo: "00001/00001.jpg" });
    assert.equal(copy.status, 200, JSON.stringify(await copy.json()));
    const copied = JSON.parse(
      (await exec("exiftool", ["-j", "-struct", "-RegionInfo", tif])).stdout,
    );
    assert.equal(copied[0].RegionInfo.RegionList.length, 1);
    const reviewUrl = `${base}/api/face-tags?path=00001%2F00001.tif`;
    const reviewed = await (await fetch(reviewUrl)).json();
    const groups = new Map(
      reviewed.groups.map((group: { tag: string; names: string[] }) => [group.tag, group.names]),
    );
    assert.deepEqual(groups.get("XMP-mwg-rs:RegionInfo"), ["TM0001_example"]);
    assert.deepEqual(groups.get("XMP-MP:RegionInfoMP"), ["Microsoft Person"]);
    assert.deepEqual(groups.get("XMP-iptcExt:PersonInImage"), ["IPTC Person"]);
    await exec("exiftool", ["-overwrite_original", "-XMP-iptcExt:PersonInImage=Changed", tif]);
    const staleReview = await post("/api/run", {
      action: "delete-faces",
      photo: "00001/00001.tif",
      faceTagRevision: reviewed.revision,
    });
    assert.equal(staleReview.status, 400);
    assert.match((await staleReview.json()).error, /changed since it was reviewed/u);
    const currentReview = await (await fetch(reviewUrl)).json();
    const deleted = await post("/api/run", {
      action: "delete-faces",
      photo: "00001/00001.tif",
      faceTagRevision: currentReview.revision,
    });
    assert.equal(deleted.status, 200, JSON.stringify(await deleted.json()));
    const cleared = JSON.parse(
      (
        await exec("exiftool", [
          "-j",
          "-struct",
          "-RegionInfo",
          "-RegionInfoMP",
          "-PersonInImage",
          tif,
        ])
      ).stdout,
    );
    assert.equal(cleared[0].RegionInfo, undefined);
    assert.equal(cleared[0].RegionInfoMP, undefined);
    assert.equal(cleared[0].PersonInImage, undefined);
    const original = JSON.parse(
      (await exec("exiftool", ["-j", "-struct", "-RegionInfo", photo])).stdout,
    );
    assert.equal(original[0].RegionInfo.RegionList.length, 1);
    const psd = path.join(photoDir, "00001.psd");
    await exec("magick", [photo, psd]);
    const psdResponse = await fetch(`${base}/api/photo?path=00001%2F00001.psd`);
    assert.equal(psdResponse.status, 200);
    assert.equal(
      (await psdResponse.json()).metadata["File:MIMEType"],
      "application/vnd.adobe.photoshop",
    );
    const convert = await post("/api/run", { action: "convert-psd", photo: "00001/00001.psd" });
    assert.equal(convert.status, 200, JSON.stringify(await convert.json()));
    assert.equal((await fetch(`${base}/api/photo?path=00001%2F00001.psd`)).status, 200);
    assert.equal(
      (await exec("magick", ["identify", "-format", "%w %h %m", tif])).stdout,
      "400 300 TIFF",
    );
  },
);
