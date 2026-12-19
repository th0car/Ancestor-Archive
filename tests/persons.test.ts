import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fsPromises, { access, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PERSON_PREFIXES } from "../src/persons/identity.ts";
import { findPersonByWikiTreeId, updateAllPersons } from "../src/persons/store.ts";
import { applyWikiTreeProfile, fetchWikiTreeProfile } from "../src/persons/wikitree.ts";
import { listPeople, savePerson } from "../src/persons/edit.ts";

const exec = promisify(execFile);

async function renameFixture(t: test.TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-person-rename-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const original = {
    fullName: "Original",
    yearOfBirth: 1900,
    wikitreeId: "Example-1",
    mainImage: "original.jpg",
    custom: { retained: true },
  };
  await writeFile(
    path.join(root, "persons-TM.json"),
    JSON.stringify({
      TM0001_original: original,
      TM0002_other: { fullName: "Other" },
    }),
  );
  await writeFile(
    path.join(root, "persons-TF.json"),
    '{\n  "TF0002_other": {"fullName":"Target"}\n}\n',
  );
  const people = await listPeople(root);
  const request = {
    key: "TM0003_renamed",
    originalKey: "TM0001_original",
    isNew: false,
    expectedRevision: people.revisions.TM,
    targetExpectedRevision: people.revisions.TF,
    values: { fullName: "Renamed" },
  };
  return { root, original, request };
}

test("person keys can change their suffix, number and prefix while retaining unedited fields", async (t) => {
  const { root, original, request } = await renameFixture(t);
  await savePerson(root, { ...request, key: "TM0001_new-suffix" });
  let entries = JSON.parse(await readFile(path.join(root, "persons-TM.json"), "utf8"));
  assert.equal(Object.hasOwn(entries, request.originalKey), false);
  assert.deepEqual(entries["TM0001_new-suffix"], {
    ...original,
    fullName: "Renamed",
    calc_display_name: "Renamed",
  });
  await savePerson(root, {
    ...request,
    originalKey: "TM0001_new-suffix",
    expectedRevision: (await listPeople(root)).revisions.TM,
  });
  entries = JSON.parse(await readFile(path.join(root, "persons-TM.json"), "utf8"));
  assert.equal(Object.hasOwn(entries, "TM0001_new-suffix"), false);
  assert.deepEqual(entries.TM0002_other, { fullName: "Other" });
  await savePerson(root, {
    ...request,
    key: "TF0003_moved",
    originalKey: request.key,
    expectedRevision: (await listPeople(root)).revisions.TM,
  });
  entries = JSON.parse(await readFile(path.join(root, "persons-TM.json"), "utf8"));
  assert.equal(Object.hasOwn(entries, request.key), false);
  const target = JSON.parse(await readFile(path.join(root, "persons-TF.json"), "utf8"));
  assert.deepEqual(target.TF0003_moved, {
    ...original,
    fullName: "Renamed",
    calc_display_name: "Renamed",
  });
  assert.deepEqual(target.TF0002_other, { fullName: "Target" });
});

test("renaming rejects collisions, missing originals and stale file revisions without changing files", async (t) => {
  const { root, request } = await renameFixture(t);
  const source = await readFile(path.join(root, "persons-TM.json"), "utf8");
  const targetFile = path.join(root, "persons-TF.json");
  const target = await readFile(targetFile, "utf8");
  for (const key of ["TM0002_collision", "TF0002_collision"]) {
    await assert.rejects(savePerson(root, { ...request, key }), /already exists/);
  }
  await assert.rejects(
    savePerson(root, { ...request, originalKey: "TM0099_missing" }),
    /not found/,
  );
  await assert.rejects(savePerson(root, { ...request, expectedRevision: "stale" }), /changed/);
  await assert.rejects(
    savePerson(root, { ...request, key: "TF0003_moved", targetExpectedRevision: "stale" }),
    /target person file changed/,
  );
  assert.equal(await readFile(path.join(root, "persons-TM.json"), "utf8"), source);
  assert.equal(await readFile(targetFile, "utf8"), target);
  await rm(targetFile);
  await symlink(path.join(root, "persons-TM.json"), targetFile);
  await assert.rejects(
    savePerson(root, {
      ...request,
      key: "TF0003_moved",
      targetExpectedRevision: (await listPeople(root)).revisions.TF,
    }),
    /symlinked/,
  );
  assert.equal(await readFile(path.join(root, "persons-TM.json"), "utf8"), source);
});

test("prefix changes can create a missing destination file", async (t) => {
  const { root, request } = await renameFixture(t);
  await savePerson(root, { ...request, key: "NF0001_moved", targetExpectedRevision: "missing" });
  const entries = JSON.parse(await readFile(path.join(root, "persons-NF.json"), "utf8"));
  assert.equal(entries.NF0001_moved.fullName, "Renamed");
  assert.equal(
    Object.hasOwn(
      JSON.parse(await readFile(path.join(root, "persons-TM.json"), "utf8")),
      request.originalKey,
    ),
    false,
  );
});

test("failed source removal restores the destination; rollback failures are explicitly reported", async (t) => {
  const { root, request } = await renameFixture(t);
  const sourceFile = path.join(root, "persons-TM.json");
  const targetFile = path.join(root, "persons-TF.json");
  const source = await readFile(sourceFile, "utf8");
  const target = await readFile(targetFile, "utf8");
  const originalRename = fsPromises.rename;
  let failRollback = false;
  let targetWrites = 0;
  t.mock.method(fsPromises, "rename", async (from, to) => {
    if (to === sourceFile) throw new Error("Source write failed");
    if (to === targetFile && ++targetWrites > 1 && failRollback)
      throw new Error("Rollback write failed");
    return originalRename(from, to);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  await assert.rejects(
    savePerson(root, { ...request, key: "TF0003_moved" }),
    /Source write failed/,
  );
  assert.equal(await readFile(sourceFile, "utf8"), source);
  assert.equal(await readFile(targetFile, "utf8"), target);
  await assert.rejects(
    savePerson(root, { ...request, key: "NF0001_moved", targetExpectedRevision: "missing" }),
    /Source write failed/,
  );
  await assert.rejects(access(path.join(root, "persons-NF.json")), { code: "ENOENT" });
  assert.equal(await readFile(sourceFile, "utf8"), source);
  failRollback = true;
  targetWrites = 0;
  await assert.rejects(
    savePerson(root, { ...request, key: "TF0003_moved" }),
    /Restoring.*Rollback write failed.*Review both person files/,
  );
  assert.equal(await readFile(sourceFile, "utf8"), source);
  assert.equal(JSON.parse(await readFile(targetFile, "utf8")).TF0003_moved.fullName, "Renamed");
});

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
