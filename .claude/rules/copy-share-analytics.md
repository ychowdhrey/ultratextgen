---
paths:
  - "js/**/*.js"
  - "{script,header,symbol-explorer}.js"
  - "locales/**"
  - "scripts/{check-share-save-tags,inject-share-save-tags,sync-explorer-strings}.js"
  - "scripts/lib/share-save-tags.js"
---

# Copy, Save, Share, Share-image — one action set

Architecture, the store's data model, and the incident history:
`docs/architecture/copy-share-save.md`.

## One implementation each, site-wide

- `js/share/share-core.js` is the site's **only** Share / Share-as-image
  implementation. `js/saved/saved-items.js` is the **only** saved store — typed
  `{type, value, label, href, t}` with identity on `(type, value)`.
- A page that offers **Copy** loads both. `npm run check:share-save-tags` gates it
  site-wide (presence **and** position); `npm run inject:share-save-tags` closes any
  gap in one idempotent run.
- Never add a second implementation of either.
- A Save control calls `UTG.saved.set(rec, on)` with the state it showed and
  repaints on `utg:savedchange`; `toggle()` flips the store, so a stale control
  removes what the visitor asked to keep.

## `share_text` has exactly one writer

`pushShare()` in `share-core.js` is the only writer of a `share_text` row, and
`npm run test:share-core` asserts that **no other file in the tree contains the
string `share_text`**. A page pushing its own literal is invisible in review and
forks the vocabulary.

- **A row fires on success, never on intent.** A cancelled native share and a
  refused clipboard write record nothing. (Counts before and after 2026-09-13 are
  not comparable — that was a definition change, not a traffic change.)
- **`share_method` is HOW the text left; `share_destination` is WHERE it went.** The
  two are only *accidentally* one-to-one today, so the call site **states** the
  destination rather than having it inferred. `SHARE_DESTINATIONS` reserves
  `whatsapp`, `facebook`, `telegram`, `x`, `reddit`, `email` so the first explicit
  platform button takes the spelling the vocabulary already has.
- **`native_share` is deliberately opaque and must stay that way.** The Web Share
  API never tells the page which app the user picked. A guessed destination is a
  fabricated dimension, and a fabricated one is worse than an honest unknown
  because it reads as measured.
- **Pinterest is the one destination recorded on intent**, because the pin is
  composed off-site and nothing returns. It is the exception, not a precedent.
- Event **names** are unchanged on purpose so existing GA4 history stays
  continuous. `item_type`, `share_surface`, `share_item_type`, `share_format` and
  `locale` are the dimensions that make a rollout readable. `share_format` (link /
  png / gif / text; null when unknowable, as for a pin) is always pushed as a key, because
  GTM's data layer keeps a key's last value.

## Typed text never reaches the dataLayer

`trackCopy()` in `header.js` sends `copy_item` (the exact copied text) only for
methods in `CATALOGUE_COPY_METHODS`: copies of the site's own glyphs
(`symbol_tile`, `grid_collection`, `saved_collection`, `glyph`, `ascii_art`).
Every other method, a new one included, sends `copy_item_group` and
`copy_item: undefined`, because visitors type names into generators. The key is
always pushed: GTM keeps a key's last value, so an omitted key re-sends the
previous glyph. A tile built from typed text (the tag studio's chips) names its own method with `data-copy-method="tag_studio"`, which `copySymbol` passes through. Route a new copy surface through `trackCopy()` rather than
pushing `copy_text` yourself, and add its method to the allowlist only when its
payload is always catalogue content. `header.test.js` asserts both halves.

**One copy is one row, and a copy without a Copy button is `manual`.** `script.js`
and `symbol-explorer.js` each listen for the native `copy` event; where both load,
`script.js` owns the row (it sets `UltraTextGen.countsManualCopies`) and the other
stands down. A textarea fallback that calls `execCommand("copy")` on a page with
either listener sets `UltraTextGen.programmaticCopy` while it runs, or its own event
becomes a second row. `check:runtime-smoke` case 19c asserts both.

The same holds for the address bar: **never write typed text into the URL** to
keep state. Every later event reads it as `page_location`. The generator keeps its
draft in `sessionStorage` and puts text in a URL only on an explicit share
(`UTG.buildShareUrl`); the upside-down, zalgo, emoji and kaomoji tools do the same
with their own share-only link builders (2026-11-08). The page URL also travels with
every ad request, so this protects AdSense as well as analytics (owner decision,
2026-11-08). `check:runtime-smoke` asserts it. Why:
`docs/architecture/copy-share-save.md` ("Typed text stays out of the URL").

## A library image holds only what the visitor chose

On library and symbol pages, **image content comes from deliberate user
selection**: "Select and share image" opens one page-wide selection
(`js/share/image-selection.js`), and the picture holds exactly the picked items, in
order. Never reintroduce a button that renders a whole section, and never draw a
section heading, page title or SEO title onto the image. A named set joins only
through its own explicit "Add all" button, and only when it is a member list
(`isMemberList` in `symbol-explorer.js`). Nothing is silently dropped to fit. Why,
and the measured cases: `docs/architecture/copy-share-save.md`.

## Strings are harvested, never authored

`symbol-explorer.js` keeps its own locale table because loading `i18n.js` would cost
a ~30KB locale fetch on the site's highest-traffic lane to read five short strings.
**Never hand-author a string for it** — `npm run sync:explorer-strings` copies from
`locales/*.json` and `npm run check:explorer-strings` fails when the two drift. Do
not "fix" an English button on a locale page by adding `i18n.js` to it.

`js/share/image-selection.js` has its own table, synced by the same script from
`ui.imageSelection` in `locales/*.json`, because it loads only on use.

`share-core.js` accepts a host-supplied `label`/`imageTitle` for the same reason —
without it a Korean library page renders Korean prose with an English **Share**
button.

## Progressive enhancement, not markup edits

The per-tile Save star and per-section Share buttons are attached **at runtime** to
markup the generators already emit. Adding buttons to the markup would be a
thousands-of-pages content diff against the parity, locale-translation and copy
gates, for a feature attachment delivers for free.

## Coverage

The library/symbol lane is wired; roughly 34 other clipboard-writing modules still
have Copy alone. That is a backlog, not a decision — each is a few lines: build the
buttons, stamp `surface`, pass a localized `label`. Current state and the measured
share: `docs/architecture/copy-share-save.md`.
