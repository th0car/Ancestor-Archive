import { createHash } from "node:crypto";
import { lstat, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { reviewFaceTags } from "./face-tags";

const imageExtensions = new Set([
  ".jpg",
  ".jpeg",
  ".tif",
  ".tiff",
  ".png",
  ".webp",
  ".gif",
  ".avif",
  ".psd",
  ".psb",
  ".bmp",
  ".heic",
  ".heif",
  ".jxl",
  ".jp2",
  ".dng",
  ".cr2",
  ".cr3",
  ".nef",
  ".arw",
  ".orf",
  ".rw2",
]);

export async function listPhotos(root: string): Promise<string[]> {
  const photos: string[] = [];
  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (
        (entry.isFile() || entry.isSymbolicLink()) &&
        imageExtensions.has(path.extname(entry.name).toLowerCase())
      ) {
        photos.push(path.relative(root, file));
      }
    }
  }
  await visit(root);
  return photos.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export async function photoPath(root: string, relative: unknown): Promise<string> {
  if (
    typeof relative !== "string" ||
    !relative ||
    path.isAbsolute(relative) ||
    relative.split(/[\\/]/u).some((part) => part === ".." || part === "." || !part) ||
    !imageExtensions.has(path.extname(relative).toLowerCase())
  ) {
    throw new Error("Invalid photo path");
  }
  const resolvedRoot = await realpath(root);
  const candidate = path.join(resolvedRoot, relative);
  const resolved = await realpath(candidate);
  const within = path.relative(resolvedRoot, resolved);
  if (!within || within === ".." || within.startsWith(`..${path.sep}`) || path.isAbsolute(within)) {
    throw new Error("Photo is outside the configured photo directory");
  }
  return candidate;
}

export async function checkPhotoDestination(root: string, file: string): Promise<void> {
  try {
    await lstat(file);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  await photoPath(root, path.relative(await realpath(root), file));
}

export async function readPhotoMetadata(file: string): Promise<unknown> {
  const tool = new ExifTool();
  try {
    const metadata = await tool.readRaw(file, { readArgs: ["-G1:4", "-a", "-struct"] });
    const groupedError = "ExifTool:Error" in metadata ? metadata["ExifTool:Error"] : undefined;
    const errors = [
      ...(metadata.errors ?? []),
      ...(typeof groupedError === "string" ? [groupedError] : []),
    ];
    if (errors.length) throw new Error(`Could not read image metadata: ${errors.join("; ")}`);
    const mimeType = "File:MIMEType" in metadata ? metadata["File:MIMEType"] : undefined;
    if (
      typeof mimeType === "string" &&
      !mimeType.startsWith("image/") &&
      mimeType !== "application/vnd.adobe.photoshop"
    ) {
      throw new Error(`Not an image: ${mimeType}`);
    }
    return metadata;
  } finally {
    await tool.end();
  }
}

export async function reviewPhotoFaceTags(
  file: string,
): Promise<ReturnType<typeof reviewFaceTags>> {
  async function fileRevision(): Promise<string> {
    const info = await stat(file, { bigint: true });
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
  }
  const before = await fileRevision();
  const review = reviewFaceTags(await readPhotoMetadata(file));
  const after = await fileRevision();
  if (before !== after) throw new Error("Image changed while reading face metadata. Try again.");
  return {
    groups: review.groups,
    warnings: review.warnings,
    revision: createHash("sha256").update(`${after}:${review.revision}`).digest("hex"),
  };
}

export async function previewPhoto(file: string): Promise<Buffer> {
  return sharp(file, { page: 0 })
    .rotate()
    .resize(1400, 1000, { fit: "inside", withoutEnlargement: true })
    .jpeg()
    .toBuffer();
}
