---
paths:
  - "js/return/**"
  - "sw.js"
  - "manifests/**"
  - "assets/pwa/**"
  - "scripts/build-pwa-*.js"
  - "scripts/return-browser.test.js"
---

# Return to UTG

The mechanism, every setting, the event vocabulary, the activation runbook, the kill switches and
what is held: `docs/architecture/return-to-utg.md`. The push server and its data:
`docs/architecture/web-push.md`.

## Off until one owner change turns it on

- Two switches ship off: `RETURN_LOADER_ON` in `header.js` and `enabled` in
  `js/return/return-config.js`. Each is inert alone. Turning the module on flips both in one owner
  change, after GTM routes the `return_*` events (the runbook in the doc), never one without the other.
  Rollback is `enabled: false`.
- Push, follow and the toolbar stay held (`push.enabled`, `mechanisms.enabled`, `toolbar.enabled`)
  until their own decision. Held is not untested: their browser checks run with the settings forced
  through the test hook.

## Rows and what never leaves the page

- `js/return/return-core.js` is the only writer of `return_*` rows. Every row is exactly
  `{event, return_mechanism, return_detail, return_arm, locale}`, each value from the vocabulary or
  undefined. A new event or detail value goes into the core's vocabulary, the doc and the browser
  test's `VOCAB` in the same change.
- No typed text, label, URL, query string, push endpoint, key or identifier in a row, the loader's
  buffer, the stored record, the session record or the address bar.
- `return_action` counts a success, never an intent (a print dialog opened, a pin composed
  off-site), and `return_offer` counts a card only once it is on screen.

## On the page

- Nothing on the 404 page, inside an embed widget or in a framed page. Measure mode adds no element
  and loads no UI file. At most one card per page view.
- A card never covers, or sits next to, an ad, and never sits under the site header or another
  surface: the sheet hides while an ad element comes near it or the page is busy, and the inline card
  only goes below the fold outside results grids, `.flag-rows`, CTA cards, the footer and ad
  containers. Never clear or move a container the module did not create.
- A card says only what this browser does for this visitor. The follow card says it notifies only
  when notifications are on for that follow; the bookmark card names the shortcut this browser has.
- Strings live in the UI's table, every language with every key it offers; a language without them
  gets no card, never English. English buttons start with a verb and are at most four words
  (`js/return/returnStrings.test.js` checks the length).

## Storage, install and the service worker

- Every storage access sits in try/catch. Storage that refuses access means no mode, no row and nothing
  shown. The stored record is created only on a pilot page in full mode or at the installed app's first
  launch.
- One manifest link and one touch icon link per page, never re-pointed: WebKit keeps the first one.
- `sw.js` has no fetch listener, ever, stays at `/sw.js` and is registered only from the push opt-in
  click. A rollback replaces it at the same URL with one of the two kill switches in the doc, never
  with `Clear-Site-Data`.
- `manifests/*.webmanifest` and `assets/pwa/*` are generated (`.claude/rules/generated-artifacts.md`).

## The pilot list

`pilot.paths` is sorted, one path per line, and the browser test pins its pilot and non-pilot pages to
it. Changing it is an owner decision. Public text describes it only as pages chosen by copy activity on
a date.

## Tests

`npm run test:return`, `test:return-strings`, `test:return-browser`, `test:header-analytics`,
`test:sw`, `check:pwa-manifests` and `check:pwa-icons`. The browser test exits 2 when it cannot run,
never 0. A change to what the module shows or writes gets a browser check, watched red against a
broken copy first (`--root <dir>`). Read exit codes directly, never through a pipe.
