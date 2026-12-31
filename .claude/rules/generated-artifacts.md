---
paths:
  - "{sitemap.xml,_root.html,llms.txt,README.md}"
  - "**/llms.txt"
  - "{library,symbol}/index.html"
  - "*/{library,symbol}/index.html"
  - "docs/README.md"
  - "data/{sitemap-lastmod-cache,indexnow-pending,generated_page_art,og_style_registry,locale_glossary,editorial_footprint_baseline}.json"
  - "assets/{og,hero,specimen,printables-previews}/**"
  - "js/printables/cursiveRouteData.js"
  - "js/search/index/**"
  - "**/rss.xml"
  - "js/style-coverage.js"
  - "manifests/**"
  - "assets/pwa/**"
---

# Generated artifacts have a generator, not an editor

A hand edit to a generated region is undone by the next run, and in the meantime it
is a second source of truth. When you find one of these, find its generator.

| Artifact | Generator | Gate |
|---|---|---|
| `sitemap.xml` | `npm run prebuild` (`scripts/update-sitemap.js`) — daily workflow, auto-commits with `[skip ci]` | `test:sitemap-images`, `test:content-significance` |
| `data/indexnow-pending.json` (pages changed but not yet announced to IndexNow) | the daily sitemap workflow (`update-sitemap.js --submit-indexnow`); written only when it announces, never by a local `prebuild` | `test:indexnow`; the workflow's last step fails when a run could not announce |
| `data/unicode_assigned_ranges.json` | `python3 scripts/build-unicode-assigned.py` (from `DerivedAge`; re-run when a new Unicode version publishes) | `check:symbol-pages` (reads it; exits 2 when missing) |
| `llms.txt` (whole tree, 85 files) | `npm run build:llms -- --write` | `check:llms` (whole-tree) |
| `js/search/index/<locale>.json` (header search) | `npm run build:search-index -- --write`, from the same page reading as `llms.txt`; the daily sitemap workflow also regenerates it | `check:search-index`; `test:site-search` gates, and fails while the index lists a page that no longer exists, so a change that removes or moves a page regenerates the index in the same change |
| `ko/rss.xml` (RSS feed for Naver Search Advisor) | `node scripts/build-rss-feed.js --write`, from the lastmod cache and each page's title and meta description; the daily sitemap workflow regenerates it | `scripts/build-rss-feed.test.js` (runs in that workflow, not a PR gate) |
| `library/index.html` directory block | `npm run build:library-directory` | `check:library-directory` |
| `kaomoji-generator/index.html` mood, preset and part picker (between `kaomoji-static:*` markers) | `npm run build:kaomoji-generator-static` — slices the `@kaomoji-markup` block of `js/kaomoji/kaomojiPageController.js` over `kaomojiData.js` | `check:kaomoji-generator-static` |
| `<lang>/library/index.html` | `node scripts/build-library-hub.js` — derives entries from **each page's own markup**, so it needs no hand-help | `check:library-hub`, `check:library-hub-parity` |
| the static footer block | `npm run build:static-footer` | `check:static-footer` |
| the accent notice | `npm run build:accent-notice` | `check:accent-notice` |
| the `@font-face` block in `style.css`, and `assets/fonts/ja-print.css` (manifest rows with a `stylesheet`) | `python3 scripts/build-font-face-css.py --write` | — |
| `assets/fonts/klee-one-ja-*.woff2` chunks and `js/printables/jaKanjiGrades.js` (kanji grade presets) | `python3 scripts/build-ja-print-fonts.py --ttf <KleeOne-SemiBold.ttf>` (`--grades-only` for the presets alone), from `scripts/lib/ja_print_kanji.json` | `--check` in `test:ja-sheets`'s CI step |
| hero SVG + OG PNG | `scripts/generate-site-art.py --only <slug>` / `wire-site-art.py` | `check:new-page-images` |
| per-style OG cards | `scripts/generate-style-og-cards.py` | — |
| `js/printables/cursiveRouteData.js` (a cursive phrase's writing route) | `node scripts/build-cursive-routes.js --write` from `scripts/lib/cursive-route-spec.js`; it refuses to write a route that leaves the ink or skips a stroke | `--check` (build-time, needs a browser driver) |
| printables sheet previews (`assets/printables-previews/*.png` and the `<img>` in each page's preview box) | `node scripts/capture-printables-previews.js --only <slug>` (page 1 of the page's own PDF, headless Chromium), then `python3 scripts/wire-printables-previews.py --write --only <slug>` (the capture takes a page's first preview too) | `check:printables-previews` (every page has one), `test:sitemap-images` |
| a study's downloadable PDF (`research/<study>.pdf`) | `node scripts/build-research-pdf.js --study <study>` — prints the study page itself (its `@media print` rules in `style.css`), so the PDF carries the page's own text; re-run it in the same change as any edit to the page, or the two drift | — (build-time, needs a browser driver) |
| pre-rendered collection grids | `npm run prerender:collection-grids -- --write` | `check:collection-grids` |
| pre-rendered country-flag tiles | `npm run prerender:country-flags -- --write` | `check:country-flags` |
| `symbol/` hub↔spoke and peer↔peer cards | `npm run sync:symbol-peer-links` | `check:new-symbol-peer-links` |
| the `symbol/` spoke → collection line under the first copy section (EN and locales) | `npm run sync:symbol-collection-link`; the spec generator emits it for EN | `check:symbol-collection-link` (whole-tree) |
| locale `library/` ↔ `library/` mirror cards | `npm run fix:library-link-mirror -- --lang <code> [--page <en-slug>] --write` | `check:library-link-mirror` |
| hreflang blocks and locale-native links | `npm run sync:locale-mesh -- --fix --files …` | `check:locale-mesh`, `check:hreflang*` |
| CTA cards | `npm run route:cta-cards -- --write` | `test:cta-routing` |
| Sources-block JSON-LD | `npm run fix:source-attribution -- --write` | `check:source-attribution` |
| the gate inventory in `docs/README.md` | `npm run build:gate-inventory` | `check:gate-inventory` |
| `README.md` page lists | `npm run sync-readme` | the weekly workflow |
| the "Occasions" word-list chips on the word scramble and spelling makers (between `occasion word lists` markers) | `node scripts/build-occasion-wordlists.js --write`, from the word-search hand-off words in `data/event_page_specs/` | `test:spelling` (each chip must equal its spec's list) |
| `js/style-coverage.js` (what each style does to every plain letter and digit, read by the per-card coverage line) | `npm run build:style-coverage` — runs each character through `renderAny`; re-run after any `styles.js` or `renderer.js` change | `check:style-coverage`, `test:coverage-line` |
| `_root.html` | `npm run build` (a copy of `index.html`) | — |
| `manifests/<code>.webmanifest` (the web app manifests, one per language the return module serves) | `node scripts/build-pwa-manifests.js --write` (`npm run build:pwa-manifests`), from `locales` in `js/return/return-config.js`, each language's `ui.returnCta.appDescription` (English: the `EN_DESCRIPTION` constant in `scripts/build-pwa-manifests.js`) and its start page's `lang` and `dir`. A bare run is a dry run; a missing input exits 2 and writes nothing | `check:pwa-manifests` (`--check`: 1 for a hand edit or a stale file, 2 for a missing input) |
| `assets/pwa/*` (the app and maskable icons, the Home Screen icon, the notification badge, `icon.svg`) | `node scripts/build-pwa-icons.js --write` (`npm run build:pwa-icons`) for all, or `--only <file>[,...]` for the ones named. A bare run only lists what `--write` would write. Two Chromium builds encode the same drawing differently, so a render on another machine rewrites every PNG with new bytes and no visible change: write only the file you mean to change (`--only`), then verify with `--check` | `check:pwa-icons` (decodes every PNG and checks size, corners and colours; never compares bytes) |
| the `@return-strings` region of `js/return/return-ui.js` (the return card's strings in every language but English, which is written there) | `npm run sync:explorer-strings`, from `ui.returnCta` in `locales/<code>.json` | `check:explorer-strings`, `test:return-strings` |

## Two traps

- **`build-locale-library-directory.js` is superseded.** It reports `19 skipped — no
  LIBRARY array / render block to drive` on every locale hub, because all 19 have
  migrated to `window.UTG_LIBRARY_HUB`. It is still gated on, so keep running it,
  but do not reach for it to fix a locale hub — that is
  `scripts/build-library-hub.js`. EN is now the only page carrying a `LIBRARY`
  array.
- **Pre-rendering promotes a stale entry from invisible to crawlable.** A leftover
  entry pointing at a moved URL costs nothing while a hub renders client-side; once
  pre-rendered it is a real `<a href>` to a 301. Clear the stale entry *before*
  regenerating, or the generator ships the link.

## Regenerate scoped, and read the diff

`generate-site-art.py` **refuses a bare run**. `--only <slug>` matches by **prefix,
not exact slug**, so `--only answers` regenerates every `answers-*` page. When you
mean an exact set, check `git status` against the set you intended and revert the
surplus. Details: `docs/architecture/page-art.md`.

A site-wide `sync-locale-mesh --fix` is intentionally unscoped: review its diff and
revert out-of-scope edits rather than shipping them as drive-by fixes.
