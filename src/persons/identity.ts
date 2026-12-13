export const PERSON_PREFIXES = ["TM", "TF", "NM", "NF", "EX", "CU"] as const;

export function canonicalPersonId(value: string): string {
  return value.trim().split("_")[0].toUpperCase();
}
