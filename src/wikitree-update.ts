#!/usr/bin/env -S node --experimental-strip-types
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

interface PersonEntry {
  [key: string]: unknown;
  wikitreeId?: string;
}

interface WikiTreeProfile {
  RealName?: string;
  FirstName?: string;
  MiddleName?: string;
  Nicknames?: string;
  LastNameAtBirth?: string;
  LastNameCurrent?: string;
}

interface WikiTreeResponse {
  status?: number;
  page_name?: string;
  person?: WikiTreeProfile;
  profile?: WikiTreeProfile;
  [key: string]: unknown;
}

const DEFAULT_ARCHIVE_ROOT = path.resolve(
  process.env.ANCESTOR_ARCHIVE_ROOT ??
    "/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data",
);
const DEFAULT_PERSONS_DIR = path.resolve(
  process.env.ANCESTOR_ARCHIVE_PERSONS_DIR ?? path.join(DEFAULT_ARCHIVE_ROOT, "persons"),
);

function canonicalPersonId(value: string): string {
  return value.trim().split("_")[0].toUpperCase();
}

async function findPersonFile(
  personsDir: string,
  personId: string,
): Promise<{ filePath: string; personKey: string; entry: PersonEntry } | null> {
  const prefix = personId.slice(0, 2);
  const filePath = path.join(personsDir, `persons-${prefix}.json`);

  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read ${filePath}: ${message}`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid JSON root in ${filePath}`);
  }

  for (const [personKey, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
    if (canonicalPersonId(personKey) === personId) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        throw new Error(`Invalid person entry for ${personKey}`);
      }
      return { filePath, personKey, entry: rawEntry as PersonEntry };
    }
  }

  return null;
}

async function fetchWikiTreeProfile(wikiTreeId: string): Promise<WikiTreeProfile> {
  const url = new URL("https://api.wikitree.com/api.php");
  url.searchParams.set("action", "getPerson");
  url.searchParams.set("key", wikiTreeId);
  url.searchParams.set(
    "fields",
    "RealName,FirstName,MiddleName,Nicknames,LastNameAtBirth,LastNameCurrent",
  );
  url.searchParams.set("resolveRedirect", "1");

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`WikiTree API returned HTTP ${response.status}`);
  }

  const parsed: unknown = await response.json();
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(`Unexpected WikiTree response for ${wikiTreeId}`);
  }

  const result = parsed[0] as WikiTreeResponse;
  if (result.status !== undefined && result.status !== 0) {
    throw new Error(`WikiTree API returned status ${result.status} for ${wikiTreeId}`);
  }
  const profile = result.person ?? result.profile;
  if (!profile) {
    throw new Error(`No profile returned for ${wikiTreeId}`);
  }

  return profile;
}

function calculateDisplayName(entry: PersonEntry): string {
  const preferred =
    typeof entry.wt_preferred_name === "string" ? entry.wt_preferred_name.trim() : "";
  const proper = typeof entry.wt_proper_name === "string" ? entry.wt_proper_name.trim() : "";
  const birthLastName = typeof entry.wt_last_name === "string" ? entry.wt_last_name.trim() : "";
  const currentLastName =
    typeof entry.wt_current_name === "string" ? entry.wt_current_name.trim() : "";
  const fullName = typeof entry.fullName === "string" ? entry.fullName.trim() : "";

  const firstName = preferred || proper || fullName;

  if (currentLastName) {
    const namesDiffer =
      birthLastName && birthLastName.toLocaleLowerCase() !== currentLastName.toLocaleLowerCase();
    if (!namesDiffer) {
      return [firstName, currentLastName].filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
    }

    const birthPart = birthLastName ? ` (${birthLastName})` : "";
    return [firstName, birthPart, currentLastName]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim();
  }

  if (!preferred && !proper && !birthLastName && !currentLastName) {
    return fullName;
  }

  return [firstName, birthLastName].filter(Boolean).join(" ").trim();
}

async function updateAllPersons(personsDir: string): Promise<number> {
  const prefixes = ["TM", "TF", "NM", "NF", "EX", "CU"];
  let updated = 0;

  for (const prefix of prefixes) {
    const filePath = path.join(personsDir, `persons-${prefix}.json`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(filePath, "utf8"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not read ${filePath}: ${message}`);
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Invalid JSON root in ${filePath}`);
    }

    const entries = parsed as Record<string, PersonEntry>;
    for (const [personKey, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      entries[personKey].calc_display_name = calculateDisplayName(entry);
      updated += 1;
    }

    await writeFile(filePath, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  }

  return updated;
}

async function findPersonByWikiTreeId(
  personsDir: string,
  wikiTreeId: string,
): Promise<{ filePath: string; personKey: string; personId: string; entry: PersonEntry } | null> {
  const prefixes = ["TM", "TF", "NM", "NF", "EX", "CU"];

  for (const prefix of prefixes) {
    const filePath = path.join(personsDir, `persons-${prefix}.json`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(filePath, "utf8"));
    } catch {
      continue;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;

    for (const [personKey, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
      const entry = rawEntry as PersonEntry;
      if (typeof entry.wikitreeId === "string" && entry.wikitreeId.trim() === wikiTreeId) {
        return {
          filePath,
          personKey,
          personId: canonicalPersonId(personKey),
          entry,
        };
      }
    }
  }

  return null;
}

async function main(): Promise<void> {
  const argumentsList = process.argv.slice(2);
  const personsDir = path.resolve(argumentsList[1] ? argumentsList[1] : DEFAULT_PERSONS_DIR);

  if ((argumentsList[0] ?? "").toLowerCase() === "--all") {
    const updated = await updateAllPersons(personsDir);
    console.log(`[WikiTree] Calculated display names for ${updated} person(s) in ${personsDir}`);
    return;
  }

  const personArgument = argumentsList[0] ?? "";

  if (personArgument.startsWith("--") && personArgument.length > 2) {
    const wikiTreeId = personArgument.slice(2);
    const foundByWikiTree = await findPersonByWikiTreeId(personsDir, wikiTreeId);
    if (!foundByWikiTree) {
      throw new Error(`No person entry has wikitreeId ${wikiTreeId} in ${personsDir}`);
    }

    const profile = await fetchWikiTreeProfile(wikiTreeId);

    if (
      !Object.prototype.hasOwnProperty.call(foundByWikiTree.entry, "wt_proper_name") &&
      profile.FirstName !== undefined
    ) {
      foundByWikiTree.entry.wt_proper_name = profile.FirstName;
    }
    if (
      !Object.prototype.hasOwnProperty.call(foundByWikiTree.entry, "wt_middle_name") &&
      profile.MiddleName !== undefined
    ) {
      foundByWikiTree.entry.wt_middle_name = profile.MiddleName;
    }
    if (
      !Object.prototype.hasOwnProperty.call(foundByWikiTree.entry, "wt_other_nicknames") &&
      profile.Nicknames !== undefined
    ) {
      foundByWikiTree.entry.wt_other_nicknames = profile.Nicknames;
    }
    if (
      !Object.prototype.hasOwnProperty.call(foundByWikiTree.entry, "wt_preferred_name") &&
      profile.RealName !== undefined
    ) {
      foundByWikiTree.entry.wt_preferred_name = profile.RealName;
    }
    if (
      !Object.prototype.hasOwnProperty.call(foundByWikiTree.entry, "wt_last_name") &&
      profile.LastNameAtBirth !== undefined
    ) {
      foundByWikiTree.entry.wt_last_name = profile.LastNameAtBirth;
    }
    if (
      !Object.prototype.hasOwnProperty.call(foundByWikiTree.entry, "wt_current_name") &&
      profile.LastNameCurrent !== undefined
    ) {
      foundByWikiTree.entry.wt_current_name = profile.LastNameCurrent;
    }

    foundByWikiTree.entry.calc_display_name = calculateDisplayName(foundByWikiTree.entry);
    const parsed = JSON.parse(await readFile(foundByWikiTree.filePath, "utf8")) as Record<
      string,
      PersonEntry
    >;
    parsed[foundByWikiTree.personKey] = foundByWikiTree.entry;
    await writeFile(foundByWikiTree.filePath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");

    console.log(
      `[WikiTree] Updated ${foundByWikiTree.personId} (${wikiTreeId}) in ${foundByWikiTree.filePath}`,
    );
    return;
  }

  const personId = canonicalPersonId(argumentsList[0] ?? "");
  if (!/^([A-Z]{2})\d+$/u.test(personId)) {
    console.error("Usage: node dist/wikitree-update.js TM0009 [personsDir] | --all [personsDir]");
    process.exitCode = 1;
    return;
  }

  const found = await findPersonFile(personsDir, personId);
  if (!found) {
    throw new Error(`Person ${personId} was not found in ${personsDir}`);
  }

  const wikiTreeId =
    typeof found.entry.wikitreeId === "string" ? found.entry.wikitreeId.trim() : "";
  if (!wikiTreeId) {
    throw new Error(`Person ${personId} does not have a wikitreeId in ${found.filePath}`);
  }

  const profile = await fetchWikiTreeProfile(wikiTreeId);

  if (
    !Object.prototype.hasOwnProperty.call(found.entry, "wt_proper_name") &&
    profile.FirstName !== undefined
  ) {
    found.entry.wt_proper_name = profile.FirstName;
  }
  if (
    !Object.prototype.hasOwnProperty.call(found.entry, "wt_middle_name") &&
    profile.MiddleName !== undefined
  ) {
    found.entry.wt_middle_name = profile.MiddleName;
  }
  if (
    !Object.prototype.hasOwnProperty.call(found.entry, "wt_other_nicknames") &&
    profile.Nicknames !== undefined
  ) {
    found.entry.wt_other_nicknames = profile.Nicknames;
  }
  if (
    !Object.prototype.hasOwnProperty.call(found.entry, "wt_preferred_name") &&
    profile.RealName !== undefined
  ) {
    found.entry.wt_preferred_name = profile.RealName;
  }
  if (
    !Object.prototype.hasOwnProperty.call(found.entry, "wt_last_name") &&
    profile.LastNameAtBirth !== undefined
  ) {
    found.entry.wt_last_name = profile.LastNameAtBirth;
  }
  if (
    !Object.prototype.hasOwnProperty.call(found.entry, "wt_current_name") &&
    profile.LastNameCurrent !== undefined
  ) {
    found.entry.wt_current_name = profile.LastNameCurrent;
  }

  found.entry.calc_display_name = calculateDisplayName(found.entry);

  const parsed = JSON.parse(await readFile(found.filePath, "utf8")) as Record<string, PersonEntry>;
  parsed[found.personKey] = found.entry;
  await writeFile(found.filePath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");

  console.log(`[WikiTree] Updated ${personId} (${wikiTreeId}) in ${found.filePath}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[WikiTree] ${message}`);
  process.exitCode = 1;
});
