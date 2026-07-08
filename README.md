# Ancestor-Archive

Ancestor-Archive is a static site generator for genealogy photo archives. It scans a `photos/` folder, reads `*_collage_data.json` files, derives people directly from the unique `personId` values found there, and writes a browsable HTML site with no JavaScript.

## What it generates

- A root landing page with links to the photo and person lists.
- One static photo page per archive folder.
- One static person page per unique `personId` found in collage metadata.
- A copied asset tree under `site/assets/photos/...` so the output can be browsed directly from disk or a USB stick.

## Input layout

By default, the generator reads from `photos/` in the current working directory and expects this structure:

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

## People

The person list is generated automatically from the `personId` values found in your collage metadata. For now, that means each person page is labeled by `personId` only.

Example collage entry:

```json
{
  "personId": "TM0002_axel-jonsson-1904",
  "thumbFile": "00003/collage_assets/00003_tn_01__TM0002_axel-jonsson-1904.png"
}
```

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

- `--photos <dir>`: source archive root, default `./photos`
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
- Unknown `personId` values are not special at this stage because the person list is derived directly from the photo metadata itself.
- The generator preserves the archive assets in the output so the result stays portable.

## External SOURCE folder (recommended)

This project treats your archival data as immutable source material. Keep a single copy of person metadata and images in an external SOURCE folder (for example `/home/thomas/Documents/ancestor-archive`) and point the generator at that folder rather than checking the data into the repository.

Recommended layout (external folder):

```text
/home/thomas/Documents/ancestor-archive/
  photos/
    <image folders and thumbnails>
    persons/
      persons.json
      <person-main-images>
```

Run the generator pointing to the external folder (this command uses the `photos` symlink in the repo but reads the real external path):

```bash
# preferred: point to the external `photos/persons` folder
node dist/index.js --photos photos --out site --personsDir /home/thomas/Documents/ancestor-archive/photos/persons
```

Notes:

- The repository may contain a symlink `photos -> /home/thomas/Documents/ancestor-archive/photos`; git will track the symlink itself but not the external files.
- `photos/persons/persons.json` is ignored by the repository (see `.gitignore`) so your local `persons.json` will not be committed.
- The generator will only read from the external folder; it will never modify or delete files under your SOURCE folder.
