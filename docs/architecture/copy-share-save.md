# Copy, Save, Share, Share-image

Invariants: `.claude/rules/copy-share-analytics.md`.

## Copy was site-wide; the three actions that follow it were a single-page feature

37 JS modules in this repo write to the clipboard. Exactly one — `script.js` —
offered Save, Share or Share-as-image, and it loads on 540 of 4,639 pages. The 3,605
`library/` and `symbol/` pages, which carry **34% of every copy on the site** and
convert *better* per pageview than the generator (0.34 copies/pageview against
`usecase/`'s 0.30, GA4 2026-08-08 → 09-04), had none of the three.

**It was a data model, not an oversight, and that distinction is the useful part.**
`SAVED_KEY` held a flat array of style *names* and `toggleSaved()` bailed on
`!stylesRegistry[name]`, so a symbol, a kaomoji or a collection **could not be
represented at all.** Meanwhile the share layer had been written to be shared — its
own comment promised *"Exposed on the shared UltraTextGen namespace so specialized
generators can reuse the same mechanism later without rebuilding it"* — and had
**zero callers outside `script.js`** for months, because the only way to take it up
was to load the whole 120KB file headless, which is what `usecase/zalgo-text` and the
other specialized generators actually do.

## The three pieces

| module | owns |
|---|---|
| `js/share/share-core.js` | `buildShareUrl`, `shareCreation`, `shareCreationAsImage`, `renderCreationImage`, the button factories, the `?style=` reader, both delegated click handlers. Lifted **verbatim** out of `script.js`; it is now the only definition. Dependency-free. |
| `js/saved/saved-items.js` | the typed store `{type, value, label, href, t}` with `type` in `style \| symbol \| collection \| printable \| follow`, identity on `(type, value)`, so one glyph saved under two locale labels is one record. `UltraTextGen.saved.{all,has,count,toggle,set,clear}`; without a type, `all()`, `count()` and `clear()` cover saved items only, never a `follow` (follows, and records of a type the store does not know: *The cap evicts by type* below). Fires `utg:savedchange` with detail `{count, evicted, op, itemType}` (and re-emits another tab's `storage` event as one, with `op: "sync"`). A control calls `set(rec, on)` with the state it showed; see *A press is an intent* below. |
| `symbol-explorer.js` | a Save star per tile, Share + "Select and share image" per section (see *Image content comes from deliberate selection* below; until 2026-10-01 this was a whole-section image button), the saved-symbols strip, the incoming `?symbol=` deep link — attached **at runtime** to markup the generators already emit. |

**Nothing here edits a page's content**, and that was a design constraint rather than
a happy accident: the tiles are static HTML written into 3,605 pages by the
generators, so adding per-tile buttons to the markup would have been a 3,605-page
content diff against the parity, locale-translation and em-dash gates, for a feature
progressive enhancement delivers for free. The only HTML change is two `<script>`
tags per page, which the significance hash strips, so **no `lastmod` moved.**

## Script order got this wrong twice

Both bugs were found by driving a real browser. Neither would have shown up in a
syntax check or a diff review.

1. **`script.js` is `defer`, so it runs before anything injected after it.** The first
   injector put the modules after the host tag; `script.js`'s init then called
   `UTG.sharedStyleId()` before `share-core.js` had defined it, threw, and **the
   generator rendered zero result cards.** The modules are dependency-free, so the
   injector now places them *first*.
   **The same bug came back once more, on 300 pages, from a second cause:** those
   pages load *both* `script.js` and `symbol-explorer.js`, and the injector anchored
   on the explorer when both were present. `script.js` comes first on every one of the
   300, so the modules again landed too late. The anchor is now the *earliest* host
   tag, whichever it is.
2. **`readyState === "loading"` is already false inside a deferred script.**
   `symbol-explorer.js` keyed its init on it, so init ran during its own execution —
   before the modules that follow it in document order — and every attach silently
   no-opped. **Zero Save buttons, no error.** It keys on `"complete"` now, which makes
   the wiring independent of tag order.

The shared shape: *a check that reports nothing is indistinguishable from a check that
passes*, in its runtime form. **A save star that never attaches looks exactly like a
page that has none.**

`npm run check:share-save-tags` is whole-site rather than diff-scoped on purpose — the
shape it catches is a page generator emitting a pre-split template, so a *new* page
arrives untagged from a file the PR may not touch. **It checks position, not just
presence**, and that half was added only after the 300-page bug: the first version
asked "is the tag there", reported all 3,846 pages fine, and 300 of them were throwing
on load. `npm run inject:share-save-tags` strips and reinserts rather than skipping a
page that already has tags, because otherwise it could not repair *order* — only
absence.

## Strings are harvested, never authored

The 112 new locale strings (`save`, `saved`, `share`, `shareImage`, `clearAll`,
`copyLabel` × 28 locales) were **copied out of `locales/*.json`**, where they already
shipped translated for the generator's own Save and Share. Nothing was translated by
hand.

These pages deliberately do not load `i18n.js` — it would cost a ~30KB locale-JSON
fetch on the site's highest-traffic lane to read five short strings. So
`symbol-explorer.js` keeps its own locale table and `scripts/sync-explorer-strings.js`
copies into it (`--write`) and fails when the two drift. `share-core.js` accepts a
host-supplied `label`/`imageTitle` for the same reason — without it a Korean library
page renders Korean prose with an English **Share** button, the exact defect
`i18n.js`'s own comment records for the shadow locales, and which the browser run
caught.

The 10 locale JSONs whose `copyButtons` block existed only inside `script.js`'s
`UI_STRINGS` were backfilled from it in the same change, removing a duplicate source
of truth that `script.js`'s own comment had flagged.

## Image content comes from deliberate selection (2026-10-01)

**The principle: on library and symbol pages, an image holds what the visitor
chose, never what happens to share a section with the button they pressed.** Keep
this true in any future change to the image path here.

Until 2026-10-01 each tile section carried a Share-as-image button that drew
**every symbol in that section** onto the card, captioned with the section heading.
Someone who wanted one heart got forty under "iPhone Heart Emoji". The named sets
(ASEAN, the EU, an emoji combo; `.flag-grid-section`, rendered by `buildGrids`) had
no share at all. Both were verified against the branch before the change.

| piece | owns |
|---|---|
| `symbol-explorer.js` | after each tile section: **Share** (unchanged action: native sheet with the section link, else copy the link; only its icon became a link) and **Select and share image**. The same entry sits under a collection container when at least one set in it is a member list. While a selection is open, a tile press is routed to the selection instead of copying. `buildGrids` registers its sets in `collectionGroups()`. |
| `js/share/image-selection.js` | the selection itself, loaded on the first press (not on page load): one page-wide, temporary, ordered list; the sticky tray; the preview dialog; "Add all n" inside a member-list set; the share/download outcomes. |
| `js/share/share-core.js` | `layoutSelection` (pure, tested) and `renderSelectionImage` (the 1080px PNG), and two opt-ins on the existing `shareImageBlob`: `mode: "download"`, `downloadOnError: false`, `noTitle`. No second share implementation. |

Rules that came out of building and auditing it, each with a test:

- **One selection per page.** Every entry button opens or shows the same one and
  then reads "View selection (n)"; pressing any of them never resets it. Cancel
  clears it and puts copying back.
- **Identity is the exact string.** The same emoji in two sections is one item and
  lights in both; pressing either removes it. A skin-tone variant is its own item.
  Pages do repeat items (the flag list shows popular countries twice: 203 tiles for
  195 countries), so this is not hypothetical.
- **A set is added only by its own button**, never by the entry under it. "Add all"
  is offered only for a **member list**: two or more single graphemes, none repeated
  (`isMemberList`). Measured 2026-10-01 across the tree: 3,479 set sections are
  member lists; about 2,170 are trails with repeats (`♪ ˚ ♫ ˚ ♪`), kaomoji sets or
  text art, where splitting into removable members changes what the thing is. Those
  are **not offered** until the owner decides the unit.
- **Nothing is silently dropped.** 50 items is the limit; a 51st press, or a set that
  would pass it, is refused with a message and adds nothing (never half a set). An
  arrangement that would draw glyphs under 44px disables Share and says so.
- **Each item is drawn with its own `fillText`**, so nothing fuses across a boundary
  (two lone regional-indicator letters would otherwise become a flag). The layout
  never splits an item, so ZWJ, skin-tone and flag sequences stay whole. Rows read
  right to left on an RTL page.
- **The preview is the export**: one render per selection state feeds the tray
  thumbnail, the preview and the shared file (byte-identical in the browser test).
- **No caption is invented.** No section heading, page title or SEO title is drawn,
  and the native share sends the file alone (`noTitle`), so nothing arrives in a chat
  as if the visitor had typed it. The only other mark is `ultratextgen.com`, small
  and grey.
- **The artwork matches what was tapped.** The renderer uses the tiles' own emoji
  font stack, so an Android phone draws Noto and an iPhone draws Apple's; nothing
  promises Apple artwork. A page that shows its emoji as Twemoji pictures (the flags
  pages) gets those pictures on the card and in the tray, loaded with CORS so the
  canvas stays exportable; any that fail fall back to the device glyph. Without this,
  Windows (no colour flag glyphs) exported "SG MY ID" for flags the page showed as
  flags. On a page without Twemoji, Windows shows the letters on the page too.
- **Glyphs are never upscaled past their bitmap.** Colour emoji fonts store bitmaps
  (Apple's largest is 160px, Noto's 136px); drawn larger they blur. The card is laid
  out at a 1080px reference width and, when it holds colour-emoji text, the canvas is
  scaled so no glyph exceeds 160px: one emoji ships as a crisp 480px card. Vector
  text (kaomoji, symbols) and Twemoji SVGs scale cleanly and keep full size.
- **Artwork never holds the image up.** Each Twemoji picture races a 1.5s timeout
  and falls back to the device glyph, so a stalled CDN or blocker cannot leave Share
  stuck on "Making image…".
- **Expressions get room.** When an item is wider than a glyph (a kaomoji, a combo)
  the gap between items is a full em, wider than any gap inside one.
- **The card is as tall as its content**, between 1.91:1 and square, so a row of
  three emoji is not a square that is three-quarters blank. Row choice prefers the
  fewest rows within a size-graded share of the largest possible glyph (60% up to
  four items, 65% up to twelve, 90% beyond): a short expression stays one phrase,
  ASEAN sits 5 + 5, fifty flags fill a near-square block.
- **Blank glyphs are not drawable.** Whitespace, default-ignorables, U+2800 (braille
  blank) and the Hangul fillers are disabled while selecting and renamed from
  "Copy …" to their own name; the audit exported a blank card from a braille-blank
  tile before this.
- **A set that cannot join yet says so.** While selecting, each structured set shows
  "This set can't be added to an image yet." instead of silently doing nothing.
- **Saved items stay separate.** The star is a lasting store; the selection lives
  only as long as the page and never reads or writes it. The saved strip keeps its
  own Share pair.

### Analytics for the selection

`share_text` is still written only by `pushShare`. A completed share is
`share_method: image`, a download `image_download`, both with
`share_surface: library_selection` and `share_item_type: selection`, so the new path
is separable from the old `library_section` image rows (which stop on the ship date:
read any `library_section` image series across that date as a definition change).
A cancelled sheet records no share and triggers no download.

The path to a share is a separate event, `image_selection`, with
`selection_action` in `start | reopen | preview | add_collection |
remove_collection | limit | cancel | share_cancelled | share_failed | render_failed`,
`selection_count` and `locale`, every key on every row. **None of these is a share**,
and none carries the chosen items. Like every new dataLayer event here, it reaches
GA4 only once GTM has a tag for it; until then it is visible in the dataLayer only.

### Evidence

Screenshots and real exports (downloaded from headless Chromium at 390px, 2x) are in
`docs/architecture/evidence/image-selection/`: the resting state, selection mode, the
preview, ASEAN after "Add all", Arabic RTL, kaomoji text cards, and exports for one
emoji, a combination across sections, the ASEAN set, the same set on the Twemoji page,
and the 50-item limit.

A second review pass confirmed the fixes and found three more: a stalled Twemoji
request could hang the image, Cancel during a render left an error behind, and the
half-size floor still blurred one emoji. Those are fixed and retested too.

An independent review after the first build found seven medium issues: the empty
card space, blurred single emoji, the page jumping on Cancel, focus lost when the
last chip was removed, blank braille tiles exporting blank cards, structured sets
skipped silently, and Twemoji artwork mismatch. All seven were fixed and retested
before review.

### Tests

`npm run test:image-selection` (CI-gated): order, toggling, repeats, sets, the
limit, and every locale string with its placeholders. `npm run test:share-core`
adds the layout and the three `shareImageBlob` opt-ins.
`js/share/imageSelection.test.html` drives the DOM in a browser with the Web Share
API **mocked** (success, cancel, error; `?noshare` for a browser without file
sharing). Mocked checks prove what the page does with each answer, not that any
real share sheet or app received the file.

## A press is an intent, not a flip (2026-10-27)

`toggle()` flips whatever the store holds. The generator (`script.js`) repainted
its stars only after its own clicks and never listened to `utg:savedchange`, so a
style saved in another tab still read "Save" there, and pressing it **removed**
the style. `script.js` now repaints every `.save-btn` in place and re-renders its
saved section on `utg:savedchange`, and its click calls `UTG.saved.set(rec, want)`
with the opposite of the control's `aria-pressed`. `set()` is a no-op (no write,
no `save_style` row, no event) when the store already matches, which covers the
window before another tab's `storage` event arrives. `test:saved-items` and
`check:runtime-smoke` (case 24) assert both halves.

## The cap evicts by type (2026-10-27)

The store is one list. Its saved items share one cap of 200 records across every
saved type; follows have their own cap of 200 (2026-12-08, below). Trimming the
list's tail on save evicted the oldest record of **any** type, so a visitor who
saved 200 symbols silently lost a font style saved earlier. A save of type T now
evicts the oldest record of type T (smallest saved-at time); only when T has
nothing older to give, because other saved types fill the cap, does the oldest saved
item overall go. The write no longer slices by position either. What was evicted is
reported, never silent: `utg:savedchange` carries `detail.evicted` (a list of
`{type, value, label}`, empty when nothing went) and `UTG.saved.lastEvicted()`
returns the same, so a host can tell the visitor. No host shows it yet; that needs
a localized string. `test:saved-items` asserts it.

**2026-12-08: follows have their own budget.** A followed collection is a record in
this store, `{type: "follow", value: "c:<collection path>", label, href, t}` with
the label capped at 80 characters, written by the return module's follow control
(`js/return/return-core.js`), but it is not a saved item. Follows have their own
cap of 200: a follow never counts toward the saved items' cap, never evicts a saved
item, and is never evicted by one. Without a type, `all()`, `count()` and
`clear()` cover saved items only; a follow is read with `all("follow")`,
`count("follow")` and `has("follow", id)` and removed by an unfollow or
`clear("follow")`, so emptying a saved list never unfollows a collection. A follow
pushes no `save_style` or `unsave_style` row; the return module measures follows
with its own events. `utg:savedchange` fires for a follow like any change, and its
detail is `{count, evicted, op, itemType}`: `op` is `save`, `unsave`, `clear` or
`sync` (another tab changed the store), `itemType` is the record's type on a save
or an unsave and undefined otherwise, and `count` is `count()`, saved items only.

**A type the store does not know is kept, never read (2026-12-08).** The store
before follows dropped every stored record of a type it did not know and wrote the
whole list back on its next write, so a tab still running that version, or a
rollback to it, deletes every follow. The store now keeps a record of an unknown
type that has a non-empty string type and a non-empty string value: it stays in
memory and is written back untouched, but is never listed, counted, evicted or
cleared, and `set()` and `toggle()` still refuse the type. A later version can add
a type without this one erasing it. A known type is still checked in full on read,
so a new record shape needs a new type, never a wider rule for an existing one.
`test:saved-items` asserts both notes, including a tab running a later version
beside this one.

## A refused write says so (2026-11-07)

When the browser blocks site data, is in a private mode that refuses writes, or
is over quota, `setItem` throws and the store keeps the record in memory for this
page only. The star still lit and the generator's saved section still promised
(`savedStyles.hint`) that the list would be waiting on this device, which the
next reload broke. `UTG.saved.unsaved()` now reports it: true while the last write
was refused, false before any write and once a write lands. On English pages the
library saved strip adds one line under its heading (`.symbol-saved-note`), and
the generator's hint is replaced by the same sentence: "This browser blocked
storage, so these are kept only until you leave this page." No locale file ships
that sentence, so locale pages keep what they showed before rather than an English
line under translated prose. With storage working, nothing rendered changes.
`test:saved-items` asserts the accessor and `check:runtime-smoke` (case 25b) the
strip and the hint with storage blocked and allowed, plus the Indonesian page.

Revised 2026-12-31: on locale generator pages the hint is now hidden while
writes are refused, because it promised a next visit that does not happen. No
new sentence was added. The library strip is unchanged.

Shares from the saved lists (2026-12-31): a `?style=` link shows the named style
even where the page's family or slug list leaves it out; one saved symbol shared
from a page that has no tile for it links to the page it was saved on; a
`?symbol=` link marks the page tile, not the saved strip's copy, and a toned
emoji marks its untoned tile.

## Typed text stays out of the URL (2026-11-07)

Until 2026-11-07 `pushUrlState()` in `script.js` wrote the generator input into
`?q=` 400 ms after every pause, on every page that loads `script.js` (555
generator pages). Measured in Chromium on `/` and `/ru/`: typing "Jane Private"
left `?q=Jane+Private` in the address bar. From that moment every analytics event
read it through `page_location`, and a reload sent it to the server in the request
line. Meanwhile the FAQ promises "nothing you type is sent to a server" on 20
English pages (`/` and 19 name and case generators), and the locale homes say it in
their own languages.

Now the draft lives in this tab's `sessionStorage` under
`utg_draft:<pathname>`. That keeps what the URL copy gave a visitor: the text
survives reload and Back in the same tab and dies with the tab. Text enters a URL
only when the visitor shares on purpose (`UTG.buildShareUrl`, unchanged), and the
result-preview Function still reads that `?q=&style=`. An inbound `?q=` link still
opens filled. The address bar keeps it while the box shows that text, so a
synthetic re-render `input` event changes nothing, and drops it at the first real
edit, leaving `?style=` and every other parameter.

**Analytics definition change, 2026-11-07:** after this date `page_location` on
generator pages no longer carries typed text, so page paths with `?q=` come only
from inbound shared links. Read any per-URL series that grouped on the query
string as a definition change across that date, not a traffic change.
`check:runtime-smoke` ("typed text never enters the URL") asserts the empty query
after typing, the same-tab restore, the share link and the inbound-link behaviour.
Other controllers that write their own state into the URL (`kaomojiPageController`
writes the composed face, `tattooPageController` only the mode) are untouched.

**Extended 2026-11-08 to the three tools that kept their own URL sync.**
`category/upside-down-text/upside-down.js` (`?q=`, 1 page),
`usecase/zalgo-text/zalgo-text.js` (`?text=`, 14 pages; `script.js` runs headless
there and does not own the input) and `js/emoji/emoji-tool.js` (`?q=`, 16 pages)
wrote the typed text into the address bar on every pause; the emoji tool also
pushed history entries carrying it. Each now follows the rule above: the address
bar keeps only the settings (mode, wrap; zalgo's settings and seed), the draft
lives in `sessionStorage` under `utg_draft:<pathname>`, and an inbound
`?q=`/`?text=` link opens filled and keeps its parameter until the first edit.
Explicit sharing is unchanged: upside-down's Share pair and zalgo's Share pairs
and GIF share build their link from a share-only builder (`shareUrl()` /
`shareLink()`) that includes the text and settings, so a shared link still
restores the exact output. The emoji tool keeps each history entry's text in
`history.state`, so Back still restores it without the URL. Measured on main
before the change: typing "Jane Private" left `?q=Jane+Private` (upside-down,
text-to-emoji, emoji-letters) and `?text=Jane+Private&seed=…` (zalgo).
`check:runtime-smoke` ("upside-down, zalgo and emoji tools") asserts the empty
text parameter after typing, the settings kept, the share link, the same-tab
restore and the inbound-link behaviour; it fails 8 checks on the pre-change tree.
**Analytics definition change, 2026-11-08 (merge date):** `page_location` on
these 31 pages no longer carries typed text; a `?q=`/`?text=` landing there comes
from a shared link or an old bookmark/history entry.

**Measured effect on GA4 page views (added 2026-11-15).** The two changes above
also changed how many page views GA4 records. GA4 had been counting the
address-bar rewrites as page views (history-change page views), one per typing
pause. In the GA4 property export (all countries except one Singapore crawler
stream), `page_view` events per session were 2.15 to 2.60 on every day of
2026-11-01..07, 1.75 on 2026-11-08 (the deploy day) and 1.22 to 1.56 on every
day of 2026-11-09..13. Over the same days `ad_impression` per session stayed at
2.41 to 2.88, `copy_text` and `scroll` per session did not move, and AdSense's
own impression count ran on without a break (5,125 to 5,751 a day,
2026-11-05..12). So page views before 2026-11-08 include the rewrite views, and
ad revenue was not affected. Compare page views, pages per session and any
revenue-per-page-view figure only within one side of 2026-11-08.

**Kaomoji generator, same change (2026-11-08).** `kaomojiPageController` wrote
the current face to `?q=` on Copy, Copy link, a recent-face tap and Clear, and the
face can be text the visitor typed into the face field. The address bar now never
gains a face: an inbound `?q=` ("edit in generator", a shared link) stays while it
is still the face shown and leaves once the face changes (`?mood=` stays). Copy
link builds the link with the face on request (`shareLink()`), so the copied link
is unchanged. **Owner decision, 2026-11-08:** typed text is kept out of URLs
site-wide because the page URL travels with every ad request and analytics hit,
and Google's AdSense and Analytics policies forbid passing personally identifying
information such as names; the text in the URL was not being used for analysis.

## Migration off `utg_saved_styles`

The old flat array is read and folded in as `type: "style"` records, **and kept in
step on every write**. Keeping it (rather than deleting it after one read) means a
user who lands on a page still serving a cached pre-split `script.js` keeps their
saved styles instead of watching them vanish; the cost is one duplicated key.

## Analytics

`save_style` **kept its name on purpose** so existing GA4 reports and their history
stay continuous. What is new is **`item_type`** on save/unsave and **`share_surface`**
+ **`share_item_type`** on `share_text`. Without those the rollout could not be read:
`share_text` previously recorded only its method, which cannot answer *which surface
did sharing actually work on* — the whole question the change exists to settle.
`style_name` is still set for styles, so nothing downstream breaks.

### `share_format` (added 2026-09-30)

`share_method` says *how* something left the page; an image method carries whatever
file the caller built, so it cannot say *what* left. `share_format` does: `link` for
the link paths, `png` for image cards, `gif` for the Zalgo tool's animated export,
and an honest `null` for a pin, whose format Pinterest decides. `shareImageBlob`
reads it from the blob's MIME type unless the caller states one. It is pushed on
every row, never omitted, because GTM's data layer keeps a key's last value and a
missing key would inherit the previous row's format.

**`text` (added 2026-10-27).** The saved-symbols strip shares a set of two or
more items. No link carries a set, so without a native share sheet its Share
used to copy the page URL, and the recipient got a page instead of the shortlist.
It now passes `fallback: "text"` to `buildShareButton`, `shareCreation` copies the
items, and the row is the existing clipboard copy (`link_copy` / `clipboard`)
with `share_format: "text"`, because text is what left the page. One saved item
still copies its `?symbol=` deep link. The strip also passes its localized
confirmation (the explorer table's `copiedBtn` for a set, `linkCopied` for one
item) and `failed` label, as the section Share does. `test:share-core` and
`check:runtime-smoke` (case 23) assert it.

### `share_destination`, and the rule that a row fires on success

Two changes, made a week apart by two sessions that could not see each other.

**The event used to fire before the share happened (fixed 2026-09-13).** Every push
ran *before* the `await`, and `share_method` came from `navigator.share ? … : …` —
which API existed, not what happened. So a visitor who opened the OS sheet and closed
it again, one who completed the share, and a native share that errored into the
clipboard fallback produced **byte-identical rows.** A cancel now pushes nothing.
**Anyone comparing a `share_text` series across 2026-09-13 must read it as a
definition change, not a traffic change:** counts after that date are strictly lower
for the same behaviour.

**`share_destination` answers what `share_method` cannot (added 2026-09-19).** The
method is HOW the text left the page; the destination is WHERE it went:

| what happened | `share_method` | `share_destination` |
|---|---|---|
| native share completed | `native` | `native_share` |
| **native share cancelled** | — | **no row at all** |
| copy-link path | `link_copy` | `clipboard` |
| image shared through the sheet | `image` | `native_share` |
| image downloaded instead | `image_download` | `download` |
| Pinterest | `pinterest` | `pinterest` |

**The two are only accidentally one-to-one today**, which is why the call site states
the destination rather than having it inferred. The first explicit platform button — a
WhatsApp link, a Reddit submit link — will share a method with the copy-link path and
differ precisely in this field. `DESTINATION_FOR_METHOD` exists only as a floor for
the exported `UTG.pushShare`, which shipped as `(method, creation)` and still accepts
that shape; it is never a substitute for naming the destination.

**`native_share` is deliberately opaque and must stay that way.** The Web Share API
never tells the page which app the user picked — the sheet belongs to the OS — so a
guessed destination is a fabricated dimension, and a fabricated one is worse than an
honest unknown because **it reads as measured.**

**Pinterest is the one destination recorded on intent rather than completion:** the
pin is composed off-site in a new tab and nothing returns to the page. Leaving the
click unrecorded would lose the surface entirely, which is the worse error. It is the
exception, not a precedent.

`SHARE_DESTINATIONS` also reserves `whatsapp`, `facebook`, `telegram`, `x`, `reddit`
and `email`. **No explicit platform share button exists on this site** (audited
2026-09-19: the only platform-named links in the tree are `mailto:` contact
addresses). They are named so the first one built takes the spelling the vocabulary
already has instead of inventing `Twitter`, `tg` or `mail`.

`locale` was added in the same pass, derived the way `script.js` derives it for
`generate_text` (two-letter, so a `zh-TW` page reports `zh`) so the one GA4 `locale`
dimension means one thing across both events. `header.js`'s `cta_source_locale` is a
separate, differently-named field and keeps the full tag.

`npm run test:share-core` gates both halves — 148 headless assertions. Its last case
asserts the **single-writer invariant across the whole tree**: no file but
`share-core.js` contains the string `share_text`. That is what keeps the vocabulary
from forking, because a page pushing its own literal is invisible in review.

### This section exists because the two halves were built twice

The fire-on-success fix and a `share_destination` branch were written on 2026-09-13 by
two sessions, in the same file, on the same day; only one merged, and the other was
still carrying a redundant copy of the refactor six days later. That is "parallel
sessions build the same thing under different names" arriving in a **shared module**
instead of a locale slug — git merged nothing cleanly and nothing flagged it.

**A code comment is not a record**: the 2026-09-13 change documented itself only
inside `share-core.js`, so the second session had no way to find it without reading
the file. See `docs/architecture/parallel-sessions.md`.

## Copy outcomes and the browse events (2026-10-09)

**A copy row fires on success, as `share_text` does.** `copyText()` in
`symbol-explorer.js` used to run the `execCommand("copy")` fallback when the
clipboard API refused, then show "Copied" and send `copy_text` whether or not the
fallback had worked. `fallbackCopy()` now returns what `execCommand` returned
(false on an exception). When both paths fail the tile shows the explorer's
localized "failed" string and sends nothing, so a refused copy is neither a false
confirmation nor a false row. Success paths are unchanged. `npm run
check:runtime-smoke` drives a kaomoji tile with the clipboard forced to reject and
`execCommand` forced to return false, and asserts the toast, the absence of a
`copy_text` row and the absence of the copied state.

**Callers confirm on the answer, not on the press (2026-12-08).** The paragraph
above held for `copyText()` itself, but six of its callers then set a copied state
of their own on the press, so a refused copy showed the correct "✗ Failed" toast
beside a success: the green Copy button on the ASCII banner generator, both ASCII
converters (en, es) and the image converter, "Tersalin dua-duanya!" on the couple
names page, and, 900 ms later, the "Copied. Some apps join the lines" note on the 20
event pages. `copyText()` now returns a promise of the outcome, `true` once the text
was written and `false` when both paths refused, and never rejects; the six set
their state only on `true`. Three paths outside `copyText()` had the same fault.
The 404 page's fallback, used where the Clipboard API is missing (an insecure
context, an old webview), dropped `execCommand`'s answer and said "Copied" on every
press; it now shows the failed state the API path shows. The gothic tiles
(`gothic-tools.js`, 3 pages) showed their copied state with no API and nothing
written, and had no fallback when the API refused; they now copy through
`UltraTextGen.writeClipboard`. The YouTube page's screen-reader status said "Copied
… to clipboard." 120 ms after every press; it now waits for `script.js`'s answer,
read from the class the press adds, because a retry lands while the last press's
class is still on the button. A refused gothic tile still shows nothing: that is a
silent failure, not a false confirmation.
**Definition change on the merge date:** a gothic tile copy made through the
fallback (the API refused or missing, `execCommand` worked) now happens and records
its `gothic_tool` row; before, those presses copied nothing. No other row changes.
`check:runtime-smoke` case 19b presses each of the nine twice with both clipboard
paths refused; all but the 404 page also with the API refused and the fallback
working; the 404 page and the gothic tiles also with no API, the fallback working
and refused; and the gothic tiles through the real fallback. It also presses the
YouTube Copy through a refusal and a retry, then two copies and a refusal.
On the tree before this change 16 of the case's 150 checks fail; with it all 150
pass (Chromium). The YouTube sequence also fails against two plausible wrong
fixes: reading `copy-error` before `copied` never names a copy retried within
1.5 s of a refusal, and ignoring a class added again never names a second copy
within 1.5 s.

**Failed states for the silent paths (2026-12-24).** The audit of 2026-12-08 listed
23 copy paths that confirmed only a real copy but showed nothing when the clipboard
refused. 21 now show a failed state, with the wording each surface already had:

* **Tiles**, which have no label to swap (`.glyph-copy`, gothic tiles, bio-font
  chips, censor bars): `script.js`'s `UltraTextGen.showCopyFailed(tile)` adds
  `copy-error` and shows the failed word in the copy toast, building one on a page
  without `#copyToast`.
* **Modules on pages with no `i18n.js`** (share row Copy link, character counter,
  emoji tool, width and runic converters): each carries a `UI_STRINGS` table that
  `sync:explorer-strings` fills from `locales/`.
  `scripts/copy-failed-words.test.js` (in `test:copy-fallback`) fails when a page
  runs one, or has a tile, in a language with no word.
* **English-only surfaces** (frequency panel, the three name generators,
  before/after emoji cards, LinkedIn headline page, four embed sources): "✗ Failed",
  or "Copy failed" where the page's captions already said that.

None of them gained an `execCommand` fallback, so what a successful copy does is
unchanged. `.glyph-copy` and gothic tiles and the before/after cards already had one;
the others fail where the Clipboard API refuses, even if the old path would have
worked. Pressing again no longer leaves "Copied" stuck on a YouTube name or an emoji card:
the button's own label is now read once. `check:runtime-smoke` case 19b presses each
one with the clipboard refused.

**Still silent on a refusal.** `ru/schetchik-slov-i-simvolov/counter-ru.js`, which no
page loads. (Revised 2026-12-31: the game-name reports
(`js/gamename/name-reports.js`) now show a failed state,
`js/gamename/nameReports.test.js`.)

**Three new `copy_method` values, none of them catalogue content.** The kaomoji
generator's Copy passes `kaomoji_generator`, its Copy Link `kaomoji_link`, and the
decoder's Copy Face `kaomoji_decoder`; before this all three inherited
`symbol_tile`, so generator copies were indistinguishable from library-tile copies,
Copy Link pushed the page URL as `copy_item`, and a face the visitor typed reached
`copy_item`. None is in `CATALOGUE_COPY_METHODS`, so each sends `copy_item_group`
and `copy_item: undefined`. `header.test.js` asserts both halves and that a typed
string appears nowhere in the payload. The catalogue methods stay `symbol_tile`,
`symbol_look_switch`, `grid_collection`, `saved_collection`, `glyph` and
`ascii_art`; every other method, these three and `image_to_ascii` among them, sends
the group only. `symbol_tile` counts on the kaomoji generator and decoder pages
before this date include their generator copies, so read any series across
2026-10-09 as a definition change.

**ASCII tools name their own method (2026-10-30).** The banner generator's Copy used
the `symbol_tile` default, so a `copy_text` row from `/ascii-art-generator/` and from
the ASCII converter carried the first 60 characters of what the visitor typed as
`copy_item`. They now pass `ascii_banner` and `ascii_converter`; the image converter's
three buttons pass `image_to_ascii_plain`, `image_to_ascii_discord` and
`image_to_ascii_reddit` (it sent one `image_to_ascii` for all three before), and the
banner's Discord and Reddit copies use `ascii_banner_discord` and
`ascii_banner_reddit`. None is catalogue content. `header.test.js` asserts the
payload and fails when a call site in `js/ascii/` calls `copyText` without a method.
Saving a file from these tools fires one `output_download` row (`trackOutputDownload`
in `header.js`) with `download_surface` and `download_format` only. Counts of
`symbol_tile` on these pages before this date include their copies; read any series
across 2026-10-30 as a definition change.

**Four new events.** Each has one writer, every key is pushed on every row
(`undefined` clears a key GTM would otherwise carry over), and no parameter is typed
text except the search term, which follows the existing `site_search` policy
(trimmed, at most 100 characters).

| event | writer | parameters |
|---|---|---|
| `kaomoji_generator_step` | `js/kaomoji/kaomojiPageController.js` (`stepPayload`) | `kaomoji_step`: `mood`, `preset`, `part`, `surprise`, `reset`, `recent`, `paste_edit`, `url_load`. `kaomoji_value`: the mood id, the preset id or the part category id for those three steps, otherwise cleared. Never the face. `paste_edit` fires once per settled edit (800 ms after the last keystroke) and `url_load` once when a `?q=` face loads. |
| `kaomoji_mood_index_click` | `header.js` (one delegated listener on `.kao-mood-links a`) | `destination_path`: the link's pathname. `mood_group`: the 1-based position of its list among the hub's lists. Covers the English hub and the locale hubs with no markup change. |
| `library_filter`, `library_search` | `header.js` (`trackLibraryFilter`, `trackLibrarySearch`), called from the `/library/` page script | `library_filter`: `filter_type` (`type`, `subject`, `use_case`, `platform`, or `all` for Clear), `filter_value` (the chip label, or `none` when a chip is switched off or filters are cleared), `result_count`. `library_search`: `search_term`, `result_count`. Both settle for 800 ms, so a run of changes records the last one; an emptied search box records nothing. The locale hubs run a different script and are not wired. |
| `site_search_no_results` | `js/search/site-search.js` | `search_term`, `locale`, `search_surface` (`header`). One row per settled query that returned nothing (800 ms), never per keystroke and never twice for the same term in a row. `site_search` and its parameters are unchanged. |

These events reach GA4 only if the GTM container forwards them. The container is not
part of this repository, so until a tag and trigger exist for each name they are
visible in the dataLayer only. The tests are `header.test.js` (payload shape, privacy
and debounce, by slicing the shipped code), `npm run test:site-search` (the no-result
reporter), and `check:runtime-smoke` (the wiring in a real browser).

*(2026-12-19)* The header search gained a second pass: when no page holds every word
typed, the list shows the pages that hold the most of them
(`docs/architecture/frontend-runtime.md`). Two of the statements above changed with it.
`site_search` gains one parameter, `search_match`: `all_words` when the opened result
came from the first pass, `some_words` when it came from the second. And
`site_search_no_results` now fires only when the second pass finds nothing too. Over
the Google queries that reached the site from 1 November to 16 December 2026, the
first pass answered 63% of them, and 30% of their clicks, with an empty list; with
the second pass that share is 0.2% of clicks. So from the day this deploys,
`site_search_no_results` falls and `site_search` rises for a reason that is not
traffic: read either series across that day as a definition change. `search_match`
reaches GA4 only once the GTM container forwards it. `npm run test:site-search` now
gates as `site_search_tests`, and `check:runtime-smoke` case 6g drives the second pass
in a real browser.

**Library contextual links (added 2026-11-07).** `printable_nav` recorded which
related card a reader followed only on printables paths; a library page's Related
cards and section pointers recorded nothing.

| event | writer | parameters |
|---|---|---|
| `library_nav` | `header.js` (`initializeLibraryNavTracking`, one delegated listener, library paths in every locale only) | `library_nav_kind`: `related_card` (an `a.compare-card`) or `section_pointer` (the arrow link that is the last paragraph of a section, `<p class="u-secondary-tight"><a>… →</a></p>`; the intro paragraph shares that class, so its prose links never count). `library_nav_href`: the destination's pathname, at most 200 characters. Never the link text, a query string or a fragment; in-page and off-site links send nothing. |

`printable_nav` is unchanged and still fires only on printables paths; a
compare card on a printables page sends neither event. Like the four above,
`library_nav` reaches GA4 only once GTM has a tag for it. `header.test.js` runs the
shipped listeners against stub clicks and asserts both rows byte for byte, keys
included.

### Every optional `copy_text` key is pushed on every row (2026-11-08)

`copyPayload()` always pushed `copy_item`, `copy_item_group` and `copy_look`, but
`style_name`, `label`, `copy_collection`, `copy_item_count`, `copy_has_pair` and
`template_id` only when a caller passed them. GTM's data layer keeps a key's last value, so on a
generator page a symbol-tile copy or a Ctrl+C after a card copy read the card's
`style_name` ("Ultra Bold"), and an event page's `copy_has_pair` stuck to every
later copy. They are now keys on every row, `undefined` unless passed, and the
`/category/classified/` censor bar, which pushed its own literal row, now goes
through `trackCopy` too.
**Definition change on the merge date:** `style_name` on `copy_text` rows that are
not style-card copies reads empty from then on instead of the last card's style;
per-style copy counts before that date include those carried-over rows.
`header.test.js` asserts the keys.

### The huruf letter variants confirm a copy only when one happened (2026-11-22)

`js/huruf/hurufExplorer.js` (`/id/huruf-keren-a-sampai-z/`) said "Tersalin!"
whether or not anything reached the clipboard: a refused `writeText` ran the same
confirmation, and its fallback ignored what `execCommand` returned. It now uses
`UltraTextGen.writeClipboard` (published by `script.js`, which this page loads),
with a local function of the same contract for a page without it: resolve only
when the text is on the clipboard, reject when neither path wrote anything. The
confirmation and the `copy_text` row run on resolve; on reject the button shows
`ui.copyButtons.failed` ("✗ Gagal"), harvested into the module by
`sync:explorer-strings`, and nothing is recorded.

On this page the shared helper matters beyond tidiness. Its fallback fires a
native `copy` event, and `script.js`'s manual-copy listener skips that event only
while its own flag is set, so a local fallback here records every fallback copy
twice (`manual` and `huruf_variant`). `check:runtime-smoke` (case 19b) presses a
variant twice with both paths refused, with the API refused and the fallback
working, and with the real fallback. It asserts the label, the number of rows and
their method, and that the label comes back. On the `main` that preceded this
change, 3 of its 12 assertions fail; with a local fallback in place of the shared
helper, the real-fallback row count fails (`manual,huruf_variant` per press).

The local copy exists because the only shared scripts every page without
`script.js` loads are `header.js` and `footer.js`, and moving the helper into
either changes a file every page loads. That is the convergence step still open,
not a decision against it.

**Definition change on the merge date:** a copy made through the textarea fallback
(the Clipboard API refused, `execCommand` worked) now records its `huruf_variant`
row. Before, those copies were made but not recorded, so `huruf_variant` counts
read higher after that date for the same behaviour. A refused copy recorded nothing
before and records nothing now.

### The printables copy-paste cards confirm a copy only when one happened (2026-11-23)

The variant cards under a printables letter picker (`copyText()` in
`js/printables/printablesEngine.js`) said "Copied!" whether or not the clipboard took the
text: `writeText(value).then(done).catch(done)`. They mount only where the page's
`variantFamily` is not empty, which today is the ten graffiti-letters pages (English and
nine locales); a page with `variantFamily: ""`, every block-letters page among them, has
no cards. The cards now use the same contract as the tools above (`UltraTextGen.writeClipboard`
when the page has it, otherwise a local function that reads `execCommand`'s answer), show
"Copied!" only on success, and show `ui.copyButtons.failed` otherwise, harvested into the
engine's `UI_STRINGS` table for the ten languages by `sync:explorer-strings`.

While the failed word shows, the card's label carries `is-copy-failed`, which lets it wrap
(`style.css`): "✗ FEHLGESCHLAGEN" ran 39px past a two-column card at 390px, and the label
is `flex-shrink: 0` in its normal states. Those states render exactly as before.

These cards record no `copy_text` row before or after this change, so nothing changes in
analytics. `check:runtime-smoke` case 19b covers them in three clipboard states, plus the
German card at 390px; on the `main` that preceded this change 2 of its 29 assertions fail,
and without the CSS rule the fit check fails.

`sync-explorer-strings.js` now stops reading a `UI_STRINGS` table at its closing brace. It
used to scan to the end of the file, so in this engine it read the later `OPTIONS_I18N` and
`AUDIENCE_I18N` entries as part of the table (18 false drifts), and `--write` would have
patched keys into them.

### Zalgo, curved text, old Roblox and the scroll embed confirm a copy only when one happened (2026-11-24)

Four more copy paths said they had copied when both clipboard paths failed:
- the zalgo Copy buttons (`usecase/zalgo-text/zalgo-text.js`, 13 pages; their fallback ignored
  `execCommand`'s answer, then confirmed and counted);
- Copy SVG on the curved-text pages (`js/curved/curvedTextController.js`, en and fr) and on
  `/roblox/old-roblox-font/` (`js/oldroblox/oldRobloxController.js`); their fallback treated
  "`execCommand` did not throw" as "copied", but it returns false instead of throwing;
- the embed-code copy on `/usecase/scrolling-text/` (`js/scroll/scrollPageController.js`).

All four now use the `writeClipboard` contract (`UltraTextGen.writeClipboard` where the page loads
`script.js`, as the zalgo and scroll pages do; otherwise a local function that reads `execCommand`'s
answer). They confirm and count only on success and show `ui.copyButtons.failed` otherwise. That
word is harvested into zalgo for its 13 languages and into curved text for en and fr; old Roblox
and the scroll page are English only. The zalgo GIF alt-text copy, which did nothing when refused,
now says so too; it is still not counted. The zalgo embed widget wires its own copy and is not
part of this change.

**Definition change on the merge date.** A refused copy no longer records a `copy_text` row:
`button` on the zalgo pages and `svg` on the curved-text and old Roblox pages were counted before
whether or not anything was copied, so those counts can only go down. On `/usecase/scrolling-text/`,
the embed copy's fallback no longer adds a `manual` row: its textarea copy fired the native copy
event that `script.js`'s manual-copy listener records, which the shared helper suppresses.
Measured on the `main` that preceded this change: 0 extra rows on zalgo pages through the real
fallback, and a `manual` row per fallback embed copy on the scroll page.

`check:runtime-smoke` case 19b covers all four modules in up to three clipboard states, plus the
German zalgo button at 390px. On that `main`, 12 of the 44 assertions for these four modules fail.

### Selection copies on the library and symbol pages (2026-12-08)

A copy made without a Copy button (Ctrl+C, the context menu, a long-press "Copy") was recorded
only where `script.js` loads: its document `copy` listener sends `trackCopy("manual", selection)`.
The library and symbol pages load `symbol-explorer.js`, and 3,487 pages in the tree load it
without `script.js`, so a copy like that recorded nothing there. On the 308 pages that load both,
a tile copy through `symbol-explorer.js`'s textarea fallback recorded two rows (`manual`, then
`symbol_tile`), because `script.js`'s listener skipped only its own fallback.

`symbol-explorer.js` now has the same listener, with two rules that keep one copy at one row:

- **One listener per page.** `script.js` sets `UltraTextGen.countsManualCopies` where it
  registers its listener, and the `symbol-explorer.js` listener stands down when that is set. It
  reads the flag when the copy happens, so script order (`defer` or not) does not matter.
- **The site's own copies are not the visitor's.** A textarea fallback sets
  `UltraTextGen.programmaticCopy` while `execCommand("copy")` runs, and both listeners skip while
  it is set. `symbol-explorer.js`'s `fallbackCopy` sets it, and so does the local fallback in
  `decorations-showcase.js` (six of its pages load `symbol-explorer.js` without `script.js`).
  `script.js` keeps its own flag for its own `writeClipboard`.

The row carries no text. `manual` is not in `CATALOGUE_COPY_METHODS`, so `trackCopy` sends the
method and the Unicode block of the first character (`copy_item_group`), and `copy_item` stays
undefined.

**Definition change on the merge date.** On library and symbol pages without `script.js`,
`copy_text` gains `manual` rows from that date, so their copy counts read higher for the same
behaviour. On the 308 pages with both scripts, a fallback tile copy loses its extra `manual` row.
A copy trend on these lanes that crosses the merge date mixes the two definitions. Other modules'
local fallbacks on pages with `script.js` are unchanged; the convergence step named in the huruf
section above is still open.

`check:runtime-smoke` case 19c selects the page heading and presses Ctrl+C twice, then presses a
tile twice through the real textarea fallback, on `/library/arrow-symbols/` (`symbol-explorer.js`
only) and `/usecase/stylish-name/` (both scripts). On the `main` that preceded this change, 3 of
its 10 assertions fail: no row for either selection copy on the first page, and
`manual,symbol_tile` per fallback press on the second. Two plausible wrong versions fail it too:
without the stand-down the second page records `manual,manual` per selection copy, and without the
flag both pages record `manual,symbol_tile` per fallback press.

**Share "Copy link" falls back like Copy does (2026-12-31).** `shareCreation()`
called `writeText` alone, so where a browser refuses the API or has none, the
card's Copy worked and Copy link beside it said Failed. It now copies on the same
terms as `UltraTextGen.writeClipboard`. **Definition change on the merge date:** a
`link_copy` share made through the fallback now happens and records its
`share_text` row.
The bio-font symbol chips, comment-font bar, TikTok and YouTube name generators,
emoji tool, runic and width converters gained the same fallback that day, so their
copies through it now record their `copy_text` (and `comment_copy`) rows too.

## Verification

Verified against seven differently-shaped broken inputs — the push moved back before
`navigator.share`, `share_destination` dropped, `locale` dropped, `native_share`
guessed as an app name, a download recorded as `native_share`, the derived fallback
removed, and a second file pushing its own `share_text` — each exits 1, with a
restored-tree control at 0. The tag gate exits 1 on the pre-injection tree naming all
3,846 pages and 0 after; the store tests exit 1 on a broken identity check (7
failures) and on a dropped legacy migration (5).

Driven in headless Chromium on real pages (English and German library pages, the
generator, printables): 27 assertions, 0 page errors, plus a 39-assertion run covering
a `?symbol=` deep link, a Korean page's labels, and the generator still rendering,
saving and sharing after the extraction.

## The fallback's answer, read without a browser (2026-12-08)

`check:runtime-smoke` presses a copy control with the clipboard refused, so it covers the tools it
has a case for. The defect behind most of the repairs above has a shape visible in the source:
`document.execCommand("copy")` whose answer nothing reads, then a confirmation.
`check:copy-fallback` reads that shape statically in every script a browser would run, so a new
tool without a smoke case is covered too. The definition lives once, in
`scripts/lib/copy-fallback.js`; `npm run audit:copy-fallback` is the whole-site list and
`npm run test:copy-fallback` pins the rules.

### Three verdicts

Every `execCommand("copy")` call is READ, DISCARD or UNKNOWN.

- **READ**: the answer reaches something that can act on it. It is assigned, declared, returned,
  thrown, yielded, passed as an argument, tested (a condition, the left of `&&` or `||`, the test
  of `?:`), kept in an array or object, interpolated, or returned from a function to a caller the
  module cannot see.
- **DISCARD**: nothing can see it. Looking through `await`, unary operators, parentheses, binary
  operators and the branches of `?:`, it ends as a statement, a `for` loop's init or update, a
  comma operand before the last, the operand of `void`, `typeof` or `delete`, or the answer of a
  function the platform calls and ignores (a listener, a timer, an observer, `forEach`,
  `finally`). The return value of an inline handler, or of a function set as an `on<event>`
  property, only cancels the default action, so it is DISCARD too.
- **UNKNOWN**: the module cannot tell, and says so rather than guess: a source it cannot tokenize
  cleanly, a statement it cannot parse, a position it does not classify, or a copy call spelled
  inside a string, template or regex literal.

A `.then` or `.catch` callback's answer is followed into the promise it settles, and that promise
is read like an answer with three differences. `await` turns it back into the answer. A test, a
comparison, arithmetic or interpolation sees the promise, which is always truthy and never equal
to what it settles to, so the answer is DISCARD there. A following `.then` callback reads it only
if the callback takes a parameter. A promise passed somewhere the module cannot follow is UNKNOWN.

The library's header comment is the complete list.

### How a source is read

JavaScript is tokenized by the ECMAScript lexical grammar: Unicode and escaped identifiers, every
line terminator, Annex B HTML-like comments outside modules, and regex-versus-division by token
context. The statement holding each call is then parsed with operator precedence. `await` and
`yield` are operators or identifiers by the kind of function around them, as in the grammar, so
`await (x)` in a classic script's top level is a call. A command name is a string or template
literal, compared case-insensitively.

Pages are parsed by parse5 through cheerio, the declared build-time dependency, so a script is what
a browser would run:

- inline classic and module scripts, by the HTML standard's type rules (an exact JavaScript MIME
  essence, so `text/javascript; charset=utf-8` does not run), with a classic script's type also
  trimmed of the Unicode white space Chromium strips (U+3000 and its kind, not U+00A0);
- a script whose `src` is a `data:` URL;
- SVG scripts, with entities and CDATA decoded;
- every `on*` attribute, as a function body;
- a `javascript:` URL where a browser navigates to it: a link, a frame's `src`, a form's action;
- an iframe's `srcdoc`, and a `data:` URL document that a frame, an object or an embed renders.

Line and column are the page's own, counted through character references, CDATA and CRLF.

Files are read as bytes. A UTF-8 or UTF-16 byte order mark is honoured. A file holding a NUL byte
with no mark is reported UNKNOWN as unreadable, not skipped. Paths are read as bytes too, so a file
name that is not UTF-8 is read like any other. A symlink is not read as a script; a target that is
itself browser runtime is read at its own path.

In scope: `.js`, `.mjs`, `.html` and `.htm` files. Out of scope:

- `scripts/`, `functions/`, `node_modules/` and `.github/`;
- test and spec files;
- the Node scripts a study publishes under `research/<study>/data/` so readers can reproduce it.

### What runs where

A dormant module reaches visitors when a page starts running it, so the gate needs to know which
scripts a page runs. A page runs a script when it loads it, or loads a script that does. What a
source loads:

- a page's script elements, resolved against the page and its `<base href>`, and what its inline
  scripts, `on*` handlers and `javascript:` URLs load, in an iframe's `srcdoc` and a framed
  `data:` document too;
- a script's `import` declarations and `import()` calls, resolved against the script's own URL;
- a string or template literal that is the URL of a `.js` or `.mjs` file on this site, which is how
  a loader hands a script element its `src`;
- markup holding a `<script` that code writes with `document.write` or `innerHTML`.

A relative URL in a script file resolves against whichever page runs it, so it names no file here.
A name with no slash, like the tag manager's `gtm.js` event, is not a path. The search starts at
the script and walks back through the files that spell its name to a page that runs it. A page it
cannot read on the way makes the answer UNKNOWN.

On `main`, 10 script files load others this way, every one by a root-absolute URL: `header.js`
loads the site search, `symbol-explorer.js` the image selection module, `zalgo-text.js` its GIF
encoder, and seven printable engines, the kana chart's among them, load
`js/printables/printablePdf.js` and its helpers.

### What a branch is charged with

The gate answers for three versions of the branch against the merge base: the commits, the index,
and the working tree including untracked files. Each version is compared with the base as a whole
tree, so a call is labelled with the versions that hold it (`[staged only]`,
`[committed, staged only]`), and a file moved in one version is paired with its source in that
version only.

- **Edited**: a call is new when the branch wrote any line of the statement that decides its
  verdict. A branch that edits any line of a standing discarding call's statement, even only to
  reformat it, has to repair the call.
- **Moved**: each line is aligned to the base by a longest-common-subsequence diff. A call is new
  only when no base call has the same aligned line, column, verdict and call text, so lines
  inserted or deleted above a standing call do not move the blame onto it. The diff stops at 16
  million line pairs between the first and last changed lines. Past that, as in a file of more
  than 4,000 lines edited near both ends, every line between them counts as written and a standing
  call there is charged. The standing calls today sit in files of 361, 325 and 811 lines.
- **Elsewhere**: git pairs renames, one destination per source and inexact renames included. For
  the working tree it pairs untracked files too, through a temporary copy of the index, so the real
  index is never written. A renamed file is compared with the file it was renamed from. A file
  renamed from outside browser scope, such as a build script moved into `js/`, is compared with
  nothing: every call in it is new, as in an added file. A call moved into a different file is new
  there.
- **Newly run**: a script holding a DISCARD or UNKNOWN that a page runs on the branch, and that no
  page ran at the merge base, takes on those calls whoever wrote them. Wiring a dormant module
  into a page, directly or through a loader, has to repair it.

Pre-existing calls are printed on every run; `audit:copy-fallback` names a page that runs each.

The base is resolved locally and never fetched. A `--base` that does not resolve, an unrelated
history or a shallow clone without the merge base exits 2. Exit 1 means at least one new DISCARD.
Otherwise exit 2 means a new UNKNOWN, a file the gate could not read, or an error that stopped it
before it could answer: a missing build-time dependency, a corrupt index, or an object git cannot
read at the merge base. That last one matters because `git grep` reports an unreadable object on
stderr and then exits 1, the status for no match, so the gate reads stderr as well.

### Measured on `main`

On `main` at `ffa30cd5d0`, 5,134 browser-runtime files contain 20 `execCommand("copy")` calls. The
files are 142 `.js` files and 4,992 pages holding 21,702 inline scripts; the pages have no `on*`
handler, `javascript:` URL, `data:` URL script or `srcdoc` document. 17 calls read the answer, 3
discard it and none is UNKNOWN. The three:

- `404.js:110`, which runs on `404.html` and which #1297 repairs (open on this date);
- `js/bubble/bubbleExplorer.js:97`, which no page runs;
- line 801 of the before-after-emoji page, in its inline caption script's `.catch` fallback. The
  fallback shows nothing afterwards, so a refused copy there fails silently rather than claiming
  success. It is listed on every run until it is repaired.

A whole-site audit takes about 3 seconds.

### What it cannot see

Reading the answer is necessary, not sufficient: `ok = execCommand(...)` followed by an
unconditional "Copied" is READ, and only the smoke check catches that. Data flow is not followed:
an answer returned from a function is READ whatever its caller does.

Out of scope by construction, and absent from the tree on this date:

- a command name held in a variable or built by concatenation;
- an `execCommand` reached through an alias or a bound copy;
- a call inside a string that is later evaluated (UNKNOWN when the string spells the call);
- a script URL built at run time, or a relative one in a script file, which loads nothing the
  module can see;
- a loader that spells a script's name with escapes (`\x2e` for the dot), which the search for
  pages does not find.

### Why it parses

The first version was never merged. It found each call with a lexer and the nearest tokens on
either side of it, and compared each file's calls with the base's as a multiset. An adversarial
review, using a reference parser and a browser, confirmed 54 defects in it: 25 false negatives, 17
false positives or misfires, and 12 in the gate's mechanics. Among them:

- read as keeping the answer: a `.catch(() => execCommand("copy"))` that was awaited, comma
  sequences and `for` loop heads;
- mistaken for each other: a regex after `if (...)` and a division after `i++`;
- not read at all: Annex B HTML-like comments, `data:` URL scripts, `.mjs` and `.htm` files, SVG
  script entities, UTF-16 files and file names that are not UTF-8;
- in the delta: a repaired call licensing a new one in the same file (the multiset), and the wrong
  line blamed after an insertion;
- in the report: HTML columns counted from the script, not the page.

Approximating the grammar had failed in both directions, so the second version follows it.

A second review, of that parser, reproduced 39 findings and confirmed 33 as defects: 9 false
negatives, 7 false positives, 8 in the gate's mechanics and 9 in this documentation and the
wiring. Among them:

- a `.then` callback's answer read as kept when the promise it settled was dropped or tested;
- a dormant module wired in through a loader, an `import` or an inline script, not a script
  element;
- the three versions of a branch read as one, and untracked files paired with the paths they left
  by a guess of the gate's own instead of git's;
- an error, such as a missing dependency, exiting 1, the code that means a discarding call.

The six it did not confirm reproduced but fell outside the stated contract. Three were hardened
anyway: the Chromium type white space above, linear time on long white space inside a literal,
and UNKNOWN rather than a crash on very deep nesting.

Testing the result found three more, fixed before it shipped. A `function` or `class` straight
after `await` or `yield` was read as a declaration, so the statement around it did not parse (a
safe UNKNOWN, but a wrong one). `git grep` exiting 1 after an unreadable object was read as no
match. And the audit exited 0 when cheerio was missing.

Each defect in the code that either review or the testing found is a case in the tests.

The first version also had an extractor defect, caught before it shipped. It found inline scripts
in a lower-cased copy of the page and sliced the original with those indices. Lower-casing does not
preserve length (Turkish `İ` becomes two code units), so runnable inline scripts after the first
such letter were read from the wrong offset. Re-running that extraction on the pages at
`ffa30cd5d0` shifts 310 runnable inline scripts on 180 Turkish pages. Pages are now parsed by
parse5.

### Proved against broken input

`npm run test:copy-fallback` runs 527 library cases and 32 gate cases. The gate cases build git
repositories and run the gate and the audit on them.

Each of 117 mutants of the library, the gate and the audit makes one of the two test files fail. A
mutant is one deliberate fault, such as a verdict flipped, a guard removed or an exit status
changed. One survived the first full run: it trusted the output of a `git grep` that exited 1. The
case that kills it (exit 1 is no match, whatever the output holds) is in the tests.

During development, acorn also checked the library. It tokenized every JavaScript source in scope
(21,844) and produced identical tokens. A reference classifier built on acorn's syntax tree, and
written to the rules as they stood before the second review, also judged 60,415 generated
statements and 11,548 generated programs. 69,096 of the 71,963 agree. All 3,013 call verdicts that
differ fall into three intended changes:

- 2,065 are in programs that are syntax errors where they would run (`await` at a classic script's
  top level, or in a handler). The reference parsed them anyway, but the library says UNKNOWN.
- 925 are the promise rules above.
- 23 are `await (...)` in a classic script, a call of a function named `await`, so READ.

acorn is not a dependency of this repository.

Probes on the real tree, each in an isolated clone with the branch committed on top:

| Probe | Exit |
|---|---|
| Nothing changed | 0 |
| The kana chart's fallback regressed to `try { document.execCommand("copy"); } catch ...` | 1 |
| A new module: `btn.addEventListener("click", () => document.execCommand("copy"))` | 1 |
| Comments edited near the standing calls | 0 |
| The 404 fallback repaired and a new discarding call added to the same file | 1 |
| A discarding function inserted above the 404 page's standing call | 1, for the new call only |
| A page starts loading `bubbleExplorer.js`, which no page loaded | 1 |
| `header.js` starts lazily loading `bubbleExplorer.js`, so every page runs it | 1, `404.html → header.js → js/bubble/bubbleExplorer.js` |
| An inline loader in one page, and a module a page loads that imports it | 1, and 1 |
| A loader no page runs names it, and a page names it in a comment | 0, and 0 |
| A page starts loading `404.js`, which another page already loads | 0 |
| The kana regression staged, with the working tree repaired | 1, `[staged only]` |
| The kana regression committed, then repaired in the working tree only | 1, `[committed, staged only]` |
| The kana regression committed, then the file deleted from the working tree | 1 |
| The kana regression committed, the file outside a sparse checkout | 1 |
| `bubbleExplorer.js` renamed with `mv`, and with `git mv` plus an edit | 0 |
| `bubbleExplorer.js` moved with `mv`, then copied with `cp` | 1, for the copy, `[working tree only]` |
| The 404 page's standing statement reformatted | 1 |
| A new discarding module named in Latin-1 | 1 |
| A UTF-16 module with a byte order mark, and without one | 1, and 2 |
| `++document.execCommand("copy")`, a position the module does not classify | 2 |
| An unterminated string, then a discarding call | 1, with an UNKNOWN for the source |
| `--base` missing, misspelt, followed by an option, or naming a ref that does not exist | 2 |
| `node_modules` missing | 2, naming cheerio |

`python3 scripts/run-ci-gates.py --only copy_fallback` exits 1 with the kana regression committed
and 0 without it, and the clone is still not shallow afterwards.
