import { readdir, stat } from "node:fs/promises";
import path from "node:path";

export type PhotoOperation = "collage" | "delete" | "psd" | "directory";

const extensions: Record<Exclude<PhotoOperation, "directory">, string[]> = {
  collage: [".jpg", ".jpeg", ".tif", ".tiff", ".png", ".webp", ".gif", ".avif"],
  delete: [".jpg", ".jpeg", ".tif", ".tiff"],
  psd: [".psd"],
};

export async function resolvePhotoPath(
  photosRoot: string,
  photoId: string,
  operation: PhotoOperation,
  extension?: string,
): Promise<string> {
  if (!/^\d+$/.test(photoId)) throw new Error(`Invalid photo ID: ${photoId}`);
  const directory = path.join(photosRoot, photoId);
  if (operation === "directory") {
    if (extension) throw new Error("--extension is not supported for this operation");
    if (!(await stat(directory)).isDirectory()) throw new Error(`Not a directory: ${directory}`);
    return directory;
  }
  const requested = extension ? `.${extension.replace(/^\./, "").toLowerCase()}` : undefined;
  if (requested && !extensions[operation].includes(requested)) {
    throw new Error(`Unsupported extension for ${operation}: ${extension}`);
  }
  const entries = await readdir(directory, { withFileTypes: true });
  const matches = entries
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .filter((entry) => {
      const ext = path.extname(entry.name).toLowerCase();
      return (
        path.basename(entry.name, path.extname(entry.name)) === photoId &&
        extensions[operation].includes(ext) &&
        (!requested || requested === ext)
      );
    })
    .map((entry) => entry.name)
    .sort();
  if (matches.length === 0)
    throw new Error(`No matching ${operation} image for ${photoId} in ${directory}`);
  if (matches.length > 1) {
    if (requested) {
      throw new Error(
        `Multiple files match ${photoId} and ${requested}: ${matches.join(", ")}. Rename a file or supply an explicit path.`,
      );
    }
    throw new Error(
      `Multiple matching images for ${photoId}: ${matches.join(", ")}. Specify --extension.`,
    );
  }
  return path.join(directory, matches[0]);
}
