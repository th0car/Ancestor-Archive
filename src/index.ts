import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "./config";
import { createAssetCopier } from "./site-generator/assets";
import { buildPersonPages, loadPersonLookup } from "./site-generator/people";
import { createPhotoScanner } from "./site-generator/scan";
import { ensureDirectoryExists, ensureSafeOutput, resolvedPath } from "./site-generator/safety";
import { createSiteWriter } from "./site-generator/write";
import type { CliOptions, IssueCollector } from "./site-generator/types";

function main(): void {
  void run().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[Ancestor-Archive] ${message}`);
    process.exitCode = 1;
  });
}

async function run(): Promise<void> {
  const config = loadConfig();
  const { paths, layout } = config;
  const defaults: CliOptions = {
    photosRoot: path.resolve(process.env.ANCESTOR_ARCHIVE_PHOTOS_ROOT ?? paths.exportData),
    personsDir: paths.persons,
    outputDir: paths.site,
  };
  const options = parseArgs(process.argv.slice(2), defaults);
  const { scanPhotos } = createPhotoScanner(config);
  const { copyPhotoAssets, copyAppAssets, copyPersonAssets } = createAssetCopier(config);
  const { writeSite } = createSiteWriter(layout);
  const issues: IssueCollector = { warnings: [] };

  await ensureDirectoryExists(options.photosRoot, "photos archive root");
  await ensureDirectoryExists(paths.appAssets, "application assets");
  const personsDir = path.resolve(options.personsDir ?? paths.persons);
  await ensureSafeOutput(options.outputDir, [
    options.photosRoot,
    personsDir,
    paths.photos,
    paths.exportData,
    paths.persons,
    paths.appAssets,
  ]);

  const photos = await scanPhotos(options.photosRoot, issues);
  const personLookup = await loadPersonLookup(personsDir);
  const personPages = buildPersonPages(photos);
  const resolvedPersonsDir = await resolvedPath(personsDir);
  const relative = path.relative(process.cwd(), resolvedPersonsDir);
  const isInsideRepo =
    relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  if (isInsideRepo) {
    console.warn(
      `[Ancestor-Archive] Warning: personsDir ${resolvedPersonsDir} resolves inside the repository. ` +
        "Using an external SOURCE folder is recommended for immutable data.",
    );
  }

  await rm(options.outputDir, { force: true, recursive: true });
  await mkdir(options.outputDir, { recursive: true });

  const outputAssetsRoot = path.join(options.outputDir, layout.siteAssets, layout.sitePhotoAssets);
  await mkdir(outputAssetsRoot, { recursive: true });
  await copyPhotoAssets(photos, outputAssetsRoot);
  await copyAppAssets(options.outputDir);

  await copyPersonAssets(
    personsDir,
    options.outputDir,
    personLookup,
    issues,
    options.copyConcurrency ?? 8,
  );

  await writeSite(options.outputDir, photos, personPages, personLookup);

  for (const warning of issues.warnings) {
    console.warn(`[Ancestor-Archive] ${warning}`);
  }

  console.log(
    `[Ancestor-Archive] Generated ${photos.length} photo page(s) and ${personPages.length} person page(s) in ${options.outputDir}`,
  );
}

function parseArgs(argv: string[], defaults: CliOptions): CliOptions {
  const options: CliOptions = { ...defaults };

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
      if (!Number.isSafeInteger(v) || v < 1) {
        throw new Error("--concurrency must be a positive integer");
      }
      options.copyConcurrency = v;
      index += 1;
      continue;
    }

    if (argument === "--out" && index + 1 < argv.length) {
      options.outputDir = path.resolve(argv[index + 1]);
      index += 1;
      continue;
    }

    if (argument === "--help" || argument === "-h") {
      printHelp(defaults);
      process.exit(0);
    }

    throw new Error(`Unknown argument: ${argument}`);
  }

  return options;
}

function printHelp(defaults: CliOptions): void {
  console.log(
    [
      "Ancestor-Archive static site generator",
      "",
      "Usage:",
      "  node dist/index.js [--photos <dir>] [--out <dir>] [--personsDir <dir>] [--concurrency <n>]",
      "",
      "Defaults:",
      `  --photos ${defaults.photosRoot}`,
      `  --personsDir ${defaults.personsDir}`,
      `  --out ${defaults.outputDir}`,
    ].join("\n"),
  );
}

main();
