import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { importGedcomPerson, parseGedcomPerson } from "../src/persons/gedcom.ts";
import type { GedcomImportOptions } from "../src/persons/gedcom.ts";

const gedcom = `0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Martin Verner* /Gustavsson/
1 BIRT
2 DATE 29 APR 1931
2 PLAC Abbetop, Bäckebo
3 CONC , Kalmar län
3 CONT Sverige
1 DEAT
2 DATE 2001
2 PLAC Other place
0 @I2@ INDI
1 NAME Another /Person/
0 TRLR
`;

async function fixture(t: test.TestContext): Promise<GedcomImportOptions> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-gedcom-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const gedcomFile = path.join(root, "tree.ged");
  await writeFile(gedcomFile, gedcom);
  for (const prefix of ["TM", "TF", "NM", "NF", "EX", "CU"]) {
    await writeFile(path.join(root, `persons-${prefix}.json`), "{}");
  }
  return { gedcomId: "@I1@", prefix: "TM", gedcomFile, personsDir: root };
}

test("GEDCOM extracts the selected person's name and birth, not death or next person", () => {
  assert.deepEqual(parseGedcomPerson(`\uFEFF${gedcom.replace(/\n/gu, "\r\n")}`, "@I1@"), {
    fullName: "Martin Verner Gustavsson",
    yearOfBirth: 1931,
    placeOfBirth: "Abbetop, Bäckebo, Kalmar län\nSverige",
    gedcomId: "I1",
    wikitreeId: "",
    mainImage: "",
  });
  assert.equal(parseGedcomPerson(gedcom, "I2").yearOfBirth, "");
  assert.equal(
    parseGedcomPerson(`0 @OTHER@ INDI\n1 NOTE text\n3 \n${gedcom}`, "I1").yearOfBirth,
    1931,
  );
  assert.throws(
    () => parseGedcomPerson(gedcom.replace("1 BIRT", "1 BIRT\n2 "), "I1"),
    /Invalid GEDCOM line/,
  );
  assert.equal(
    parseGedcomPerson(gedcom.replace("29 APR 1931", "BET 1931 AND 1933"), "I1").yearOfBirth,
    "",
  );
  assert.throws(() => parseGedcomPerson(gedcom, "I99"), /was not found/);
  assert.throws(() => parseGedcomPerson(gedcom.replace("UTF-8", "ANSEL"), "I1"), /encoding/);
  assert.throws(() => parseGedcomPerson(`${gedcom}0 @I1@ INDI\n`, "I1"), /more than once/);
  assert.throws(
    () => parseGedcomPerson(gedcom.replace("1 NAME Martin", "4 NAME Martin"), "I1"),
    /level/,
  );
});

test("import allocates highest index plus one, preserves entries and blocks a second import", async (t) => {
  const options = await fixture(t);
  const file = path.join(options.personsDir, "persons-TM.json");
  const existing = {
    TM0012_existing: { fullName: "Existing", custom: { retained: true } },
    TM0002_old: {},
  };
  await writeFile(file, JSON.stringify(existing));
  const result = await importGedcomPerson(options);
  assert.equal(result.personKey, "TM0013_martin-verner-gustavsson-1931");
  const entries = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(entries.TM0012_existing, existing.TM0012_existing);
  assert.deepEqual(entries[result.personKey], {
    ...result.entry,
    calc_display_name: "Martin Verner Gustavsson",
  });
  const saved = await readFile(file, "utf8");
  await assert.rejects(importGedcomPerson(options), /Possible duplicate.*GEDCOM ID/);
  assert.equal(await readFile(file, "utf8"), saved);
});

test("changed GEDCOM IDs and WikiTree duplicates are detected in other person files", async (t) => {
  const options = await fixture(t);
  const other = path.join(options.personsDir, "persons-NF.json");
  await writeFile(
    other,
    JSON.stringify({
      NF0001_existing: {
        fullName: "  MARTIN   Verner* Gustavsson ",
        yearOfBirth: "1931",
        gedcomId: "old",
      },
    }),
  );
  await assert.rejects(importGedcomPerson(options), /NF0001_existing.*name and birth year/);
  await writeFile(other, JSON.stringify({ NF0001_existing: { wikitreeId: "Example-1" } }));
  await assert.rejects(importGedcomPerson({ ...options, wikiTreeId: "example-1" }), /WikiTree ID/);
  await writeFile(other, JSON.stringify({ NF0001_existing: { gedcomId: "@I1@" } }));
  await assert.rejects(importGedcomPerson(options), /GEDCOM ID/);
  assert.equal(await readFile(path.join(options.personsDir, "persons-TM.json"), "utf8"), "{}");
});

test("missing IDs and malformed person files stop without writing or calling WikiTree", async (t) => {
  const options = await fixture(t);
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    throw new Error("Must not call API");
  };
  await assert.rejects(
    importGedcomPerson({ ...options, gedcomId: "I99", wikiTreeId: "Example-1" }),
    /was not found/,
  );
  await writeFile(path.join(options.personsDir, "persons-CU.json"), "{bad");
  await assert.rejects(importGedcomPerson(options), /Invalid JSON/);
  assert.equal(await readFile(path.join(options.personsDir, "persons-TM.json"), "utf8"), "{}");
});

test("WikiTree enrichment completes before creation and API failures leave files unchanged", async (t) => {
  const options = await fixture(t);
  const file = path.join(options.personsDir, "persons-TM.json");
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => new Response(null, { status: 429 });
  await assert.rejects(importGedcomPerson({ ...options, wikiTreeId: "Example-1" }), /HTTP 429/);
  assert.equal(await readFile(file, "utf8"), "{}");
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify([
        {
          status: 0,
          person: { FirstName: "Martin", RealName: "Verner", LastNameAtBirth: "Gustavsson" },
        },
      ]),
    );
  const result = await importGedcomPerson({ ...options, wikiTreeId: "Example-1" });
  const entry = JSON.parse(await readFile(file, "utf8"))[result.personKey];
  assert.equal(entry.wikitreeId, "Example-1");
  assert.equal(entry.wt_proper_name, "Martin");
  assert.equal(entry.calc_display_name, "Verner Gustavsson");
  assert.equal(entry.fullName, "Martin Verner Gustavsson");
  assert.equal(entry.yearOfBirth, 1931);
});

test("CLI imports from explicit paths and exits unsuccessfully for a missing person", async (t) => {
  const options = await fixture(t);
  const exec = promisify(execFile);
  const args = ["@I1@", "TM", "--gedcom", options.gedcomFile, "--persons", options.personsDir];
  const result = await exec(process.execPath, ["src/gedcom-import.ts", ...args]);
  assert.match(result.stdout, /Created TM0001_martin-verner-gustavsson-1931/);
  await assert.rejects(
    exec(process.execPath, [
      "dist/gedcom-import.js",
      "@I99@",
      "TM",
      "--gedcom",
      options.gedcomFile,
      "--persons",
      options.personsDir,
    ]),
    /was not found/,
  );
});
