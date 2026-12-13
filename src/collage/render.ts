import { createCanvas, loadImage } from "canvas";
import sharp from "sharp";
import { FACE_HEIGHT, LABEL_FONT, layoutFaces } from "./geometry";
import type { CoordinateSystem, FaceLayoutItem, FaceRegion, ImageMetadata } from "./types";

export async function renderCollage(
  inputPath: string,
  faceRegions: FaceRegion[],
  imageMeta: ImageMetadata,
  coordinateSystem: CoordinateSystem,
): Promise<{ buffer: Buffer; faceLayoutItems: FaceLayoutItem[] }> {
  const { width = 0, height = 0 } = await sharp(inputPath).metadata();
  const padding = 40;
  const facePadding = 20;
  const faceTextHeight = 50;
  const metadataHeight = 200;
  const measureCtx = createCanvas(1, 1).getContext("2d");
  measureCtx.font = LABEL_FONT;
  const faceLayoutItems = layoutFaces(
    faceRegions,
    width,
    height,
    coordinateSystem,
    (value) => measureCtx.measureText(value).width,
  );
  const totalFaceRowWidth = faceLayoutItems.reduce(
    (sum, item, index) =>
      sum + item.slotWidth + (index < faceLayoutItems.length - 1 ? facePadding : 0),
    0,
  );
  const canvasWidth = Math.max(width + 2 * padding, totalFaceRowWidth + 2 * padding);
  const canvasHeight =
    height +
    2 * padding +
    FACE_HEIGHT +
    faceTextHeight +
    2 * facePadding +
    metadataHeight +
    padding;
  const canvas = createCanvas(canvasWidth, canvasHeight);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  const image = await loadImage(await sharp(inputPath).png().toBuffer());
  ctx.drawImage(image, padding, padding, width, height);

  let currentX = padding;
  for (const item of faceLayoutItems) {
    const slotStartX = currentX;
    const x = slotStartX + Math.floor((item.slotWidth - item.displayFaceW) / 2);
    const y = height + padding + facePadding;
    console.log(
      `  Safe coordinates: x=${item.safeX}, y=${item.safeY}, display size: ${item.displayFaceW}x${item.displayFaceH}, slot width: ${item.slotWidth}`,
    );
    ctx.drawImage(
      image,
      item.safeX,
      item.safeY,
      item.safeFaceW,
      item.safeFaceH,
      x,
      y,
      item.displayFaceW,
      item.displayFaceH,
    );
    ctx.fillStyle = "black";
    ctx.font = LABEL_FONT;
    ctx.textAlign = "center";
    ctx.fillText(item.region.Name, slotStartX + item.slotWidth / 2, y + item.displayFaceH + 35);
    currentX += item.slotWidth + facePadding;
  }

  let currentY = height + 2 * padding + FACE_HEIGHT + faceTextHeight + 2 * facePadding + padding;
  ctx.fillStyle = "black";
  ctx.font = "bold 32px Arial";
  ctx.textAlign = "left";
  if (imageMeta.title) {
    ctx.fillText(imageMeta.title, padding, currentY);
    currentY += 45;
  }
  if (imageMeta.description) {
    ctx.font = "24px Arial";
    let line = "";
    for (const word of imageMeta.description.split(" ")) {
      const testLine = line + word + " ";
      if (ctx.measureText(testLine).width > canvasWidth - 2 * padding && line !== "") {
        ctx.fillText(line, padding, currentY);
        line = word + " ";
        currentY += 35;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, padding, currentY);
    currentY += 45;
  }
  if (imageMeta.rights) {
    ctx.font = "italic 20px Arial";
    ctx.fillText(imageMeta.rights, padding, currentY);
  }
  return { buffer: canvas.toBuffer("image/png"), faceLayoutItems };
}
