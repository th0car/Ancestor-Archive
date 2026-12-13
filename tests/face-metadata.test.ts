import test from "node:test";
import assert from "node:assert/strict";
import { extractFaceRegions } from "../src/collage/metadata.ts";
import { layoutFaces } from "../src/collage/geometry.ts";
import { reviewFaceTags } from "../src/gui/face-tags.ts";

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

test("face review identifies names and formats and marks unsupported tags", () => {
  const review = reviewFaceTags({
    "XMP-mwg-rs:RegionInfo": { RegionList: [{ Name: "Alice" }, {}] },
    "XMP-MP:RegionInfoMP": { Regions: [{ PersonDisplayName: "Bob" }] },
    "XMP-iptcExt:PersonInImage": ["Carol", "Dave"],
    "XMP-custom:FaceName": "Eve",
    "XMP-dc:Title": "Not a face tag",
    warnings: ["Synthetic warning"],
  });
  const byTag = new Map(review.groups.map((group) => [group.tag, group]));
  assert.deepEqual(byTag.get("XMP-mwg-rs:RegionInfo")?.names, ["Alice"]);
  assert.deepEqual(byTag.get("XMP-MP:RegionInfoMP")?.names, ["Bob"]);
  assert.deepEqual(byTag.get("XMP-iptcExt:PersonInImage")?.names, ["Carol", "Dave"]);
  assert.deepEqual(byTag.get("XMP-custom:FaceName")?.names, ["Eve"]);
  assert.equal(byTag.get("XMP-MP:RegionInfoMP")?.removed, true);
  assert.equal(byTag.get("XMP-custom:FaceName")?.removed, false);
  assert.equal(byTag.has("XMP-dc:Title"), false);
  assert.deepEqual(review.warnings, ["Synthetic warning"]);
});
