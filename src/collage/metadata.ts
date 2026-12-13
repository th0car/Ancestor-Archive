import { ExifTool } from "exiftool-vendored";
import type { FaceRegion, ImageMetadata } from "./types";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function ownerText(value: unknown): string | null {
  if (!Array.isArray(value)) return text(value);
  return (
    value
      .filter((item): item is string => typeof item === "string" && item.length > 0)
      .join(", ") || null
  );
}

function coordinate(value: unknown, field: string, name: string, positive = false): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1 || (positive && parsed === 0)) {
    throw new Error(`Invalid face region ${field} for ${name}: ${String(value)}`);
  }
  return parsed;
}

export function extractFaceRegions(metadata: unknown): FaceRegion[] {
  const tags = record(metadata);
  const regionList = record(tags.RegionInfo).RegionList;
  console.log("Available metadata keys:", Object.keys(tags));
  console.log("RegionInfo:", tags.RegionInfo);
  console.log("XMP data:", tags["XML:XMP"]);
  console.log("Searching for face region metadata...");
  if (regionList === undefined || (Array.isArray(regionList) && regionList.length === 0)) {
    console.log("No regions found in standard metadata fields");
    return [];
  }
  if (!Array.isArray(regionList)) throw new Error("Invalid face region list in image metadata");

  console.log("Found RegionInfo.RegionList data");
  return regionList.flatMap((value: unknown) => {
    const region = record(value);
    if (region.Type && region.Type !== "Face") return [];
    const area = record(region.Area);
    const name = text(region.Name) ?? "Unknown";
    return [
      {
        Name: name,
        Area: {
          x: coordinate(area.X ?? area.x, "x", name),
          y: coordinate(area.Y ?? area.y, "y", name),
          w: coordinate(area.W ?? area.w, "width", name, true),
          h: coordinate(area.H ?? area.h, "height", name, true),
        },
      },
    ];
  });
}

export function extractImageMetadata(
  metadata: unknown,
  faceRegions: FaceRegion[],
): {
  imageMeta: ImageMetadata;
  ok: boolean;
  skipPeople: boolean;
} {
  const tags = record(metadata);
  let title = text(tags["dc:title"]) ?? text(tags.Title);
  if (!title) {
    console.warn("WARN: dc:title is missing or empty. Trying photoshop:Headline...");
    title = text(tags["photoshop:Headline"]) ?? text(tags.Headline);
    if (!title)
      console.error("ERROR: title not found in dc:title or photoshop:Headline. Aborting.");
  }

  let owner = ownerText(tags["xmpRights:Owner"]) ?? ownerText(tags.Owner);
  if (!owner) {
    console.warn("WARN: xmpRights:Owner is missing or empty. Trying photoshop:Source...");
    owner = text(tags["photoshop:Source"]) ?? text(tags.Source);
    if (!owner)
      console.error("ERROR: owner not found in xmpRights:Owner or photoshop:Source. Aborting.");
  }

  const ownerEmail =
    text(record(tags.CreatorContactInfo).CiEmailWork) ??
    text(record(tags["Iptc4xmpCore:CreatorContactInfo"]).CiEmailWork);
  const description =
    text(tags["dc:description"]) ??
    text(tags.Description) ??
    text(tags["Caption-Abstract"]) ??
    text(tags.Caption);
  const placeCity = text(tags.City) ?? text(tags["Iptc4xmpCore:City"]);
  const placeSubLocation =
    text(tags["Sub-location"]) ?? text(tags.Location) ?? text(tags["Iptc4xmpCore:Location"]);
  const placeCountry =
    text(tags["Country-PrimaryLocationName"]) ?? text(tags["Iptc4xmpCore:CountryName"]);
  if (!ownerEmail)
    console.warn("WARN: Missing field: ownerEmail (Iptc4xmpCore:CreatorContactInfo CiEmailWork)");
  if (!description) console.warn("WARN: Missing field: description (dc:description)");
  if (!placeCity) console.warn("WARN: Missing field: placeCity (Iptc4xmpCore:City)");
  if (!placeSubLocation)
    console.warn("WARN: Missing field: placeSubLocation (Iptc4xmpCore:Location)");
  if (!placeCountry) console.warn("WARN: Missing field: placeCountry (Iptc4xmpCore:CountryName)");
  const skipPeople = faceRegions.length === 0;
  if (skipPeople)
    console.warn("WARN: No face tags / persons found. Skipping per-person thumbnails.");
  return {
    imageMeta: {
      title,
      description,
      rights: text(tags.Rights),
      placeCity,
      placeSubLocation,
      placeCountry,
      owner,
      ownerEmail,
    },
    ok: Boolean(title && owner),
    skipPeople,
  };
}

export async function readImageMetadata(inputPath: string): Promise<{
  imageMeta: ImageMetadata;
  faceRegions: FaceRegion[];
  skipPeople: boolean;
}> {
  const exiftool = new ExifTool();
  let metadata: unknown;
  try {
    metadata = await exiftool.read(inputPath);
  } finally {
    await exiftool.end();
  }
  const faceRegions = extractFaceRegions(metadata);
  const { imageMeta, ok, skipPeople } = extractImageMetadata(metadata, faceRegions);
  if (!ok) throw new Error("Required image metadata is missing.");
  return { imageMeta, faceRegions, skipPeople };
}
