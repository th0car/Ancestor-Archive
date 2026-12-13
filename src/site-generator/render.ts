import { escapeAttribute, escapeHtml, renderDocument } from "./html";
import path from "node:path";
import type { ArchiveLayout } from "../config";
import type { PersonLookupEntry, PersonPageRecord, PhotoRecord } from "./types";
import { personPageFileName, photoPageFileName } from "./names";

export function createRenderer(layout: ArchiveLayout) {
  function renderRootPage(photos: PhotoRecord[], personPages: PersonPageRecord[]): string {
    return renderDocument(
      "Ancestor Archive",
      `
      <main class="hero">
        <p class="eyebrow">Genealogy photo archive</p>
        <h1>Ancestor Archive</h1>
        <p class="lede">
          Browse ${photos.length} photo page(s) and ${personPages.length} person page(s) from a static archive with no JavaScript.
        </p>
        <nav class="primary-nav">
          <a class="button" href="${escapeAttribute(path.posix.join(layout.sitePhotos, "index.html"))}">Browse photos</a>
          <a class="button" href="${escapeAttribute(path.posix.join(layout.sitePeople, "index.html"))}">Browse people</a>
        </nav>
      </main>
    `,
    );
  }

  function renderPhotoListPage(photos: PhotoRecord[]): string {
    const cards = photos
      .map((photo) => {
        const thumbnail = photo.photoThumbFile;
        const photoPage = photoPageFileName(photo.imageId);
        return `
        <article class="card">
          <a class="thumb-link" href="${escapeAttribute(photoPage)}">
            <img src="${escapeAttribute(relativeAssetPath(path.join(layout.sitePhotos, "index.html"), photo.imageId, thumbnail, photo.sourceRelativeDir))}" alt="${escapeAttribute(photo.imageId)} thumbnail" title="${escapeAttribute(photo.collageData.title || photo.imageId)}" />
          </a>
          <div class="card-body">
            <h2><a href="${escapeAttribute(photoPage)}">${escapeHtml(photo.collageData.title || photo.imageId)}</a></h2>
          </div>
        </article>
      `;
      })
      .join("");

    return renderDocument(
      "Photos",
      `
      <main>
        <header class="page-header">
          <p class="eyebrow">Photo list</p>
          <h1>Photos</h1>
          <p>Each entry links to a detail page with the full image and the person thumbnails extracted from collage metadata.</p>
        </header>
        <section class="card-grid">${cards}</section>
      </main>
    `,
    );
  }

  function renderPersonListPage(
    personPages: PersonPageRecord[],
    lookup: Map<string, PersonLookupEntry>,
  ): string {
    const items = personPages
      .map((person) => {
        const meta = lookup.get(person.personId);
        const displayName =
          meta?.calc_display_name?.trim() || meta?.fullName?.trim() || person.personId;
        const mainImage = meta?.mainImage;
        const imageMarkup = mainImage
          ? `<img src="${escapeAttribute(relativePersonAssetPath(path.join(layout.sitePeople, "index.html"), person.personId, mainImage))}" alt="${escapeAttribute(displayName)} thumbnail" />`
          : person.photos[0]?.thumbFile
            ? `<img src="${escapeAttribute(relativeAssetPath(path.join(layout.sitePeople, "index.html"), person.photos[0].imageId, person.photos[0].thumbFile, person.photos[0].sourceRelativeDir))}" alt="${escapeAttribute(displayName)} thumbnail" />`
            : `<span class="empty-thumb">No photo</span>`;

        return `
        <a class="photo-strip-item" href="${escapeAttribute(personPageFileName(person.personId))}">
          ${imageMarkup}
          <span>${escapeHtml(displayName)}</span>
        </a>
      `;
      })
      .join("");

    return renderDocument(
      "People",
      `
      <main>
        <header class="page-header">
          <p class="eyebrow">Person list</p>
          <h1>People</h1>
          <p>Each entry links to a detail page with every photo where the person appears.</p>
        </header>
        <div class="photo-strip">${items}</div>
      </main>
    `,
    );
  }

  function renderPhotoPage(
    outputDir: string,
    photo: PhotoRecord,
    personPages: PersonPageRecord[],
    personLookup: Map<string, PersonLookupEntry>,
  ): string {
    const photoPagePath = path.join(outputDir, layout.sitePhotos, photoPageFileName(photo.imageId));
    const imageSource = relativeAssetPath(
      photoPagePath,
      photo.imageId,
      photo.imageFile,
      photo.sourceRelativeDir,
    );
    const collageSource = relativeAssetPath(
      photoPagePath,
      photo.imageId,
      photo.collageData.collageFile,
      photo.sourceRelativeDir,
    );

    const md = photo.collageData;
    const metaParts: string[] = [];
    if (typeof md.description === "string" && md.description.trim() !== "") {
      metaParts.push(`<p>${escapeHtml(md.description)}</p>`);
    }
    if (typeof md.placeSubLocation === "string" && md.placeSubLocation.trim() !== "") {
      metaParts.push(`<p><strong>Place:</strong> ${escapeHtml(md.placeSubLocation)}</p>`);
    }
    if (typeof md.owner === "string" && md.owner.trim() !== "") {
      metaParts.push(`<p><strong>Owner:</strong> ${escapeHtml(md.owner)}</p>`);
    }

    const metaSection = metaParts.length
      ? `<section class="photo-meta">${metaParts.join("")}</section>`
      : "";

    const personLinks = photo.people
      .map((person) => {
        const canonicalPersonId = (person.personId ?? "").split("_")[0].trim();
        const page = personPages.find((entry) => entry.personId === canonicalPersonId);
        if (page === undefined) {
          return `<span class="person-unresolved">${escapeHtml(person.personId)}</span>`;
        }

        const meta = resolvePersonMeta(personLookup, page.personId);
        const displayName =
          meta?.calc_display_name?.trim() || meta?.fullName?.trim() || page.personId;

        return `
        <a class="photo-strip-item" href="${escapeAttribute(path.posix.join("..", layout.sitePeople, personPageFileName(page.personId)))}">
          <img src="${escapeAttribute(relativeAssetPath(photoPagePath, photo.imageId, person.thumbFile, photo.sourceRelativeDir))}" alt="${escapeAttribute(displayName)} thumbnail" />
          <span>${escapeHtml(displayName)}</span>
        </a>
      `;
      })
      .join("");

    return renderDocument(
      `${photo.imageId} photo`,
      `
      <main>
        <header class="page-header">
          <p class="eyebrow">Photo detail</p>
          <h1>${escapeHtml(photo.collageData.title || photo.imageId)}</h1>
          <p>${escapeHtml(photo.collageData.people.length.toString())} identified person(s)</p>
        </header>

        <section class="photo-frame">
          <figure>
            <img src="${escapeAttribute(imageSource)}" alt="${escapeAttribute(photo.imageId)} full image" title="${escapeAttribute(photo.collageData.title || photo.imageId)}" />
            <figcaption>
              <a href="${escapeAttribute(collageSource)}">Collage image</a>
            </figcaption>
          </figure>
        </section>

        ${metaSection}

        <section>
          <h2>People on this photo</h2>
          <div class="photo-strip">${personLinks}</div>
        </section>
      </main>
    `,
    );
  }

  function renderPersonPage(
    outputDir: string,
    person: PersonPageRecord,
    lookup: Map<string, PersonLookupEntry>,
  ): string {
    const personPagePath = path.join(
      outputDir,
      layout.sitePeople,
      personPageFileName(person.personId),
    );
    const meta = resolvePersonMeta(lookup, person.personId);
    const displayName =
      meta?.calc_display_name?.trim() || meta?.fullName?.trim() || person.personId;
    const wikiTreeLogoSource = relativeAppAssetPath(personPagePath, layout.wikiTreeLogo);
    const mainImageMarkup = meta?.mainImage
      ? `<img src="${escapeAttribute(relativePersonAssetPath(personPagePath, person.personId, meta.mainImage))}" alt="${escapeAttribute(displayName)}" style="height:200px;width:auto;max-width:100%;object-fit:contain;display:block;" />`
      : "";

    const metaParts: string[] = [];
    if (meta?.yearOfBirth !== undefined) {
      metaParts.push(`<p><strong>Born:</strong> ${escapeHtml(String(meta.yearOfBirth))}</p>`);
    }
    if (meta?.placeOfBirth) {
      metaParts.push(`<p><strong>Place of birth:</strong> ${escapeHtml(meta.placeOfBirth)}</p>`);
    }
    if (meta?.wikitreeId) {
      const wtUrl = `https://www.wikitree.com/wiki/${meta.wikitreeId}`;
      metaParts.push(
        `<p><a class="inline-link-with-icon" href="${escapeAttribute(wtUrl)}"><img class="inline-link-icon" src="${escapeAttribute(wikiTreeLogoSource)}" alt="" aria-hidden="true" /><span>Wikitree profile</span></a></p>`,
      );
    }

    const photoCards = person.photos
      .map((photo) => {
        const thumbSource = relativeAssetPath(
          personPagePath,
          photo.imageId,
          photo.photoThumbFile,
          photo.sourceRelativeDir,
        );
        return `
        <a class="photo-strip-item" href="${escapeAttribute(path.posix.join("..", layout.sitePhotos, photo.photoPageFile))}">
          <img src="${escapeAttribute(thumbSource)}" alt="${escapeAttribute(photo.title ?? photo.imageId)} thumbnail" title="${escapeAttribute(photo.title ?? photo.imageId)}" />
        </a>
      `;
      })
      .join("");

    return renderDocument(
      `${displayName} person`,
      `
      <main>
        <section class="person-top">
          <div style="display:flex;gap:18px;align-items:flex-start;flex-wrap:wrap;">
            <div style="flex:0 0 240px;">
              ${mainImageMarkup}
            </div>
            <div style="flex:1 1 320px;min-width:0;">
              <p class="eyebrow">Person detail</p>
              <h1>${escapeHtml(displayName)}</h1>
              <p>${escapeHtml(person.photos.length.toString())} photo(s)</p>
              ${metaParts.length ? `<div style="margin-top:12px">${metaParts.join("")}</div>` : ""}
            </div>
          </div>
        </section>

        <hr class="section-divider" />

        <section>
          <h2>Photos featuring this person</h2>
          <div class="photo-strip">${photoCards}</div>
        </section>
      </main>
    `,
    );
  }

  function relativeAssetPath(
    pagePath: string,
    imageId: string,
    fileName: string,
    sourceRelativeDir: string,
  ): string {
    const normalizedFileName = fileName
      .replaceAll("\\", "/")
      .replace(/^\.\//, "")
      .replace(/^\/+/, "");
    const imagePrefix = `${imageId}/`;

    let assetRelativeParts: string[];
    const collageAssetsMarker = `/${layout.collageAssets}/`;
    const collageAssetsIndex = normalizedFileName.indexOf(collageAssetsMarker);

    if (normalizedFileName.startsWith(imagePrefix)) {
      assetRelativeParts = [sourceRelativeDir, normalizedFileName.slice(imagePrefix.length)];
    } else if (normalizedFileName.startsWith(`${layout.collageAssets}/`)) {
      assetRelativeParts = [sourceRelativeDir, normalizedFileName];
    } else if (collageAssetsIndex >= 0) {
      assetRelativeParts = [
        sourceRelativeDir,
        `${layout.collageAssets}/${normalizedFileName.slice(collageAssetsIndex + collageAssetsMarker.length)}`,
      ];
    } else if (normalizedFileName.includes(`/${imageId}/`)) {
      assetRelativeParts = [sourceRelativeDir, normalizedFileName.split(`/${imageId}/`)[1]];
    } else {
      assetRelativeParts = [sourceRelativeDir, normalizedFileName];
    }

    const assetPath = path.join(
      path.dirname(pagePath),
      "..",
      layout.siteAssets,
      layout.sitePhotoAssets,
      ...assetRelativeParts,
    );
    return path.relative(path.dirname(pagePath), assetPath).split(path.sep).join("/");
  }

  function relativePersonAssetPath(pagePath: string, personId: string, fileName: string): string {
    const normalizedFileName = fileName
      .replaceAll("\\", "/")
      .replace(/^[./]+/, "")
      .replace(/^\/+/, "");
    const assetPath = path.join(
      path.dirname(pagePath),
      "..",
      layout.siteAssets,
      layout.sitePersonAssets,
      personId,
      normalizedFileName,
    );
    return path.relative(path.dirname(pagePath), assetPath).split(path.sep).join("/");
  }

  function relativeAppAssetPath(pagePath: string, fileName: string): string {
    const normalizedFileName = fileName
      .replaceAll("\\", "/")
      .replace(/^[./]+/, "")
      .replace(/^\/+/, "");
    const assetPath = path.join(
      path.dirname(pagePath),
      "..",
      layout.siteAssets,
      layout.siteAppAssets,
      normalizedFileName,
    );
    return path.relative(path.dirname(pagePath), assetPath).split(path.sep).join("/");
  }

  function resolvePersonMeta(
    lookup: Map<string, PersonLookupEntry>,
    personId: string,
  ): PersonLookupEntry | undefined {
    const canonicalId = personId.split("_")[0].trim();
    return lookup.get(personId) ?? lookup.get(canonicalId);
  }
  return {
    renderRootPage,
    renderPhotoListPage,
    renderPersonListPage,
    renderPhotoPage,
    renderPersonPage,
  };
}
