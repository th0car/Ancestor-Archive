# Ancestor-Archive

Ancestor-Archive is a static site generator for genealogy photo archives. It scans a `photos/` folder, reads `*_collage_data.json` files, derives people directly from the unique `personId` values found there, and writes a browsable HTML site with no JavaScript.

## What it generates

- A root landing page with links to the photo and person lists.
- One static photo page per archive folder.
- One static person page per unique `personId` found in collage metadata.
- A copied asset tree under `site/assets/photos/...` so the output can be browsed directly from disk or a USB stick.

## Input layout

By default, the generator reads exported photos from `Ancestor-Archive-Data/export-data/` and person metadata from `Ancestor-Archive-Data/persons/`. The repository `photos/` path is optional and may be a symlink to the exported-photo root.

It expects this structure:

```text
photos/
  00003/
    00003.jpg
    00003_tn.png
    00003_collage.png
    00003_collage_tn.png
    00003_collage_data.json
    collage_assets/
      00003_tn_01__TM0002_axel-jonsson-1904.png
      00003_tn_02__TM0003_svea-anna-paulina-gefvert-1911.png
```

The `*_collage_data.json` file is the source of the person-to-photo links.

Example:

```json
{
  "imageId": "00003",
  "collageFile": "00003_collage.png",
  "people": [
    {
      "personId": "TM0002_axel-jonsson-1904",
      "name": "TM0002_axel-jonsson-1904",
      "thumbFile": "00003/collage_assets/00003_tn_01__TM0002_axel-jonsson-1904.png"
    }
  ]
}
```

## People data and rendering

The collage metadata defines which people appear on each photo:

```json
{
  "personId": "TM0009_anna-josefina-gustavsson-1888",
  "thumbFile": "export-data/00002/collage_assets/00002_tn_03__TM0009_anna-josefina-gustavsson-1888.jpg"
}
```

The generator extracts the canonical ID, `TM0009`, and looks up the matching entry in the external prefix file:

```text
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/persons-TM.json
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/persons-TF.json
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/persons-NM.json
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/persons-NF.json
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/persons-EX.json
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/persons-CU.json
```

A person entry can contain GEDCOM data, WikiTree data, and the calculated display name:

```json
{
  "TM0009_anna-josefina-gustavsson-1888": {
    "fullName": "Anna Josefina Gustavsson",
    "yearOfBirth": 1888,
    "placeOfBirth": "Abbetorp, Bäckebo, Kalmar län, Sverige",
    "wikitreeId": "Gustafsson-1388",
    "mainImage": "",
    "gedcomId": "I28976364",
    "wt_preferred_name": "Anna",
    "wt_proper_name": "Anna",
    "wt_middle_name": "",
    "wt_other_nicknames": "",
    "wt_last_name": "Gustafsson",
    "wt_current_name": "Gefvert",
    "calc_display_name": "Anna (Gustafsson) Gefvert"
  }
}
```

The site uses `calc_display_name` as the primary name. If it is missing, it falls back to `fullName`, then the canonical or full collage person ID.

The display name is calculated from WikiTree/GEDCOM fields:

1. Use `wt_preferred_name` if present; otherwise use `wt_proper_name`; otherwise use `fullName`.
2. If `wt_current_name` exists, append `wt_last_name` in parentheses when it differs or is present, then append `wt_current_name`. If they are identical, render the name once without parentheses.
3. If no current name exists, append `wt_last_name` when present.

Example result:

```text
wt_preferred_name: Anna
wt_last_name: Gustafsson
wt_current_name: Gefvert
calc_display_name: Anna (Gustafsson) Gefvert
```

The person data controls generated text and metadata:

- Person list labels and detail-page headings use `calc_display_name`.
- `yearOfBirth` renders as the birth year.
- `placeOfBirth` renders as the place of birth.
- `wikitreeId` renders a WikiTree profile link.
- `mainImage` renders a portrait on a person detail page when it is present.
- Collage metadata determines where the person is shown and supplies the person-thumbnail and whole-photo thumbnails.

## Build and run

Install dependencies:

```bash
npm install
```

Build the TypeScript generator:

```bash
npm run build
```

Generate the site with the default paths:

```bash
npm start
```

Or run with explicit paths:

```bash
node dist/index.js --photos ./photos --out ./site
```

### Command-line options

- `--photos <dir>`: exported photo root, default `/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/export-data`
- `--personsDir <dir>`: person JSON root, default `/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons`
- `--out <dir>`: output directory, default `./site`

## Development

Enter the dev shell:

```bash
nix-shell
```

Watch TypeScript changes:

```bash
npm run dev
```

Lint the project:

```bash
npm run lint
```

Format files:

```bash
npm run format
```

## Notes

- The site is intentionally minimal and does not use client-side JavaScript.
- Person pages are derived from canonical IDs found in collage metadata and enriched from person JSON.
- If a collage person ID has no matching person JSON entry, the ID remains available as a fallback label.
- The generator preserves the archive assets in the output so the result stays portable.

## Archive SOURCE folder

The default source paths point to the SATA archive:

```text
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/export-data/
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/
```

Run the generator without source arguments:

```bash
npm run build
npm start
```

The paths can be overridden with environment variables or CLI arguments:

```bash
ANCESTOR_ARCHIVE_EXPORT_DIR=/other/export-data \
ANCESTOR_ARCHIVE_PERSONS_DIR=/other/persons \
npm start

node dist/index.js \
  --photos /other/export-data \
  --personsDir /other/persons \
  --out site
```

Photo directories may be top-level or nested, and collage metadata may be beside the images or inside `collage_assets/`, for example:

```text
export-data/00003/00003_collage_data.json
export-data/00002/collage_assets/00002_collage_data.json
```

Collage thumbnails may use `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, or `.avif` filenames.

## WikiTree person update

Update one person from the external persons data folder:

```bash
npm run wikitree:update -- TM0009
```

An optional persons directory can be supplied:

```bash
npm run wikitree:update -- TM0009 /media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons
```

The script retrieves the WikiTree profile identified by `wikitreeId` and adds these attributes only when absent:

```json
{
  "wt_preferred_name": "Anna",
  "wt_proper_name": "Anna",
  "wt_middle_name": "Josefina",
  "wt_other_nicknames": "",
  "wt_last_name": "Gustafsson",
  "wt_current_name": "Gefvert",
  "calc_display_name": "Anna (Gustafsson) Gefvert"
}
```

Calculate `calc_display_name` for every person without an API lookup:

```bash
npm run wikitree:update -- --all
```

Direct execution is also supported:

```bash
./src/wikitree-update.ts TM0009
./src/wikitree-update.ts --Gustafsson-2021
./src/wikitree-update.ts --all
```

## Metadata resolution

The generator resolves person metadata in two stages:

1. **Photo-to-person mapping**: Collage metadata links photos to `personId` values.
2. **Person metadata enrichment**: External JSON files provide names, birth details, WikiTree IDs, and portraits.

Not every `personId` will have enriched metadata. The person list includes all IDs found in the photo metadata. Enrichment adds details for known individuals.

### Unresolved IDs

`personId` values not found in the external person data remain unresolved. The person list will show these IDs without additional metadata.

The person JSON files are under:

```text
/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.21-archives-structured/Ancestor-Archive-Data/persons/
```

Prefix files:

```text
persons-TM.json
persons-TF.json
persons-NM.json
persons-NF.json
persons-EX.json
persons-CU.json
```
