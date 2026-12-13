import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { ArchiveConfig } from "../config";
import type { CollageDataFile, IssueCollector, PhotoRecord, ResolvedPersonLink } from "./types";
import { photoPageFileName } from "./names";

export function createPhotoScanner(config: ArchiveConfig) {
  const { paths, layout } = config;
  async function findPhotoDirectories(root: string): Promise<string[]> {
    const directories: string[] = [];

    async function visit(directory: string): Promise<void> {
      const entries = await readdir(directory, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name === path.basename(paths.persons) || entry.name === layout.collageAssets)
          continue;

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

    const seen = new Map<string, string>();
    for (const photo of photos) {
      const previous = seen.get(photo.imageId);
      if (previous) {
        throw new Error(
          `Duplicate photo ID ${photo.imageId} in ${previous} and ${photo.sourceDir}`,
        );
      }
      seen.set(photo.imageId, photo.sourceDir);
    }
    return photos;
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
    const configured = path.join(
      sourceDir,
      layout.collageAssets,
      `${directoryName}_collage_data.json`,
    );
    try {
      if (!(await stat(configured)).isFile()) {
        throw new Error(`Not a file: ${configured}`);
      }
      return configured;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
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
  return { scanPhotos };
}
