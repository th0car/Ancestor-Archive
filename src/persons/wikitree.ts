import { calculateDisplayName } from "./display-name.ts";
import type { PersonEntry, WikiTreeProfile } from "./types.ts";

export async function fetchWikiTreeProfile(wikiTreeId: string): Promise<WikiTreeProfile> {
  const url = new URL("https://api.wikitree.com/api.php");
  url.searchParams.set("appId", "AncestorArchive");
  url.searchParams.set("action", "getPerson");
  url.searchParams.set("key", wikiTreeId);
  url.searchParams.set(
    "fields",
    "RealName,FirstName,MiddleName,Nicknames,LastNameAtBirth,LastNameCurrent",
  );
  url.searchParams.set("resolveRedirect", "1");
  const response = await fetch(url);
  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    const wait = retryAfter && /^\d+$/u.test(retryAfter) ? `${retryAfter} seconds` : retryAfter;
    throw new Error(
      `WikiTree rate-limited the request (HTTP 429). Wait and try again.${wait ? ` Retry-After: ${wait}.` : ""}`,
    );
  }
  if (!response.ok) throw new Error(`WikiTree API returned HTTP ${response.status}`);
  const parsed: unknown = await response.json();
  if (
    !Array.isArray(parsed) ||
    !parsed[0] ||
    typeof parsed[0] !== "object" ||
    Array.isArray(parsed[0])
  ) {
    throw new Error(`Unexpected WikiTree response for ${wikiTreeId}`);
  }
  const result: Record<string, unknown> = parsed[0];
  if (result.status !== undefined && result.status !== 0) {
    throw new Error(`WikiTree API returned status ${result.status} for ${wikiTreeId}`);
  }
  const profile = result.person ?? result.profile;
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    throw new Error(`No profile returned for ${wikiTreeId}`);
  }
  const values = profile as Record<string, unknown>;
  for (const field of [
    "RealName",
    "FirstName",
    "MiddleName",
    "Nicknames",
    "LastNameAtBirth",
    "LastNameCurrent",
  ]) {
    if (
      values[field] !== undefined &&
      values[field] !== null &&
      typeof values[field] !== "string"
    ) {
      throw new Error(`Invalid WikiTree field ${field} for ${wikiTreeId}`);
    }
  }
  return values as WikiTreeProfile;
}

export function applyWikiTreeProfile(entry: PersonEntry, profile: WikiTreeProfile): void {
  const fields: ReadonlyArray<readonly [string, keyof WikiTreeProfile]> = [
    ["wt_proper_name", "FirstName"],
    ["wt_middle_name", "MiddleName"],
    ["wt_other_nicknames", "Nicknames"],
    ["wt_preferred_name", "RealName"],
    ["wt_last_name", "LastNameAtBirth"],
    ["wt_current_name", "LastNameCurrent"],
  ];
  for (const [target, source] of fields) {
    if (!Object.hasOwn(entry, target) && profile[source] !== undefined) {
      entry[target] = profile[source];
    }
  }
  entry.calc_display_name = calculateDisplayName(entry);
}
