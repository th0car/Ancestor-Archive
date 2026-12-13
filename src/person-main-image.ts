import { stat } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "./config.ts";

export async function resolveMainImageSource(
  personsDir: string,
  personId: string,
  mainImage: string,
  mainImagesSuffix: string = loadConfig().layout.personMainImagesSuffix,
): Promise<string | null> {
  if (!mainImage.trim()) {
    return null;
  }

  const prefix = personId.slice(0, 2).toUpperCase();
  const expectedPath = path.join(personsDir, `${prefix}${mainImagesSuffix}`, mainImage);

  try {
    await stat(expectedPath);
    return expectedPath;
  } catch {
    return null;
  }
}
