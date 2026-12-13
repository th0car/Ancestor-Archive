import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PERSON_PREFIXES } from "../src/persons/identity.ts";
import { findPersonByWikiTreeId, updateAllPersons } from "../src/persons/store.ts";
import { applyWikiTreeProfile, fetchWikiTreeProfile } from "../src/persons/wikitree.ts";

const exec = promisify(execFile);

test("WikiTree updates retain existing fields and calculate the display name", () => {
  const entry = { wt_preferred_name: "Existing", wt_middle_name: "", fullName: "Original" };
  applyWikiTreeProfile(entry, {
    RealName: "API Name",
    FirstName: "Proper",
    MiddleName: "API Middle",
    LastNameAtBirth: "Birth",
    LastNameCurrent: "Current",
  });
  assert.deepEqual(entry, {
    fullName: "Original",
    wt_preferred_name: "Existing",
    wt_middle_name: "",
    wt_proper_name: "Proper",
    wt_last_name: "Birth",
    wt_current_name: "Current",
    calc_display_name: "Existing (Birth) Current",
  });
});

test("invalid person files are reported before bulk updates modify earlier files", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-persons-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  for (const prefix of PERSON_PREFIXES) {
    const data = prefix === "TM" ? { TM0001_example: { fullName: "Example" } } : {};
    await writeFile(path.join(root, `persons-${prefix}.json`), JSON.stringify(data));
  }
  const first = path.join(root, "persons-TM.json");
  const original = await readFile(first, "utf8");
  await writeFile(path.join(root, "persons-TF.json"), "{bad json");
  await assert.rejects(updateAllPersons(root), /Invalid JSON/);
  assert.equal(await readFile(first, "utf8"), original);
  await assert.rejects(findPersonByWikiTreeId(root, "Missing-1"), /Invalid JSON/);
});

test("WikiTree rejects invalid response fields", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () =>
    new Response(JSON.stringify([{ status: 0, person: { FirstName: 42 } }]), { status: 200 });
  await assert.rejects(fetchWikiTreeProfile("Test-1"), /Invalid WikiTree field FirstName/);
  globalThis.fetch = async () =>
    new Response(JSON.stringify([{ status: 0, person: { FirstName: null } }]), { status: 200 });
  assert.equal((await fetchWikiTreeProfile("Test-1")).FirstName, null);
});

test("WikiTree requests identify the app and report rate limits without retrying", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let requests = 0;
  globalThis.fetch = async (input) => {
    requests++;
    const url = new URL(input.toString());
    assert.equal(url.searchParams.get("appId"), "AncestorArchive");
    assert.equal(url.searchParams.get("key"), "Test-1");
    return new Response(null, { status: 429, headers: { "Retry-After": "120" } });
  };
  await assert.rejects(fetchWikiTreeProfile("Test-1"), /rate-limited.*HTTP 429.*Retry-After: 120/u);
  assert.equal(requests, 1);
});

test("person and WikiTree ID commands update the same record without replacing existing fields", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-wikitree-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = path.join(root, "persons-TM.json");
  await writeFile(
    file,
    JSON.stringify({
      TM0001_example: {
        fullName: "Example",
        wikitreeId: "Example-1",
        wt_preferred_name: "Existing",
      },
    }),
  );
  const mock = path.join(root, "mock-fetch.cjs");
  await writeFile(
    mock,
    `
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => [{ status: 0, person: {
        RealName: "API Name", FirstName: "Proper", LastNameAtBirth: "Birth", LastNameCurrent: "Current"
      }}]
    });
  `,
  );
  const source = path.join(process.cwd(), "src/wikitree-update.ts");
  const compiled = path.join(process.cwd(), "dist/wikitree-update.js");
  await exec(process.execPath, ["-r", mock, source, "--person", "TM0001", root]);
  await exec(process.execPath, ["-r", mock, compiled, "--wikitree", "Example-1", root]);
  const result = JSON.parse(await readFile(file, "utf8"));
  assert.equal(result.TM0001_example.wt_preferred_name, "Existing");
  assert.equal(result.TM0001_example.wt_proper_name, "Proper");
  assert.equal(result.TM0001_example.calc_display_name, "Existing (Birth) Current");
});
