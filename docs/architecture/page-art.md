# Page art — the hero/OG pipeline and its traps

Invariants: `.claude/rules/html-pages.md` → "Art ships in the same change",
`.claude/rules/generated-artifacts.md`, `.claude/rules/fonts.md`. Procedure: the
`page-art` skill. Past backfills: `docs/image-seo-fixes.md`.

## Why art ships in the same change

Google crawls new pages within hours of the sitemap picking them up. If the art is not
there yet, **Googlebot's first fetch of that image 404s, and that broken first
impression is recorded before any later fix lands.**

This has been a real, recurring pattern — see `docs/image-seo-fixes.md` and the several
past "GSC 404 cleanup" commits that backfilled hero/OG art for pages already shipped,
most recently diagnosed from live GSC crawl-stats data in an internal review
(2026-07-24).

## Two image-asset scripts, not one, and the split is the point

- **`check-image-assets.py`** (`npm run check:images`) — whole-site audit. Requires
  every indexable page to have `og:image`, `twitter:image`, a real hero file (if
  declared) **and a Pinterest pin**. The site carries a large, deliberately-paced
  Pinterest-pin backlog, so this script is close to always reporting failures
  site-wide. Useful as a dashboard; it could never function as a per-PR merge gate
  without being permanently red. **Its CI step is intentionally informational.**
- **`check-new-page-image-assets.py`** (`npm run check:new-page-images`) — the actual
  **gate**. Diffs the PR against its base and checks **only** the HTML this branch
  adds or changes, for `og:image`/`twitter:image`/hero — **not** Pinterest pins,
  intentionally out of scope. Because it is diff-scoped, pre-existing backlog can
  never make it fail.

## Scoping: a bare run is refused

`generate-site-art.py` **exits 2 on a bare run.** Use `--only <slug>` (repeatable;
slug = the page path with `/` replaced by `-`, so `tr/gotik-yazi/index.html` is
`tr-gotik-yazi`), or `--all` for a genuine full regeneration. `--dry-run` lists what a
run would write, and an `--only` prefix matching no registered page is an **error**
rather than a silent no-op.

**`--only` matches by prefix, not exact slug** — `--only answers` regenerates all 86
`answers-*` pages, and `--only category` all of `category-*`. When you mean an exact
set, check `git status` against the set you intended and revert the surplus; a slug
that is a prefix of its siblings will quietly pull them in (a 555-page run wrote 701
pairs this way).

**A run skips any page whose hero+OG already exist** — "already there" means "done", so
a run only ever fills gaps and costs nothing for finished pages. `--force` re-renders
anyway (needed when the brand skin itself changes). A full `--all` run on an unchanged
tree now writes **0** files instead of 119.

The default was flipped because a full run rasterises ~1,200 pages, and **on a machine
whose font build differs from the one that produced the committed PNGs that rewrites
hundreds of visually identical but byte-different files** — churn that then has to be
spotted and reverted by hand. That happened on three consecutive locale batches on
2026-08-11 (119 files the first time) and was caught each time only by reading
`git status`. A capable filter already existed as an undocumented positional argument;
nobody used it because nothing said it was there **and the dangerous path was the
default one.**

## Card titles: a too-long title was silently truncated

`og_png_svg` wrapped the title and kept `[:3]`, discarding the rest with nothing in the
output to say so. The tone standard makes titles *longer* — they carry the answer, not
the filing system — and the first pass that applied it to nine pages truncated **seven**
of them mid-phrase: `Middle East Currency Symbols: 5 Have Their Own,` with the answer
cut off. **It was caught by reading a rendered PNG, which is the only place it was
visible.**

Two things changed, and the split matters:

- **The cap was one line too tight.** Four lines fit and five do not, and that is
  geometry rather than taste: the block is centred on y=250 and grows upward by 33 per
  line, so at four the first line's ascender sits at y=106 and clears the kicker
  baseline at y=96, and at five it sits at y=73 and collides. `OG_TITLE_MAX_LINES` is
  4. That alone repaired **17 of the 24** titles already overflowing.
- **What still cannot fit is reported, never dropped.** `_fit_title` collects every
  overflow with the words it lost and the run prints them at the end.
  `--strict-titles` makes it exit 1. Reported by default because 24 titles were already
  in that state.

`--dry-run` measures titles without rasterising anything — over the pages already
holding art too, since whether a title fits is a property of the registry rather than
of what is on disk. So **`--dry-run --all --strict-titles` is a cheap whole-site title
check.**

**The fix for an overflow is never to shorten the answer away.** Put the head term in
the card title and the answer in the **sub** line, which does not wrap. Seven titles
remain over the cap, all `unicode-18` emoji-vote and beta-review pages in `ar`, `de`,
`ko`, `pl`, `ru`, `th`; shortening those is a content decision per page.

## Card subtitles: the generator sliced the tagline mid-word

*2026-12-20.* `generate_library_page_from_spec.py` registered each new page's card with
`hero_tagline[:70]`, a code-point slice. 51 of 128 generated entries carried one, and 29
of them reached a card with no hand `PAGES` entry in front: cut mid-word (`…adun`,
`…का एक रेफर`) or long enough to run under the motif. Like the titles, it was visible
only in the PNG.

- `card_sub()` now takes a whole phrase of the tagline, cutting only where the tagline
  itself breaks (sentence end; colon, semicolon or dash; a comma inside the first clause;
  a space, less a dangling word of three code points or fewer), within 46 width units (a
  CJK character counts 2, a combining mark 0) and 55 only when nothing fits. A CJK run
  with no break in reach gives no subtitle rather than a cut. `npm run test:spec-combos`
  pins it, and fails on any registry sub sliced from its tagline that no hand entry
  overrides.
- `_register_art` never overwrites an entry, so the fix reaches new pages only. The 29
  existing cards got hand `PAGES` entries (three Hindi in #1327, 26 more on this date):
  same title and motif, and a run of the page's own tagline as the sub.
- Still open: 18 registry subs are whole but wider than 55 units, a full tagline or a
  hand-written registry sub (mostly `ko` and `sv`). Not changed.

## Page-derived motifs

The registry in `PAGES` pairs each page with a motif function. **718 of 1,209 pages
were registered against a motif that takes no per-page argument**, so every page
sharing it got a byte-identical drawing: 66 country emoji-combo pages all showed the
same anonymous flag, and `library/moai-emoji` and `library/clown-emoji` shared one
generic smiley. Meanwhile `scatter_glyphs`, which *does* take the glyphs as an
argument, was already producing 190 distinct images across 239 `symbol/` pages. **The
mechanism worked; it just was not applied.**

`motif_from_page(slug, motif)` closes that by reading the page's **own** copy tiles
(`data-symbol` / `data-text` / `data-copy` / `data-char`) — authoritative,
zero-maintenance, and self-correcting when a page's symbols change. It is deliberately
conservative: a motif already carrying per-page arguments is returned untouched, and a
page with nothing to read keeps its hand-chosen motif, so `answers/*` prose pages still
get the Q&A card that suits them. Result: **488 → 884 distinct drawings across 1,209
pages.** `--no-page-motifs` restores the registry's literal motif.

Three routing rules, each learned from a wrong result rather than reasoned up front —
**do not "simplify" them without re-rendering the named pages:**

- **Emoji tiles win outright.** `library/moai-emoji` leads with the moai it is about
  and carries unrelated kaomoji further down; preferring runs drew a face on the moai
  page.
- **Otherwise runs beat single glyphs.** Every free-fire page opens with the same
  ornament tray (`꧁ ༒ ࿐ …`), so drawing those gives all of them one picture, while
  their sample names are genuinely their own.
- **For emoji, take the page's leading grid, not a spread.** Sampling across everything
  a page mentions put a bank and a bicep on the moai card.

## Indic text is shaped by a second renderer

cairosvg has **no text-shaping engine**. It draws each code point with the font's
default glyph, left to right, in the order typed. Latin, CJK and Thai survive that, and
`spanned()` pre-shapes Arabic so it does too. An Indic script does not: a Devanagari vowel
sign such as `ि` (U+093F) is typed after its consonant but drawn before it, and a virama
(U+094D) fuses two consonants into one conjunct glyph. Every Hindi card from the first one
until 2026-12-20 drew `सिंबल` as `सबिल` (the i-matra after its consonant, the conjuncts broken
apart). A comment in the generator stated the opposite: that Noto Sans Devanagari's
precomposed conjuncts rendered correctly with simple mark placement. Nobody had looked
at a rendered card side by side with a browser's rendering of the same text.

`rasterize_card()` is now the only way a card becomes a PNG, in all three scripts that
draw one (`generate-site-art.py`, `generate-locale-art.py`, `relocalize-og-kickers.py`).
A card with a `<text>` element carrying an Indic combining mark (U+0900–U+0DFF, general
category Mn or Mc) is drawn in two layers: cairosvg draws everything except that text,
`rsvg-convert` (librsvg, which shapes through Pango and HarfBuzz) draws only that text,
with the card's `<defs>`, on a transparent canvas, and the second is composited over the
first. librsvg is not used for the whole card because it draws the colour emoji most
motifs are built from wrongly. **A card with no such text goes through cairosvg alone and
comes out byte-for-byte identical**, measured on six cards across Latin, Arabic, Thai, CJK
and kaomoji when this landed. A bare Devanagari letter with no mark (a `ॐ` in a motif)
needs no shaping and stays with cairosvg.

**`rsvg-convert` is required to draw a card with Indic text** (`apt-get install -y
librsvg2-bin`). Without it, `rasterize_card()` exits with that remedy and writes nothing,
because the alternative is a card that looks finished and reads wrong.

`npm run test:card-shaping` pins all of this: a conjunct (`क्ष`) must draw as one glyph,
and a Latin and an Arabic card must stay byte-identical. It needs cairosvg, Pillow and
`rsvg-convert`, which CI does not install, so it is a build-time check like the generator
itself and exits 2 (UNKNOWN), never 0, without them. It goes red when the shaping path is
bypassed (checked when it was added).

**Redrawing a locale card's text is not a `--force` regenerate.** `generate-locale-art.py
--force` re-derives a card's motif from today's registries, and a card made before a
registry changed comes back different: on 2026-12-20 it would have swapped the chat-bubble
motif on four Hindi guide cards for the generic brand mark, and a gamepad onto two that never
had one. To redraw only the text, rebuild the card from its committed motif (the motif group
in its committed hero SVG, with the `h` id prefix swapped for the card's `o` prefix), kicker,
title and subtitle. Then draw it the old way and diff it against the committed PNG before
writing the new one: an anti-aliasing-level difference (a mean of about 1 in 255) means the
inputs match. Copy no generator holds any more can be transcribed and confirmed the same way.

Devanagari's top marks also rise above a Latin ascender, so the four-line title cap
below does not hold for it: the first line of a four-line Hindi title ran into the
kicker. Such titles reached four lines because textwrap counted their combining marks as
letters. `_fit_title` re-wraps an Indic title that would need four lines with its budget
counted in letters, and titles of three lines or fewer keep the wrap they had.

## Four font rules the motifs depend on

cairosvg has **no per-glyph fallback** — it takes the first matched family and draws
tofu for anything that family lacks — so motif text goes through the existing
`spanned()`/`_resolve_family()` resolver, the same one Arabic and Devanagari titles
already use. Beyond that:

- **Emoji resolve to Noto Color Emoji ahead of Noto Sans Symbols2**, which carries
  monochrome outlines for part of the emoji range and would otherwise leave a set half
  in colour and half in black. The priority is gated on **`Emoji_Presentation`, not on
  a codepoint range**: `⚽` and `✅` are pictures, while `♥ ★ ♛ ⚜ ⚔` a few codepoints
  away are typographic ornaments, and routing those to a colour font puts a glossy red
  heart inside an ASCII kaomoji.
- **`_resolve_family` takes the base font it is resolving *against*.** Titles are set
  in `SANS` (Liberation), motifs in `SYM` (DejaVu). Testing a motif glyph against
  Liberation reports `₿` as already covered and leaves it unwrapped — which draws tofu,
  because DejaVu Sans has no such glyph.
- **`spanned()` takes the enclosing element's family** so a run resolving to that same
  family is emitted as plain text. Without it every decorative glyph in
  DejaVu-but-not-Liberation picks up a wrapper that restates the font it is already in:
  ~1,100 files of diff noise on art that did not change.
- **Never select a tile no installed font can draw.** `spanned()` drops uncovered
  characters, so an undrawable tile fails silently as an *empty* card rather than as
  tofu. `library/egyptian-hieroglyphs` is the real case — U+13000.. is in no font here,
  and selecting it produced a brand chip with nothing on it. `_drawable()` filters
  those out, and a page whose tiles are all undrawable keeps its registered motif.

**Before regenerating art, check your fonts.** `_FALLBACK_FONTS` and
`_NATIVE_FONT_FILE` name specific files; a character no installed font covers is
**dropped, not drawn as tofu**. On a container missing `fonts-noto-core` /
`fonts-noto-cjk` / `fonts-wqy-zenhei` that silently deletes glyphs from regenerated
cards. Install them first and confirm every path in those two tables exists. A card
with Indic text also needs `rsvg-convert` (`librsvg2-bin`); see "Indic text is shaped by
a second renderer".
