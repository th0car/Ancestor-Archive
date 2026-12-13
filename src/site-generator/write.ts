import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ArchiveLayout } from "../config";
import type { PersonLookupEntry, PersonPageRecord, PhotoRecord } from "./types";
import { personPageFileName, photoPageFileName } from "./names";
import { createRenderer } from "./render";

export function createSiteWriter(layout: ArchiveLayout) {
  const {
    renderRootPage,
    renderPhotoListPage,
    renderPersonListPage,
    renderPhotoPage,
    renderPersonPage,
  } = createRenderer(layout);
  async function writeSite(
    outputDir: string,
    photos: PhotoRecord[],
    personPages: PersonPageRecord[],
    personLookup: Map<string, PersonLookupEntry>,
  ): Promise<void> {
    await writeFile(
      path.join(outputDir, "index.html"),
      renderRootPage(photos, personPages),
      "utf8",
    );

    const photosListDir = path.join(outputDir, layout.sitePhotos);
    await mkdir(photosListDir, { recursive: true });
    await writeFile(path.join(photosListDir, "index.html"), renderPhotoListPage(photos), "utf8");

    const peopleListDir = path.join(outputDir, layout.sitePeople);
    await mkdir(peopleListDir, { recursive: true });
    await writeFile(
      path.join(peopleListDir, "index.html"),
      renderPersonListPage(personPages, personLookup),
      "utf8",
    );

    for (const photo of photos) {
      const photoPagePath = path.join(photosListDir, photoPageFileName(photo.imageId));
      await writeFile(
        photoPagePath,
        renderPhotoPage(outputDir, photo, personPages, personLookup),
        "utf8",
      );
    }

    for (const person of personPages) {
      const personPagePath = path.join(peopleListDir, personPageFileName(person.personId));
      await writeFile(personPagePath, renderPersonPage(outputDir, person, personLookup), "utf8");
    }
  }
  return { writeSite };
}
