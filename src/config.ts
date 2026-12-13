import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export interface ArchivePaths {
  archiveRoot: string;
  photos: string;
  exportData: string;
  persons: string;
  site: string;
  appAssets: string;
}

export interface ArchiveLayout {
  collageAssets: string;
  siteAssets: string;
  sitePhotos: string;
  sitePeople: string;
  sitePhotoAssets: string;
  sitePersonAssets: string;
  siteAppAssets: string;
  personMainImagesSuffix: string;
  wikiTreeLogo: string;
}

export interface ArchiveConfig {
  paths: ArchivePaths;
  layout: ArchiveLayout;
}

function defaultConfigPath(): string {
  const entry = process.argv[1];
  if (entry) {
    let entryDir = path.dirname(realpathSync(entry));
    while (entryDir !== path.dirname(entryDir)) {
      if (["src", "dist"].includes(path.basename(entryDir))) {
        return path.resolve(entryDir, "../config.json");
      }
      entryDir = path.dirname(entryDir);
    }
  }
  return path.resolve("config.json");
}

export function loadConfig(): ArchiveConfig {
  const configPath = path.resolve(process.env.ANCESTOR_ARCHIVE_CONFIG ?? defaultConfigPath());
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read config ${configPath}: ${message}`);
  }
  if (!parsed || typeof parsed !== "object" || !("paths" in parsed)) {
    throw new Error(`Invalid config ${configPath}: expected a paths object`);
  }
  const rawPaths = parsed.paths;
  if (!rawPaths || typeof rawPaths !== "object" || Array.isArray(rawPaths)) {
    throw new Error(`Invalid config ${configPath}: expected a paths object`);
  }
  const paths = rawPaths as Record<string, unknown>;
  if (
    !("layout" in parsed) ||
    !parsed.layout ||
    typeof parsed.layout !== "object" ||
    Array.isArray(parsed.layout)
  ) {
    throw new Error(`Invalid config ${configPath}: expected a layout object`);
  }
  const rawLayout = parsed.layout as Record<string, unknown>;
  function value(key: keyof ArchivePaths): string {
    const entry = paths[key];
    if (typeof entry !== "string" || !entry.trim()) {
      throw new Error(`Invalid config ${configPath}: paths.${key} must be a non-empty string`);
    }
    return entry;
  }
  function layoutValue(key: keyof ArchiveLayout): string {
    const entry = rawLayout[key];
    if (
      typeof entry !== "string" ||
      !entry.trim() ||
      entry === "." ||
      entry === ".." ||
      /[/\\]/.test(entry)
    ) {
      throw new Error(
        `Invalid config ${configPath}: layout.${key} must be a single non-empty name`,
      );
    }
    return entry;
  }
  const configDir = path.dirname(configPath);
  const archiveRootValue = value("archiveRoot");
  const photosValue = value("photos");
  const exportValue = value("exportData");
  const personsValue = value("persons");
  const siteValue = value("site");
  const appAssetsValue = value("appAssets");
  const archiveRoot = process.env.ANCESTOR_ARCHIVE_ROOT
    ? path.resolve(process.env.ANCESTOR_ARCHIVE_ROOT)
    : path.resolve(configDir, archiveRootValue);
  const resolvedPaths = {
    archiveRoot,
    photos: path.resolve(archiveRoot, photosValue),
    exportData: process.env.ANCESTOR_ARCHIVE_EXPORT_DIR
      ? path.resolve(process.env.ANCESTOR_ARCHIVE_EXPORT_DIR)
      : path.resolve(archiveRoot, exportValue),
    persons: process.env.ANCESTOR_ARCHIVE_PERSONS_DIR
      ? path.resolve(process.env.ANCESTOR_ARCHIVE_PERSONS_DIR)
      : path.resolve(archiveRoot, personsValue),
    site: process.env.ANCESTOR_ARCHIVE_OUTPUT_DIR
      ? path.resolve(process.env.ANCESTOR_ARCHIVE_OUTPUT_DIR)
      : path.resolve(configDir, siteValue),
    appAssets: path.resolve(configDir, appAssetsValue),
  };
  const layout: ArchiveLayout = {
    collageAssets: layoutValue("collageAssets"),
    siteAssets: layoutValue("siteAssets"),
    sitePhotos: layoutValue("sitePhotos"),
    sitePeople: layoutValue("sitePeople"),
    sitePhotoAssets: layoutValue("sitePhotoAssets"),
    sitePersonAssets: layoutValue("sitePersonAssets"),
    siteAppAssets: layoutValue("siteAppAssets"),
    personMainImagesSuffix: layoutValue("personMainImagesSuffix"),
    wikiTreeLogo: layoutValue("wikiTreeLogo"),
  };
  if (
    new Set([layout.siteAssets, layout.sitePhotos, layout.sitePeople]).size !== 3 ||
    new Set([layout.sitePhotoAssets, layout.sitePersonAssets, layout.siteAppAssets]).size !== 3
  ) {
    throw new Error(`Invalid config ${configPath}: site directory names must be distinct`);
  }
  return { paths: resolvedPaths, layout };
}
