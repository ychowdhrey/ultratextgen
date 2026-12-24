---
paths:
  - "js/return/**"
  - "header.js"
  - "js/share/share-core.js"
  - "sw.js"
  - "manifests/**"
  - "assets/pwa/**"
  - "scripts/build-pwa-*.js"
  - "scripts/return-browser.test.js"
  - "scripts/sw.test.mjs"
---

# Return to UTG

The mechanism, every setting, the event vocabulary, the activation runbook, the kill switches and
what is held: `docs/architecture/return-to-utg.md`. The push server and its data:
`docs/architecture/web-push.md`. The saved store that keeps follows: `docs/architecture/copy-share-save.md`.

## Off until one owner change turns it on

- Two switches ship off: `RETURN_LOADER_ON` in `header.js` and `enabled` in
  `js/return/return-config.js`. Each is inert alone. Turning the module on flips both in one owner
  change, after GTM routes the `return_*` events (the runbook in the doc), never one without the other.
  Rollback is either switch back; the loader switch alone also stops the config request.
- The declaration stays exactly `  const RETURN_LOADER_ON = false;` on its own line, with no trailing
  comment: `header.test.js` anchors on it and `scripts/return-browser.test.js` parses it.
- With the loader switch off and no test hook, the loader adds nothing to any page: no request,
  element, listener, idle work or namespace key. Its hook test stays identical to `isPlainObject` in
  `return-config.js`; `header.test.js` asserts the two agree.
- `utg:action` is dispatched whatever the switches say, by `emitAction` in `header.js` (copy,
  download, print) and `announceShare` in `js/share/share-core.js`: always after its own dataLayer row,
  never instead of it, and with fixed vocabulary only, never the text, a label, a file name or a URL.
  While the loader switch is off, as shipped, nothing listens to it. `header.test.js` and
  `js/share/shareCore.test.js` pin the order and the vocabulary.
- Push, follow and the toolbar stay held (`push.enabled`, `mechanisms.enabled`, `toolbar.enabled`)
  until their own decision. Held is not untested: their browser checks run with the settings forced
  through the test hook.
- Once any visitor has a follow, never revert `js/saved/saved-items.js` below the version that knows
  `follow`, not even in a full revert: the older store deletes every follow. Roll follow back with
  `mechanisms.enabled.follow: false`.

## Rows and what never leaves the page

- `js/return/return-core.js` is the only writer of `return_*` rows. Every row is exactly
  `{event, return_mechanism, return_detail, return_arm, locale}`, each value from the vocabulary or
  undefined. A new event or detail value goes into the core's vocabulary, the doc and the browser
  test's `VOCAB` in the same change.
- No typed text, label, URL, query string, push endpoint, key or identifier in a row, the loader's
  buffer or the session record. The module never writes the address bar.
- The stored record (`utg_return`) holds only the fields the doc's Privacy section lists: never typed
  text, a query string, a push endpoint or a key, and neither of its identifiers (its own random id,
  the server's subscription reference) reaches a row. A new field goes into that list in the same
  change.
- `return_exposure` carries no mechanism and is written in every arm before any mechanism is chosen.
  `return_action` counts a success, never an intent (a print dialog opened, a pin composed off-site),
  and `return_offer` counts a card only once it is on screen.

## On the page

- Nothing on the 404 page, inside an embed widget or in a framed page. Measure mode adds no element
  and loads no UI file. At most one card per page view.
- A card never covers, or sits next to, an ad, and never sits under the site header or another
  surface: the sheet hides while an ad element comes near it or the page is busy, and the inline card
  only goes below the fold outside results grids, `.flag-rows`, CTA cards, the footer and ad
  containers. Never clear or move a container the module did not create.
- The sheet steps aside while any part of the generator's own controls (`#mainInput`,
  `#scopeControl`, `#categoryTabs`) is in its band, unless focus is inside the sheet, and at the top
  it starts below whatever is pinned there. A new sticky or fixed bar with a top offset on a pilot page
  goes into `PINNED_TOP` in `return-ui.js` (or, with the reason the sheet already keeps clear of it,
  into `PINNED_ELSEWHERE` in `js/return/returnStrings.test.js`), or that test fails. The test reads
  stylesheets, `<style>` blocks and `style` attributes, so it cannot see a bar a script adds after
  load: check such a bar against the sheet yourself.
- A card says only what this browser does for this visitor. The follow card says it notifies only
  when notifications are on for that follow and the subscription has room for its topic (at most 25);
  the bookmark card names the shortcut this browser has.
- Strings live in the UI's table, every language with every key it offers; a language without them
  gets no card, never English. English buttons are at most four words and every button at most 24
  characters (`js/return/returnStrings.test.js` checks both). Most start with a verb; "Done", "I saved
  it" and "Not now" are the visitor's answer instead.

## Storage, install and the service worker

- Every storage access sits in try/catch. Storage that refuses access means no mode, no row and nothing
  shown. The stored record is created only on a pilot page in full mode or at the installed app's first
  launch, on whichever page that opens.
- One manifest link and one touch icon link per page, never re-pointed: WebKit keeps the first one.
- `sw.js` has no fetch listener, ever, stays at `/sw.js` and is registered only from the push opt-in
  click. Its resubscribe posts only the topics and locale the server confirmed, never a guess, and a
  notification click on a page already open only focuses that tab. A rollback replaces it at the same
  URL with one of the two kill switches in the doc, never with `Clear-Site-Data`.
- `manifests/*.webmanifest`, `assets/pwa/*` and the non-English entries in the `@return-strings`
  region of `return-ui.js` are generated (`.claude/rules/generated-artifacts.md`): never hand-edited.
  The English entry there is the source and is edited by hand.

## The pilot list

`pilot.paths` is sorted, one path per line, and the browser test pins its pilot and non-pilot pages to
it. Changing it is an owner decision. Public text describes it only as pages chosen by copy activity on
a date.

## Tests

`npm run test:return`, `test:return-strings`, `test:return-browser`, `test:header-analytics`,
`test:share-core`, `test:sw`, `test:saved-items`, `check:explorer-strings`, `check:pwa-manifests` and
`check:pwa-icons`. The browser test exits 2 when it cannot run or a section it ran checked nothing,
never 0. A change to what the module shows or writes gets a browser check, watched red against a
broken copy first (`--root <dir>`, one section with `--only S<n>`). Read exit codes directly, never
through a pipe.
