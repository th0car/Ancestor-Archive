export interface PersonEntry {
  [key: string]: unknown;
  wikitreeId?: string;
}

export interface PersonMatch {
  filePath: string;
  personKey: string;
  personId: string;
  entry: PersonEntry;
}

export interface WikiTreeProfile {
  RealName?: string | null;
  FirstName?: string | null;
  MiddleName?: string | null;
  Nicknames?: string | null;
  LastNameAtBirth?: string | null;
  LastNameCurrent?: string | null;
}
