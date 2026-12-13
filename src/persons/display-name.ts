import type { PersonEntry } from "./types.ts";

export function calculateDisplayName(entry: PersonEntry): string {
  const preferred =
    typeof entry.wt_preferred_name === "string" ? entry.wt_preferred_name.trim() : "";
  const proper = typeof entry.wt_proper_name === "string" ? entry.wt_proper_name.trim() : "";
  const birthLastName = typeof entry.wt_last_name === "string" ? entry.wt_last_name.trim() : "";
  const currentLastName =
    typeof entry.wt_current_name === "string" ? entry.wt_current_name.trim() : "";
  const fullName = typeof entry.fullName === "string" ? entry.fullName.trim() : "";
  const firstName = preferred || proper || fullName;

  if (currentLastName) {
    const namesDiffer =
      birthLastName && birthLastName.toLocaleLowerCase() !== currentLastName.toLocaleLowerCase();
    if (!namesDiffer) {
      return [firstName, currentLastName].filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
    }
    return [firstName, ` (${birthLastName})`, currentLastName]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim();
  }
  if (!preferred && !proper && !birthLastName && !currentLastName) return fullName;
  return [firstName, birthLastName].filter(Boolean).join(" ").trim();
}
