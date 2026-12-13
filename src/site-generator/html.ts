export function renderDocument(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f4efe7;
        --paper: #fffdf8;
        --ink: #1f1a17;
        --muted: #6c5f56;
        --accent: #7b4f2b;
        --line: #dbcfc4;
      }

      @page {
        size: A4;
        margin: 12mm;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        font-family: Georgia, "Times New Roman", serif;
        color: var(--ink);
        background: linear-gradient(180deg, var(--bg), #fbf7f1 45%, #f7f1e8 100%);
      }

      a {
        color: var(--accent);
        text-decoration: none;
      }

      a:hover {
        text-decoration: underline;
      }

      main {
        width: min(100%, 1100px);
        margin: 0 auto;
        padding: 24px;
      }

      .hero,
      .page-header {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 18px;
        box-shadow: 0 12px 30px rgba(52, 39, 28, 0.08);
      }

      .hero {
        margin: 12vh auto 0;
        max-width: 720px;
        padding: 40px;
        text-align: center;
      }

      .page-header {
        padding: 28px;
        margin-bottom: 24px;
      }

      .eyebrow {
        margin: 0 0 8px;
        text-transform: uppercase;
        letter-spacing: 0.16em;
        font-size: 0.78rem;
        color: var(--muted);
      }

      h1,
      h2,
      p {
        margin-top: 0;
      }

      h1 {
        font-size: clamp(2.4rem, 5vw, 4rem);
        line-height: 1.02;
        margin-bottom: 0.5rem;
      }

      .person-top h1 {
        font-size: clamp(1.8rem, 3.2vw, 2.6rem);
      }

      .lede {
        font-size: 1.1rem;
        color: var(--muted);
        max-width: 58ch;
        margin: 0 auto 1.5rem;
      }

      .primary-nav {
        display: flex;
        justify-content: center;
        gap: 12px;
        flex-wrap: wrap;
      }

      .button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 48px;
        padding: 0 18px;
        border-radius: 999px;
        border: 1px solid var(--accent);
        background: var(--accent);
        color: white;
      }

      .button:hover {
        text-decoration: none;
        filter: brightness(1.04);
      }

      .card-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 18px;
      }

      .card {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 16px;
        overflow: hidden;
      }

      .card.narrow {
        max-width: 320px;
      }

      .card-body {
        padding: 14px 16px 16px;
      }

      .thumb-link {
        display: block;
        aspect-ratio: 4 / 3;
        background: #efe7dd;
        overflow: hidden;
      }

      .thumb-link img,
      .photo-frame img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .thumb-link.adaptive {
        aspect-ratio: unset;
        height: 180px;
      }

      .thumb-link.adaptive img {
        object-fit: contain;
        background: #efe7dd;
      }

      .photo-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }

      .photo-strip-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        flex: 0 0 auto;
        color: var(--ink);
        font-size: 0.8rem;
        text-align: center;
        max-width: 160px;
      }

      .photo-strip-item img {
        display: block;
        height: 180px;
        width: auto;
        max-width: 100%;
        object-fit: contain;
      }



      .photo-frame {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 16px;
        padding: 18px;
        margin-bottom: 24px;
      }

      .photo-frame figure {
        margin: 0;
      }

      .photo-frame img {
        max-height: 74vh;
        object-fit: contain;
        background: #f4efe7;
      }

      .photo-frame figcaption {
        margin-top: 10px;
        color: var(--muted);
      }

      .photo-meta {
        background: var(--paper);
        border: 1px solid var(--line);
        border-radius: 16px;
        padding: 18px;
        margin-bottom: 24px;
      }

      .section-divider {
        border: 0;
        border-top: 1px solid var(--line);
        margin: 16px 0 20px;
      }

      .inline-link-with-icon {
        display: inline-flex;
        align-items: center;
        gap: 0.45em;
      }

      .inline-link-icon {
        height: 1em;
        width: auto;
        display: block;
      }

      .person-unresolved {
        display: inline-flex;
        align-items: center;
        color: var(--muted);
        font-size: 0.85rem;
      }

      .empty-thumb {
        display: grid;
        place-items: center;
        width: 100%;
        height: 100%;
        color: var(--muted);
      }

      @media print {
        body {
          background: white;
        }

        .hero,
        .page-header,
        .card,
        .photo-frame {
          box-shadow: none;
        }

        .button {
          background: white;
          color: var(--ink);
        }
      }
    </style>
  </head>
  <body>
    ${body}
  </body>
</html>`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function escapeAttribute(value: string): string {
  return escapeHtml(value);
}
