import test from "node:test";
import assert from "node:assert/strict";
import { extractFaceRegions } from "../src/collage/metadata.ts";
import { layoutFaces } from "../src/collage/geometry.ts";

test("face coordinates accept zero but reject malformed or out-of-range values", () => {
  const region = (area: object) => ({
    RegionInfo: { RegionList: [{ Name: "Example", Area: area }] },
  });
  assert.equal(extractFaceRegions(region({ X: 0, Y: 0, W: 0.2, H: 0.2 }))[0].Area.x, 0);
  assert.throws(
    () => extractFaceRegions(region({ X: "0.5bad", Y: 0, W: 0.2, H: 0.2 })),
    /Invalid face region x/,
  );
  assert.throws(
    () => extractFaceRegions(region({ X: 0.5, Y: 0, W: 0, H: 0.2 })),
    /Invalid face region width/,
  );
  assert.throws(
    () => extractFaceRegions(region({ X: 1.1, Y: 0, W: 0.2, H: 0.2 })),
    /Invalid face region x/,
  );
});

test("face regions too small for the image fail before rendering", () => {
  const regions = [{ Name: "Example", Area: { x: 0.5, y: 0.5, w: 0.001, h: 0.1 } }];
  assert.throws(() => layoutFaces(regions, 100, 100, "standard", () => 10), /too small to crop/);
});
