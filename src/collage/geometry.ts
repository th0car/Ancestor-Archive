import type { CoordinateSystem, FaceLayoutItem, FaceRegion } from "./types";

export const FACE_HEIGHT = 150;
export const LABEL_FONT = "bold 24px Arial";

export function layoutFaces(
  regions: FaceRegion[],
  width: number,
  height: number,
  coordinateSystem: CoordinateSystem,
  measureText: (text: string) => number,
): FaceLayoutItem[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Cannot calculate face layout without valid image dimensions");
  }
  const sorted = [...regions].sort((a, b) =>
    coordinateSystem === "digikam" ? b.Area.x - a.Area.x : a.Area.x - b.Area.x,
  );
  return sorted.map((region) => {
    const origFaceW = Math.floor(Math.floor(region.Area.w * width) * 1.2);
    const origFaceH = Math.floor(Math.floor(region.Area.h * height) * 1.2);
    const centerX = Math.floor(
      (coordinateSystem === "digikam" ? 1 - region.Area.x : region.Area.x) * width,
    );
    const centerY = Math.floor(
      (coordinateSystem === "digikam" ? 1 - region.Area.y : region.Area.y) * height,
    );
    const safeX = Math.max(0, Math.min(centerX - Math.floor(origFaceW / 2), width - origFaceW));
    const safeY = Math.max(0, Math.min(centerY - Math.floor(origFaceH / 2), height - origFaceH));
    const safeFaceW = Math.min(origFaceW, width - safeX);
    const safeFaceH = Math.min(origFaceH, height - safeY);
    const displayFaceW = Math.floor(FACE_HEIGHT * (safeFaceW / safeFaceH));
    if (safeFaceW <= 0 || safeFaceH <= 0 || displayFaceW <= 0) {
      throw new Error(`Face region for ${region.Name} is too small to crop`);
    }
    return {
      region,
      safeX,
      safeY,
      safeFaceW,
      safeFaceH,
      displayFaceW,
      displayFaceH: FACE_HEIGHT,
      slotWidth: Math.ceil(Math.max(displayFaceW, measureText(region.Name) + 40)),
    };
  });
}
