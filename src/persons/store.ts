import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { calculateDisplayName } from "./display-name.ts";
import { canonicalPersonId, PERSON_PREFIXES } from "./identity.ts";
import type { PersonEntry, PersonMatch } from "./types.ts";

async function readPersonFile(
  filePath: string,
  optional = false,
): Promise<Record<string, PersonEntry> | null> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (error) {
    if (optional && error instanceof Error && "code" in error && error.code === "ENOENT") {
      console.warn(`[WikiTree] Person file not found: ${filePath}`);
      return null;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read ${filePath}: ${message}`);
  }
  return parsePersonFile(raw, filePath);
}

export function parsePersonFile(raw: string, filePath: string): Record<string, PersonEntry> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in ${filePath}: ${message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid JSON root in ${filePath}`);
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`Invalid person entry for ${key} in ${filePath}`);
    }
  }
  return parsed as Record<string, PersonEntry>;
}

function personFile(personsDir: string, prefix: string): string {
  return path.join(personsDir, `persons-${prefix}.json`);
}

export async function findPersonFile(
  personsDir: string,
  personId: string,
): Promise<PersonMatch | null> {
  const filePath = personFile(personsDir, personId.slice(0, 2));
  const entries = await readPersonFile(filePath);
  if (!entries) throw new Error(`Could not read ${filePath}`);
  for (const [personKey, entry] of Object.entries(entries)) {
    if (canonicalPersonId(personKey) === personId) {
      return { filePath, personKey, personId, entry };
    }
  }
  return null;
}

export async function findPersonByWikiTreeId(
  personsDir: string,
  wikiTreeId: string,
): Promise<PersonMatch | null> {
  for (const prefix of PERSON_PREFIXES) {
    const filePath = personFile(personsDir, prefix);
    const entries = await readPersonFile(filePath, true);
    if (!entries) continue;
    for (const [personKey, entry] of Object.entries(entries)) {
      if (typeof entry.wikitreeId === "string" && entry.wikitreeId.trim() === wikiTreeId) {
        return { filePath, personKey, personId: canonicalPersonId(personKey), entry };
      }
    }
  }
  return null;
}

export async function writePerson(match: PersonMatch): Promise<void> {
  const entries = await readPersonFile(match.filePath);
  if (!entries || !Object.hasOwn(entries, match.personKey)) {
    throw new Error(`Person ${match.personKey} no longer exists in ${match.filePath}`);
  }
  entries[match.personKey] = match.entry;
  await writeFile(match.filePath, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
}

export async function updateAllPersons(personsDir: string): Promise<number> {
  const files: Array<{ filePath: string; entries: Record<string, PersonEntry> }> = [];
  for (const prefix of PERSON_PREFIXES) {
    const filePath = personFile(personsDir, prefix);
    const entries = await readPersonFile(filePath);
    if (!entries) throw new Error(`Could not read ${filePath}`);
    files.push({ filePath, entries });
  }
  let updated = 0;
  for (const { filePath, entries } of files) {
    for (const entry of Object.values(entries)) {
      entry.calc_display_name = calculateDisplayName(entry);
      updated++;
    }
    await writeFile(filePath, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  }
  return updated;
}
