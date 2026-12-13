import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { calculateDisplayName } from "../persons/display-name";
import { canonicalPersonId, PERSON_PREFIXES } from "../persons/identity";
import { parsePersonFile } from "../persons/store";
import type { PersonEntry } from "../persons/types";

const fields = [
  "fullName",
  "yearOfBirth",
  "placeOfBirth",
  "wikitreeId",
  "gedcomId",
  "mainImage",
  "wt_preferred_name",
  "wt_proper_name",
  "wt_middle_name",
  "wt_other_nicknames",
  "wt_last_name",
  "wt_current_name",
] as const;

function revision(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function loadFile(
  directory: string,
  prefix: string,
): Promise<{
  file: string;
  raw: string | null;
  entries: Record<string, PersonEntry>;
}> {
  const file = path.join(directory, `persons-${prefix}.json`);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { file, raw: null, entries: {} };
    }
    throw error;
  }
  return { file, raw, entries: parsePersonFile(raw, file) };
}

export async function listPeople(directory: string): Promise<{
  people: Array<{ key: string; entry: PersonEntry; revision: string }>;
  revisions: Record<string, string>;
  warnings: string[];
}> {
  const people: Array<{ key: string; entry: PersonEntry; revision: string }> = [];
  const revisions: Record<string, string> = {};
  const warnings: string[] = [];
  for (const prefix of PERSON_PREFIXES) {
    const { file, raw, entries } = await loadFile(directory, prefix);
    const version = raw === null ? "missing" : revision(raw);
    revisions[prefix] = version;
    if (raw === null) warnings.push(`Person file does not exist: ${file}`);
    for (const [key, entry] of Object.entries(entries)) {
      people.push({ key, entry, revision: version });
    }
  }
  people.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  return { people, revisions, warnings };
}

export async function savePerson(directory: string, input: unknown): Promise<void> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid person request");
  }
  const request = input as Record<string, unknown>;
  const { key, expectedRevision, isNew, values } = request;
  if (
    typeof key !== "string" ||
    key.length > 200 ||
    !/^(?:TM|TF|NM|NF|EX|CU)\d+(?:_[^/\\]+)?$/u.test(key) ||
    Array.from(key).some((character) => character.charCodeAt(0) < 32)
  ) {
    throw new Error("Person key must start with a supported prefix and number, e.g. TM0001_name");
  }
  if (typeof expectedRevision !== "string" || typeof isNew !== "boolean") {
    throw new Error("Invalid person revision or operation");
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error("Invalid person fields");
  }
  const fieldValues = values as Record<string, unknown>;
  const prefix = key.slice(0, 2);
  const { file, raw, entries } = await loadFile(directory, prefix);
  if ((raw === null ? "missing" : revision(raw)) !== expectedRevision) {
    throw new Error("The person file changed since it was loaded. Reload before saving.");
  }
  const existing = Object.keys(entries).find(
    (personKey) => canonicalPersonId(personKey) === canonicalPersonId(key),
  );
  if (isNew && existing) throw new Error(`Person ID already exists: ${existing}`);
  if (!isNew && (!existing || existing !== key)) throw new Error(`Person not found: ${key}`);
  const entry: PersonEntry = { ...(entries[key] ?? {}) };
  for (const [field, value] of Object.entries(fieldValues)) {
    if (!fields.includes(field as (typeof fields)[number]) || typeof value !== "string") {
      throw new Error(`Invalid person field: ${field}`);
    }
    if (value.length > 10000) throw new Error(`Person field is too long: ${field}`);
    if (field === "yearOfBirth") {
      if (value === "") entry[field] = "";
      else {
        const year = Number(value);
        if (!/^\d{1,4}$/u.test(value) || !Number.isSafeInteger(year)) {
          throw new Error("Year of birth must be a year between 0 and 9999");
        }
        entry[field] = year;
      }
    } else {
      entry[field] = value;
    }
  }
  entry.calc_display_name = calculateDisplayName(entry);
  entries[key] = entry;
  const content = `${JSON.stringify(entries, null, 2)}\n`;
  if (raw === null) {
    await writeFile(file, content, { encoding: "utf8", flag: "wx" });
    return;
  }
  const fileInfo = await lstat(file);
  if (fileInfo.isSymbolicLink()) {
    throw new Error(`Cannot safely replace a symlinked person file: ${file}`);
  }
  const mode = fileInfo.mode & 0o7777;
  const temporary = path.join(directory, `.persons-${prefix}-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { encoding: "utf8", flag: "wx", mode });
    await chmod(temporary, mode);
    if (revision(await readFile(file, "utf8")) !== expectedRevision) {
      throw new Error("The person file changed while saving. Reload before retrying.");
    }
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
