import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { calculateDisplayName } from "./display-name.ts";
import { canonicalPersonId, PERSON_PREFIXES } from "./identity.ts";
import { parsePersonFile } from "./store.ts";
import type { PersonEntry } from "./types.ts";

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
  const raw = await readRawFile(file);
  return { file, raw, entries: raw === null ? {} : parsePersonFile(raw, file) };
}

async function readRawFile(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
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

function validatePersonKey(key: unknown): asserts key is string {
  if (
    typeof key !== "string" ||
    key.length > 200 ||
    !/^(?:TM|TF|NM|NF|EX|CU)\d+(?:_[^/\\]+)?$/u.test(key) ||
    Array.from(key).some((character) => character.charCodeAt(0) < 32)
  ) {
    throw new Error("Person key must start with a supported prefix and number, e.g. TM0001_name");
  }
}

async function persistFile(file: string, content: string, expectedRevision: string): Promise<void> {
  const raw = await readRawFile(file);
  if ((raw === null ? "missing" : revision(raw)) !== expectedRevision) {
    throw new Error("The person file changed since it was loaded. Reload before saving.");
  }
  if (raw === null) {
    await writeFile(file, content, { encoding: "utf8", flag: "wx" });
    return;
  }
  const fileInfo = await lstat(file);
  if (fileInfo.isSymbolicLink()) {
    throw new Error(`Cannot safely replace a symlinked person file: ${file}`);
  }
  const mode = fileInfo.mode & 0o7777;
  const temporary = path.join(path.dirname(file), `.persons-${randomUUID()}.tmp`);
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

export async function savePerson(directory: string, input: unknown): Promise<void> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid person request");
  }
  const request = input as Record<string, unknown>;
  const { key, expectedRevision, isNew, values, targetExpectedRevision } = request;
  validatePersonKey(key);
  if (typeof expectedRevision !== "string" || typeof isNew !== "boolean") {
    throw new Error("Invalid person revision or operation");
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error("Invalid person fields");
  }
  const fieldValues = values as Record<string, unknown>;
  const originalKey = request.originalKey ?? key;
  validatePersonKey(originalKey);
  if (isNew && originalKey !== key) throw new Error("A new person cannot have an original key");
  const prefix = key.slice(0, 2);
  const sourcePrefix = originalKey.slice(0, 2);
  const source = await loadFile(directory, sourcePrefix);
  const { raw, entries } = source;
  if ((raw === null ? "missing" : revision(raw)) !== expectedRevision) {
    throw new Error("The person file changed since it was loaded. Reload before saving.");
  }
  if (!isNew && !Object.hasOwn(entries, originalKey)) {
    throw new Error(`Person not found: ${originalKey}`);
  }
  const target = prefix === sourcePrefix ? source : await loadFile(directory, prefix);
  if (target !== source) {
    if (typeof targetExpectedRevision !== "string") {
      throw new Error("A target person file revision is required when changing the prefix");
    }
    if ((target.raw === null ? "missing" : revision(target.raw)) !== targetExpectedRevision) {
      throw new Error("The target person file changed since it was loaded. Reload before saving.");
    }
    for (const file of [source.file, target.file]) {
      if (file === target.file && target.raw === null) continue;
      if ((await lstat(file)).isSymbolicLink()) {
        throw new Error(`Cannot safely replace a symlinked person file: ${file}`);
      }
    }
  }
  const existing = Object.keys(target.entries).find(
    (personKey) =>
      canonicalPersonId(personKey) === canonicalPersonId(key) &&
      (isNew || target !== source || personKey !== originalKey),
  );
  if (existing) throw new Error(`Person ID already exists: ${existing}`);
  const entry: PersonEntry = { ...(entries[originalKey] ?? {}) };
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
  if (target === source) {
    if (!isNew && originalKey !== key) delete entries[originalKey];
    entries[key] = entry;
    await persistFile(source.file, `${JSON.stringify(entries, null, 2)}\n`, expectedRevision);
    return;
  }
  target.entries[key] = entry;
  const targetContent = `${JSON.stringify(target.entries, null, 2)}\n`;
  await persistFile(
    target.file,
    targetContent,
    target.raw === null ? "missing" : revision(target.raw),
  );
  delete entries[originalKey];
  try {
    await persistFile(source.file, `${JSON.stringify(entries, null, 2)}\n`, expectedRevision);
  } catch (error) {
    try {
      if (target.raw === null) {
        if ((await lstat(target.file)).isSymbolicLink()) {
          throw new Error("The target file became a symbolic link");
        }
        if (revision(await readFile(target.file, "utf8")) !== revision(targetContent)) {
          throw new Error("The target file changed after the move started");
        }
        await rm(target.file);
      } else {
        await persistFile(target.file, target.raw, revision(targetContent));
      }
    } catch (rollbackError) {
      const detail = (value: unknown): string =>
        value instanceof Error ? value.message : String(value);
      throw new Error(
        `Move failed: ${detail(error)}. Restoring ${target.file} also failed: ${detail(rollbackError)}. Review both person files before retrying.`,
        { cause: error },
      );
    }
    throw error;
  }
}
