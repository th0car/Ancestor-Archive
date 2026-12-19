import { readFile } from "node:fs/promises";
import path from "node:path";
import { calculateDisplayName } from "./display-name.ts";
import { listPeople, savePerson } from "./edit.ts";
import { canonicalPersonId, PERSON_PREFIXES } from "./identity.ts";
import type { PersonEntry, PersonMatch } from "./types.ts";
import { applyWikiTreeProfile, fetchWikiTreeProfile } from "./wikitree.ts";

export const DEFAULT_GEDCOM_FILE =
  "/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.51-backups-from-services/gedcom/arkiv-digital/ArkivDigital_Mitt+Släktträd.ged";

interface GedcomNode {
  tag: string;
  value: string;
  children: GedcomNode[];
}

function normalizeName(value: string): string {
  return value.normalize("NFC").replace(/\*/gu, "").replace(/\s+/gu, " ").trim();
}

function normalizedId(value: string): string {
  return value.trim().replace(/^@|@$/gu, "");
}

export function parseGedcomPerson(raw: string, gedcomId: string): PersonEntry {
  const id = normalizedId(gedcomId);
  if (!/^[A-Za-z0-9_]+$/u.test(id)) throw new Error("Invalid GEDCOM ID");
  const root: GedcomNode = { tag: "INDI", value: "", children: [] };
  const stack = [root];
  let selected = false;
  let found = false;
  for (const [index, line] of raw
    .replace(/^\uFEFF/u, "")
    .split(/\r?\n/u)
    .entries()) {
    if (!line.trim()) continue;
    const match = /^(\d+) (?:(@[^@\s]+@) )?([A-Za-z0-9_]+)(?: (.*))?$/u.exec(line);
    if (!match) {
      // Arkiv Digital can emit tagless lines in unrelated records' notes.
      if (selected) throw new Error(`Invalid GEDCOM line ${index + 1}`);
      continue;
    }
    const level = Number(match[1]);
    const tag = match[3];
    const value = match[4] ?? "";
    if (tag === "CHAR" && !/^UTF-8$/iu.test(value.trim())) {
      throw new Error(`Unsupported GEDCOM encoding: ${value}`);
    }
    if (level === 0) {
      selected = tag === "INDI" && normalizedId(match[2] ?? "") === id;
      if (selected) {
        if (found) throw new Error(`GEDCOM ID @${id}@ occurs more than once`);
        found = true;
        stack.length = 1;
      }
      continue;
    }
    if (!selected) continue;
    if (level > stack.length) throw new Error(`Invalid GEDCOM level on line ${index + 1}`);
    stack.length = level;
    const parent = stack[level - 1];
    if (tag === "CONT" || tag === "CONC") {
      parent.value += `${tag === "CONT" ? "\n" : ""}${value}`;
    } else {
      const node: GedcomNode = { tag, value, children: [] };
      parent.children.push(node);
      stack[level] = node;
    }
  }
  if (!found) throw new Error(`GEDCOM person @${id}@ was not found`);
  const name = root.children.find((node) => node.tag === "NAME");
  const fullName =
    normalizeName(name?.value.replace(/\//gu, " ") ?? "") ||
    normalizeName(
      name?.children
        .filter((node) => ["GIVN", "SURN"].includes(node.tag))
        .map((node) => node.value)
        .join(" ") ?? "",
    );
  if (!fullName) throw new Error(`GEDCOM person @${id}@ has no name`);
  const birth = root.children.find((node) => node.tag === "BIRT");
  const date = birth?.children.find((node) => node.tag === "DATE")?.value ?? "";
  const years = date.match(/\b\d{4}\b/gu) ?? [];
  const yearOfBirth = years.length === 1 ? Number(years[0]) : "";
  const placeOfBirth = birth?.children.find((node) => node.tag === "PLAC")?.value ?? "";
  return { fullName, yearOfBirth, placeOfBirth, gedcomId: id, wikitreeId: "", mainImage: "" };
}

export interface GedcomImportOptions {
  gedcomId: string;
  prefix: string;
  gedcomFile: string;
  personsDir: string;
  wikiTreeId?: string;
}

export async function importGedcomPerson(options: GedcomImportOptions): Promise<PersonMatch> {
  const prefix = options.prefix.trim().toUpperCase();
  if (!PERSON_PREFIXES.some((supported) => supported === prefix)) {
    throw new Error(`Unsupported person prefix: ${prefix}. Use ${PERSON_PREFIXES.join(", ")}`);
  }
  const wikiTreeId = options.wikiTreeId?.trim() ?? "";
  if (options.wikiTreeId !== undefined && !/^[^\s/\\]+-\d+$/u.test(wikiTreeId)) {
    throw new Error("Invalid WikiTree ID; expected a profile ID such as Gustafsson-1388");
  }
  const entry = parseGedcomPerson(await readFile(options.gedcomFile, "utf8"), options.gedcomId);
  entry.wikitreeId = wikiTreeId;
  const snapshot = await listPeople(options.personsDir);
  for (const warning of snapshot.warnings) console.warn(`[GEDCOM] ${warning}`);
  for (const person of snapshot.people) {
    const existing = person.entry;
    const sameGedcomId =
      typeof existing.gedcomId === "string" && normalizedId(existing.gedcomId) === entry.gedcomId;
    const sameWikiTreeId =
      wikiTreeId &&
      typeof existing.wikitreeId === "string" &&
      existing.wikitreeId.trim().toLowerCase() === wikiTreeId.toLowerCase();
    const sameNameAndYear =
      typeof existing.fullName === "string" &&
      normalizeName(existing.fullName).toLowerCase() === String(entry.fullName).toLowerCase() &&
      entry.yearOfBirth !== "" &&
      String(existing.yearOfBirth).trim() === String(entry.yearOfBirth);
    if (sameGedcomId || sameWikiTreeId || sameNameAndYear) {
      const reason = sameGedcomId
        ? "GEDCOM ID"
        : sameWikiTreeId
          ? "WikiTree ID"
          : "name and birth year";
      throw new Error(
        `Possible duplicate ${person.key} (${reason}); review the existing entry. Nothing written.`,
      );
    }
  }
  let highest = 0;
  for (const person of snapshot.people.filter((person) => person.key.startsWith(prefix))) {
    const id = canonicalPersonId(person.key);
    const match = new RegExp(`^${prefix}(\\d+)$`, "u").exec(id);
    if (!match || !Number.isSafeInteger(Number(match[1]))) {
      throw new Error(`Invalid person index: ${person.key}`);
    }
    highest = Math.max(highest, Number(match[1]));
  }
  if (!Number.isSafeInteger(highest + 1))
    throw new Error("Person index exceeds the safe integer limit");
  const personId = `${prefix}${String(highest + 1).padStart(4, "0")}`;
  const slug = String(entry.fullName)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  const personKey = `${personId}_${slug || "person"}${entry.yearOfBirth !== "" ? `-${entry.yearOfBirth}` : ""}`;
  if (wikiTreeId) applyWikiTreeProfile(entry, await fetchWikiTreeProfile(wikiTreeId));
  entry.calc_display_name = calculateDisplayName(entry);
  const values = Object.fromEntries(
    Object.entries(entry)
      .filter(([field]) => field !== "calc_display_name")
      .map(([field, value]) => [field, value == null ? "" : String(value)]),
  );
  await savePerson(options.personsDir, {
    key: personKey,
    expectedRevision: snapshot.revisions[prefix],
    isNew: true,
    values,
  });
  return {
    filePath: path.join(options.personsDir, `persons-${prefix}.json`),
    personKey,
    personId,
    entry,
  };
}
