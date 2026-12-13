import { cp, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { ArchiveConfig } from "../config";
import { resolveMainImageSource } from "../person-main-image";
import type { IssueCollector, PersonLookupEntry, PhotoRecord } from "./types";

export function createAssetCopier(config: ArchiveConfig) {
  const { paths, layout } = config;
  async function copyPhotoAssets(photos: PhotoRecord[], outputAssetsRoot: string): Promise<void> {
    for (const photo of photos) {
      const destination = path.join(outputAssetsRoot, ...photo.sourceRelativeDir.split("/"));
      await cp(photo.sourceDir, destination, { recursive: true });
    }
  }

  async function copyAppAssets(outputDir: string): Promise<void> {
    const sourceDir = paths.appAssets;
    const destinationDir = path.join(outputDir, layout.siteAssets, layout.siteAppAssets);
    await mkdir(destinationDir, { recursive: true });
    const entries = await readdir(sourceDir, { withFileTypes: true });
    for (const entry of entries) {
      const sourcePath = path.join(sourceDir, entry.name);
      const destinationPath = path.join(destinationDir, entry.name);
      await cp(sourcePath, destinationPath, { recursive: true, force: true });
    }
  }

  async function copyPersonAssets(
    personsDir: string,
    outputDir: string,
    lookup: Map<string, PersonLookupEntry>,
    issues: IssueCollector,
    concurrency = 8,
  ): Promise<void> {
    const destRoot = path.join(outputDir, layout.siteAssets, layout.sitePersonAssets);
    await mkdir(destRoot, { recursive: true });

    const tasks: Array<() => Promise<void>> = [];
    for (const [personId, entry] of lookup.entries()) {
      if (!entry.mainImage) continue;

      const resolvedSource = await resolveMainImageSource(
        personsDir,
        personId,
        entry.mainImage,
        layout.personMainImagesSuffix,
      );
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
  return { copyPhotoAssets, copyAppAssets, copyPersonAssets };
}
