import { realpath } from "node:fs/promises";
import path from "node:path";
import { exportCollage } from "./export";
import { readImageMetadata } from "./metadata";
import { renderCollage } from "./render";
import type { CoordinateSystem } from "./types";

export async function createCollage(
  inputPath: string,
  exportDataRoot: string,
  collageAssets: string,
  coordinateSystem: CoordinateSystem = "standard",
): Promise<string> {
  const imageDir = path.dirname(inputPath);
  const imageId = path.basename(inputPath, path.extname(inputPath));
  const exportDir = path.join(exportDataRoot, path.basename(imageDir));
  let existingExportDir: string | undefined;
  try {
    existingExportDir = await realpath(exportDir);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  if (existingExportDir && existingExportDir === (await realpath(imageDir))) {
    throw new Error(`Export directory ${exportDir} is the source image directory.`);
  }
  const outputPath = path.join(exportDir, collageAssets, `${imageId}_collage.png`);
  console.log("Extracting face tags from image...");
  const { imageMeta, faceRegions, skipPeople } = await readImageMetadata(inputPath);
  if (faceRegions.length > 0) {
    console.log(
      `Found ${faceRegions.length} face tags:`,
      faceRegions
        .map(
          (region) => `${region.Name} (${region.Area.x.toFixed(3)}, ${region.Area.y.toFixed(3)})`,
        )
        .join(", "),
    );
  }
  const { buffer, faceLayoutItems } = await renderCollage(
    inputPath,
    faceRegions,
    imageMeta,
    coordinateSystem,
  );
  await exportCollage(
    inputPath,
    outputPath,
    exportDir,
    buffer,
    faceLayoutItems,
    imageMeta,
    skipPeople,
  );
  return outputPath;
}
