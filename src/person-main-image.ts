import { stat } from "node:fs/promises";
import path from "node:path";

export async function resolveMainImageSource(
  personsDir: string,
  personId: string,
  mainImage: string,
): Promise<string | null> {
  if (!mainImage.trim()) {
    return null;
  }

  const prefix = personId.slice(0, 2).toUpperCase();
  const expectedPath = path.join(personsDir, `${prefix}_MainImages`, mainImage);

  try {
    await stat(expectedPath);
    return expectedPath;
  } catch {
    return null;
  }
}
