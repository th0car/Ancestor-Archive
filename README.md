# Ancestor-Archive

Ancestor-Archive creates collage exports from face-tagged images and generates a static genealogy photo archive. The site generator scans the exported photos, reads `*_collage_data.json` files, derives people from the unique `personId` values found there, and writes a browsable HTML site with no JavaScript.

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

### Configuration

Edit the repository's [config.json](config.json) before running commands:

- `paths.archiveRoot`: base directory for archive data.
- `paths.photos`, `paths.exportData`, `paths.persons`: source photos, collage
  exports and person data. Relative values are resolved from `archiveRoot`.
- `paths.site`, `paths.appAssets`: generated site and application assets.
  Relative values are resolved from the directory containing `config.json`.
- `layout`: names of the collage and site subdirectories, person-image
  suffix and WikiTree logo file. Each value must be a single name, not a path.

`layout.sitePhotos`, `layout.sitePeople` and `layout.siteAssets` are directories
inside the site. `layout.sitePhotoAssets`, `layout.sitePersonAssets` and
`layout.siteAppAssets` are directories inside `layout.siteAssets`.
`layout.collageAssets` is inside each photo's export directory;
`layout.personMainImagesSuffix` is appended to the person prefix in the
persons directory.

The site directory names must be distinct, as must the three asset subdirectory
names. Photo IDs and person IDs determine per-item paths and filenames; they
are not stored in the configuration.

Set `ANCESTOR_ARCHIVE_CONFIG` to use another config file. Existing environment
variables and site CLI options remain supported: explicit CLI paths take
precedence over environment variables, which take precedence over config.
Relative environment and CLI paths are resolved from the current directory.
`ANCESTOR_ARCHIVE_ROOT` changes the base used for relative archive data paths;
absolute config paths remain unchanged.
`ANCESTOR_ARCHIVE_EXPORT_DIR`, `ANCESTOR_ARCHIVE_PERSONS_DIR` and
`ANCESTOR_ARCHIVE_OUTPUT_DIR` override those individual paths.
`ANCESTOR_ARCHIVE_PHOTOS_ROOT` overrides the site generator's exported-photo
input, not the source-photo root used for photo IDs.

Node.js 22 or newer is required. Collage creation also needs ExifTool on `PATH`:
`exiftool-vendored` reads image metadata, while the system `exiftool` copies metadata
to the exported JPEG. ImageMagick 7 (`magick`) is needed for PSD conversion.
The supplied Nix shell includes these tools and native image libraries; on NixOS,
enter it before installing dependencies or running the collage:

```bash
nix-shell
```

Install dependencies:

```bash
npm install
```

Build both the site generator and collage command:

```bash
npm run build
```

### Local web interface

Start the local photo-management interface:

```bash
nix-shell --run 'npm run gui'
```

Open `http://127.0.0.1:4317/` in a browser on the same computer. Use
`npm run gui -- --port 4318` inside the Nix shell to choose another port.
The server listens only on the local loopback interface; it is not intended
for network access. Stop it with Ctrl+C.

The interface uses the same [config.json](config.json) and environment overrides
as the command-line tools. It lists supported images recursively under
`paths.photos`, previews them where supported, and displays their metadata and
face-region tags. Symbolic-link directories are not traversed; image links
resolving outside the configured photo directory cannot be opened. PSD previews
and some camera-raw or HEIF previews may be unavailable, but PSD conversion
remains available.

For a selected photo, buttons create a collage export, copy matching JPG
metadata to TIFFs in its folder, convert PSD to TIFF, or delete face-region
metadata from the selected JPG/TIFF. Collage export requires the image basename
to match its parent folder name, as expected by site generation. Choose the
coordinate system used by your face tags. The page also offers site generation,
bulk display-name calculation, person creation/editing and individual WikiTree
updates. Person forms preserve fields they do not edit; saving recalculates the
display name. Metadata and face tags are displayed but cannot be edited in the
interface.

Under **People**, expand **Import from GEDCOM**, enter the GEDCOM ID and person
file initials, and optionally supply a WikiTree ID. The GEDCOM path is prefilled
with the Arkiv Digital export location and can be changed to another local file.
Confirm **Import person** to run the same checks and import as the command-line
tool. On success, the people list refreshes and the new entry opens for editing;
errors are shown in the activity panel without creating an entry.

The **Person key** field is editable for existing people. Saving a changed key
renames the entry; changing its two-letter prefix moves it to that prefix's
person file. Existing fields are retained, and collisions with another canonical
person ID are rejected. Both file revisions are checked when moving between
files. The destination is saved before removing the source; on a source-save
failure the destination is restored when safe. A crash or failed restoration can
leave entries in both files, so review both files if an error asks you to do so.
Renaming does **not** update photo filenames, face tags, collage metadata,
portrait filenames or generated pages. The confirmation warns about these
consequences; keep backups and update affected references yourself.

After generating the site, **Open generated archive in Firefox** opens its configured
`index.html` in a new Firefox window. Firefox must be available on `PATH` when
starting the GUI.

**Make backups before using modifying operations.** Buttons ask for confirmation,
but do not create backups. Site generation deletes and rebuilds the configured
site directory; the image scripts can modify or overwrite source files. Person
forms detect changes to a person file since it was loaded and require a refresh
before saving. Person files that are symbolic links cannot be edited via the
form. Operation results and errors appear in the activity panel.

Before deleting face tags, the GUI rereads the image and shows the detected
metadata formats and names. Cancel is selected by default. It removes MWG and
Microsoft Photo regions and IPTC `PersonInImage` names; the dialog identifies
other detected fields that the deletion command does not remove. If the image
changes after review, review it again before deleting.

Generate the site with the default paths:

```bash
npm start
```

Or run with explicit paths:

```bash
node dist/index.js --photos ./photos --out ./site
```

### Command-line options

- `--photos <dir>`: exported photo root; defaults to `paths.exportData`.
- `--personsDir <dir>`: person JSON root; defaults to `paths.persons`.
- `--out <dir>`: output directory; defaults to `paths.site`.
- `--concurrency <n>`: positive integer controlling concurrent portrait copies.

**Warning:** site generation deletes and recreates the entire output directory.
Choose an output directory that contains no files you need to keep.
The generator refuses output directories that overlap configured or selected
source directories. It checks person files and rejects duplicate photo IDs
before deleting the existing site.

## Create a collage export

The collage command reads MWG-RS face regions, renders the image with labeled
face crops and image metadata, and creates the files consumed by the site.
The collage functionality and image scripts originate from
[FacetagCollage](https://github.com/th0car/FacetagCollage).
The expected source layout is `<paths.photos>/<id>/<id>.<extension>`.
Supply the numeric photo ID, retaining any leading zeroes:

```bash
npm run build
npm run collage -- --photo 00002 --standard
```

If more than one supported file matches the ID, specify its extension, for
example `--photo 00002 --extension tif`. Supported collage inputs are JPG,
JPEG, TIF, TIFF, PNG, WebP, GIF and AVIF; convert PSD first. An explicit image
path is also accepted for compatibility.

The command writes the JPEG to `<paths.exportData>/<id>/<id>.jpg` and the
collage, thumbnails and JSON to the configured `layout.collageAssets` directory
inside that folder. This configured export root is used even for an explicit
image path. The image's folder name and basename should match for the site
generator. Re-running can overwrite files in that export folder; older person
thumbnails are not removed. The source image is not modified.
The collage command refuses to export into the source image directory.

Coordinate flags are selected explicitly:

- `--standard` (default) or `--xnview`: top-left origin.
- `--digikam`: bottom-right origin; both axes are inverted.

Face regions use normalized center coordinates and dimensions. Crops are
enlarged by 20%, kept within the image bounds and displayed at a common height
without forcing them to be square. Faces are ordered left to right according
to the selected coordinate system; it is not auto-detected.

The title (`dc:title` or Photoshop headline) and owner (XMP rights owner or
Photoshop source) are required. Missing optional metadata produces warnings.
Images without face regions still get a collage and export with an empty people
list. Invalid face coordinates and failed thumbnail creation stop the command
with an error; partial export files can remain.

Then run `npm start` to generate the site from the default export directory, or
pass `--photos`, `--personsDir` and `--out` as shown above. The collage command
does not automatically generate the site.

## Image helper scripts

These are also available directly under [scripts/](scripts/):

```bash
npm run metadata:copy-to-tif -- --photo 00002
npm run metadata:delete-face-regions -- --photo 00002 --extension tif
npm run convert:psd-to-tif -- --photo 00002
```

Photo-ID commands resolve files from `paths.photos`. The face-region deletion
command requires `--extension` if more than one supported image matches.
Build first (`npm run build`) to use IDs. Existing explicit path forms also work:

| npm command                                       | Input                                            | Effect                                                                                                                                     |
| ------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run metadata:copy-to-tif -- <folder>`        | A folder of matching JPG/JPEG and TIF/TIFF files | Copies metadata into matching TIFFs, non-recursively, then verifies it.                                                                    |
| `npm run metadata:delete-face-regions -- <image>` | One JPG/JPEG or TIF/TIFF                         | Removes face-region metadata in place and verifies removal.                                                                                |
| `npm run convert:psd-to-tif -- <image.psd>`       | One PSD                                          | Writes a flattened, lossless LZW TIFF beside it, preserving dimensions and detected bit depth while stripping metadata and color profiles. |

The first two commands require `exiftool`; the third requires ImageMagick 7
`magick`. They modify or overwrite destination files without making backups.
Face deletion removes whole MWG and Microsoft region blocks (including any
non-face regions in those blocks) and IPTC `PersonInImage` names.
Work on copies if the originals must be preserved. Metadata verification errors
cause the commands to fail rather than report success.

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

Run tests (including image processing and the scripts):

```bash
nix-shell --run 'npm test'
```

Outside Nix, the tests require the same native libraries, `exiftool` and
ImageMagick `magick` on `PATH`. Tests use temporary images and directories.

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

The default source paths point to the SATA archive and are configured in
[config.json](config.json).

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

## Import one person from Arkiv Digital GEDCOM

Create a person in `persons-TM.json` (or another supported prefix file):

```bash
npm run gedcom:import -- '@I75905091@' TM
# Optionally append the person's WikiTree profile ID:
npm run gedcom:import -- '@I75905091@' TM Gustavsson-123
```

The default input is
`/media/sata500/docs/life-admin-system/10-19-life-admin/17.genealogy/17.51-backups-from-services/gedcom/arkiv-digital/ArkivDigital_Mitt+Släktträd.ged`.
The persons directory comes from configuration, including environment overrides.
Override either path with `--gedcom /path/to/export.ged` or
`--persons /path/to/persons`. Use `--help` for usage.

The command imports only the requested individual, not relatives. It requires
a UTF-8 GEDCOM and stops without writing if the ID is absent or the person has
no name. It extracts `fullName` (removing GEDCOM surname delimiters and Arkiv
Digital's preferred-name `*` markers), `yearOfBirth`, and `placeOfBirth`.
Missing birth fields are empty strings; a date containing multiple years
does not produce a single birth year. `gedcomId` is stored without `@` delimiters.

Before creating anything, it checks all supported person files for matching
GEDCOM IDs, WikiTree IDs, or normalized full name plus birth year. This last
check helps catch duplicates when export IDs change, but is not proof of
identity. Possible duplicates stop the command for manual review; existing
entries are never updated by this command. Name changes or missing birth years
can still prevent this check from finding a duplicate.

The new key uses the target prefix's highest index plus one, padded to at
least four digits, followed by a name slug and birth year when available.
The entry includes an empty `mainImage` and a calculated display name.
If a WikiTree ID is supplied, the existing API integration populates the
`wt_*` name fields before saving. An invalid ID or failed API lookup leaves
the person file unchanged. Keep backups: the command detects target-file
changes during saving and refuses to replace symbolic-link person files,
but does not create backups.

## WikiTree person update

Update one person from the external persons data folder:

```bash
npm run wikitree:update -- TM0009
npm run wikitree:update -- --person TM0009
npm run wikitree:update -- --wikitree Gustafsson-2021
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

WikiTree requests identify this application using `appId=AncestorArchive`.
WikiTree may still rate-limit requests. If it returns HTTP 429, wait before
retrying; any `Retry-After` value supplied by WikiTree is shown in the error.
The person file is not changed when the lookup fails.

Calculate `calc_display_name` for every person without an API lookup:

```bash
npm run wikitree:update -- --all
```

The bulk update validates all person files before writing. A write failure can
still leave earlier files updated, so keep backups of the person data.

Direct execution is also supported:

```bash
./src/wikitree-update.ts TM0009
./src/wikitree-update.ts --Gustafsson-2021
./src/wikitree-update.ts --all
```

## Code structure

- [src/site-generator/](src/site-generator/): photo scanning, person lookup, asset copying and site rendering.
- [src/persons/](src/persons/): person-file access, display names and WikiTree updates.
- [src/collage/](src/collage/): metadata, face geometry, rendering and export.
- [src/gui/](src/gui/): local web interface, archive browsing and operation endpoints.
- [scripts/](scripts/): image helper commands and shared shell helpers.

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
