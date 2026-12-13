import { loadConfig } from "./config";
import { resolvePhotoPath } from "./photo-path";

async function main(): Promise<void> {
  const [operation, photoId, extension, ...extra] = process.argv.slice(2);
  if (
    (operation !== "directory" && operation !== "delete" && operation !== "psd") ||
    !photoId ||
    extra.length
  ) {
    throw new Error("Usage: photo-path-cli <directory|delete|psd> <photo-id> [extension]");
  }
  const { paths } = loadConfig();
  console.log(await resolvePhotoPath(paths.photos, photoId, operation, extension));
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
