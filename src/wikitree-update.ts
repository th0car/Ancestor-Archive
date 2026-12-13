#!/usr/bin/env -S node --experimental-strip-types
import path from "node:path";
import { loadConfig } from "./config.ts";
import { canonicalPersonId } from "./persons/identity.ts";
import {
  findPersonByWikiTreeId,
  findPersonFile,
  updateAllPersons,
  writePerson,
} from "./persons/store.ts";
import { applyWikiTreeProfile, fetchWikiTreeProfile } from "./persons/wikitree.ts";

async function main(): Promise<void> {
  let argumentsList = process.argv.slice(2);
  if (argumentsList[0] === "--person" || argumentsList[0] === "--wikitree") {
    if (!argumentsList[1]) throw new Error(`${argumentsList[0]} requires an ID`);
    const id = argumentsList[0] === "--wikitree" ? `--${argumentsList[1]}` : argumentsList[1];
    argumentsList = [id, ...argumentsList.slice(2)];
  }
  const personsDir = path.resolve(argumentsList[1] ?? loadConfig().paths.persons);
  if ((argumentsList[0] ?? "").toLowerCase() === "--all") {
    const updated = await updateAllPersons(personsDir);
    console.log(`[WikiTree] Calculated display names for ${updated} person(s) in ${personsDir}`);
    return;
  }

  const argument = argumentsList[0] ?? "";
  let wikiTreeId: string;
  let found;
  if (argument.startsWith("--") && argument.length > 2) {
    wikiTreeId = argument.slice(2);
    found = await findPersonByWikiTreeId(personsDir, wikiTreeId);
    if (!found) throw new Error(`No person entry has wikitreeId ${wikiTreeId} in ${personsDir}`);
  } else {
    const personId = canonicalPersonId(argument);
    if (!/^([A-Z]{2})\d+$/u.test(personId)) {
      throw new Error(
        "Usage: node dist/wikitree-update.js TM0009 [personsDir] | --all [personsDir]",
      );
    }
    found = await findPersonFile(personsDir, personId);
    if (!found) throw new Error(`Person ${personId} was not found in ${personsDir}`);
    wikiTreeId = typeof found.entry.wikitreeId === "string" ? found.entry.wikitreeId.trim() : "";
    if (!wikiTreeId)
      throw new Error(`Person ${personId} does not have a wikitreeId in ${found.filePath}`);
  }

  const profile = await fetchWikiTreeProfile(wikiTreeId);
  applyWikiTreeProfile(found.entry, profile);
  await writePerson(found);
  console.log(`[WikiTree] Updated ${found.personId} (${wikiTreeId}) in ${found.filePath}`);
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[WikiTree] ${message}`);
  process.exitCode = 1;
});
