import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

test("metadata scripts fail when ExifTool cannot verify a write", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ancestor-script-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const bin = path.join(root, "bin");
  await mkdir(bin);
  await writeFile(
    path.join(bin, "exiftool"),
    '#!/bin/sh\nif [ "$1" = "-overwrite_original" ]; then exit 0; fi\nexit 1\n',
    { mode: 0o755 },
  );
  const jpg = path.join(root, "00001.jpg");
  await writeFile(jpg, "image");
  await writeFile(path.join(root, "00001.tif"), "image");
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` };
  await assert.rejects(
    exec(path.join(process.cwd(), "scripts/delete-face-region-metadata"), [jpg], { env }),
    /Failed to read/,
  );
  await assert.rejects(
    exec(path.join(process.cwd(), "scripts/metadata-copy-to-tif"), [root], { env }),
    /Failed to read/,
  );
  await writeFile(
    path.join(bin, "exiftool"),
    '#!/bin/sh\nif [ "$3" = "-XMP-iptcExt:PersonInImage" ]; then echo "Person"; fi\nexit 0\n',
  );
  await assert.rejects(
    exec(path.join(process.cwd(), "scripts/delete-face-region-metadata"), [jpg], { env }),
    (error: unknown) => {
      if (!(error instanceof Error) || !("stdout" in error) || typeof error.stdout !== "string") {
        return false;
      }
      assert.match(error.stdout, /PersonInImage still present/);
      return true;
    },
  );
});
