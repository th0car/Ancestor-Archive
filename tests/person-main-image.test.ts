import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { resolveMainImageSource } from "../src/person-main-image.ts";

test("resolves a main image only from the matching prefix folder", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-archive-"));
  const personsDir = path.join(root, "persons");
  await mkdir(path.join(personsDir, "TM_MainImages"), { recursive: true });
  const filePath = path.join(personsDir, "TM_MainImages", "TM0002_axel-jonsson-1904.jpg");
  await writeFile(filePath, "image");

  const resolved = await resolveMainImageSource(
    personsDir,
    "TM0002",
    "TM0002_axel-jonsson-1904.jpg",
  );
  assert.equal(resolved, filePath);
});

test("rejects a main image that exists in a different _MainImages folder", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-archive-"));
  const personsDir = path.join(root, "persons");
  await mkdir(path.join(personsDir, "TM_MainImages"), { recursive: true });
  await mkdir(path.join(personsDir, "TF_MainImages"), { recursive: true });
  await writeFile(path.join(personsDir, "TF_MainImages", "TM0002_axel-jonsson-1904.jpg"), "image");

  const resolved = await resolveMainImageSource(
    personsDir,
    "TM0002",
    "TM0002_axel-jonsson-1904.jpg",
  );
  assert.equal(resolved, null);
});

test("rejects a main image in the wrong prefix folder", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-archive-"));
  const personsDir = path.join(root, "persons");
  await mkdir(path.join(personsDir, "TM_MainImages"), { recursive: true });
  await mkdir(path.join(personsDir, "TF_MainImages"), { recursive: true });
  await writeFile(path.join(personsDir, "TF_MainImages", "TM0002_axel-jonsson-1904.jpg"), "image");

  const resolved = await resolveMainImageSource(
    personsDir,
    "TM0002",
    "TM0002_axel-jonsson-1904.jpg",
  );
  assert.equal(resolved, null);
});

test("supports any person prefix dynamically", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-archive-"));
  const personsDir = path.join(root, "persons");
  await mkdir(path.join(personsDir, "ZZ_MainImages"), { recursive: true });
  const filePath = path.join(personsDir, "ZZ_MainImages", "ZZ9999_example.jpg");
  await writeFile(filePath, "image");

  const resolved = await resolveMainImageSource(personsDir, "ZZ9999", "ZZ9999_example.jpg");
  assert.equal(resolved, filePath);
});
