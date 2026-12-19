#!/usr/bin/env -S node --experimental-strip-types
import path from "node:path";
import { loadConfig } from "./config.ts";
import { DEFAULT_GEDCOM_FILE, importGedcomPerson } from "./persons/gedcom.ts";

const usage =
  "Usage: npm run gedcom:import -- '@I75905091@' TM [WikiTree-ID] [--gedcom file] [--persons directory]";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const positional: string[] = [];
  let gedcomFile = DEFAULT_GEDCOM_FILE;
  let personsDir: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === "--gedcom" || argument === "--persons") {
      const value = args[++index];
      if (!value || value.startsWith("--")) throw new Error(`${argument} requires a path`);
      if (argument === "--gedcom") gedcomFile = value;
      else personsDir = value;
    } else if (argument.startsWith("--")) {
      throw new Error(`Unknown option ${argument}. ${usage}`);
    } else positional.push(argument);
  }
  if (positional.length < 2 || positional.length > 3) throw new Error(usage);
  const result = await importGedcomPerson({
    gedcomId: positional[0],
    prefix: positional[1],
    wikiTreeId: positional[2],
    gedcomFile: path.resolve(gedcomFile),
    personsDir: path.resolve(personsDir ?? loadConfig().paths.persons),
  });
  console.log(`[GEDCOM] Created ${result.personKey} in ${result.filePath}`);
}

void main().catch((error: unknown) => {
  console.error(`[GEDCOM] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
