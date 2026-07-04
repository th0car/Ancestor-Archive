import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

interface CliOptions {
  photosRoot: string;
  outputDir: string;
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
  title?: string;
}

interface IssueCollector {
  warnings: string[];
}

const DEFAULT_PHOTOS_ROOT = path.resolve(process.cwd(), "photos");
const DEFAULT_OUTPUT_DIR = path.resolve(process.cwd(), "site");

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

  const personPages = buildPersonPages(photos);
  await writeSite(options.outputDir, photos, personPages);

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
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--photos" && index + 1 < argv.length) {
      options.photosRoot = path.resolve(argv[index + 1]);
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
      "  node dist/index.js [--photos <dir>] [--out <dir>]",
      "",
      "Defaults:",
      `  --photos ${DEFAULT_PHOTOS_ROOT}`,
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

async function scanPhotos(photosRoot: string, issues: IssueCollector): Promise<PhotoRecord[]> {
  const entries = await readdir(photosRoot, { withFileTypes: true });
  const photoDirectories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));

  const photos: PhotoRecord[] = [];

  for (const directoryName of photoDirectories) {
    const sourceDir = path.join(photosRoot, directoryName);
    const collageDataPath = path.join(sourceDir, `${directoryName}_collage_data.json`);

    try {
      const directoryEntries = await readdir(sourceDir, { withFileTypes: true });
      const sourceFileNames = directoryEntries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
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
      const existingPage = pagesById.get(person.personId);
      const page = existingPage ?? {
        personId: person.personId,
        photos: [],
      };

      if (existingPage === undefined) {
        pagesById.set(person.personId, page);
      }

      page.photos.push({
        imageId: photo.imageId,
        photoPageFile: photoPageFileName(photo.imageId),
        thumbFile: person.thumbFile,
        title: photo.collageData.title ?? photo.imageId,
      });
    }
  }

  return [...pagesById.values()]
    .sort((left, right) => left.personId.localeCompare(right.personId))
    .map((page) => ({
      ...page,
      photos: page.photos, // preserve insertion order (first-seen)
    }));
}

async function copyPhotoAssets(photos: PhotoRecord[], outputAssetsRoot: string): Promise<void> {
  for (const photo of photos) {
    const destination = path.join(outputAssetsRoot, photo.imageId);
    await cp(photo.sourceDir, destination, { recursive: true });
  }
}

async function writeSite(
  outputDir: string,
  photos: PhotoRecord[],
  personPages: PersonPageRecord[],
): Promise<void> {
  await writeFile(path.join(outputDir, "index.html"), renderRootPage(photos, personPages), "utf8");

  const photosListDir = path.join(outputDir, "photos");
  const peopleListDir = path.join(outputDir, "people");

  await mkdir(photosListDir, { recursive: true });
  await mkdir(peopleListDir, { recursive: true });

  await writeFile(path.join(photosListDir, "index.html"), renderPhotoListPage(photos), "utf8");
  await writeFile(
    path.join(peopleListDir, "index.html"),
    renderPersonListPage(personPages),
    "utf8",
  );

  for (const photo of photos) {
    const photoPagePath = path.join(photosListDir, photoPageFileName(photo.imageId));
    await writeFile(photoPagePath, renderPhotoPage(outputDir, photo, personPages), "utf8");
  }

  for (const person of personPages) {
    const personPagePath = path.join(peopleListDir, personPageFileName(person.personId));
    await writeFile(personPagePath, renderPersonPage(outputDir, person), "utf8");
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
            <p>${escapeHtml(photo.collageData.people.length.toString())} identified person(s)</p>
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

function renderPersonListPage(personPages: PersonPageRecord[]): string {
  const cards = personPages
    .map((person) => {
      const representativeThumb = person.photos[0]?.thumbFile;
      const imageMarkup =
        representativeThumb === undefined
          ? `<div class="empty-thumb">No photo</div>`
          : `<img src="${escapeAttribute(relativeAssetPath("people/index.html", person.photos[0].imageId, representativeThumb))}" alt="${escapeAttribute(person.personId)} thumbnail" title="${escapeAttribute(person.personId)}" />`;

      return `
        <article class="card">
          <a class="thumb-link" href="${escapeAttribute(personPageFileName(person.personId))}">
            ${imageMarkup}
          </a>
          <div class="card-body">
            <h2><a href="${escapeAttribute(personPageFileName(person.personId))}">${escapeHtml(person.personId)}</a></h2>
            <p>${escapeHtml(person.photos.length.toString())} photo(s)</p>
          </div>
        </article>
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
        <section class="card-grid">${cards}</section>
      </main>
    `,
  );
}

function renderPhotoPage(
  outputDir: string,
  photo: PhotoRecord,
  personPages: PersonPageRecord[],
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
      const page = personPages.find((entry) => entry.personId === person.personId);
      if (page === undefined) {
        return `
          <li class="person-chip unresolved">
            <span>${escapeHtml(person.personId)}</span>
          </li>
        `;
      }

      return `
        <li class="person-chip">
          <a href="${escapeAttribute(path.posix.join("..", "people", personPageFileName(page.personId)))}">
            <img src="${escapeAttribute(relativeAssetPath(photoPagePath, photo.imageId, person.thumbFile))}" alt="${escapeAttribute(page.personId)} thumbnail" title="${escapeAttribute(page.personId)}" />
            <span>${escapeHtml(page.personId)}</span>
          </a>
        </li>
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
          <ul class="person-grid">${personLinks}</ul>
        </section>
      </main>
    `,
  );
}

function renderPersonPage(outputDir: string, person: PersonPageRecord): string {
  const personPagePath = path.join(outputDir, "people", personPageFileName(person.personId));
  const photoCards = person.photos
    .map((photo) => {
      const thumbSource = relativeAssetPath(personPagePath, photo.imageId, photo.thumbFile);
      return `
        <article class="card narrow">
          <a class="thumb-link" href="${escapeAttribute(path.posix.join("..", "photos", photo.photoPageFile))}">
              <img src="${escapeAttribute(thumbSource)}" alt="${escapeAttribute(photo.title ?? photo.imageId)} thumbnail" title="${escapeAttribute(photo.title ?? photo.imageId)}" />
          </a>
          <div class="card-body">
            <h2><a href="${escapeAttribute(path.posix.join("..", "photos", photo.photoPageFile))}">${escapeHtml(photo.title ?? photo.imageId)}</a></h2>
          </div>
        </article>
      `;
    })
    .join("");

  return renderDocument(
    `${person.personId} person`,
    `
      <main>
        <header class="page-header">
          <p class="eyebrow">Person detail</p>
          <h1>${escapeHtml(person.personId)}</h1>
          <p>${escapeHtml(person.photos.length.toString())} photo(s)</p>
        </header>

        <section>
          <h2>Photos featuring this person</h2>
          <div class="card-grid">${photoCards}</div>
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

      .person-grid {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
        gap: 12px;
      }

      .person-chip {
        margin: 0;
      }

      .person-chip a,
      .person-chip span {
        display: grid;
        gap: 8px;
        padding: 10px;
        border: 1px solid var(--line);
        border-radius: 14px;
        background: var(--paper);
      }

      .person-chip img {
        width: 100%;
        aspect-ratio: 1 / 1;
        object-fit: cover;
        border-radius: 10px;
      }

      .person-chip.unresolved span {
        min-height: 100%;
        align-content: center;
        color: var(--muted);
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
    if (fileNames.includes(candidate)) {
      return candidate;
    }
  }

  const fallback = fileNames.find(
    (fileName) =>
      fileName.startsWith(`${imageId}.`) &&
      !fileName.includes("_collage") &&
      !fileName.endsWith(".xmp"),
  );

  if (fallback === undefined) {
    throw new Error(`Missing base image file for ${imageId}`);
  }

  return fallback;
}

function findPhotoThumbnailFile(fileNames: string[], imageId: string): string {
  const preferredExtensions = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"];

  for (const extension of preferredExtensions) {
    const candidate = `${imageId}_tn${extension}`;
    if (fileNames.includes(candidate)) {
      return candidate;
    }
  }

  const fallback = fileNames.find(
    (fileName) => fileName.startsWith(`${imageId}_tn.`) && !fileName.includes("_collage"),
  );

  if (fallback === undefined) {
    throw new Error(`Missing photo thumbnail file for ${imageId}`);
  }

  return fallback;
}

function relativeAssetPath(pagePath: string, imageId: string, fileName: string): string {
  const normalizedFileName = fileName
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
  const imagePrefix = `${imageId}/`;
  const imageRelativeFileName = normalizedFileName.startsWith(imagePrefix)
    ? normalizedFileName.slice(imagePrefix.length)
    : normalizedFileName;
  const assetPath = path.join(
    path.dirname(pagePath),
    "..",
    "assets",
    "photos",
    imageId,
    imageRelativeFileName,
  );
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

main();
