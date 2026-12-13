import { readFile } from "node:fs/promises";
import path from "node:path";
import { PERSON_PREFIXES } from "../persons/identity";
import type { PersonLookupEntry, PersonPageRecord, PhotoRecord } from "./types";
import { photoPageFileName } from "./names";

export function buildPersonPages(photos: PhotoRecord[]): PersonPageRecord[] {
  const pagesById = new Map<string, PersonPageRecord>();

  for (const photo of photos) {
    for (const person of photo.people) {
      const rawId = person.personId ?? "";
      const canonicalId = rawId.split("_")[0].trim();
      if (!canonicalId) continue;

      const existingPage = pagesById.get(canonicalId);
      const page = existingPage ?? {
        personId: canonicalId,
        photos: [],
      };

      if (existingPage === undefined) {
        pagesById.set(canonicalId, page);
      }

      page.photos.push({
        imageId: photo.imageId,
        sourceRelativeDir: photo.sourceRelativeDir,
        photoPageFile: photoPageFileName(photo.imageId),
        thumbFile: person.thumbFile,
        photoThumbFile: photo.photoThumbFile,
        title: photo.collageData.title ?? photo.imageId,
      });
    }
  }

  return [...pagesById.values()]
    .sort((left, right) => left.personId.localeCompare(right.personId))
    .map((page) => ({ ...page, photos: page.photos }));
}

export async function loadPersonLookup(
  personsDir: string,
): Promise<Map<string, PersonLookupEntry>> {
  const map = new Map<string, PersonLookupEntry>();
  for (const prefix of PERSON_PREFIXES) {
    const personsPath = path.join(personsDir, `persons-${prefix}.json`);
    let raw: string;

    try {
      raw = await readFile(personsPath, "utf8");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Required file missing/unreadable: ${personsPath} (${message})`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid JSON in ${personsPath}: ${message}`);
    }

    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Invalid JSON root in ${personsPath}; expected an object map`);
    }

    for (const [rawKey, value] of Object.entries(parsed as Record<string, unknown>)) {
      const personId = rawKey.trim();
      if (!personId) {
        throw new Error(`Empty personId key in ${personsPath}`);
      }

      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`Invalid person entry for ${personId} in ${personsPath}`);
      }

      const actualPrefix = personId.slice(0, 2).toUpperCase();
      if (actualPrefix !== prefix) {
        throw new Error(`Prefix mismatch for ${personId} in ${personsPath}; expected ${prefix}`);
      }

      if (map.has(personId)) {
        throw new Error(`Duplicate personId ${personId} found while reading ${personsPath}`);
      }

      map.set(personId, value as PersonLookupEntry);

      const canonicalId = personId.split("_")[0].trim();
      if (canonicalId) {
        const existing = map.get(canonicalId);
        if (existing && existing !== (value as PersonLookupEntry)) {
          throw new Error(
            `Duplicate canonical personId ${canonicalId} found while reading ${personsPath}`,
          );
        }
        map.set(canonicalId, value as PersonLookupEntry);
      }
    }
  }

  return map;
}
