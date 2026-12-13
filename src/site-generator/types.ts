export interface CliOptions {
  photosRoot: string;
  outputDir: string;
  personsDir?: string;
  copyConcurrency?: number;
}

export interface CollagePersonEntry {
  personId: string;
  name?: string;
  thumbFile: string;
}

export interface CollageDataFile {
  imageId: string;
  collageFile: string;
  people: CollagePersonEntry[];
  title?: string | null;
  description?: string | null;
  placeCity?: string | null;
  placeSubLocation?: string | null;
  placeCountry?: string | null;
  owner?: string | null;
  ownerEmail?: string | null;
}

export interface PhotoRecord {
  imageId: string;
  sourceDir: string;
  sourceRelativeDir: string;
  imageFile: string;
  photoThumbFile: string;
  collageData: CollageDataFile;
  people: ResolvedPersonLink[];
}

export interface ResolvedPersonLink {
  personId: string;
  thumbFile: string;
  photoImageId: string;
  photoPageFile: string;
}

export interface PersonPageRecord {
  personId: string;
  photos: PersonPhotoLink[];
}

export interface PersonPhotoLink {
  imageId: string;
  sourceRelativeDir: string;
  photoPageFile: string;
  thumbFile: string;
  photoThumbFile: string;
  title?: string;
}

export interface IssueCollector {
  warnings: string[];
}

export interface PersonLookupEntry {
  fullName?: string;
  yearOfBirth?: number;
  placeOfBirth?: string;
  wikitreeId?: string;
  mainImage?: string;
  gedcomId?: string;
  calc_display_name?: string;

  wt_preferred_name?: string;
  wt_proper_name?: string;
  wt_middle_name?: string;
  wt_other_nicknames?: string;
  wt_last_name?: string;
  wt_current_name?: string;
}
