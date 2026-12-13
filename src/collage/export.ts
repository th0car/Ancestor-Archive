import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import type { CollageData, CollageDataPerson, FaceLayoutItem, ImageMetadata } from "./types";

const execFileAsync = promisify(execFile);

export async function exportCollage(
  inputPath: string,
  outputPath: string,
  exportRootDir: string,
  buffer: Buffer,
  faceLayoutItems: FaceLayoutItem[],
  imageMeta: ImageMetadata,
  skipPeople: boolean,
): Promise<void> {
  const imageId = path.basename(inputPath, path.extname(inputPath));
  const outputDir = path.dirname(outputPath);
  await mkdir(outputDir, { recursive: true });
  await writeFile(outputPath, buffer);

  const collageThumbnail = path.join(outputDir, `${imageId}_collage_tn.jpg`);
  await sharp(buffer)
    .resize({ height: 200 })
    .jpeg({ quality: 88, chromaSubsampling: "4:4:4" })
    .toFile(collageThumbnail);
  console.log(`Created collage thumbnail: ${collageThumbnail}`);
  const photoThumbnail = path.join(outputDir, `${imageId}_tn.jpg`);
  await sharp(inputPath)
    .resize({ height: 200 })
    .jpeg({ quality: 88, chromaSubsampling: "4:4:4" })
    .toFile(photoThumbnail);
  console.log(`Created thumbnail: ${photoThumbnail}`);

  const jpgPath = path.join(exportRootDir, `${imageId}.jpg`);
  await sharp(inputPath)
    .jpeg({ quality: 100, chromaSubsampling: "4:4:4", mozjpeg: false })
    .toFile(jpgPath);
  await execFileAsync("exiftool", [
    "-overwrite_original",
    "-TagsFromFile",
    inputPath,
    "-all:all",
    "-icc_profile",
    jpgPath,
  ]);
  console.log(`Created JPEG export with metadata: ${jpgPath}`);

  const people: CollageDataPerson[] = [];
  if (!skipPeople) {
    for (const [index, item] of faceLayoutItems.entries()) {
      const thumbIndex = String(index + 1).padStart(2, "0");
      const personId = item.region.Name || "unknown";
      const safePersonId = personId.replace(/[/\\\s]+/g, "_");
      const thumbFileName = `${imageId}_tn_${thumbIndex}__${safePersonId}.jpg`;
      await sharp(inputPath)
        .extract({
          left: item.safeX,
          top: item.safeY,
          width: item.safeFaceW,
          height: item.safeFaceH,
        })
        .resize(item.displayFaceW, item.displayFaceH)
        .jpeg({ quality: 88, chromaSubsampling: "4:4:4" })
        .toFile(path.join(outputDir, thumbFileName));
      people.push({
        personId,
        name: item.region.Name,
        thumbFile: path.posix.join(
          path.basename(path.dirname(exportRootDir)),
          path.basename(exportRootDir),
          path.basename(outputDir),
          thumbFileName,
        ),
      });
    }
  }

  const collageData: CollageData = {
    imageId,
    collageFile: path.posix.join(
      path.basename(path.dirname(exportRootDir)),
      path.basename(exportRootDir),
      path.basename(outputDir),
      path.basename(outputPath),
    ),
    title: imageMeta.title,
    description: imageMeta.description,
    placeCity: imageMeta.placeCity,
    placeSubLocation: imageMeta.placeSubLocation,
    placeCountry: imageMeta.placeCountry,
    owner: imageMeta.owner,
    ownerEmail: imageMeta.ownerEmail,
    people,
  };
  await writeFile(
    path.join(outputDir, `${imageId}_collage_data.json`),
    JSON.stringify(collageData, null, 2),
    "utf8",
  );
}
