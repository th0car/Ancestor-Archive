import { createHash } from "node:crypto";

interface FaceTagGroup {
  tag: string;
  format: string;
  names: string[];
  value: unknown;
  removed: boolean;
}

function namesIn(value: unknown, key = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => namesIn(item, key));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([name, item]) => namesIn(item, name));
  }
  if (
    typeof value === "string" &&
    /^(?:name|regionnames?|facenames?|personnames?|facepersonname|persondisplayname|regionpersondisplayname|personinimage)$/iu.test(
      key,
    )
  ) {
    return value.trim() ? [value] : [];
  }
  return [];
}

export function reviewFaceTags(metadata: unknown): {
  groups: FaceTagGroup[];
  warnings: string[];
  revision: string;
} {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("Invalid image metadata");
  }
  const entries = Object.entries(metadata);
  const warnings = entries.flatMap(([key, value]) => {
    if (key !== "warnings" && !/^exiftool(?::copy\d+)?:warning$/iu.test(key)) return [];
    return (Array.isArray(value) ? value : [value]).filter(
      (warning): warning is string => typeof warning === "string" && warning.length > 0,
    );
  });
  const groups = entries
    .filter(([tag]) => /region|face|personinimage/iu.test(tag))
    .map(([tag, value]) => {
      const lower = tag.replace(/:copy\d+:/giu, ":").toLowerCase();
      const format = lower.startsWith("xmp-mwg-rs:")
        ? "MWG regions (XMP-mwg-rs)"
        : lower.startsWith("xmp-mp:")
          ? "Microsoft Photo regions (XMP-MP)"
          : lower === "xmp-iptcext:personinimage"
            ? "IPTC Extension person names (XMP-iptcExt)"
            : tag.includes(":")
              ? tag.slice(0, tag.indexOf(":"))
              : "Other metadata";
      const removed =
        lower.endsWith(":regioninfo") ||
        lower === "xmp-mp:regioninfomp" ||
        lower === "xmp-iptcext:personinimage";
      const nameKey = tag.slice(tag.lastIndexOf(":") + 1);
      return { tag, format, names: namesIn(value, nameKey), value, removed };
    })
    .sort((a, b) => a.tag.localeCompare(b.tag));
  const revision = createHash("sha256").update(JSON.stringify({ groups, warnings })).digest("hex");
  return { groups, warnings, revision };
}
