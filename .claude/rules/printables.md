---
paths:
  - "printables/**"
  - "{de/zum-ausdrucken,es/imprimibles,fr/imprimables,id/printables,it/da-stampare,nl/om-uit-te-printen,pl/do-druku,pt/imprimiveis,tr/yazdirilabilir,ja/purinto}/**"
  - "js/printables/**"
  - "data/printables_*.json"
  - "data/printable_tool_duplication_exclusions.json"
  - "scripts/**/*printable*"
---

# Printables

Deeper reference: `docs/printables/` (the render defect registry, print-settings
measurements, quality audits) and `docs/decisions/printables-scope.md`.

**To add or change a printable surface, use the `printables-surface` skill.**

## Scope: the test governs, the examples illustrate it

A printable belongs in this repo only if the thing being rendered is **text**: a
letter, number, word, name or phrase. **The test: is what prints something a
visitor could type, whether they type it or pick it from a ready-made set?** If
the sheet's content is a shape, a path or a sum, it is not a printable for this
repo.

The test is about **what prints, not how it was chosen**. A page with no input at
all passes when its sheet is text: an A to Z letter picker, the Dolch sight-word
list, a fixed word such as "Mom" in cursive. Why the wording changed:
`docs/decisions/printables-scope.md` (2026-09-26).

In scope: bubble/cursive/block letters, coloring pages, tracing sheets, a
dot-to-dot of a *name*, name puzzles, banners spelling a word, and word searches,
crosswords and word scrambles **built from typed words** (owner decision,
2026-09-16 — the test wins over the older exclusion list).

Out of scope: mazes, shape-only tracing, pre-writing motor strokes, math
worksheets. What they print is a shape, a path or a sum, not text anyone could
type. That demand is real and belongs to a possible future separate property; do
not build it under this brand.

**One owner exception (2026-10-04):** `/ja/purinto/unpitsu/` prints 運筆
pre-writing paths. The owner approved it as a native Japanese school job; it
does not reopen the boundary for any other page or locale
(`docs/decisions/printables-scope.md`).

Nothing here bypasses the rest of the rules: a new URL still goes through
`.claude/rules/content-architecture.md` (Hub-vs-Spoke, "check who already owns it")
and, for a locale page, `.claude/rules/localization.md`.

**Japanese sheets have their own engine** (`js/printables/jaSheets*.js`): every
sheet is an SVG whose user unit is a millimetre, exported by rasterising that
SVG, not by cloning HTML. Its architecture and how a new Japanese page plugs
in: `docs/printables/ja-worksheets.md`.

Word-search entry is the **long tail and the anti-copying batch feature**, never
the head terms — `word search maker` is KD 72 and `crossword puzzle maker` KD 56.

## Every printables page carries its sheet preview

Page 1 of the page's own PDF, as a PNG in its preview box: what a crawler that runs no
JavaScript sees where the tool is, what the sitemap declares for image search, and what
Pin pins (without it a pin falls back to the landscape brand card). A new page takes its
first one with `node scripts/capture-printables-previews.js --only <slug>`, then
`python3 scripts/wire-printables-previews.py --write --only <slug>`; a new tool also adds
its PDF button to the capture's `PRIMARY` and its preview box to the wiring's `TARGET_IDS`.
Run `--write` with `--only`: twelve locale pages carry a hand-written alt that a blanket
run would replace. `npm run check:printables-previews` gates it, whole tree.

## A visual asset is the follow-up, never the default

Copy-paste Unicode is the front door and satisfies the job fastest. Never make a
printable the *default* answer for a query plain characters already serve.

## A surface the engine reads must be a surface it routes

`buildPrintOptions()` mounts the print-settings panel, the share row, the saved
strip and the recent strip — **all four, from one anchor**, and it returns early
when that anchor is null. So an action surface added to the `el` map but not to
`firstActionSurface()` costs a page every one of them, silently: the mount is
written at runtime, so there is nothing in the HTML for a static page check to
miss. That shipped on the three puzzle makers for three days.

The same shape applies to `pngExportTarget()`, which gates whether the page
offers **Share as image** at all.

`npm run check:printables-surface-wiring` compares the engine against itself and
gates on it. It exits **2** rather than 0 when it cannot locate `el`,
`firstActionSurface()` or `pngExportTarget()` — a rename fails closed instead of
reporting a comforting clean. If you rename or restructure one of the three,
update the check in the same change.

## Two pages must not own the same tool

The engine mounts a surface from an element id, so this is a one-line mistake. See
`.claude/rules/content-architecture.md` → "Two pages must not offer the same tool".

## A sheet option follows the job, not the page

Which options a sheet offers is decided by what the sheet contains, so the same
option looks and behaves the same wherever it appears:

- **Class set** wherever a typed **name** makes the sheet. It is one control,
  `mountAudience()`'s "Who is this for? One sheet / Whole class" switch, built from
  the page's `details.pt-roster-field`. Author that disclosure, never a second
  switch. A roster that is a **word list** (spelling list, sight words) is marked
  `data-roster-kind="words"` and keeps the disclosure. `rosterEntries()` is the only
  reader of the switch; read the roster through it.
  The remembered list has one way out: `mountRosterClear()`'s "Clear names" button empties the box
  and removes `utg_printables_roster`. English pages only until its label is translated, and not on
  the frozen `block-letters` page (`BATCH_FROZEN`). That key holds **class lists only**: a word list
  (`data-roster-kind="words"`) is remembered per page under `utg_printables_wordlist:<path>` and
  cleared by emptying its box, and a `CFG.fixedWords` page remembers nothing. Sharing one key filled
  the handwriting generator's spelling list with a remembered class. The four word tools' list boxes
  (spelling, word search, scramble, crossword) use the same per-page key.
- **A word list travels between tools; a class list never does.** The "Same list, another
  activity" row (`mountWordCarry()`) links the four word tools and the handwriting generator with
  `?words=` / `?roster=`, serialised by `wordList.carryFor()`, the parser the destination reads
  with, so a clue's comma reaches the crossword intact. Children's names stay in localStorage.
- **Title and name/date line** live in one "More" section per tool, built by
  `mountMore()` in two scopes, `letters` and `word`. Read them through
  `moreTitle()` / `moreFooterOn()`, never from an element id. The name/date default
  is what the sheet printed before the section existed: on for a sheet a child hands
  back, off for a display piece. An empty title keeps the sheet's own.
- **Print size** wherever letters print; every letter page has an A–Z batch.
- **Save all levels** wherever the sheet has levels.
- **A control's label exists in every language the page ships, or the control is
  not mounted there.** Never show an English label on a locale page.
  `npm run check:printables-i18n-parity` reads every per-language table in
  `js/printables/*.js` and fails on a key `en` has that a language whose pages
  mount the control lacks (delta against the merge base; standing gaps are
  reported). A key every caller tests for first (`X.key && …`) is optional and
  only reported. Never fill a row with the English string to pass it.
- **Recent and saved sheets** on every surface, from `printPrefs.js`, which all three
  engines load. Do not keep a second reader of `utg_printables_recent`.

## The print settings own the sheet

- **Never hardcode a printed figure's height in inches**, and never estimate the
  height of a title or footer to work one out. `applySheetMetrics()` publishes
  `--pt-page-h` (exact: paper minus chosen margins minus the print root's padding)
  and `--pt-body-h` (a deliberately **generous** estimate, only for the
  `min-height` layouts that cannot self-size). The single-character and book prints
  are **flex columns** so the title and credit claim their natural space and the
  figure absorbs the rest — nothing has to know how tall a heading is. A fixed
  8.4in figure is how one letter printed across three sheets on every landscape
  setting.
- The error directions are not symmetric: a `min-height` that overshoots spills
  onto a second page; one that undershoots merely stops short of the bottom.
- **Never add a control to the Print settings panel without a visible consequence
  in the preview.** The panel spent its first three days wired only to the `@page`
  rule, which is indistinguishable from a panel that does nothing. Every handler
  calls `paintPaperPreview()`. The preview card **is** the chosen paper — its
  aspect, margin and ink-saver state — and is capped by **height**, not width.
- Every sheet action writes a **PDF**; the print dialog is the fallback only. There
  is no row that offers a print button.

## A ruled practice row takes its box from the page, never from the word

- **A row's coordinate system is the ROW's, not the content's.** `wordOutlineGeom()`
  returns `model` (the ink the word occupies) and `w` (the box drawn around it) as
  two numbers. They were one, and that was RF-015: the viewBox was sized to the ink,
  `width: 100%` stretched it to the line, the height followed the word's ratio, and
  six near-square rows were a 39in sheet. Measured on US Letter portrait before the
  fix: `A` printed at **0.210** of full size, `Christopher` at 0.805, German worst at
  **0.176** because its Lineatur raises the box to `0 0 200 240`.
- `layoutPracticeRow()` gives the viewBox the row's own aspect, read from the row's
  measured box, and the row's height comes from CSS — a flex share of
  `.pt-sheet-page.is-fitted` on a sheet, a fixed band in the preview. **Run it inside
  the state you are measuring**: the PDF, PNG and `beforeprint` paths each call
  `layoutPracticeRows()` because the surface is `display: none` outside them and a
  row measured on screen is not the row on the paper.
- **The floor is a floor.** A name wider than the line still widens its own box;
  clipping a child's name is worse than a slightly short page.
- **A national ruling with a size in millimetres is a physical standard, not a
  proportion.** Seyès is 8 mm between heavy lines and 2 mm interlines
  (`RULINGS.seyes.physicalBandMm`). Fitting its band to the row's box printed it at
  **2.03x** on A4 (16.2 mm main-line pitch, 4.06 mm interline; 14.8 mm on Letter, 8.9
  mm on A4 landscape). `physicalRowBox()` reads the row's box, `sheetPxPerMm()` turns
  it into paper (exact on the print surface, where a CSS pixel is 1/96 in), and the
  viewBox is made that many units wide and tall; `layoutPracticeRow()` does it for name
  rows and `layoutGenRow()` for the generator's trace rows. The drawing keeps its
  coordinates, so the type stays in proportion to the band (an 8 mm band carries an
  8 mm letter). Stroke weights are carried in millimetres (`RULE_STROKE_MM`). A row
  too short to hold the drawing at that scale falls back to the floor and prints a
  band under 8 mm (8 rows on A4 landscape: about 4 mm). The on-screen preview keeps
  the proportions at a readable zoom (`PREVIEW_MIN_BAND_PX`). A ruling without
  `physicalBandMm` (standard, Lineatur) takes none of these paths. The single-letter
  figure is not a practice row and is not laid out this way. `npm run
  check:runtime-smoke` reads the exported bitmap and fails above 2.15 mm / 8.3 mm.
- **A physical ruling prints its own scale check.** A page unit whose rows are laid out at
  the standard's scale carries a 2 cm actual-size bar in its credit row
  (`calibrationNode()`), so "fit to page" is visible on the paper. The geometry has one
  owner, `printPrefs.calibrationBar()`, which the tiled wall letters draw from too; never
  draw a second bar. It is labelled with a numeral and a unit only, because no translated
  "print at actual size" sentence exists. `npm run test:calibration-bar` holds the
  geometry; the smoke check measures the bar in the bitmap (20 mm ± 0.3).
- **Composition is `practiceCompose()`, and there is one of it.** Model placement for
  all four practice styles is that function, in row units, driven by measured ink —
  never by a character count, because `WWW` and `iii` are three characters and two
  different lines. Adding a style means adding a case there, not a second renderer.
- **Whether the control is shown is computed, not guessed**: compose all four styles
  and compare. It answers for the **sheet**, not the preview card — those are
  different widths, and the setting changes the worksheet.

## A page unit pinned to the paper must be able to shrink into it

`markFittedPage()` gives a page unit `is-fitted`, and `.pt-sheet-page.is-fitted` is a flex
column with `height: var(--pt-page-h)`. Once a unit has a fixed height, **nothing downstream
rescues content that does not fit**: `renderPages()` paints the unit through a
`<div style="overflow:hidden">` at the unit's own height, so overflow is CUT IN THE FILE
rather than scaled to fit.

- **A `min-height` inside a fitted unit is a floor `flex-shrink` cannot cross.** Give every
  sheet and row inside one `min-height: 0` scoped to the variant, and let `flex: 1 1 auto`
  decide the height. `npm run check:fitted-page-fit` gates this.
- **A `--pt-*-h` budget is not a layout.** `--pt-sheet-h` is the page minus the credit band and
  knows nothing about a title; `--pt-body-h` budgets a different band again. They size a sheet
  that flows; inside a fitted column they are a second, conflicting answer to a question flex
  has already answered, and the larger one wins. That was RF-016: 38.4 + 16 + 812.2 + 115.2 =
  981.7px of content in a 927.4px box, and the bottom 54.3px — most of the credit QR and the
  whole credit URL — was cut out of every PDF and PNG on the 20 ruled name routes.
- **`fit` does not measure this and cannot.** `fit = pageHeight / unitHeight` measures a unit
  sized by its content. The moment a unit is pinned, `fit` is 1.0000 by construction — it stays
  green while the file loses content. Measure the unit's DESCENDANTS against its box instead.
- **Prove it by decoding, not by looking.** The credit QR is the canary for this whole class,
  because it sits last in the column and is machine-readable: render the print surface at print
  resolution and feed the bitmap to a QR decoder. Before the RF-016 fix nothing decoded on any
  of the 20 routes; the page and every rectangle on it measured correctly throughout.

## The export is a CLONE, and it drops what it is not told to carry

`printablePdf.js` writes the PDF and the PNG by cloning the print surface, inlining a **named
list** of computed properties onto the clone, and painting that through an
`<svg><foreignObject>`. `width` and `height` are on the list, so **a property that produced the
layout and is not on the list is dropped while the box it produced stays behind** — the children
reflow inside a box that still reports the old size and paint over whatever follows.

That is not hypothetical. `.pt-search-words` is `columns: 3 8rem`; neither `column-count` nor
`column-width` was carried, so the word search's clue list exported as one column, ran across the
Name/Date row and the credit QR, and lost three of its ten words off the page — **at default
settings**, for as long as the tool has existed. The crossword's word bank reuses the class and
did the same to its clue columns.

**Nothing in the DOM shows this.** The page, the preview and every geometry assertion over the
print surface are correct; the defect exists only in the clone.

* **Adding a CSS property to a print-surface rule means adding it to `PROPS`.**
  `npm run check:print-export-properties` compares the two and fails the build otherwise. A
  shorthand whose computed value round-trips (`overflow`, `border-radius`, `columns`) carries its
  longhands; a property that genuinely cannot affect a static raster goes in that script's `INERT`
  list **with its reason**, never silently.
* **`::before` / `::after` do not survive the clone at all** — `cloneNode()` does not reproduce
  pseudo-elements. The check reports them as a note. Do not style a printed sheet with one.
* The geometry a sheet must satisfy — no two sibling regions sharing space, no child escaping a
  box that does not clip it, nothing past the paper's width, no page rescued by shrinking it — is
  `js/printables/renderInvariants.js`, gated by `npm run test:render-invariants` against recorded
  before/after geometry of that word-search export.

## Attribution

**Never hand-author a QR code, a second QR encoder, or a credit block.** The
encoder is `js/printables/qr.js` (`npm run test:qr` gates it) and the footer is
`creditNode()`/`attachCredit()`.

- The footer goes **inside each page unit**, not on the wrap: the PDF writer
  rasterises explicit `.pt-*-page` elements and **drops everything outside them**,
  so a footer on the wrap prints from the browser dialog and vanishes from the PDF.
- Link rects are measured **inside** the rendering state — the print surface is
  `display: none` the moment the rendering class comes off and every rectangle then
  reads zero. The annotation rectangle derives from the **image placement**, not the
  page box.
- **A QR has a minimum physical size and it is not a style choice.** A credit URL
  encodes as a version-5 symbol; at 0.42in that is 0.24mm per module against the
  ~0.5mm a phone camera needs. 0.95in decodes. Check it by **decoding a render of
  the print surface at print resolution**, never by looking at it — a QR that is too
  small looks exactly like a QR.
- The QR encodes **the page**, not a preset URL: a preset carrying a class roster
  runs past 200 characters, and the resulting version-9 symbol is unreadable at this
  size. The Share row is where the preset link lives.

## Letterforms: measure before hollowing

- **Never give a page a hollow outline without measuring the face's stem width
  first.** The default stroke of 9 closes UnifrakturMaguntia's hairline connectors
  to solid black (stem 6 at the 5th percentile). Set `CFG.strokeWidth` from the
  measurement.
- **Never ask a single-weight font file for weight 700.** Synthetic bold is
  non-deterministic across engines and additive to the stroke drawn over it. Set
  `CFG.fontWeight` to a weight the family actually ships — check
  `assets/fonts/manifest.json`. A synthetic-bold question needs **two** browser
  engines to be measured, not one.
- `CFG.traceable` (hollow letters) and `CFG.ruledRows` (handwriting guidelines) are
  **separate, opt-in flags**. A ruled row is right for a child practising a name and
  wrong for graffiti name art. **Never turn guidelines on globally.**
- `addRuling()` is the one owner of a ruling — a surface needing it in its own
  coordinates passes geometry to it rather than drawing its own lines. A
  fixed-fraction national ruling (Seyès, Lineatur) takes the **trace surface's
  band-to-type ratio**; only `standard` reads the face.
