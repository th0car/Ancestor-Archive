export type CoordinateSystem = "digikam" | "xnview" | "standard";

export interface FaceRegion {
  Name: string;
  Area: { x: number; y: number; w: number; h: number };
}

export interface FaceLayoutItem {
  region: FaceRegion;
  safeX: number;
  safeY: number;
  safeFaceW: number;
  safeFaceH: number;
  displayFaceW: number;
  displayFaceH: number;
  slotWidth: number;
}

export interface ImageMetadata {
  title: string | null;
  description: string | null;
  rights: string | null;
  placeCity: string | null;
  placeSubLocation: string | null;
  placeCountry: string | null;
  owner: string | null;
  ownerEmail: string | null;
}

export interface CollageDataPerson {
  personId: string;
  name: string;
  thumbFile: string;
}

export interface CollageData extends Omit<ImageMetadata, "rights"> {
  imageId: string;
  collageFile: string;
  people: CollageDataPerson[];
}
