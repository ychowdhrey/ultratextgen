---
paths:
  - "**/*.html"
---

# Every page carries this furniture

Deeper reference: `docs/architecture/faq-schema.md` (the drift history and the
runtime-rewrite case), `docs/architecture/frontend-runtime.md` (load order and
pre-rendering), `docs/architecture/page-art.md` (the art pipeline),
`docs/architecture/content-lanes.md` §5 (the `updates/` pillar and its pills).

## Required in every page

1. **Google Tag Manager** snippet in `<head>` and `<body>`. Never skip it.
   `<meta charset="UTF-8">` and `<meta name="viewport" content="width=device-width,
   initial-scale=1.0">` open the `<head>`; without the viewport meta a phone renders
   the 980px desktop layout (`npm run check:document-head` gates it, either quote
   style).
2. **Canonical URL** meta tag.
3. **OpenGraph + Twitter Card** meta.
4. **JSON-LD structured data** — `WebApplication`/`WebSite`, `Organization`,
   `BreadcrumbList`, and `FAQPage` where applicable. Never skip it, and keep it
   updated to match the content when you edit the page. Every block must parse
   as JSON whose top level is an object or array: the other schema readers skip a
   block that does not, so `npm run check:jsonld-parse` gates any such block a PR adds.
   It also fails an `@type` that is not one Latin-letter word or an IRI: a type is
   the schema.org name (`FAQPage`) in every language, never a translation.
5. **Script load order**, and it is load-bearing.** The contract is not a fixed
   list**: every share/save module tag must precede the **first host script** —
   `script.js`, `symbol-explorer.js`, `printablesEngine.js` and the other entries in
   `HOST_SCRIPTS` (`scripts/lib/share-save-tags.js`). `header.js`, `styles.js` and
   `renderer.js` are **not** hosts and normally come first, all `defer`. A live page
   looks like this:

   ```html
   <script src="/header.js" defer></script>
   <script src="/styles.js" defer></script>
   <script src="/renderer.js" defer></script>
   <script src="/js/share/share-core.js" defer></script>
   <script src="/js/saved/saved-items.js" defer></script>
   <script src="/script.js" defer></script>
   ```

   The modules are dependency-free; `script.js`'s init calls into `share-core.js`, so
   a module tag placed after its host makes the generator throw and render zero cards.
   **A printables page owes a third module**, `/js/printables/printPrefs.js`, tagged
   **without `defer` on purpose** — some pages load `printablesEngine.js` as a classic
   script and read `printPrefs` at top level.

   **Never hand-place these tags.** `npm run inject:share-save-tags` positions them and
   `npm run check:share-save-tags` gates presence **and order**.

   **A deferred `header.js` takes a placeholder**, `<div id="shared-header"></div>`
   directly before its tag. `header.js` replaces it, and `style.css` reserves the
   header's height in it, so nothing moves when the header lands; without one the
   whole page jumps down by the header's height. `npm run check:document-head` gates
   it. A classic `<script src="/header.js">` in the body needs none.
6. **Dark mode** via a `dark` class on `<html>`, never a `prefers-color-scheme`
   media query.
7. No inline `<style>` blocks and no inline styles — add to `style.css`.
8. **The AdSense loader** in `<head>` (`npm run check:ads`) and **the Funding Choices
   tag** (`npm run check:funding-choices`). Both gate site-wide. Two classes must
   carry **no** loader — `404.html` and iframe sources (`<tool>/embed/index.html`);
   see `.claude/rules/ads-and-monetization.md`.

**A file with an `<html>` element is a page.** Two tracked `.html` files are not —
a search-engine verification stub that must stay byte-exact, and a script fragment
under `scripts/`. Neither takes any of the furniture above.

## Structured data must mirror what the reader sees

`FAQPage`/`QAPage` JSON-LD may only contain questions and answers the page
actually renders. Content inside an accordion or `<details>` counts as visible;
content that exists only in the JSON-LD does not.

The rule cuts both ways and both halves have failed here:

- **Never add FAQ schema for Q&A the page doesn't render.** If the copy is worth
  marking up, put it on the page.
- **Never edit or trim a visible FAQ without updating the JSON-LD.** The stale half
  is the more common failure, and **paraphrase is not a match** — the comparison is
  on the actual strings.

House markup is either the JS-bound accordion
(`<div class="faq-item"><button class="faq-question">` + `.faq-answer`) or the
JS-free disclosure (`<details class="faq-item"><summary class="faq-question">`).
Prefer `<details>` on any page that does not load `/script.js`.

`npm run audit:faq-schema` is the whole-site picture; `npm run check:faq-schema` gates
every page a PR touches.

**Never hand-write a schema.org `citation` array or hand-edit a Sources block's
JSON-LD** — it is generated from the block so the two cannot drift.

**A research study that shows its data files declares a schema.org `Dataset`**
with a `name` and a `description` of 50 to 5,000 characters (the two properties
Google's Dataset documentation requires before it lists a dataset), plus one
`DataDownload` per data file its data table shows, each naming a tracked file with
the format of its extension. Write the description from the study's own data
table, in plain characters. Anything under `data/scripts/` is code, not data. Add
a `license` only once the owner has chosen one: no study states a data licence
today. `npm run check:research-datasets` gates the whole tree; reasoning in
`docs/architecture/validation-system.md`.

## The payload must exist in static HTML

Several search and AI crawlers execute no JavaScript, so a page whose payload is
built on load ships a heading above nothing. A page that renders a **collection
grid** or a **country-flag tile grid** carries its pre-rendered block:
`npm run prerender:collection-grids -- --write` / `npm run prerender:country-flags -- --write`.
Never hand-edit a pre-rendered block, and never add a second copy of the markup to
a generator — `gridSectionsHTML()` and `countryFlagRowsHTML` in
`symbol-explorer.js` are their single owners.

## A copy grid's layout follows what it holds

A `.flag-rows` grid of `.flag-emoji` tiles is drawn for **one visual character per
tile** (★, √, 🇰🇷, 👨‍👩‍👧). A grid holding **composed text objects** (kaomoji,
dongers, emoji combos, borders, phrases) carries `flag-rows--text` in its static
HTML and renders as expression cards. The class follows the contents, never the
page type: `npm run fix:text-object-grids` writes it, `check:text-object-grids`
gates it whole-tree, and `isTextObject()` in `symbol-explorer.js` is the one
definition. Never widen `.flag-row` or drop `.symbol-tile`'s `aspect-ratio` to make
an expression fit: that ratio is what gives every glyph its 43x43 target. A
component that reuses `.symbol-tile` for text (`.uname-chip`, `.symbol-tile--combo`)
sets `aspect-ratio: auto` in its own rule.
Measurements and the decision: `docs/architecture/copy-tiles.md`.

## A copy fallback in a page keeps `execCommand`'s answer

The script-file rule holds in a page too: an inline script, an `on*` attribute or a
`javascript:` URL that falls back to `document.execCommand("copy")` keeps the answer
and confirms only when it is true. `check:copy-fallback` reads every script a browser
would run in a page, at the page's own line and column. Rule:
`.claude/rules/frontend-javascript.md`; evidence: `docs/architecture/copy-share-save.md`.

## Art ships in the same change

A new or edited page's `og:image`, `twitter:image` and declared hero figure must
point at files that **exist on disk in the same commit**. Googlebot fetches new
pages within hours of the sitemap picking them up; a 404 on that first fetch is
recorded before any later fix lands. Never rely on a follow-up "generate the
missing art" pass. Run `npm run check:new-page-images` before opening the PR, and
use the `page-art` skill to generate.

## `updates/` entries: exactly one verification date

One verification date per entry, as the **last `guide-pill`**, agreeing with the
page's own `datePublished`. **No verification stamp in body prose.** Three kinds of
date live on these pages and only one is a stamp:

| kind | example | where |
|---|---|---|
| **stamp** | "Last checked September 1, 2026" | the pill, page-level |
| **scoped** | "As of September 2, 2026 no date has been announced" | **stays inline** |
| **factual** | "Unicode 18.0 publishes on September 16, 2026" | ordinary content |

`dateModified` is not a verification date and must not be used as one. Locale
entries carry **one** localized pill and no `Published` half, and its date must
equal the EN parent's `Verified` date. An entry with no English parent (registered in
`data/canonical_intents.json`, allowed since 2026-11-14) carries its own single pill.

## A title outlives the status it reports

On any page that tracks something with a lifecycle (a Unicode or emoji character on
its way to a release, a platform rollout, a game-rule change), the `<title>`, H1,
`og:title`, `twitter:title`, JSON-LD `headline`/`name` and the card-art title name the
subject and carry **only a terminal fact** ("Final in Unicode 18.0", "Published
September 16, 2026") **or a status-neutral phrase** ("Release Date", "Rollout
Status"). A **transient** status (candidate, draft, beta, frozen, coming, accepted,
expected, "confirmed for", "not live yet") belongs in the body, the meta description
or the `updates/` pill, where the next update moves it without a retitle. A retitle
rewrites the card art and every locale sibling. **A retitle never changes the URL.**
Owner decision and evidence: `docs/decisions/content-lanes.md`.

## Text is escaped exactly once

A page carries one level of escaping: `&amp;` for an ampersand, `&#39;` for an
apostrophe. Text escaped twice shows the reader the reference itself
(`Kaomoji &amp; faces`, `d&#x27;amour`). Three places decide it:

- **A library page spec stores the plain character** in every field except
  `paragraphs` and `sources`, which the generator emits as HTML; it escapes the
  rest. A stored `&amp;` reaches the page as `&amp;amp;`.
- **JSON-LD holds the characters a reader sees, not references**: the block is not
  HTML-decoded, so `"headline": "A &amp; B"` reaches a structured-data reader as
  `A &amp; B`. The library generator writes FAQ answers the same way, but
  schema.org lets an answer carry HTML and some pages write it so. The site has not
  settled on one convention, so the gate does not read answer text. Keep a
  reference only where the sentence is about the reference ("escape it as &lt;"),
  and keep a `<` that would open a tag escaped.
- **A page that is showing a reference says so**: it sets it in `<code>`, or names
  HTML (or an entity) before it in the same sentence. A later sentence, a heading
  or a block card next to it does not count; the links of one chip row or
  breadcrumb read as one sentence.

`npm run check:double-escape` fails a PR that adds one of the two gated shapes to a
page or spec it touches. The shapes are an ampersand used as "and" (spaces around
it, or letters of a script written without spaces) and an apostrophe or quotation
mark. It reads them in page text and attributes, in a JSON-LD headline, name or
description, and in a spec field other than `paragraphs`, `sources` and
`symbols`. Findings a file already had are counted, not failed, and
`npm run audit:double-escape` lists them all. On a library hub, an apostrophe or
quotation mark that the hub builder's `decode()` leaves escaped in a card it
generates is reported, never failed; anything else in the generated block is
gated. `&amp;lt;`, `&amp;gt;` and symbol references are a review item, not a
gate. The reasons and the counts are in `docs/architecture/validation-system.md`.

## Accessibility and copy rules also apply here

See `.claude/rules/accessibility.md` and `.claude/rules/editorial-copy.md` — both
scope to the same files.
