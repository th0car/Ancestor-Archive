import { loadConfig } from "../config";
import { resolvePhotoPath } from "../photo-path";
import { createCollage } from "./create-collage";
import type { CoordinateSystem } from "./types";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let inputPath: string | undefined;
  let photoId: string | undefined;
  let extension: string | undefined;
  let coordinateSystem: CoordinateSystem = "standard";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg.toLowerCase()) {
      case "--photo":
        if (!args[i + 1] || photoId) throw new Error("--photo requires one photo ID");
        photoId = args[++i];
        break;
      case "--extension":
        if (!args[i + 1] || extension) throw new Error("--extension requires one extension");
        extension = args[++i];
        break;
      case "--digikam":
        coordinateSystem = "digikam";
        break;
      case "--xnview":
        coordinateSystem = "xnview";
        break;
      case "--standard":
        coordinateSystem = "standard";
        break;
      default:
        if (arg.startsWith("-") || inputPath) throw new Error(`Unknown option: ${arg}`);
        inputPath = arg;
    }
  }
  if ((!photoId && !inputPath) || (photoId && inputPath) || (extension && !photoId)) {
    throw new Error(
      "Usage: npm run collage -- (--photo <id> [--extension <ext>] | <image-path>) [--digikam|--xnview|--standard]",
    );
  }
  const { paths, layout } = loadConfig();
  const image = photoId
    ? await resolvePhotoPath(paths.photos, photoId, "collage", extension)
    : inputPath;
  if (!image) throw new Error("An image path is required.");
  console.log(`Using ${coordinateSystem} coordinate system`);
  const outputPath = await createCollage(
    image,
    paths.exportData,
    layout.collageAssets,
    coordinateSystem,
  );
  console.log(`Collage created successfully: ${outputPath}`);
}

void main().catch((error: unknown) => {
  console.error("Error creating collage:", error);
  process.exitCode = 1;
});
