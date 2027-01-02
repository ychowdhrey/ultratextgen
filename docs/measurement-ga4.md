# Measurement — GA4 evidence

> **Why this exists.** Every other lane here produces evidence in a file. GA4
> was the exception: its numbers reached the repo only by someone reading the
> property by hand and writing prose about it. That work is good — the
> page-view analysis in
> [`architecture/copy-share-save.md`](./architecture/copy-share-save.md) is a
> model of it — but a figure written into prose cannot be refreshed, cannot be
> joined to a slug, and cannot be re-checked next week without repeating the
> whole exercise. There was no tracked GA4 dataset and no ingestion.
>
> This track fixes the *plumbing*, not the judgment. It records what GA4 said,
> on a cadence, in files the other lanes can read and the next session can trust.

An **operational track** (see
[`README.md`](./README.md#operational-tracks-cross-cutting)). Cadence: **weekly**
(automated), read whenever a lane needs measured demand.

---

## The two halves

The same split the weekly infrastructure review uses — the deterministic half
gathers, the judgment half interprets.

| Half | What runs | What it does |
|---|---|---|
| **Gather** (automated) | [`ga4-weekly-snapshot.yml`](../.github/workflows/ga4-weekly-snapshot.yml) → `fetch_ga4_reports.py` → `ga4_snapshot.py` → `ga4_weekly_report.py` | Mondays 07:00 UTC: pull the last complete Mon–Sun week, write `data/ga4/`, build the report, commit `[skip ci]`. |
| **Interpret** (judgment) | whoever is asking a question | Read `data/ga4/`. This track never edits a page, a score or a backlog row. |

`fetch_ga4_reports.py` is the only part that touches the network.
`ga4_snapshot.py` and `ga4_weekly_report.py` are pure and unit-tested
(`scripts/test_ga4_snapshot.py` + `scripts/test_ga4_weekly_report.py`, 54 cases
in stdlib `unittest` — no test framework added, per `CLAUDE.md`), so the
normalization and reporting logic can be changed and verified **without GA4
credentials**.

**Read-only by construction:** the fetcher calls `runReport` and nothing else.
The service account needs **Viewer**; it cannot modify the property.

**Re-running a window that is already recorded (2026-11-19).** The scheduled Monday
run always lands on a new window, but a manual dispatch before the next week closes
targets the same default window as the last run. The workflow passes
`--if-recorded skip` to the normalizer, so that case is no longer a failure: the
recorded window's snapshot, summary, `page_performance.csv` and
`locale_performance.csv` are left untouched, the restated-in-full history and daily
files still refresh (picking up the partial current week, flagged `week_complete=no`),
and the log says `[skip] window ... is already recorded`. Run by hand without the
flag, the normalizer still refuses and exits 1, and `--force` remains the only way to
restate a window. Date inputs to the workflow are validated first: a value that is
not `YYYY-MM-DD` fails in its own step instead of as a 400 from the GA4 API.

**If the credential is missing the workflow fails loudly rather than skipping.**
A weekly ingestion that quietly does nothing looks exactly like one that works
(`.claude/rules/tooling-and-gates.md`). Set the secret or disable the schedule.

---

## Files this track owns (`data/ga4/`)

| File | Shape | Notes |
|---|---|---|
| `snapshots/<until>.json` | one window | **Append-only.** The normalizer refuses to overwrite a recorded window without `--force`. |
| `latest.json` / `latest.md` | newest window | Stable paths. |
| `<until>.md` | newest window | Human summary. |
| `weekly_totals.csv` | **full history** from the property's first week | Restated in full every run, so it self-heals. |
| `monthly_retention.csv` | **full history**, new/returning + share | |
| `monthly_events.csv` | **full history**, the copy/save/share action set | |
| `page_performance.csv` | one window, every page with traffic | Keyed for joining — below. |
| `locale_performance.csv` | one window, aggregated by URL locale | |
| `daily_totals.csv` | **full history**, one row per day | Sessions, views, users, engagement and publisher ad impressions. Ad revenue is deliberately not recorded: earnings are confidential and this repository is public (changed 2026-11-27). |
| `daily/<YYYY-MM>-landing-pages.csv` | one row per day per landing page | Carries `locale`, `page_type`, `slug`, `intent_id`, `intent_mapped`. |
| `daily/<YYYY-MM>-country.csv` | one row per day per country | |
| `daily/<YYYY-MM>-source-medium.csv` | one row per day per source/medium | |
| `daily/<YYYY-MM>-events.csv` | one row per day per event | Every event, not just the action set. |
| `reports/<until>.md` | one window | The weekly report — see below. |

**Correction (2026-11-19): daily files are merged by date, not rewritten.** The
first CI run of this workflow overwrote each month's file, and `daily_totals.csv`,
with only the days it fetched. With the default 35-day daily window that cut the
partial month and the whole series down to the trailing window: 7,922 recorded lines
gone in one bot commit, recovered from git history and re-fetched with
`daily_since=2026-02-02`. `scripts/ga4_snapshot.py` now replaces only rows dated
inside the fetched range (`daily_since`..`until`, so GA4's restatements of recent days
still win) and keeps every other row. The unit tests seed existing files and assert
that history outside the range survives, so a fetch can never again shrink the series.
The weekly history CSVs were never affected: they are fetched from the property's
first week on every run.

**Why the daily files are partitioned by month.** They are restated on every
run. A single 78k-row landing-page file would rewrite ~6MB of history every
week; a month partition only churns the month in progress, so a closed month's
file stops changing and the history stays auditable.

### Joining measured traffic to a page

`page_performance.csv` is keyed `locale` + `page_type` + `slug`, so it joins by
slug onto `data/library_page_specs/*.json` and onto a scored opportunity row by
the keys the library lane already uses:

```python
import csv
from collections import defaultdict
views = defaultdict(int)
with open('data/ga4/page_performance.csv', encoding='utf-8') as fh:
    for row in csv.DictReader(fh):
        views[row['slug']] += int(row['screen_page_views'])
# views[spec['slug']] is measured demand, beside the volume it was scored on.
```

That join is the point of this track: a lane can finally ask whether a shipped
page earned anything, instead of trusting the volume it was scored on.

### The weekly report

`scripts/ga4_weekly_report.py` reads the files above and writes
`data/ga4/reports/<until>.md`, answering four questions:

1. **Newly discovered page families** — a `(locale, page_type)` pair taking
   traffic that the previous snapshot had not seen. The snapshot records its
   families for exactly this comparison, so "new" means something. The first
   run says *baseline* rather than pretending 189 families are new.
2. **Cross-locale performance** — per-locale totals, and which slugs are served
   in several locales with how the views split.
3. **Unserved demand** — paths taking sessions with no page file in the
   checkout. Reported as "explain each of these", not "fix each of these",
   because `_redirects` and the `functions/` middleware can still resolve a
   path with no file.
4. **Candidates for validation** — below.

**The report never promotes anything.** It writes no register and no ledger, and
it does not read a traffic increase as permission to build. `CLAUDE.md` is
explicit that volume alone is never justification and that one query gets one
page, so a candidate is an argument to go *look*. Acting on one still needs the
lane's own gate.

### Cross-locale candidates are intent-based, not slug-based

The first version of section 4 guessed a translated path — it proposed
`/ko/library/simbol-love/` for an Indonesian slug, and `/en/…` for English
pages that live at the root — then asked whether a file existed there. That is
meaningless: the slug would itself be translated, and a page maps to a
canonical **intent** that may originate in any language.

So a gap is only reported where `data/canonical_intents.json` can describe one:
a registered intent with measured views in some locales and no page in a top
locale. The register is partial by design (it records clusters no English page
can name), covering 2.55% of landing-page rows, so the report's honest second
half names **the high-traffic pages the register cannot speak for** — the
cross-locale question simply cannot be asked for those until someone registers
an intent, which is a human decision.

Unmapped paths are always **kept with `intent_mapped: no`**, never dropped:
76,355 of 78,349 landing-page rows are unmapped, and they are where most of the
traffic is.

### `page_type` is discovered, not hardcoded

`split_path()` treats the first segment of a nested path as its page type
whatever it is called, and matches locales by *shape*
(`^[a-z]{2}(-[a-z]{2,4})?$`). A lane or locale that ships before this doc
catches up still appears under its real name instead of a silent "other"
bucket — the same "unclassified is a signal" idea the PR digest uses. All 32
locale buckets and every lane below were classified with no code change.

---

## Events the character counter sends (2026-11-28)

Three dataLayer events, so the counter's features can be judged by use: which limit
people check against, which fix they take, and whether the text ends up fitting.
**Opt-in per page:** a page sends them only when it sets
`window.UTG_COUNTER_EVENTS = true` before `js/counter/counterController.js` runs.
At launch that is `/x/character-counter/`, `/character-counter/chinese/` and `/character-counter/sms/`. The
English hub, the 18 locale counters and the embed do not set it and send nothing
new; turning a page on is that one line, and a series on any page starts on the
day it does.

| event | fires when | parameters |
|---|---|---|
| `counter_limit_chosen` | the visitor picks a destination in the checker, settled for 800 ms (choosing a platform and then a field records the field). The destination the page opens on is a baseline, not a choice. | `counter_rule`: the rule id from `LIMITS` (`x-post`, `ig-bio`, …) or `custom`. `counter_unit`: for `custom` only, the unit they chose (`codepoint`, `nospace`, `utf8`). |
| `counter_fix_applied` | a fix button changed the text in the box, recorded after the change | `counter_fix`: the reducer id from `counterReduce.js` (`plain`, `emoji`, `quotes`, `spaces`, `blanklines`, `hashtags`, `invisible`, `combining`, `joinlines`, `gsm-safe`), or `trim`, `clean_hidden` or `undo`. `counter_rule`, `counter_unit` as above. `counter_fit`: the verdict after the fix. |
| `counter_fit_reached` | the fit verdict for the selected limit settles (800 ms after the last change) on a value different from the last one sent. Empty text sends nothing. | `counter_fit`: `fits`, `past_fold` (fits, but past where the feed cuts it) or `over`. `counter_fit_via`: what changed it, `edit`, `fix`, `limit` or `load` (a `?q=` link). `counter_rule`, `counter_unit` as above. |

Every row carries all five `counter_*` keys and `locale` (the page's `lang`), with
`undefined` for a key that does not apply, because GTM's data layer keeps a key's
last value.

**What a row never carries:** the visitor's text, its length, or the number they
typed as their own limit. Values are fixed ids; `counterPayload()` drops any value
that is not a short lower-case id, so a typed string cannot reach a row even
through a bug upstream. `js/counter/counterRules.test.js` (`npm run test:counter`,
gating) slices that block out of the shipped controller and asserts the key set,
the privacy filter, the 800 ms settle and the baseline; it also asserts that
`counterController.js` is the only file that writes these three names.
`npm run check:runtime-smoke` drives the X counter in Chromium and checks the rows
and that the English hub sends none.

Like every new dataLayer event here, they reach GA4 only once the GTM container has
a tag and trigger for each name; until then they are visible in the dataLayer only,
and an empty GA4 report is not evidence of no use. Once forwarded they land in
`daily/<YYYY-MM>-events.csv` with every other event, and in `monthly_events.csv`.

**The frequency counter (`/character-counter/frequency/`, 2026-11-28) sends no counter
event.** Its two buttons use the site's existing writers in `header.js`: Copy table is a
`copy_text` row through `trackCopy` with `copy_method` `frequency_letters`,
`frequency_characters` or `frequency_words` (not catalogue methods, so `copy_item` is
always cleared and `copy_item_group` is read from the table's header row), and Download
CSV is an `output_download` row with `download_surface` set to the same tab id and
`download_format` `csv`. The text, the table and its length never reach either row.

## Stopped events

`PRODUCT_EVENTS` in `scripts/fetch_ga4_reports.py` lists every dataLayer event the
code emits; `scripts/test_product_events.py` fails when the two disagree. After the
weekly snapshot is committed, `scripts/check-ga4-events.py` reads `daily/*-events.csv`
and fails the run when a listed event has **stopped**: it arrived on at least 14 of the
28 days up to the last day it was seen, and has not arrived in the 7 days up to the
end of the snapshot window.

- It stays red until the event returns. An event removed on purpose leaves
  `PRODUCT_EVENTS` in the same change.
- Events that arrive less often than that, or never (GTM forwards only what it has a
  tag for), are not judged. A green run says nothing about them.
- No daily data, or no window, is `UNKNOWN` (exit 2), never a pass.

---

## Comparability — read this before trending anything

Four recorded definition changes mean counts either side are **not** comparable.
They are encoded in `METRIC_BOUNDARIES` in the normalizer, emitted into each
snapshot, and stamped onto every row of `weekly_totals.csv`:

| Date | Affects | Why |
|---|---|---|
| **2026-12-20** | `site_search_no_results`, `site_search` | The header search box gained a second pass that lists pages holding some of the typed words, so no-result rows fall and opened results rise without any change in what people search for ([`architecture/copy-share-save.md`](./architecture/copy-share-save.md)). |
| **2026-12-18** | `copy_text` | Selection copies (Ctrl+C, the context menu, a long-press) began counting on the library and symbol pages that load `symbol-explorer.js` without `script.js`, and a fallback tile copy on the pages with both scripts stopped adding a second `manual` row. Read copies on those lanes across this date as a definition change ([`architecture/copy-share-save.md`](./architecture/copy-share-save.md)). |
| **2026-11-08** | `screenPageViews`, pages/session | Typed text left the address bar, so GA4 stopped counting history-rewrite page views ([`architecture/copy-share-save.md`](./architecture/copy-share-save.md)). |
| **2026-09-13** | `share_text` | Began firing on success instead of intent ([`.claude/rules/copy-share-analytics.md`](../.claude/rules/copy-share-analytics.md)). |

`weekly_totals.csv` carries `pageview_definition` per row
(`pre-` / `spans-` / `post-2026-11-08`). A week containing the deploy day is
labelled `spans`, never `post`, because that day itself recorded a
mid-transition value.

**Why this matters, concretely:** week 202645 → 202646 shows 36,123 → 21,980
page views, a 39% "collapse". Over the same two weeks **sessions rose**,
15,977 → 17,360. The drop is the definition change. Without the label this
track would have manufactured a crisis in its first week.

`weekly_totals.csv` also carries `week_complete`. GA4 opens a week bucket as
soon as one day lands in it, so the newest row is usually a part-week — 2,724
views for a one-day week reads as a collapse if nobody says it is unfinished.

GA4 weeks run **Sunday→Saturday**; the snapshot window is **Mon–Sun**. The two
grains differ on purpose and are labelled rather than silently aligned.

---

## Running it by hand

```bash
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json   # never in the repo
export GA4_PROPERTY_ID=<property id>

python3 scripts/fetch_ga4_reports.py --page-limit 5000 \
  | python3 scripts/ga4_snapshot.py --out-dir data/ga4

# any past window
python3 scripts/fetch_ga4_reports.py --since 2026-09-06 --until 2026-09-12 \
  --page-limit 5000 | python3 scripts/ga4_snapshot.py --out-dir data/ga4
```

`--page-limit` caps the page tail. When GA4 reports more rows than were kept,
the snapshot sets `pages_truncated` and the summary says "capped", so a bounded
snapshot never reads as full coverage.

### What the property can and cannot give

| | |
|---|---|
| Property | `522553010`, created **2026-02-02**, Standard tier (not 360) |
| Earliest data | **2026-02-03** — the maximum backfill, verified by query, not assumed |
| Daily grain | available for the whole period at landing-page, country, source/medium and event level (78,349 landing-page rows; fetched complete, unsampled) |
| Ad delivery | **available** — AdSense is linked, so `publisherAdImpressions` comes back per day. `totalAdRevenue` is also available from the property but is not fetched or stored here: earnings are confidential and this repository is public (changed 2026-11-27). February returns 0 because ads had not started, not because the metric is missing |
| Sampling | none observed on any report (`sampled: false` throughout) |
| Row limits | the fetcher pages at 100k rows and stops only when GA4's own `row_count` is reached, so a large backfill is never silently truncated |

Standard-tier retention settings govern *user- and event-scoped* exploration
queries, not the aggregated `runReport` surface this track uses, which is why
daily detail back to February is still available. That is an observation from
this property, not a guarantee: if an early month ever starts returning empty,
the already-committed partitions remain the record of what it said.

### Backfilling

The three history CSVs are **already complete from the property's first week**
(2026-02) and are restated in full on every run, so there is no history to
backfill for them. Only page- and locale-level detail is per-window; GA4 still
holds it, so any past week can be materialized with `--since/--until` above. A
recorded window is never rewritten.

---

## Checklist when consuming this

1. **Quote the window.** Every figure is scoped to `window.since..until`.
2. **Check the comparability boundary** before trending, and `week_complete`
   before reading the newest week.
3. **Check `missing_product_events`.** An event the repo believes it fires that
   GA4 never received is a finding, not a zero.
4. **Check `pages_truncated`** before claiming catalog-wide coverage.
5. **Segment locales.** A single global average hides that the top locales
   behave nothing like each other.

---

## Findings (2026-11-19)

First snapshot: window **2026-11-09 → 2026-11-15**, 20,306 page views across
2,726 pages with traffic, plus the full history series.

1. **`unsave_style` reaches the page but never reaches GA4.**
   `js/saved/saved-items.js` pushes it and `js/saved/savedItems.test.js`
   asserts it fires, so the client side is working and tested. GA4 has
   nonetheless recorded **zero `unsave_style` events in the property's entire
   life**, against **2,808 `save_style` events since 2026-08**. Thousands of
   saves and not one un-save is not plausible user behaviour, so the event is
   being dropped between `dataLayer` and GA4 — almost certainly no GTM tag
   forwards it. **This is a GTM container fix, not a code fix**, and until it
   lands, save→return cannot be measured as a round trip.
2. **The save/share action set has no GA4 history before 2026-08.**
   `save_style` and `share_text` first appear in **2026-08**. Any question
   about saving or sharing before that date has no data, regardless of what the
   code did at the time.
3. **Save rate is 2.34% of copies** (259 saves / 11,077 `copy_text`) in the
   window — a usable baseline for the save surface, recorded rather than
   estimated.
4. **Returning-user share is flat at 8.5–10.5% every month since 2026-02**
   (November: 10.4%). Whatever has changed on the site, this has not moved —
   which is the expected shape for an episodic copy-paste tool, and worth
   knowing before anyone treats a monthly wobble as a trend.
5. **Measured locale ranking:** `id` 6,390 → `en` 3,850 → **`ko` 2,754** →
   `es` 1,923 → **`ru` 1,064** → `fr` 813 views in the window, across **32
   locale buckets with traffic** (33 locales are configured, so coverage and
   traffic line up). Both `ko` and `ru` are registered and sit at **tier 2**
   in `data/locale_qualification_tiers.json`, while the standing 60%
   near-term allocation is with tier-1 `id`. Nothing here says the tiers are
   wrong — tiers weigh more than last week's views — only that this is the
   first time a tier review could be answered with measurement.
6. **Acquisition corroborates the locale ranking from a second direction.**
   In the window: `google / organic` 4,797 sessions, `(direct)` 3,755,
   **`bing / organic` 2,761**, **Naver 1,828** (1,221 referral + 607 organic),
   `chatgpt.com / ai-assistant` 467, **`yandex.ru` 422**. Naver and Yandex are
   the Korean and Russian engines, so the `ko`/`ru` traffic is not an artifact
   of one report — two independent dimensions agree. Bing at 2,761 sessions and
   an AI assistant sending 467 are both worth knowing and neither appears
   anywhere in the repo today.
7. **The library/symbol lane's best pages are Korean and Russian.** Joining the
   window to the 836 tracked specs: the top shipped pages are
   `serdechko-iz-simvolov` (ru, 137), `roblox-symbols` (128), `aipon-imoji`
   (ko, 97), with `maljurimpyo-giho`, `christmas-giho`, `dal-giho` and
   `nickname-giho` (all ko) in the top ten. The localization work is where this
   lane's measured return is.
8. **293 of 836 shipped specs (35%) took zero views in the window**, and all
   spec-generated pages together account for **3,141 of 20,306 views (15.5%)**
   of the site. The lane is a long tail with a short head.

**How much weight finding 8 carries:** one week, on a catalog that is long-tail
by design, and a page can legitimately take zero views in a week and still be
worth having. The *distribution* is the signal, not any single zero. The honest
move is to re-run the join after 4+ weekly snapshots — which is now a query
rather than a research project.

**Not changed by this work:** no page, score, spec, backlog row or historical
figure was edited. Findings are recorded here and in
[`README.md` → Known gaps](./README.md#known-gaps) for a human to act on.
