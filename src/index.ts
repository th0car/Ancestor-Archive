import { cp, mkdir, readFile, readdir, rm, writeFile, stat, realpath } from "node:fs/promises";
import path from "node:path";

import { resolveMainImageSource } from "./person-main-image";

interface CliOptions {
  photosRoot: string;
  outputDir: string;
  personsDir?: string;
  copyConcurrency?: number;
}

interface CollagePersonEntry {
  personId: string;
  name?: string;
  thumbFile: string;
}

interface CollageDataFile {
  imageId: string;
  collageFile: string;
  people: CollagePersonEntry[];
  title?: string;
  description?: string;
  placeCity?: string;
  placeSubLocation?: string;
  placeCountry?: string;
  owner?: string;
  ownerEmail?: string | null;
}

interface PhotoRecord {
  imageId: string;
  sourceDir: string;
  sourceRelativeDir: string;
  imageFile: string;
  photoThumbFile: string;
  collageData: CollageDataFile;
  people: ResolvedPersonLink[];
}

interface ResolvedPersonLink {
  personId: string;
  thumbFile: string;
  photoImageId: string;
  photoPageFile: string;
}

interface PersonPageRecord {
  personId: string;
  photos: PersonPhotoLink[];
}

interface PersonPhotoLink {
  imageId: string;
  photoPageFile: string;
  thumbFile: string;
  photoThumbFile: string;
  title?: string;
}

interface IssueCollector {
  warnings: string[];
}

interface PersonLookupEntry {
  fullName?: string;
  yearOfBirth?: number;
  placeOfBirth?: string;
  wikitreeId?: string;
  mainImage?: string;
  gedcomId?: string;
  calc_display_name?: string;

  wt_preferred_name?: string;
  wt_proper_name?: string;
  wt_middle_name?: string;
  wt_other_nicknames?: string;
  wt_last_name?: string;
  wt_current_name?: string;
}

const DEFAULT_ARCHIVE_ROOT = path.resolve(
  process.env.ANCESTOR_ARCHIVE_ROOT ??
    "/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data",
);
const DEFAULT_EXPORT_DIR = path.resolve(
  process.env.ANCESTOR_ARCHIVE_EXPORT_DIR ?? path.join(DEFAULT_ARCHIVE_ROOT, "export-data"),
);
const DEFAULT_PHOTOS_ROOT = path.resolve(
  process.env.ANCESTOR_ARCHIVE_PHOTOS_ROOT ?? DEFAULT_EXPORT_DIR,
);
const DEFAULT_PERSONS_DIR = path.resolve(
  process.env.ANCESTOR_ARCHIVE_PERSONS_DIR ?? path.join(DEFAULT_ARCHIVE_ROOT, "persons"),
);
const DEFAULT_OUTPUT_DIR = path.resolve(
  process.env.ANCESTOR_ARCHIVE_OUTPUT_DIR ?? path.join(process.cwd(), "site"),
);

function main(): void {
  void run().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[Ancestor-Archive] ${message}`);
    process.exitCode = 1;
  });
}

async function run(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const issues: IssueCollector = { warnings: [] };

  await ensureDirectoryExists(options.photosRoot, "photos archive root");

  const photos = await scanPhotos(options.photosRoot, issues);

  await rm(options.outputDir, { force: true, recursive: true });
  await mkdir(options.outputDir, { recursive: true });

  const outputAssetsRoot = path.join(options.outputDir, "assets", "photos");
  await mkdir(outputAssetsRoot, { recursive: true });
  await copyPhotoAssets(photos, outputAssetsRoot);
  await copyAppAssets(options.outputDir);

  // Determine `personsDir`.
  // Prefer an external SOURCE folder when `options.photosRoot` is a symlinked path
  // that resolves outside the repository. If `--personsDir` is explicitly
  // provided, use it; otherwise use the realpath of `--photos` + '/persons'
  // when that realpath is outside the repo root.
  const personsDir = path.resolve(options.personsDir ?? DEFAULT_PERSONS_DIR);

  try {
    const repoRoot = process.cwd();
    let resolvedPersonsDir = personsDir;
    try {
      resolvedPersonsDir = await realpath(personsDir);
    } catch {
      resolvedPersonsDir = path.resolve(personsDir);
    }

    const relative = path.relative(repoRoot, resolvedPersonsDir);
    const isInsideRepo =
      relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    if (isInsideRepo) {
      console.warn(
        `[Ancestor-Archive] Warning: personsDir ${resolvedPersonsDir} resolves inside the repository. ` +
          "Using an external SOURCE folder is recommended for immutable data.",
      );
    }
  } catch {
    // ignore
  }

  const personLookup = await loadPersonLookup(personsDir, issues);
  await copyPersonAssets(
    personsDir,
    options.outputDir,
    personLookup,
    issues,
    options.copyConcurrency ?? 8,
  );

  const personPages = buildPersonPages(photos);
  await writeSite(options.outputDir, photos, personPages, personLookup);

  for (const warning of issues.warnings) {
    console.warn(`[Ancestor-Archive] ${warning}`);
  }

  console.log(
    `[Ancestor-Archive] Generated ${photos.length} photo page(s) and ${personPages.length} person page(s) in ${options.outputDir}`,
  );
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    photosRoot: DEFAULT_PHOTOS_ROOT,
    outputDir: DEFAULT_OUTPUT_DIR,
    personsDir: DEFAULT_PERSONS_DIR,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--photos" && index + 1 < argv.length) {
      options.photosRoot = path.resolve(argv[index + 1]);
      index += 1;
      continue;
    }

    if (argument === "--personsDir" && index + 1 < argv.length) {
      options.personsDir = path.resolve(argv[index + 1]);
      index += 1;
      continue;
    }

    if (argument === "--concurrency" && index + 1 < argv.length) {
      const v = Number(argv[index + 1]);
      if (!Number.isNaN(v) && v > 0) options.copyConcurrency = v;
      index += 1;
      continue;
    }

    if (argument === "--out" && index + 1 < argv.length) {
      options.outputDir = path.resolve(argv[index + 1]);
      index += 1;
      continue;
    }

    if (argument === "--help" || argument === "-h") {
      printHelp();
      process.exit(0);
    }

    throw new Error(`Unknown argument: ${argument}`);
  }

  return options;
}

function printHelp(): void {
  console.log(
    [
      "Ancestor-Archive static site generator",
      "",
      "Usage:",
      "  node dist/index.js [--photos <dir>] [--out <dir>] [--personsDir <dir>] [--concurrency <n>]",
      "",
      "Defaults:",
      `  --photos ${DEFAULT_PHOTOS_ROOT}`,
      `  --personsDir ${DEFAULT_PERSONS_DIR}`,
      `  --out ${DEFAULT_OUTPUT_DIR}`,
    ].join("\n"),
  );
}

async function ensureDirectoryExists(targetPath: string, label: string): Promise<void> {
  try {
    const stats = await readdir(targetPath, { withFileTypes: true });
    void stats;
  } catch {
    throw new Error(`Missing ${label}: ${targetPath}`);
  }
}

async function findPhotoDirectories(root: string): Promise<string[]> {
  const directories: string[] = [];

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === "persons" || entry.name === "collage_assets") continue;

      const child = path.join(directory, entry.name);
      const directoryEntries = await readdir(child, { withFileTypes: true });
      const directMatch = directoryEntries.some(
        (childEntry) => childEntry.isFile() && childEntry.name.endsWith("_collage_data.json"),
      );
      const nestedMatch = (await findCollageDataPath(child, entry.name)) !== null;

      if (directMatch || nestedMatch) {
        directories.push(child);
      } else {
        await visit(child);
      }
    }
  }

  await visit(root);
  return directories.sort((left, right) => left.localeCompare(right));
}

async function scanPhotos(photosRoot: string, issues: IssueCollector): Promise<PhotoRecord[]> {
  const sourceDirectories = await findPhotoDirectories(photosRoot);
  const photos: PhotoRecord[] = [];

  for (const sourceDir of sourceDirectories) {
    const directoryName = path.basename(sourceDir);
    const collageDataPath = await findCollageDataPath(sourceDir, directoryName);
    const sourceRelativeDir = path.relative(photosRoot, sourceDir).split(path.sep).join("/");

    try {
      if (!collageDataPath) {
        throw new Error(`Missing ${directoryName}_collage_data.json`);
      }

      const sourceFileNames = await listSourceFileNames(sourceDir);
      const imageFile = findBaseImageFile(sourceFileNames, directoryName);
      const photoThumbFile = findPhotoThumbnailFile(sourceFileNames, directoryName);

      const raw = await readFile(collageDataPath, "utf8");
      const parsed: unknown = JSON.parse(raw);

      if (
        parsed === null ||
        typeof parsed !== "object" ||
        typeof (parsed as CollageDataFile).imageId !== "string" ||
        typeof (parsed as CollageDataFile).collageFile !== "string" ||
        !Array.isArray((parsed as CollageDataFile).people)
      ) {
        throw new Error(`Invalid collage data structure in ${collageDataPath}`);
      }

      const collageData = parsed as CollageDataFile;
      if (collageData.imageId !== directoryName) {
        issues.warnings.push(
          `imageId mismatch in ${collageDataPath}: folder is ${directoryName} but JSON says ${collageData.imageId}`,
        );
      }

      const people = collageData.people.flatMap((entry) => {
        if (
          entry === null ||
          typeof entry !== "object" ||
          typeof entry.personId !== "string" ||
          typeof entry.thumbFile !== "string"
        ) {
          issues.warnings.push(`Invalid person reference in ${collageDataPath}`);
          return [] as ResolvedPersonLink[];
        }

        return [
          {
            personId: entry.personId,
            thumbFile: entry.thumbFile,
            photoImageId: directoryName,
            photoPageFile: photoPageFileName(directoryName),
          },
        ];
      });

      photos.push({
        imageId: directoryName,
        sourceDir,
        sourceRelativeDir,
        imageFile,
        photoThumbFile,
        collageData,
        people,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      issues.warnings.push(`Skipping ${directoryName}: ${message}`);
    }
  }

  return photos;
}

function buildPersonPages(photos: PhotoRecord[]): PersonPageRecord[] {
  const pagesById = new Map<string, PersonPageRecord>();

  for (const photo of photos) {
    for (const person of photo.people) {
      const rawId = person.personId ?? "";
      const canonicalId = rawId.split("_")[0].trim();
      if (!canonicalId) continue;

      const existingPage = pagesById.get(canonicalId);
      const page = existingPage ?? {
        personId: canonicalId,
        photos: [],
      };

      if (existingPage === undefined) {
        pagesById.set(canonicalId, page);
      }

      page.photos.push({
        imageId: photo.imageId,
        photoPageFile: photoPageFileName(photo.imageId),
        thumbFile: person.thumbFile,
        photoThumbFile: photo.photoThumbFile,
        title: photo.collageData.title ?? photo.imageId,
      });
    }
  }

  return [...pagesById.values()]
    .sort((left, right) => left.personId.localeCompare(right.personId))
    .map((page) => ({ ...page, photos: page.photos }));
}

async function copyPhotoAssets(photos: PhotoRecord[], outputAssetsRoot: string): Promise<void> {
  for (const photo of photos) {
    const destination = path.join(outputAssetsRoot, ...photo.sourceRelativeDir.split("/"));
    await cp(photo.sourceDir, destination, { recursive: true });
  }
}

async function copyAppAssets(outputDir: string): Promise<void> {
  const sourceDir = path.resolve(process.cwd(), "app-assets");
  const destinationDir = path.join(outputDir, "assets", "app");
  await mkdir(destinationDir, { recursive: true });
  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = path.join(sourceDir, entry.name);
    const destinationPath = path.join(destinationDir, entry.name);
    await cp(sourcePath, destinationPath, { recursive: true, force: true });
  }
}

async function loadPersonLookup(
  personsDir: string,
  issues: IssueCollector,
): Promise<Map<string, PersonLookupEntry>> {
  void issues;
  const map = new Map<string, PersonLookupEntry>();
  const prefixes = ["TM", "TF", "NM", "NF", "EX", "CU"];

  for (const prefix of prefixes) {
    const personsPath = path.join(personsDir, `persons-${prefix}.json`);
    let raw: string;

    try {
      raw = await readFile(personsPath, "utf8");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Required file missing/unreadable: ${personsPath} (${message})`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid JSON in ${personsPath}: ${message}`);
    }

    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Invalid JSON root in ${personsPath}; expected an object map`);
    }

    for (const [rawKey, value] of Object.entries(parsed as Record<string, unknown>)) {
      const personId = rawKey.trim();
      if (!personId) {
        throw new Error(`Empty personId key in ${personsPath}`);
      }

      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`Invalid person entry for ${personId} in ${personsPath}`);
      }

      const actualPrefix = personId.slice(0, 2).toUpperCase();
      if (actualPrefix !== prefix) {
        throw new Error(`Prefix mismatch for ${personId} in ${personsPath}; expected ${prefix}`);
      }

      if (map.has(personId)) {
        throw new Error(`Duplicate personId ${personId} found while reading ${personsPath}`);
      }

      map.set(personId, value as PersonLookupEntry);

      const canonicalId = personId.split("_")[0].trim();
      if (canonicalId) {
        const existing = map.get(canonicalId);
        if (existing && existing !== (value as PersonLookupEntry)) {
          throw new Error(
            `Duplicate canonical personId ${canonicalId} found while reading ${personsPath}`,
          );
        }
        map.set(canonicalId, value as PersonLookupEntry);
      }
    }
  }

  return map;
}

async function copyPersonAssets(
  personsDir: string,
  outputDir: string,
  lookup: Map<string, PersonLookupEntry>,
  issues: IssueCollector,
  concurrency = 8,
): Promise<void> {
  const destRoot = path.join(outputDir, "assets", "persons");
  await mkdir(destRoot, { recursive: true });

  const tasks: Array<() => Promise<void>> = [];
  for (const [personId, entry] of lookup.entries()) {
    if (!entry.mainImage) continue;

    const resolvedSource = await resolveMainImageSource(personsDir, personId, entry.mainImage);
    if (!resolvedSource) {
      continue;
    }

    const destDir = path.join(destRoot, personId);
    const dest = path.join(destDir, entry.mainImage);
    tasks.push(async () => {
      try {
        await mkdir(destDir, { recursive: true });
        // If dest exists, skip copying to avoid unnecessary I/O
        try {
          await stat(dest);
          return;
        } catch {
          // does not exist, proceed
        }
        await cp(resolvedSource, dest, { force: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        issues.warnings.push(`Could not copy mainImage for ${personId}: ${message}`);
      }
    });
  }

  for (let i = 0; i < tasks.length; i += concurrency) {
    const batch = tasks.slice(i, i + concurrency).map((fn) => fn());
    await Promise.all(batch);
  }
}

async function writeSite(
  outputDir: string,
  photos: PhotoRecord[],
  personPages: PersonPageRecord[],
  personLookup: Map<string, PersonLookupEntry>,
): Promise<void> {
  await writeFile(path.join(outputDir, "index.html"), renderRootPage(photos, personPages), "utf8");

  const photosListDir = path.join(outputDir, "photos");
  await mkdir(photosListDir, { recursive: true });
  await writeFile(path.join(photosListDir, "index.html"), renderPhotoListPage(photos), "utf8");

  const peopleListDir = path.join(outputDir, "people");
  await mkdir(peopleListDir, { recursive: true });
  await writeFile(
    path.join(peopleListDir, "index.html"),
    renderPersonListPage(personPages, personLookup),
    "utf8",
  );

  for (const photo of photos) {
    const photoPagePath = path.join(photosListDir, photoPageFileName(photo.imageId));
    await writeFile(
      photoPagePath,
      renderPhotoPage(outputDir, photo, personPages, personLookup),
      "utf8",
    );
  }

  for (const person of personPages) {
    const personPagePath = path.join(peopleListDir, personPageFileName(person.personId));
    await writeFile(personPagePath, renderPersonPage(outputDir, person, personLookup), "utf8");
  }
}

function renderRootPage(photos: PhotoRecord[], personPages: PersonPageRecord[]): string {
  return renderDocument(
    "Ancestor Archive",
    `
      <main class="hero">
        <p class="eyebrow">Genealogy photo archive</p>
        <h1>Ancestor Archive</h1>
        <p class="lede">
          Browse ${photos.length} photo page(s) and ${personPages.length} person page(s) from a static archive with no JavaScript.
        </p>
        <nav class="primary-nav">
          <a class="button" href="photos/index.html">Browse photos</a>
          <a class="button" href="people/index.html">Browse people</a>
        </nav>
      </main>
    `,
  );
}

function renderPhotoListPage(photos: PhotoRecord[]): string {
  const cards = photos
    .map((photo) => {
      const thumbnail = photo.photoThumbFile;
      const photoPage = photoPageFileName(photo.imageId);
      return `
        <article class="card">
          <a class="thumb-link" href="${escapeAttribute(photoPage)}">
            <img src="${escapeAttribute(relativeAssetPath("photos/index.html", photo.imageId, thumbnail))}" alt="${escapeAttribute(photo.imageId)} thumbnail" title="${escapeAttribute(photo.collageData.title || photo.imageId)}" />
          </a>
          <div class="card-body">
            <h2><a href="${escapeAttribute(photoPage)}">${escapeHtml(photo.collageData.title || photo.imageId)}</a></h2>
          </div>
        </article>
      `;
    })
    .join("");

  return renderDocument(
    "Photos",
    `
      <main>
        <header class="page-header">
          <p class="eyebrow">Photo list</p>
          <h1>Photos</h1>
          <p>Each entry links to a detail page with the full image and the person thumbnails extracted from collage metadata.</p>
        </header>
        <section class="card-grid">${cards}</section>
      </main>
    `,
  );
}

function renderPersonListPage(
  personPages: PersonPageRecord[],
  lookup: Map<string, PersonLookupEntry>,
): string {
  const items = personPages
    .map((person) => {
      const meta = lookup.get(person.personId);
      const displayName =
        meta?.calc_display_name?.trim() || meta?.fullName?.trim() || person.personId;
      const mainImage = meta?.mainImage;
      const imageMarkup = mainImage
        ? `<img src="${escapeAttribute(relativePersonAssetPath("people/index.html", person.personId, mainImage))}" alt="${escapeAttribute(displayName)} thumbnail" />`
        : person.photos[0]?.thumbFile
          ? `<img src="${escapeAttribute(relativeAssetPath("people/index.html", person.photos[0].imageId, person.photos[0].thumbFile))}" alt="${escapeAttribute(displayName)} thumbnail" />`
          : `<span class="empty-thumb">No photo</span>`;

      return `
        <a class="photo-strip-item" href="${escapeAttribute(personPageFileName(person.personId))}">
          ${imageMarkup}
          <span>${escapeHtml(displayName)}</span>
        </a>
      `;
    })
    .join("");

  return renderDocument(
    "People",
    `
      <main>
        <header class="page-header">
          <p class="eyebrow">Person list</p>
          <h1>People</h1>
          <p>Each entry links to a detail page with every photo where the person appears.</p>
        </header>
        <div class="photo-strip">${items}</div>
      </main>
    `,
  );
}

function renderPhotoPage(
  outputDir: string,
  photo: PhotoRecord,
  personPages: PersonPageRecord[],
  personLookup: Map<string, PersonLookupEntry>,
): string {
  const photoPagePath = path.join(outputDir, "photos", photoPageFileName(photo.imageId));
  const imageSource = relativeAssetPath(photoPagePath, photo.imageId, photo.imageFile);
  const collageSource = relativeAssetPath(
    photoPagePath,
    photo.imageId,
    photo.collageData.collageFile,
  );

  const md = photo.collageData;
  const metaParts: string[] = [];
  if (md.description !== undefined && String(md.description).trim() !== "") {
    metaParts.push(`<p>${escapeHtml(String(md.description))}</p>`);
  }
  if (md.placeSubLocation !== undefined && String(md.placeSubLocation).trim() !== "") {
    metaParts.push(`<p><strong>Place:</strong> ${escapeHtml(String(md.placeSubLocation))}</p>`);
  }
  if (md.owner !== undefined && String(md.owner).trim() !== "") {
    metaParts.push(`<p><strong>Owner:</strong> ${escapeHtml(String(md.owner))}</p>`);
  }

  const metaSection = metaParts.length
    ? `<section class="photo-meta">${metaParts.join("")}</section>`
    : "";

  const personLinks = photo.people
    .map((person) => {
      const canonicalPersonId = (person.personId ?? "").split("_")[0].trim();
      const page = personPages.find((entry) => entry.personId === canonicalPersonId);
      if (page === undefined) {
        return `<span class="person-unresolved">${escapeHtml(person.personId)}</span>`;
      }

      const meta = resolvePersonMeta(personLookup, page.personId);
      const displayName =
        meta?.calc_display_name?.trim() || meta?.fullName?.trim() || page.personId;

      return `
        <a class="photo-strip-item" href="${escapeAttribute(path.posix.join("..", "people", personPageFileName(page.personId)))}">
          <img src="${escapeAttribute(relativeAssetPath(photoPagePath, photo.imageId, person.thumbFile))}" alt="${escapeAttribute(displayName)} thumbnail" />
          <span>${escapeHtml(displayName)}</span>
        </a>
      `;
    })
    .join("");

  return renderDocument(
    `${photo.imageId} photo`,
    `
      <main>
        <header class="page-header">
          <p class="eyebrow">Photo detail</p>
          <h1>${escapeHtml(photo.collageData.title || photo.imageId)}</h1>
          <p>${escapeHtml(photo.collageData.people.length.toString())} identified person(s)</p>
        </header>

        <section class="photo-frame">
          <figure>
            <img src="${escapeAttribute(imageSource)}" alt="${escapeAttribute(photo.imageId)} full image" title="${escapeAttribute(photo.collageData.title || photo.imageId)}" />
            <figcaption>
              <a href="${escapeAttribute(collageSource)}">Collage image</a>
            </figcaption>
          </figure>
        </section>

        ${metaSection}

        <section>
          <h2>People on this photo</h2>
          <div class="photo-strip">${personLinks}</div>
        </section>
      </main>
    `,
  );
}

function renderPersonPage(
  outputDir: string,
  person: PersonPageRecord,
  lookup: Map<string, PersonLookupEntry>,
): string {
  const personPagePath = path.join(outputDir, "people", personPageFileName(person.personId));
  const meta = resolvePersonMeta(lookup, person.personId);
  const displayName = meta?.calc_display_name?.trim() || meta?.fullName?.trim() || person.personId;
  const wikiTreeLogoSource = relativeAppAssetPath(personPagePath, "wikitree_logo.jpg");
  const mainImageMarkup = meta?.mainImage
    ? `<img src="${escapeAttribute(relativePersonAssetPath(personPagePath, person.personId, meta.mainImage))}" alt="${escapeAttribute(displayName)}" style="height:200px;width:auto;max-width:100%;object-fit:contain;display:block;" />`
    : "";

  const metaParts: string[] = [];
  if (meta?.yearOfBirth !== undefined) {
    metaParts.push(`<p><strong>Born:</strong> ${escapeHtml(String(meta.yearOfBirth))}</p>`);
  }
  if (meta?.placeOfBirth) {
    metaParts.push(`<p><strong>Place of birth:</strong> ${escapeHtml(meta.placeOfBirth)}</p>`);
  }
  if (meta?.wikitreeId) {
    const wtUrl = `https://www.wikitree.com/wiki/${meta.wikitreeId}`;
    metaParts.push(
      `<p><a class="inline-link-with-icon" href="${escapeAttribute(wtUrl)}"><img class="inline-link-icon" src="${escapeAttribute(wikiTreeLogoSource)}" alt="" aria-hidden="true" /><span>Wikitree profile</span></a></p>`,
    );
  }

  const photoCards = person.photos
    .map((photo) => {
      const thumbSource = relativeAssetPath(personPagePath, photo.imageId, photo.photoThumbFile);
      return `
        <a class="photo-strip-item" href="${escapeAttribute(path.posix.join("..", "photos", photo.photoPageFile))}">
          <img src="${escapeAttribute(thumbSource)}" alt="${escapeAttribute(photo.title ?? photo.imageId)} thumbnail" title="${escapeAttribute(photo.title ?? photo.imageId)}" />
        </a>
      `;
    })
    .join("");

  return renderDocument(
    `${displayName} person`,
    `
      <main>
        <section class="person-top">
          <div style="display:flex;gap:18px;align-items:flex-start;flex-wrap:wrap;">
            <div style="flex:0 0 240px;">
              ${mainImageMarkup}
            </div>
            <div style="flex:1 1 320px;min-width:0;">
              <p class="eyebrow">Person detail</p>
              <h1>${escapeHtml(displayName)}</h1>
              <p>${escapeHtml(person.photos.length.toString())} photo(s)</p>
              ${metaParts.length ? `<div style="margin-top:12px">${metaParts.join("")}</div>` : ""}
            </div>
          </div>
        </section>

        <hr class="section-divider" />

        <section>
          <h2>Photos featuring this person</h2>
          <div class="photo-strip">${photoCards}</div>
        </section>
      </main>
    `,
  );
}

function renderDocument(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f4efe7;
        --paper: #fffdf8;
        --ink: #1f1a17;
        --muted: #6c5f56;
        --accent: #7b4f2b;
        --line: #dbcfc4;
      }

      @page {
        size: A4;
        margin: 12mm;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        font-family: Georgia, "Times New Roman", serif;
        color: var(--ink);
        background: linear-gradient(180deg, var(--bg), #fbf7f1 45%, #f7f1e8 100%);
      }

      a {
        color: var(--accent);
        text-decoration: none;
      }

      a:hover {
        text-decoration: underline;
      }

      main {
        width: min(100%, 1100px);
        margin: 0 auto;
        padding: 24px;
      }

      .hero,
      .page-header {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 18px;
        box-shadow: 0 12px 30px rgba(52, 39, 28, 0.08);
      }

      .hero {
        margin: 12vh auto 0;
        max-width: 720px;
        padding: 40px;
        text-align: center;
      }

      .page-header {
        padding: 28px;
        margin-bottom: 24px;
      }

      .eyebrow {
        margin: 0 0 8px;
        text-transform: uppercase;
        letter-spacing: 0.16em;
        font-size: 0.78rem;
        color: var(--muted);
      }

      h1,
      h2,
      p {
        margin-top: 0;
      }

      h1 {
        font-size: clamp(2.4rem, 5vw, 4rem);
        line-height: 1.02;
        margin-bottom: 0.5rem;
      }

      .person-top h1 {
        font-size: clamp(1.8rem, 3.2vw, 2.6rem);
      }

      .lede {
        font-size: 1.1rem;
        color: var(--muted);
        max-width: 58ch;
        margin: 0 auto 1.5rem;
      }

      .primary-nav {
        display: flex;
        justify-content: center;
        gap: 12px;
        flex-wrap: wrap;
      }

      .button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 48px;
        padding: 0 18px;
        border-radius: 999px;
        border: 1px solid var(--accent);
        background: var(--accent);
        color: white;
      }

      .button:hover {
        text-decoration: none;
        filter: brightness(1.04);
      }

      .card-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 18px;
      }

      .card {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 16px;
        overflow: hidden;
      }

      .card.narrow {
        max-width: 320px;
      }

      .card-body {
        padding: 14px 16px 16px;
      }

      .thumb-link {
        display: block;
        aspect-ratio: 4 / 3;
        background: #efe7dd;
        overflow: hidden;
      }

      .thumb-link img,
      .photo-frame img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .thumb-link.adaptive {
        aspect-ratio: unset;
        height: 180px;
      }

      .thumb-link.adaptive img {
        object-fit: contain;
        background: #efe7dd;
      }

      .photo-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }

      .photo-strip-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        flex: 0 0 auto;
        color: var(--ink);
        font-size: 0.8rem;
        text-align: center;
        max-width: 160px;
      }

      .photo-strip-item img {
        display: block;
        height: 180px;
        width: auto;
        max-width: 100%;
        object-fit: contain;
      }



      .photo-frame {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 16px;
        padding: 18px;
        margin-bottom: 24px;
      }

      .photo-frame figure {
        margin: 0;
      }

      .photo-frame img {
        max-height: 74vh;
        object-fit: contain;
        background: #f4efe7;
      }

      .photo-frame figcaption {
        margin-top: 10px;
        color: var(--muted);
      }

      .photo-meta {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 16px;
        padding: 18px;
        margin-bottom: 24px;
      }

      .section-divider {
        border: 0;
        border-top: 1px solid var(--line);
        margin: 16px 0 20px;
      }

      .inline-link-with-icon {
        display: inline-flex;
        align-items: center;
        gap: 0.45em;
      }

      .inline-link-icon {
        height: 1em;
        width: auto;
        display: block;
      }

      .person-unresolved {
        display: inline-flex;
        align-items: center;
        color: var(--muted);
        font-size: 0.85rem;
      }

      .empty-thumb {
        display: grid;
        place-items: center;
        width: 100%;
        height: 100%;
        color: var(--muted);
      }

      @media print {
        body {
          background: white;
        }

        .hero,
        .page-header,
        .card,
        .photo-frame {
          box-shadow: none;
        }

        .button {
          background: white;
          color: var(--ink);
        }
      }
    </style>
  </head>
  <body>
    ${body}
  </body>
</html>`;
}

function photoPageFileName(imageId: string): string {
  return `${imageId}.html`;
}

function personPageFileName(personId: string): string {
  return `${personId}.html`;
}

function findBaseImageFile(fileNames: string[], imageId: string): string {
  const preferredExtensions = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"];

  for (const extension of preferredExtensions) {
    const candidate = `${imageId}${extension}`;
    const match = fileNames.find(
      (fileName) => fileName === candidate || fileName.endsWith(`/${candidate}`),
    );
    if (match) return match;
  }

  const fallback = fileNames.find((fileName) => {
    const baseName = path.posix.basename(fileName);
    return (
      baseName.startsWith(`${imageId}.`) &&
      !baseName.includes("_collage") &&
      !baseName.endsWith(".xmp")
    );
  });

  if (fallback === undefined) {
    throw new Error(`Missing base image file for ${imageId}`);
  }

  return fallback;
}

function findPhotoThumbnailFile(fileNames: string[], imageId: string): string {
  const preferredExtensions = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"];

  for (const extension of preferredExtensions) {
    const candidate = `${imageId}_tn${extension}`;
    const match = fileNames.find(
      (fileName) => fileName === candidate || fileName.endsWith(`/${candidate}`),
    );
    if (match) return match;
  }

  const fallback = fileNames.find((fileName) => {
    const baseName = path.posix.basename(fileName);
    return baseName.startsWith(`${imageId}_tn.`) && !baseName.includes("_collage");
  });

  if (fallback === undefined) {
    throw new Error(`Missing photo thumbnail file for ${imageId}`);
  }

  return fallback;
}

async function findCollageDataPath(
  sourceDir: string,
  directoryName: string,
): Promise<string | null> {
  const direct = path.join(sourceDir, `${directoryName}_collage_data.json`);
  try {
    await stat(direct);
    return direct;
  } catch {
    // Continue searching child folders.
  }

  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const child = path.join(sourceDir, entry.name);
    const nestedEntries = await readdir(child, { withFileTypes: true });
    const match = nestedEntries.find(
      (nestedEntry) =>
        nestedEntry.isFile() && nestedEntry.name === `${directoryName}_collage_data.json`,
    );
    if (match) return path.join(child, match.name);
  }

  return null;
}

async function listSourceFileNames(sourceDir: string): Promise<string[]> {
  const fileNames: string[] = [];

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) {
        fileNames.push(
          path.relative(sourceDir, path.join(directory, entry.name)).split(path.sep).join("/"),
        );
      }
      if (entry.isDirectory()) await visit(path.join(directory, entry.name));
    }
  }

  await visit(sourceDir);
  return fileNames;
}

function relativeAssetPath(pagePath: string, imageId: string, fileName: string): string {
  const normalizedFileName = fileName
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
  const imagePrefix = `${imageId}/`;

  let assetRelativeParts: string[];
  const collageAssetsMarker = "/collage_assets/";
  const collageAssetsIndex = normalizedFileName.indexOf(collageAssetsMarker);

  if (normalizedFileName.startsWith(imagePrefix)) {
    assetRelativeParts = [imageId, normalizedFileName.slice(imagePrefix.length)];
  } else if (normalizedFileName.startsWith("collage_assets/")) {
    assetRelativeParts = [imageId, normalizedFileName];
  } else if (collageAssetsIndex >= 0) {
    assetRelativeParts = [
      imageId,
      `collage_assets/${normalizedFileName.slice(collageAssetsIndex + collageAssetsMarker.length)}`,
    ];
  } else if (normalizedFileName.includes(`/${imageId}/`)) {
    assetRelativeParts = [imageId, normalizedFileName.split(`/${imageId}/`)[1]];
  } else {
    assetRelativeParts = [imageId, normalizedFileName];
  }

  const assetPath = path.join(
    path.dirname(pagePath),
    "..",
    "assets",
    "photos",
    ...assetRelativeParts,
  );
  return path.relative(path.dirname(pagePath), assetPath).split(path.sep).join("/");
}

function relativePersonAssetPath(pagePath: string, personId: string, fileName: string): string {
  const normalizedFileName = fileName
    .replaceAll("\\", "/")
    .replace(/^[./]+/, "")
    .replace(/^\/+/, "");
  const assetPath = path.join(
    path.dirname(pagePath),
    "..",
    "assets",
    "persons",
    personId,
    normalizedFileName,
  );
  return path.relative(path.dirname(pagePath), assetPath).split(path.sep).join("/");
}

function relativeAppAssetPath(pagePath: string, fileName: string): string {
  const normalizedFileName = fileName
    .replaceAll("\\", "/")
    .replace(/^[./]+/, "")
    .replace(/^\/+/, "");
  const assetPath = path.join(path.dirname(pagePath), "..", "assets", "app", normalizedFileName);
  return path.relative(path.dirname(pagePath), assetPath).split(path.sep).join("/");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}

function resolvePersonMeta(
  lookup: Map<string, PersonLookupEntry>,
  personId: string,
): PersonLookupEntry | undefined {
  const canonicalId = personId.split("_")[0].trim();
  return lookup.get(personId) ?? lookup.get(canonicalId);
}

main();
