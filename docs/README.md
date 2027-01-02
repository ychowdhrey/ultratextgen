# UltraTextGen — Docs & Infrastructure Map

> **This is a living document.** UltraTextGen's structure is developed
> *emergently* — lanes are added as the need becomes clear, not designed all at
> once. This map is the single place that says, for any piece of work, *which
> lane it belongs to and which doc governs it.* It is kept current by the
> [Weekly infrastructure review](#weekly-infrastructure-review) at the bottom.

Start here. If you're about to build or change something, find its **page
type** or **operational track** below and follow the linked governing doc.

---

## Shared principles (apply everywhere)

| Doc | What it governs |
|---|---|
| [`jtbd-principles.md`](./jtbd-principles.md) | The *why* + global rules: one primary intent per page, namespace = page type, title-matches-the-verb, declared canonical ownership, demand over combinatorics. |
| [`page-vs-section-decisions.md`](./page-vs-section-decisions.md) | The page-vs-section gate (supply × demand) for any companion/subdivision content. |

These are page-type-agnostic. Everything below is an *application* of them.

---

## Page types (content lanes)

Each content page lives in a namespace that encodes its type, schema, and the
workflow that produces it.

| Type | Namespace | Schema | Governing workflow | Source of record | Generator + validator | Maturity |
|---|---|---|---|---|---|---|
| **Library** (symbol/emoji reference) | `/library/` | `Article` + `BreadcrumbList` | [`unicode-library-workflow.md`](./unicode-library-workflow.md) (forum research is maintained internally) | `the internal opportunity backlog` | `generate_library_page_from_spec.py` + `validate_library_pages.py` | ✅ fully systematized |
| **Symbol** (single glyph/emoji identity) | `/symbol/` | `Article` + `BreadcrumbList` | [`unicode-library-workflow.md`](./unicode-library-workflow.md) — shares the Library workflow; a spec sets `"page_type": "symbol"` | `the internal opportunity backlog` (backlog rows stay `page_type=library`; the library/symbol split happens per-spec in `data/library_page_specs/`, not in the backlog CSV) | `generate_library_page_from_spec.py` + `validate_library_pages.py` (shared with Library) + `sync_symbol_spoke_links.py` (hub↔spoke linking) | ✅ fully systematized (shares the Library pipeline end-to-end) |
| **Category** (style generators) | `/category/` | `WebApplication` | ❌ none | the internal opportunity backlog (`page_type=category`) | ❌ none | ⚠️ backlog, no generator |
| **Answers** (Q&A) | `/answers/` | `QAPage` / `FAQPage` | ❌ none | the internal opportunity backlog (`page_type=answers`) | ❌ none | ⚠️ backlog, no generator |
| **Usecase** | `/usecase/` | `WebApplication` | ❌ undocumented | ❌ none | ❌ none | ❌ undocumented |
| **Guide** (articles) | `/guide/` | `Article` | [`guide-content-workflow.md`](./guide-content-workflow.md) | `the internal opportunity backlog` (`page_type=guide`) | ❌ none (hand-built) | ⚠️ workflow + backlog, no generator |
| **Learn** (education pillar — handwriting/pre-writing/tracing articles) | `/learn/` | `Article` + `BreadcrumbList` + `FAQPage` | ❌ undocumented | ❌ none | ❌ none (hand-built) | ❌ undocumented — new this review (PRs #625, #650: handwriting hub + 9 articles, `dot-to-dots`, `coloring-and-fine-motor`). Content is *about* handwriting/tracing/coloring rather than a printable itself, but sits close enough to the Printables scope boundary in `CLAUDE.md` (shape-only/pre-writing content is out of scope there) to be worth an explicit look |
| **Research** (published studies: the public evidence record for an experiment) | `/research/` | `CollectionPage` (index) · `Article` + `BreadcrumbList` + `Dataset` (study) | Hand-built; the study page is the canonical record and the PDF beside it (`/research/<study>.pdf`) is rendered from that page by `scripts/build-research-pdf.js` | the study page itself (key findings, method, limitations in HTML); data files under `/research/<study>/data/` | ❌ none (hand-built); PDF via `build-research-pdf.js` (local, `playwright-core --no-save`); `check:research-datasets` gates each study's `Dataset` markup | ⚠️ new 2026-09-26, now eight studies (`printable-ink-efficiency-study`, `ink-saving-by-worksheet-type`, `zalgo-generator-benchmark`, `ai-writing-footprint-study`, `unicode-rendering-support-study`, `emoji-name-drift`, `kaomoji-unicode-rendering-study`, `name-tracing-accent-study`); the first is paired with the practical guide `/learn/save-printer-ink-printables/`, the fourth with the tool `/ai-writing-footprint-checker/`; the fifth backs the site's device glyph check and `/guide/why-fonts-show-as-boxes/`; Study 8 (2026-10-24, `name-tracing-accent-study`) reports the cursive name-row clipping and backs its fix (`FIT_CLIP_TOL`/`fitIfClipped` in `printablesEngine.js`, render defect R-023) |
| **Compare** (tool comparisons: interprets a published study for a reader choosing between tools) | `/compare/` | `WebPage` (with `ItemList`) + `BreadcrumbList` | Hand-built. Each page must rest on a `/research/` study whose data backs every comparative claim, and must link that study and the tool it compares; it does not target the tool's own head terms | the study it interprets | ❌ none (hand-built) | ⚠️ new 2026-09-29: one page (`zalgo-generators`), interpreting `/research/zalgo-generator-benchmark/` |
| **Events** (seasonal/holiday pages) | `/events/` (+ locale variants, e.g. `/es/events/`) | `WebApplication` + `FAQPage` | ❌ undocumented | `data/event_page_specs/*.json` (no CSV backlog row) | `generate_event_page_from_spec.py` (mirrors `generate_library_page_from_spec.py`; validation is built into the generator, no separate validator script) | ⚠️ generator exists, no backlog/governing doc — new this review (PR #457 + Spanish `es/events/` pages) |
| **Updates** (dated Unicode/platform/game rule-change log) | `/updates/` | `NewsArticle` + `BreadcrumbList` + `FAQPage` | `.claude/rules/content-architecture.md` (documented there in depth; no dedicated file under `docs/`) | ❌ none (entries register directly in `scripts/generate-site-art.py`'s `PAGES` dict; no CSV backlog row) | ❌ none (hand-built) | ⚠️ actively shipping — 10 PRs this week alone (#607, #608, #610, #615, #616, #619, #620, #628, #634, #646) — but this map and the digest classifier had no row/rule for it until now |
| **Printables** (bubble/cursive/block/tracing/coloring sheets) | `/printables/` | `WebApplication` (+ `CollectionPage` hub) | `CLAUDE.md` scope note | the internal opportunity backlog (`page_type=printables`, added 2026-07-09 — other-language/other-script backlog) | ❌ none (hand-built, on `js/printables/printablesEngine.js`) | ⚠️ backlog, no generator |
| **Platform** (social-network generators) | `/discord/`, `/instagram/`, `/x/`, `/threads/`, … | `WebApplication` | ❌ undocumented | ❌ none | ❌ none | ❌ undocumented |
| **Root pages** (homepage, 404, legal) | `index.html`, `_root.html`, `404.html`, `about/`, `contact/`, `privacy/`, `terms/`, site icons | `WebSite` (homepage) | ❌ undocumented | ❌ none | ❌ none (hand-built) | ❌ undocumented |

**Only the Library and Symbol lanes are structurally complete** (discovery →
scouting → research → volume → score → dedupe → spec → generate → validate →
PR) — Symbol shares Library's pipeline end-to-end, split only by the
per-spec `page_type` field. The other lanes have principles and, for
category/answers, a strategy spec — but no demand backlog or generator. See
[Known gaps](#known-gaps).

---

## Operational tracks (cross-cutting)

These run across page types rather than producing a type.

| Track | Scripts | Doc | Cadence |
|---|---|---|---|
| Distribution loops (share/embed/OG, viral & SEO loops) | `script.js` (share/`?q=`/copy), `tweet_queue.py`, `generate-*-pins.py`, embed widgets. **Grew this week (PRs #801/#803/#813):** result-level Share (a per-style, per-result shareable `?q=`/`?style=` URL, its own action button distinct from Copy) across the main generator plus the vertical/repeat/scroll/tattoo/decorator/cursive/events controllers; server-side link previews via a new Cloudflare Function (`functions/_og-preview.js` + `_og-style-data.js`, imported by `_middleware.js` — both `_`-prefixed so they stay unrouted code modules, not new billed routes; `_routes.json`'s `include` is still just `["/"]`) that serves result-specific OG/Twitter meta when a shared link is crawled; and 114 pre-rendered per-style OG PNG cards (`assets/og/style/*.png`, `data/og_style_registry.json`, `scripts/generate-style-og-cards.py`) so each style's share preview shows that style's own art instead of the generic card | ❌ none | per batch + quarterly |
| Retention & engagement (saved styles, prefs, return triggers) | `script.js` (`utg_saved_styles`/`save_style`/`?q=`), `header.js` (dark-mode pref) | ❌ none | per batch + monthly metric |
| Image SEO (hero art, OG cards) | `make-hero-decorative.py`, `add-og-dimensions.py`, `build-image-seo-status.py` | [`image-seo-fixes.md`](./image-seo-fixes.md) | per batch |
| Pinterest pins (+ new boards) | `generate-pinterest.py`, `generate-id-pins.py`, `generate-vertical-text-pins.py` (skin: `generate-site-art.py`); CSV: `pinterest_csv.py` + `build_pinterest_upload.py` | [`pinterest-pin-generation.md`](./pinterest-pin-generation.md) (board conventions) + [`pinterest-csv-format.md`](./pinterest-csv-format.md) | per batch |
| ↳ Pinterest API publishing + insights (new this week) | `scripts/lib/pinterest_api.py`, `scripts/publish-pinterest-pin.py` (v5 publish pipeline, PRs #780–#782), `scripts/pinterest-insights.py` (read-only account/pin analytics, PRs #783/#785); workflows `pinterest-publish-test.yml` (manual, single-pin proof of concept only — no `schedule:` trigger yet) + `pinterest-insights.yml` (manual, read-only) | [`pinterest-api-publishing.md`](./pinterest-api-publishing.md) | manual (`workflow_dispatch`) — phase-3 proof of concept, not yet the queued/scheduled publisher the doc describes as the target |
| Schema / alternateName SEO | `validate-alternatenames.py`, `inject-faq-jsonld.js`, `alternatename-seo-report.md` | ⚠️ none | per batch |
| Image backlinks (embeddable images / widgets) | `/embed/` widget pages (no generator yet) | ❌ none | ad hoc |
| **Visual & printable assets** (in-browser SVG/PNG output mode) | `js/curved/curvedText.js` + `curvedTextController.js` (curved/arc tool → `/curved-text/`); `js/bubble/bubbleExplorer.js` (printable bubble letters, per-letter + A–Z); `js/cursive/cursivePageController.js` + `cursiveData.js` (cursive practice sheets) | [`jtbd-principles.md`](./jtbd-principles.md) §10 (output modes) + `CLAUDE.md` scope note | per feature (demand-gated) |
| **Writing pattern analysis** (in-browser, English only, no model) | `js/writing-footprint/patterns.js` (pattern library, data only), `engine.js` (pure analysis, edits, before/after), `controller.js` (DOM), `test-corpus.js`; page `/ai-writing-footprint-checker/` | [`architecture/writing-footprint.md`](./architecture/writing-footprint.md) | `engine.test.js` (`npm run test:writing-footprint`, CI gating) and the browser case in `scripts/smoke-runtime.js` | per feature (evidence-gated) |
| Collection-copy audit | `the internal opportunity-audit tool` (+ explorer, see workflow §5) | ⚠️ workflow §5; [`emoji-combination-taxonomy.md`](./emoji-combination-taxonomy.md) for combo taxonomy | per batch |
| **Measurement (GA4 evidence)** | `fetch_ga4_reports.py` (network) + `ga4_snapshot.py` (pure) + `test_ga4_snapshot.py`; output: `data/ga4/` | [`measurement-ga4.md`](./measurement-ga4.md) | weekly (CI), read on demand. **No earnings in this tree** (PR #1268, 2026-11-28): the collector requests ad impressions only, the snapshot's `revenue` block is now `ad_delivery`, and a unit test fails if a revenue figure is stored or rendered |
| i18n / localization | `prerender-i18n.js` (+ 32 live locale directories as of 2026-11-21, including `kk` from PR #1236, `locales/`, `README.*.md`) — the classifier that tracks these (`scripts/weekly_pr_digest.py`) matched them one-by-one until 2026-08-01; see Known gaps #4 | ❌ none | as needed |
| Ads / monetization (Google AdSense) | `scripts/check-ads.js` (CI: `ads-check.yml`, enforces the AdSense loader site-wide + guards `ads.txt` against leftover Journey manager/seller lines), AdSense loader injected site-wide via `header.js` | ❌ none | as needed |
| ↳ Printables × i18n (not yet wired together) | n/a — `/printables/` pages have no `data-i18n` attributes / locale-JSON keys yet | scoping note: German, Spanish and French native-query volume for alphabet printables outweighs the English long tail | needs scoping pass |
| Consent management (Google Funding Choices) | `check-funding-choices.js`, `inject-funding-choices-tag.js` — tag deployed to every HTML page (PR #660, 2026-07-25) | ❌ none | CI (`validate.yml`, gating — wired 2026-08-06). Unlike the other whole-site checks it has no backlog to be permanently red against (the tag either is or isn't in a page's `<head>`), so it gates rather than informs. Was unwired for over a week first, which is how 37 pages across three unrelated PRs shipped without it before anyone noticed — see Known gaps #9 and #16 |
| Search-engine webmaster verification (site-ownership files/tags, sitemap submission tracking per engine) | none — root-level verification stub per engine (e.g. `naverfc08aab480545cfd1d61489b3536a5e6.html`, PR #793); `check-ads.js`/`check-funding-choices.js` both skip these by content signature (`VERIFICATION_STUB_RE`) so page-infra tags can never be injected into them | [`webmaster-tools-registrations-2026-08-20.md`](./webmaster-tools-registrations-2026-08-20.md) | ad hoc, per engine — new this week (Naver Search Advisor registered + verified; Google Search Console and Bing Webmaster Tools confirmed live retroactively; Yahoo Japan/Thailand skipped, Seznam/Cốc Cốc considered and deferred — all recorded in the doc) |
| CSS audit | `audit-css.js` | ❌ none (CI-only) | CI (`css-audit.yml`); its `reports/` artifact output is also sometimes committed directly by PRs — `LANE_RULES` learned this path 2026-08-08 (see Known gaps #16) |
| GTM check | `check-gtm.js` | ❌ none (CI-only) | CI (`gtm-check.yml`) |
| Image asset check | `check-image-assets.py` (whole-site, informational) + `check-new-page-image-assets.py` (diff-scoped, gating) | ❌ none (CI-only) | CI (`validate.yml`, folded in from the retired `image-assets-check.yml`) |
| hreflang reciprocity audit | `audit-hreflang.js` (`npm run check:hreflang`) | ❌ none (CI-only) | CI (`validate.yml`, gating) |
| hreflang cluster completeness (every cluster member links every other member — catches *mutual* omissions pairwise reciprocity can't see) | `audit-hreflang-completeness.js` (`npm run check:hreflang-completeness`) | `docs/locale-parent-governance.md` tooling section (no dedicated `docs/` file) | CI (`validate.yml`, gating, whole-site) |
| Library/Symbol structural lint | `validate_library_pages.py` | [`unicode-library-workflow.md`](./unicode-library-workflow.md) | CI (`validate.yml`, gating) |
| Translation parity (EN ↔ locale sync-after-creation) | `audit-translation-parity.js` (whole-site, informational) + `check-translation-parity.js` (diff-scoped, gating) | `.claude/rules/localization.md` + [`architecture/translation-parity.md`](./architecture/translation-parity.md) | CI (`validate.yml`, gating) + ad hoc audit |
| Locale mesh (hreflang reciprocity + locale-native link rewrites) | `sync-locale-mesh.js` (`--fix`) + `check-locale-mesh.js` (diff-scoped, gating) | `docs/locale-parent-governance.md` + [`locale-parent-governance.md`](./locale-parent-governance.md) | CI (`validate.yml`, gating) + per-batch `--fix` |
| Locale parent governance (Core Parent Set + Locale Tier registries — which parents mirror into which locales by default) | `check-locale-parent-tier.js` (pre-build lookup) + `audit-locale-parent-gap.js` (whole-site, informational) + `check-locale-parent-gap.js` (diff-scoped, gating) | `docs/locale-parent-governance.md` + [`locale-parent-governance.md`](./locale-parent-governance.md) | CI (`validate.yml`, gating on new locale pages) + run before starting new locale work. **Rule B exception** (owner decision 2026-11-26, PRs #1263-#1265): one page may ship in an existing Tier-3 locale through a page-scoped `data/locale_parent_gap_audit.json` entry (`rule-b-exception`, or `rule-b-experiment` inside the bounded allowance in `data/locale_rule_b_exception.json`); enforced by `ruleBException()` in `scripts/lib/locale-parent-registry.js` via `check-locale-parent-gap.js`; §3a of the governance doc. First experiment cohort (10 pages, EXP-20261126) carries `recheckDate` 2027-02-24 |
| FAQ schema visibility (FAQPage/QAPage JSON-LD must mirror the visible page) | `audit-faq-schema.js` (whole-site, informational) + `check-faq-schema.js` (diff-scoped, gating) + `fix-faq-schema-visibility.js` (repair pass) | `.claude/rules/html-pages.md` | CI (`validate.yml`, gating) + per-batch audit/fix |
| i18n runtime FAQ-schema guard (a **different** failure from the row above: `i18n.js`'s `updateFAQSchema()` rewrites a page's JSON-LD in the browser from the locale JSON it fetches, and the FAQ in a locale JSON is always the *homepage's* — so any non-homepage that loads `i18n.js` had its own visible FAQ questions silently replaced at runtime with ones it never renders, invisible to the static check above because the substitution happens after the page loads. Live on 11 `usecase/zalgo-text` locale builds) | `i18n.test.js` (`npm run test:i18n-faq-schema`) slices `updateFAQSchema()` out of the live `i18n.js` and drives it against a DOM stub, asserting it now no-ops unless the page itself renders `[data-i18n^="faq."]` | [`architecture/faq-schema.md`](./architecture/faq-schema.md) | CI (`validate.yml`, gating unit test, zero backlog) — new this week (PR #873, 2026-09-05); named as a prerequisite for register item #74's plan to add `i18n.js` to ~390 more locale pages, which would otherwise have grown this from 11 pages to ~394 |
| Local Language Intelligence (evidence-backed locally-native vocabulary per market) | ❌ none (data lives only in a separate workspace kept outside this repo — **not** synced into this repo as of 2026-08-19; `scripts/plan-library-locale-batch.py` reads that workspace's canonical CSV directly as a sibling checkout and fails loudly if it isn't attached) | `docs/local-language-intelligence.md` + [`local-language-intelligence.md`](./local-language-intelligence.md) | as needed, continuous capture |
| External reference check (no tracked file may point readers at a repo, doc, or tool that isn't published here — comments, docstrings, ledger evidence text) | `check-external-refs.js` | ❌ none (script's own header doc) | CI (`validate.yml`, gating, whole-site) — new this week (found + cleared ~35 hits across 28 files, 2026-08-06) |
| Counter claim-consistency (a number written in prose/`<meta>` must match the code that produces it — structural validators can't see a figure inside a `<td>` or a description tag) | `check-counter-claims.js` | ❌ none (script's own header doc); see also Testing section for the counter's manual test suites | CI (`validate.yml`, gating) — new this week, born from the character-counter rebuild (PRs #719/#724 et al.) after two stale-number regressions shipped green |
| Document head structure (fails when markup lands above `<!DOCTYPE html>` or outside `<head>` — a bug a text-level grep audit cannot see, since it counts the tag whether or not a browser or crawler ever would) | `check-document-head.py` | ❌ none (script's own header doc) | CI (`validate.yml`, gating, whole-site) — new this week (PR #747, 2026-08-13), born from `es/decorador-de-texto` and `es/simbolos-para-free-fire` shipping a single-quoted `hreflang` link spliced above the doctype; gates because the backlog was zero the day it shipped |
| Tile codepoint check (a copy tile must contain the exact codepoint its own label names — catches NFC silently normalizing U+2126/U+212A and NBSP-family spaces down to lookalikes) | `check-tile-codepoints.py` | ❌ none (script's own header doc) | CI (`validate.yml`, gating, whole-site) — new this week (PR #747, 2026-08-13), born from a sweep that found 172 mismatched tiles across 89 pages; gates for the same zero-backlog reason as the row above |
| Locale spec check (validates a locale spec against its live EN parent *before* any HTML is generated — tile-count parity, hreflang self-reference, related-link targets resolving on disk, duplicate claimants) | `check_locale_spec.py` | ❌ none (script's own header doc) | CI (`validate.yml`, gating, whole-set — small enough not to carry a backlog) — added 2026-08-08 (PR #731) |
| Locale translation completeness (structure ≠ language — a locale page can pass every structural gate above and still carry untranslated English prose, tile labels, or clipboard payloads) | `audit-locale-translation.js` (whole-site, informational) + `check-locale-translation.js` (diff-scoped, gating) + shared `scripts/lib/locale-translation-audit.js`; ledger: `data/translation_identical_strings.json` | [`architecture/translation-parity.md`](./architecture/translation-parity.md) | CI (`validate.yml`, gating) + per-batch audit — **missing from this map until now**; gate wired 2026-08-15 (PR #767, same week as the last review but after it was authored — see Known gaps #16) |
| Crawler visibility for non-rendering bots (`robots.txt` invites GPTBot/ClaudeBot/Amazonbot/Google-Extended/meta-externalagent, which fetch plain HTML and run no JS — content that only ever existed as JS-rendered output was invisible to them) | `build-static-footer.js` (bakes `footer.js`'s own output into every page's HTML; `--write` to build, no flag to check) + `fix-footer-nested-content.py` (moved 727 pages' FAQ sections out of `<footer>`, where content-extractors discard them as boilerplate) + `build-library-directory.js` (pre-renders the library hub's 336 spoke links as static HTML, `--check` to check) | ❌ none (PR bodies only — #789, #790) | CI (`validate.yml`, gating, whole-site, zero backlog) — new this week |
| Library hub coverage & template parity (does every `<lang>/library/index.html` link every page that exists in its own `<lang>/library/` directory, and does every one of the 19 locale hubs carry the same browse UI — search/filter, pre-rendered `#libDirectory` — instead of a plain stub) | `check-library-hub-coverage.js` (diff-scoped, gating) + `audit-library-hub-coverage.js` (whole-site, informational) + `scripts/lib/library-hub-registry.js`, covering coverage; `check-library-hub-parity.js` (diff-scoped, gating; found 12/19 locale hubs shipped as plain stubs across several 2026-07-14/2026-08-10 batches, nobody having chosen that) + `build-library-hub.js` + `js/library/library-hub.js` (one shared browse module now migrated onto all 19 locale hubs) + `build-locale-library-directory.js` (`--check` gate: pre-renders each locale hub's static directory so it can't go stale against its own `LIBRARY` array), covering parity | [`architecture/content-lanes.md`](./architecture/content-lanes.md) | CI (`validate.yml`, gating) + per-batch audit — new this week (PRs #789/#812/#814/#815) |
| Editorial Footprint Risk (measures how templated the site's own prose reads — formulaic phrasing, repeated syntax, promotional vagueness, sameness across pages — as a 0–100 score; explicitly not an AI-detection signal) | `audit-editorial-footprint.js` (whole-site, informational) + `check-editorial-footprint.js` (diff-scoped, shadow-mode for every rule but the forward-only per-locale em-dash ban and the English spaced-hyphen ban, which exit 1 and gate since 2026-09-02 — policy in `data/em_dash_locale_policy.json`, measured by `audit-em-dash.js`, see [`em-dash-policy.md`](./em-dash-policy.md)) + `mine-editorial-phrases.js` (regenerates `data/editorial_phrase_bank.json` from the site's own corpus) + `scripts/lib/editorial-corpus.js`/`editorial-footprint.js`/`seo-snapshot.js` (the separate, always-blocking SEO Preservation Gate) | [`editorial-footprint-risk.md`](./editorial-footprint-risk.md) | CI (`validate.yml`; shadow-mode check + gating unit tests, `test:editorial-footprint`) — new this week (PR #810) |
| EFR Quality Gate (PASS / REVIEW / FAIL thresholds on the Editorial Footprint Risk score for `/updates/` (≤ 5.0) and `/guide/` (≤ 7.0), applied as a per-PR **ratchet** — new pages must meet PASS, existing pages may not get materially worse, improvements bought by deleting facts or links are not credited; a diagnostic and publishing quality-control metric, not an SEO ranking factor) | `check-efr.js` (diff-scoped, gating) + `audit-efr.js` (whole-site, informational; `report:efr` writes `docs/efr-quality-report.md`) + shared `scripts/lib/efr-gate.js`; ledger: `data/efr_exceptions.json` | [`efr-quality-gate.md`](./efr-quality-gate.md) | CI (`validate.yml`; gating check + gating unit tests, `test:efr`) — added 2026-09-02 |
| Spec sentence-reuse gate (a `data/library_page_specs/*.json` spec pasting a sentence 3+ other specs already carry — a hand-written-once-per-spec surface nothing was comparing across specs) | `check-spec-sentence-reuse.py` (diff-scoped, gating) + `audit-spec-sentence-reuse.py` (whole-corpus, informational — `--audit` flag on the same script) | ❌ none (script's own header doc; cross-referenced from `CLAUDE.md`) | CI (`validate.yml`, gating) — new this week (PR #811), found 45 sentences repeated across 416 of 591 specs |
| Zalgo example-card decode check (each of the six copy-paste zalgo cards on `usecase/zalgo-text` and its 11 locale siblings must decode back to its own plain-text label through the page's own codepoint-range unzalgo widget — an NFC-normalizing tool silently composes a card into different letters, which already happened to EN and IT) | `check-zalgo-decodes.js` | [`architecture/check-surfaces.md`](./architecture/check-surfaces.md) | CI (`validate.yml`, gating, whole-site — no backlog, a card either decodes or it doesn't) — shipped 2026-08-22 but missed the review that same day; this is its first appearance on this map |
| Zalgo engine unit tests (the pure half of the generator — mark pools, the Thai Cascade generator added this week, the Extreme-amplitude preset, and the two-stage `decodeZalgo()` — sliced out of the shipped widget so the gate above and the tests below can drive the exact functions users run rather than a reimplementation) | `usecase/zalgo-text/zalgo-text.test.js` (`npm run test:zalgo-engine`), loaded via `scripts/lib/zalgo-engine.js` | ``docs/architecture/check-surfaces.md`, "The Thai cascade, and why the decoder is now a function" | CI (`validate.yml`, gating unit test, zero backlog) — new this week (PR #865, 2026-09-05); the gate above was extended in the same PR to require at least one Thai-cascade card on the EN page, since the decoder's second stage is otherwise never exercised |
| Generator parity tests (a refuse-to-overwrite guard: a full-page generator must not silently delete another repair pass's work — the Funding Choices tag, the static footer, hreflang alternates, OG art — from a page it regenerates) | `scripts/lib/generator_parity.py` + `generator_parity.test.py` (`test:generator-parity`) | ❌ none (script's own header doc) | CI (`validate.yml`, gating) — shipped as `printables_parity.py`/`test:printables-parity` (PR #811, 2026-08-26, "Batch A" of the printables de-templating, 4 callers); renamed PR #849 (2026-09-02) after picking up a fifth caller, `generate_library_page_from_spec.py` — see Known gaps #8. The shared SVG/PNG export helper this lane's Known gap #8 has asked for since 2026-07-11 is still open |
| Source Attribution (a page citing a fact it didn't originate carries one `.source-note` Sources block, in that locale's own word, with every citation's `rel` set by the cited domain's tier — a standards body or platform changelog is followed, press/reference works/forum threads are `nofollow`; projected into JSON-LD `citation` so the two can't drift) | `check-source-attribution.js` (diff-scoped, gating) + `audit-source-attribution.js` (whole-site, informational) + `fix-source-attribution.js -- --write` (repair pass) + shared `scripts/lib/source-attribution.js`; ledgers `data/source_authority.json` (domain tiers) + `data/source_resource_links.json` (destination links that aren't citations) | `.claude/rules/source-attribution.md` + [`source-attribution.md`](./source-attribution.md) | CI (`validate.yml`, gating) — new this week (PR #861, 2026-09-03) |
| Numeric Parity (correcting a number on one page of an hreflang cluster — a Unicode character count, a codepoint, a rule change date — without correcting its siblings in the same PR; structure/language/schema gates all pass a wrong number) | `check-numeric-parity.js` (diff-scoped, gating) + `audit-numeric-parity.js` (whole-site, informational) + shared `scripts/lib/numeric-parity.js`; ledger `data/numeric_parity_exceptions.json` | `.claude/rules/localization.md` + [`architecture/translation-parity.md`](./architecture/translation-parity.md) | CI (`validate.yml`, gating) — new this week (PR #844, 2026-09-02), born from seven translations asserting a superseded Unicode 18.0 character count for a month while every other gate passed |
| Locale combo-set (collection) parity (a `copy_pattern: "collection"` section renders at runtime through `UltraTextGen.buildGrids()` and leaves no static markup, so every structural/schema gate is blind to a locale page missing it) | `check-locale-collection-parity.py` (diff-scoped, gating) | ❌ none (script's own header doc) | CI (`validate.yml`, gating) — new this week (PR #822, 2026-09-01); found 61 locale pages missing the section outright and 32 more short some groups, a blind spot `check_locale_spec.py` alone couldn't see because 471 of 798 combo-set pages were hand-built with no spec |
| Updates verification-date discipline (exactly one verification date per `/updates/` entry, as the last `guide-pill`, agreeing with `datePublished`; no stamp in body prose; a "no rollout date announced" qualifier stays inline, dated, as a different kind of statement) | `check-updates-verification.js` (gating) + `audit-updates-verification.js` (whole-pillar, informational) + shared `scripts/lib/updates-verification.js` | `.claude/rules/html-pages.md` | CI (`validate.yml`, gating) — new this week (PR #839, 2026-09-01/02; locale-pill rules for the 56 `<lang>/updates/` pages added same window, PR #846) |
| CTA card routing (route each page's shared "Open UltraTextGen" CTA card to the tool that actually serves the reader's next job, not the homepage default — 214 English pages moved; no locale page routes, because no locale build of any destination tool exists yet) | `scripts/lib/cta_routing.py` (single owner of the routing table + card copy, read by the page generator too) + `route-cta-cards.py` (`npm run route:cta-cards -- --write`) + a `cta_click` tracking event fired from `header.js` + `test:cta-routing` (gating unit test) | `docs/architecture/editorial-standard.md` (no dedicated `docs/` file) | CI (`validate.yml`, gating unit tests) + per-batch `--write` — shipped 2026-08-26 but missing from this map until now; rebuilt and re-instrumented PR #849 (2026-09-02), the same PR that renamed the generator-parity guard above |
| header.js analytics instrumentation (`trackCopy`/`copyIdentity` — item-identity on every copy surface, not just the generator button, bucketed into 109 Unicode-block `copy_item_group` values since the site's 8,806 distinct copy payloads exceed what GA4 keeps as distinct rows; plus `trackPrintable` on the printables family's two chokepoints, `printWrap`/`downloadCanvas`) | `header.js` (single owner — 4,635 of 4,647 pages load it, including the 3,608 symbol pages that never load `script.js`) | `docs/architecture/editorial-standard.md` tooling list (no dedicated section; test description only) | CI (`validate.yml`, gating unit test, `test:header-analytics` — renamed from `test:cta-tracking` this week when the same file grew a second concern, 24 → 49 assertions) — new this week (PR #873, 2026-09-05); also fixed 311 dead invisible-character copy tiles across 41 pages/18 locales, found while verifying the bucketer against every real payload |
| Accent notice consolidation (one sentence per locale, baked from `data/accent_notice_copy.json` into every generator page with a `#mainInput` whose locale has copy for it — replacing 47 hand-pasted, unevenly-placed copies across 8 locales) | `build-accent-notice.js` (`--write` to bake, `--check` gating in CI) | ❌ none (script's own header doc) | CI (`validate.yml`, gating) — new this week (PR #824, 2026-09-01) |
| Copy, Save, Share, Share-image (one action set for every copy surface — Save/Share/Share-as-image lifted out of `script.js`, which loads on only 540 of 4,639 pages, into two dependency-free modules so the 3,605 `library`/`symbol` pages, 34% of all site copies, can offer them too) | `js/share/share-core.js` + `js/saved/saved-items.js` (the typed `{type, value, label, href, t}` store) + `symbol-explorer.js` (Save star, Share/Share-image per section, saved-symbols strip, `?symbol=` deep link) + `check-share-save-tags.js` (whole-site, gating — checks tag *position*, not just presence) + `inject-share-save-tags.js` (repair) + `sync-explorer-strings.js` (harvests the 28-locale UI table from `locales/*.json`; `check:explorer-strings` gates drift) | `.claude/rules/copy-share-analytics.md` (no dedicated `docs/` file) | CI (`validate.yml`, gating: `share_save_tags`, `explorer_strings`, `saved_items_tests`) + `js/share/shareSave.test.html` (manual browser test) — new this week (PR #867, 2026-09-05/06); found and fixed two `defer`-ordering bugs (one threw and zeroed the generator's result cards, one silently attached nothing) that were invisible to every existing gate |
| Progressive-enhancement pre-rendering (a page's own inline script builds DOM at runtime — a copy-paste collection grid on 898 pages, or the 195-country flag-tile grid on 17 `emoji-flags` pages — and a crawler that runs no JavaScript saw an empty container under a heading; both are now baked into static HTML at build time by evaluating the page's own inline script against a capturing stub, so static and runtime markup share one source and can't drift) | `prerender-collection-grids.js` / `check-collection-grid-prerender.js` (`check:collection-grids`) + `prerender-country-flags.js` / `check-country-flag-prerender.js` (`check:country-flags`), both built on shared `scripts/lib/inline-script-capture.js` + `scripts/lib/collection-grid-engine.js` (which slice the real render functions out of `symbol-explorer.js`) | `docs/collection-grid-prerender.md` + "Country flag tiles are pre-rendered too" sections | CI (`validate.yml`, gating, diff-scoped **state** checks — every affected page already carries a current block, so there's no backlog to be red against) — new this week (collection grids: PR #873, 2026-09-10; country flags: PR #876, 2026-09-10, +41.6 KB/page uncompressed, +3.6–5.2 KB gzipped, measured) |
| Accessibility (this repo's first pass at whether a page can actually be used, not just whether it's structured/translated/schema-correct) | `audit-accessibility.js` (whole-site, informational) + `check-accessibility.js` (diff-scoped, gating **state** check — 11 blocking classes all measured at zero site-wide, so no backlog to be red against; heading-level skips are advisory only, an owner-decided design-system trade-off) + shared `scripts/lib/accessibility-audit.js` | `.claude/rules/accessibility.md` | CI (`validate.yml`, gating) — new this week (PR #873, 2026-09-06); found and fixed a live bug (duplicated `<main>` on `ko/index.html` silently orphaned the Korean homepage's real tab strip and results grid) |
| Link health / link rot (does a cited external source in a Sources block still load — a separate question from whether the *fact* is still true, which the Updates verification-date row above owns) | `audit-link-rot.js` (whole-site, informational, network-dependent — classifies by cause: `ok`/`redirect`/`blocked`/`gone`/`unreachable`/`server`; only reports rot after 3 consecutive failing runs in `data/source_link_health.json`, so one bot-blocked fetch is never mistaken for a dead link) + `scripts/lib/link-health.test.js` (`npm run test:link-health` — gating unit tests on the pure classification logic only, no network call) | `.claude/rules/source-attribution.md`, "Link rot is a separate instrument" (`docs/source-attribution.md` §10) | `.github/workflows/link-rot.yml` (`workflow_dispatch` only, deliberately never scheduled or gating — see Automated workflows below) + CI (`validate.yml`, gating unit test only) — new this week (PR #869, 2026-09-10) |
| Redirects config validity (`_redirects` compiles into two Cloudflare Pages buckets — STATIC, cap 2,000, and DYNAMIC, cap 100 — and a rule is dynamic if it OR any rule above it contains a splat, so one `/cdn-cgi/*` mid-file silently pushed 108 rules below it into the small bucket; 8 retired-page redirects 404'd in production for a month past the cap while their correct 301s sat unreachable in the file) | `check-redirects.js` (`npm run check:redirects`, gating, whole-file — not diff-scoped, because the damage a splat does is to rules *elsewhere* in the file that the PR adding it never touches) + `scripts/lib/redirects-parse.js` (models Cloudflare's own compiler; calibrated against `npx wrangler pages dev` directly, not the docs — the model and the real parser agree exactly on both the broken and the repaired file) | `.claude/rules/discovery-and-routing.md` (no dedicated `docs/` file) | CI (`validate.yml`, gating, whole-site) — new this week (PR #887, 2026-09-15) |
| IndexNow submission (announces only the URLs whose `<lastmod>` genuinely advanced — via `update-sitemap.js`'s own significance hash — to Bing/Naver/Seznam/Yandex/Yep; replaces Cloudflare Crawler Hints, which fired on cache state rather than content and had been announcing ~1,398 URLs/day on a 4,679-URL site, the whole site every 3.3 days, against a real change rate of zero on a typical day) | `scripts/lib/indexnow.js` (a 40% mass-bump ceiling refuses to announce a template/mesh pass — sits between the largest genuine content day on record, 21.4%, and the smallest false mass bump, 55% — and reports the refusal loudly rather than skipping silently; `--indexnow-force` overrides it for a genuine large change) + `scripts/update-sitemap.js --submit-indexnow` (opt-in flag, CI-only — a local `npm run prebuild` never announces) + `npm run test:indexnow` | ❌ none (no dedicated `docs/` file, no `CLAUDE.md` section — the design reasoning currently lives only in the module's own header comment and the PR body) | daily (`update-sitemap.yml`, after the sitemap and its cache are written, so an unreachable engine can never cost the cache) + CI (`validate.yml`, gating unit test) — new this week (PR #885, 2026-09-15). **Silent six-week outage (2026-10-05 → 2026-11-17), closed by PR #1221:** key discovery took any key-shaped root `.txt` as a candidate, so the Seznam verification token made every run refuse while the job stayed green; discovery now accepts only the 32-char hex key, unannounced pages queue in `data/indexnow-pending.json` (drained at most 1,000 per run), and the workflow's last step fails the run when IndexNow could not announce. **Pages merged with their own cache entries were never announced (found 2026-12-19):** a branch that regenerates the sitemap (`npm run build` runs `prebuild`) commits cache entries for its pages, and for other PRs' pages when it merged main first, so the nightly run held their dates and never announced them (one 2026-11-18 merge carried 63 entries, 45 of them new pages; 59 were never announced). Each run now records the git blob of the cache it leaves in `data/indexnow-pending.json`, and the next run also announces every page whose `<lastmod>` advanced, or which is new, since that cache (before any marker exists, since the cache of the last nightly run before the switch-over, 2026-12-19, so the merge date loses nothing); `scripts/update-sitemap.indexnow.test.js` drives the whole run in a throwaway repository |
| Canonical intents (language-neutral origin: every page maps to an intent that may originate in any qualified locale; English is no longer a mandatory parent, adopted 2026-11-14) | `check-canonical-intents.js` (`check:canonical-intents`, gating) over `data/canonical_intents.json`; `data/english_parent_exceptions.json` retired as an approval mechanism and preserved | [`architecture/language-neutral-intents.md`](./architecture/language-neutral-intents.md) + `.claude/rules/localization.md` | CI (`validate.yml`, gating) — PR #1203; row added by the 2026-11-21 review |
| Functional parity (does a locale sibling do the same job as its cluster's reference page: same tools, not just same structure) | `scripts/lib/functional-fingerprint.js` + `audit-functional-parity.js` (whole-site, informational) + `check-functional-parity.js` (delta, gating) + `check-parity-exception-policy.js` (gating); deliberate divergence is `suppress.functional` in `data/translation_parity_exceptions.json` | [`architecture/translation-parity.md`](./architecture/translation-parity.md) §12 | CI (`validate.yml`, gating) — PR #1216; row added by the 2026-11-21 review |
| Spec drift (a `data/library_page_specs/` file must match the page it renders, and a page needs a spec before it is localized) | `scripts/lib/spec_drift.py` + `check-spec-drift.py` (gating) + `audit-spec-drift.py` (dashboard); excused drift in `data/spec_drift_exceptions.json` (ships empty) | [`architecture/spec-drift.md`](./architecture/spec-drift.md) + `.claude/rules/localization.md` §4a | CI (`validate.yml`, gating) — PR #1235 (121 specs written back, 91 backfilled); row added by the 2026-11-21 review |

---

## Automated workflows (`.github/workflows/`)

| Workflow | Trigger | Action |
|---|---|---|
| `update-sitemap.yml` | daily 00:00 UTC | regenerate `sitemap.xml` (`[skip ci]`), then announce the changed URLs to IndexNow (`--submit-indexnow`, opt-in flag — see the IndexNow submission row above; a local `npm run prebuild` never announces); then rebuild `ko/rss.xml` (`build-rss-feed.js`) |
| `update_readme.yml` | weekly (Mon 03:00 UTC) | sync README from sitemap (`sync-readme.js`) |
| `weekly-pr-digest.yml` | weekly (Mon 06:00 UTC) | classify merged PRs by lane → `docs/infra-review/<date>.md` + `latest.md` |
| `ga4-weekly-snapshot.yml` | weekly (Mon 07:00 UTC) + manual | pull the last complete Mon–Sun week from GA4 → `data/ga4/` (`[skip ci]`). Read-only (`runReport` only). **Fails loudly if `GA4_SERVICE_ACCOUNT_JSON` / `GA4_PROPERTY_ID` are unset** rather than skipping, so an unconfigured ingestion cannot masquerade as a working one. |
| `tweet-queue.yml` | manual only (`workflow_dispatch`); daily schedule paused 2026-10-09 by user direction | post qualifying commits (`tweet_queue.py`) |
| `css-audit.yml` | on `pull_request` | `audit-css.js` |
| `gtm-check.yml` | on `pull_request` | `check-gtm.js` (GTM snippet present) |
| `pinterest-publish-test.yml` | manual (`workflow_dispatch`) | `scripts/publish-pinterest-pin.py` — single-pin Pinterest API v5 publish, deliberately a phase-3 proof of concept (no `schedule:` trigger, no looping over rows yet) |
| `pinterest-insights.yml` | manual (`workflow_dispatch`) | `scripts/pinterest-insights.py` — read-only account/per-pin analytics from the real Pinterest account; never writes |
| `link-rot.yml` | manual (`workflow_dispatch`) | `audit-link-rot.js` — checks whether a cited external source still loads; deliberately never scheduled or gating, because it depends on the public internet and hosts that rate-limit (new this week, PR #869) |
| `stranded-work.yml` | daily 07:00 UTC + manual | `check-stranded-work.py` then `apply-stranded-work-tasks.py` (shared logic in `scripts/lib/stranded_work.py`; `npm run check:stranded-work`, `test:stranded-work`) — finds branches carrying commits that no open PR tracks and keeps one recovery issue per branch under the `stranded-work` label. Deliberately **not** a PR gate: it fails only its own scheduled run, and only on something new (a stranded branch with no recovery issue, an issue closed while its work is still stranded, new commits on a stranded branch); the known backlog is reported without turning the run red. Needs `fetch-depth: 0`. Decisions on branches (landed, superseded, abandoned, or held) are recorded in `data/stranded_work_exclusions.json`, validated on every PR by `check:stranded-work-ledger`. Since 2026-11-17 an open or draft PR no longer closes a task (main having the work does), every stranded branch gets a qualification record, and a guarded stage may open a draft recovery PR for a docs-only branch when the `STRANDED_AUTO_RECOVERY` variable is `true`; mechanism and history in [`architecture/parallel-sessions.md`](./architecture/parallel-sessions.md). Present since 2026-09-19 and reworked in PRs #1196, #1199 and #1200; row added by the 2026-11-14 review |
| `ads-check.yml` | on `pull_request` (HTML/`header.js`/`package.json`/`ads.txt`/`scripts/check-ads.js`) | `check-ads.js` (AdSense loader deployed site-wide; also guards `ads.txt` against Journey lines reappearing) |
| `workflow-lint.yml` | on `pull_request` + `push` (master/main) + manual, no path filter | `check-workflows.py` (gating, no `continue-on-error`) — lints every `.github/workflows/*.yml` for the shape Actions needs (trigger, `jobs`, `runs-on`, steps with `uses`/`run`), plus the two failure modes that hid past incidents: a step that pipes into `tee`/similar with no `pipefail` in effect, and a `continue-on-error: true` step whose `outcome` nobody reads. Added 2026-08-08 (PR #731) as a **second, deliberately separate** lint surface from `validate.yml`'s own copy of the same check — a step inside `validate.yml` can't catch `validate.yml` itself failing to parse (exactly what happened 2026-08-07), so this file exists to survive when the big one breaks; do not consolidate them. Was itself missing from this table with zero footprint until now, the same blind spot Known gaps #16 already tracks for the `validate.yml` row below. |
| `validate.yml` | on `pull_request` (+ manual) | Its own copy of `check-workflows.py` runs first and is also gating. Blocking gates: see [Gate inventory](#gate-inventory) below. Plus four whole-site audits that run every PR but are **informational only** (`continue-on-error`, never fail the job) because they carry a large, deliberately-paced backlog that would otherwise be permanently red: `check-image-assets.py` (Pinterest pins), `sync_symbol_spoke_links.py --check` (symbol peer-link dashboard), `audit-locale-parent-gap.js` (locale translation coverage), and `audit-library-hub-coverage.js` (library hub coverage). **`check-editorial-footprint.js` is no longer purely informational** — since 2026-09-02 its step outcome is in the blocking `if:` list too, because the forward-only per-locale em-dash/spaced-hyphen rules now exit 1 (every other rule still reports and exits 0; see the Editorial Footprint Risk operational-tracks row and `CLAUDE.md`). Supersedes the old path-filtered `image-assets-check.yml` (retired). **Historical caveat (found + fixed 2026-08-05/06, PRs #714/#715):** every step here pipes into `tee`, and a pipeline's exit status is its *last* command's — `tee` always succeeds, so `steps.<id>.outcome` was `'success'` regardless of the validator's own exit code until `defaults.run.shell: bash` (which enables `pipefail`) was added at the job level. Every gate listed above was **silently non-blocking from 2026-07-22 (when this workflow was written) until 2026-08-06** — **a green "Validate Site" check on any PR merged before that date carries no information; do not cite one as evidence a page passed anything.** Full writeup in the workflow file's own header comment and in `CLAUDE.md`. This row itself has now gone stale and been hand-corrected on **eight** consecutive review cycles (2026-07-31, 2026-08-01, 2026-08-08, 2026-08-15, 2026-08-22, 2026-08-29, 2026-09-05, and this one — nine new gates found missing this time, all landed 2026-09-05/10 via PR #867 [`check-share-save-tags.js`, `check-explorer-strings.js`, `test:saved-items`], #865 [`test:zalgo-engine`], #869 [`test:link-health`], #873 [`test:i18n-faq-schema`, `check-accessibility.js`, and the rename of `test:cta-tracking` → `test:header-analytics` — same file, `header.test.js`, now also gating a `copy_text` item-identity engine, not just the `cta_click` classifiers], and #873/#876 [`check-collection-grid-prerender.js`, `check-country-flag-prerender.js`]) as gates were added without a matching edit here — see Known gaps #16, whose own text already said the *next* recurrence should be a generator, not another hand-edit; still hand-edited here because this review's mandate is a small, additive diff to this file only. This is the eighth consecutive cycle this row has gone stale, and the second in a row where the count of missing gates was in the double digits (eleven last cycle, nine this one); flagging the escalation again rather than unilaterally building the generator Known gaps #16 already proposed. **Ninth consecutive cycle, this review (2026-09-19):** three gates short this time — `check-redirects.js`, `test:indexnow`, `test:qr`, all landed 2026-09-15 in PRs #885–#887 — the smallest gap yet, but the ninth in a row regardless. Still not building the generator here, for the same reason as every prior occurrence (this review's mandate is a small, additive diff to this file); noting, again, that "still hand-edited" is no longer a status update at nine repetitions. |

### Gate inventory

<!-- gate-inventory:begin -->

*Generated from `.github/workflows/validate.yml` by `scripts/build-gate-inventory.py`; not maintained by hand. A gate added to the workflow appears here when you run `npm run build:gate-inventory`. One gate per line and no total, so PRs adding different gates merge without conflicting.*

Required, blocking checks:

- `check:accent-notice`
- `check:accessibility`
- `check:canonical-intents`
- `check:case-policy`
- `check:collection-grids`
- `check:copy-fallback`
- `check:counter-claims`
- `check:country-flags`
- `check:double-escape`
- `check:editorial-footprint`
- `check:efr`
- `check:event-capabilities`
- `check:explorer-strings`
- `check:external-refs`
- `check:faq-schema`
- `check:fitted-page-fit`
- `check:functional-parity`
- `check:funding-choices`
- `check:gate-inventory`
- `check:glyph-metrics-tag`
- `check:hreflang`
- `check:hreflang-completeness`
- `check:ja-printables`
- `check:jsonld-parse`
- `check:kaomoji-generator-static`
- `check:library-directory`
- `check:library-hub`
- `check:library-hub-coverage`
- `check:library-hub-parity`
- `check:library-link-mirror`
- `check:link-reachability`
- `check:llms`
- `check:locale-collection-parity`
- `check:locale-mesh`
- `check:locale-parent-gap`
- `check:locale-spec`
- `check:locale-translation`
- `check:new-page-images`
- `check:new-symbol-peer-links`
- `check:numeric-parity`
- `check:parity-exception-policy`
- `check:print-export-properties`
- `check:printables-i18n-parity`
- `check:printables-previews`
- `check:printables-surface-wiring`
- `check:pwa-icons`
- `check:pwa-manifests`
- `check:redirects`
- `check:research-datasets`
- `check:runtime-smoke`
- `check:share-save-tags`
- `check:source-attribution`
- `check:spec-drift`
- `check:spec-sentence-reuse`
- `check:static-footer`
- `check:style-coverage`
- `check:symbol-collection-link`
- `check:symbol-pages`
- `check:text-object-grids`
- `check:tile-unicode`
- `check:tool-duplication`
- `check:translation-parity`
- `check:updates-verification`
- `check:zalgo-decodes`
- `npx`
- `scripts/check-document-head.py`
- `scripts/check-tile-codepoints.py`
- `scripts/validate_library_pages.py`

Gating unit-test steps (no backlog to be red against):

- `category/upside-down-text/upside-down.test.js`
- `js/emoji/emojiTool.test.js`
- `scripts/snapchat-presets.test.js`
- `test:calibration-bar`
- `test:case-converter`
- `test:case-policy`
- `test:case-policy-browser`
- `test:centreline`
- `test:ci-gates`
- `test:content-significance`
- `test:copy-fallback`
- `test:counter`
- `test:coverage-line`
- `test:cta-routing`
- `test:double-escape`
- `test:editorial-footprint`
- `test:efr`
- `test:format-marks`
- `test:functional-parity`
- `test:game-rules`
- `test:gate-base-unknown`
- `test:generator-parity`
- `test:header-analytics`
- `test:i18n-faq-schema`
- `test:image-selection`
- `test:indexnow`
- `test:intent-clusters`
- `test:ja-sheets`
- `test:kana-readings`
- `test:label-geometry`
- `test:letters-to-numbers`
- `test:link-graph`
- `test:link-health`
- `test:llms`
- `test:moon-phase`
- `test:name-reports`
- `test:og-preview`
- `test:old-roblox`
- `test:page-infra-targets`
- `test:parity-exception-policy`
- `test:poster-tiles`
- `test:practice-row`
- `test:print-paper`
- `test:printables-i18n-parity`
- `test:push`
- `test:qr`
- `test:redirects-parse`
- `test:render-invariants`
- `test:renderer-unicode`
- `test:research-datasets`
- `test:return`
- `test:return-browser`
- `test:return-strings`
- `test:romanize`
- `test:saved-items`
- `test:share-core`
- `test:site-search`
- `test:sitemap-images`
- `test:skin-tone`
- `test:source-attribution`
- `test:spaced-native-punctuation`
- `test:spaced-native-runs`
- `test:spec-combos`
- `test:spec-sentence-reuse`
- `test:spelling`
- `test:stencil`
- `test:step-summary`
- `test:stranded-work`
- `test:sw`
- `test:symbol-pages`
- `test:text-object-grids`
- `test:tile-unicode`
- `test:unicode-reference-sets`
- `test:weekly-pr-digest`
- `test:width-converter`
- `test:word-puzzles`
- `test:word-search`
- `test:writing-footprint`
- `test:zalgo-engine`

<!-- gate-inventory:end -->

### Scheduled routines (Claude Code on the web)

Not GitHub Actions — these are [routines](https://code.claude.com/docs/en/routines)
configured in the web UI ([claude.ai/code/routines](https://claude.ai/code/routines)),
not files in this repo. They run as full Claude sessions and open PRs for review.

| Routine | Trigger | Action |
|---|---|---|
| Weekly infrastructure review | weekly schedule | run the [Weekly infrastructure review](#weekly-infrastructure-review); open a PR updating this map (no auto-merge) |
| Weekly updates opportunity scan | weekly schedule | check the three event types `updates/` tracks (`.claude/rules/content-architecture.md`) for anything genuinely new since the last run, cross-check against what the site already publishes; it writes nothing to this repository, and any page it suggests arrives as an ordinary content PR |

---

## Known gaps

The structure is emergent; these are the open infrastructure debts, tracked
here so they aren't lost. Update as they're closed or new ones appear.

1. ~~**Demand backlog is library-only.**~~ **Closed** — the opportunity CSV now
   carries a `page_type` column (default `library`) and the auditor dedupes
   per-lane, so scouting, the `stage` lifecycle, and the demand gate reach
   `/category/` and `/answers/`. (Still no generator for those lanes — see #2.)
2. **No production pipeline for category/answers.** Build specs are agreed
   ad hoc, not published in this repo; there is no generator/validator
   equivalent of the library lane. These pages are hand-built.
3. **Usecase and guide lanes are undocumented** — no workflow, no backlog.
   **Newly active (2026-06-27):** PR #312 added 4 new usecase pages hand-built
   across two namespaces: `/usecase/nickname-generator/` (EN) and
   `/id/usecase/nama-ff-keren/`, `/id/usecase/nama-guild-ff-keren/`,
   `/id/usecase/nama-ml-keren/` (localized). The `/id/usecase/` sub-namespace
   is new — a localized usecase path not currently reflected in the page-type
   table. Documenting this lane (and the localized variant) is now urgent.
4. **Operational tracks without docs:** schema/alternateName SEO, i18n, CSS/GTM
   CI checks. Scripts exist; the process is tribal knowledge. The
   alternateName SEO track is now **actively in use** — PR #277 added
   `alternateName` to 30+ category/library/platform pages and PR #291 updated
   `validate-alternatenames.py` — making the missing governing doc the most
   pressing gap here. The **i18n track** is also multi-week active: `/id/`
   received content expansions in PRs #302, #310, and #312, and PR #312
   introduced a localized usecase sub-namespace (`/id/usecase/`) with no
   governing workflow — the i18n governing doc and namespace definition are
   overdue. **Update (2026-07-10):** two more locales shipped this week —
   Swedish `/sv/` (PR #396) and Norwegian `/no/` (PR #397) — and neither
   prefix was in `LANE_RULES`, so both PRs surfaced as unclassified; both
   prefixes are now added. The locale count (12+ and growing weekly) makes
   the missing i18n governing doc the most pressing item in this gap.
   **Update (2026-07-11):** the pace accelerated sharply — twelve more locales
   landed in a single week (Arabic `/ar/`, Bosnian `/bs/`, Czech `/cs/`, Hindi
   `/hi/`, Croatian `/hr/`, Japanese `/ja/`, Korean `/ko/`, Romanian `/ro/`,
   Russian `/ru/`, Slovak `/sk/`, Serbian `/sr/`, Thai `/th/` — PRs #414, #415,
   #422, #431, #432, #435, #436, #448, #450, #451, #454, #466, #467), none of
   which were in `LANE_RULES`, so every file under them surfaced as
   "Unclassified." All twelve are now added. With ~26 locale prefixes now
   hardcoded one-by-one in `LANE_RULES`, the classifier itself is becoming the
   symptom: a governing i18n doc that defines the locale-directory convention
   (so the classifier can match a pattern instead of an enumerated list) is
   now the single most pressing gap in this file. **Update (2026-07-18):**
   three more locales landed this week — Danish `/da/` (PR #559), Traditional
   Chinese `/zh-tw/` (PR #497), and Hungarian `/hu/` (PR #588) — none in
   `LANE_RULES`, all now added, bringing the hardcoded list to ~29 prefixes.
   This is the fourth consecutive review with the same finding (2026-07-10,
   -11, -18); the enumerated-list classifier is the recurring 3+ week manual
   fix this doc's own review checklist (§4) says to systematize — a pattern
   rule (any two-letter, or `zh-xx`-shaped, top-level directory → i18n) would
   close this permanently instead of one PR-by-PR patch per new locale.
   Separately, `scripts/audit-hreflang.js` (wired to `npm run check:hreflang`)
   is real hreflang-mesh tooling with nowhere to be documented until the i18n
   governing doc exists. **Update (2026-07-22):** the "no CI workflow yet"
   half of this is now closed — `.github/workflows/validate.yml` runs
   `audit-hreflang.js` (plus `validate_library_pages.py` and
   `check-image-assets.py`) as a required, blocking check on every PR, and
   the old path-filtered `image-assets-check.yml` was retired in favor of it.
   The documentation-home half (an i18n governing doc to hang this on) is
   still open. **Update (2026-07-25):** a new locale launched again this
   week — Malay `/ms/` (PR #635, commit message: "launch ms/ locale") —
   again absent from `LANE_RULES`, again patched one-by-one (now ~30
   prefixes). This is the **fifth** consecutive review flagging the exact
   same recurring cost; the pattern-rule fix this entry has recommended
   since 2026-07-11 still hasn't been picked up. Flagging again rather than
   unilaterally implementing it here — the classifier logic is out of scope
   for this review's additive-map-update mandate — but the fix itself
   (`^[a-z]{2}(-[a-z]{2})?/` → i18n, checked before the more specific rules)
   is small and has been fully specified for three weeks running.
   **Update (2026-08-01):** another new locale launched this week — Finnish
   `/fi/` (PR #669, "feat(fi): complete Finnish locale launch", 11 pages) —
   again absent from `LANE_RULES`, again surfacing as Unclassified signal
   (PRs #669, #672, #680). This is the **sixth** consecutive review flagging
   the identical recurring cost (2026-07-10, -11, -18, -22, -25, -08-01), so
   this review finally implements the pattern-rule fix that's been specified
   since 2026-07-11: `scripts/weekly_pr_digest.py` now falls back to
   `^[a-z]{2}(-[a-z]{2})?/` → i18n whenever no more-specific rule matches,
   replacing the ~30 hand-enumerated locale prefixes. Verified safe against
   the one non-locale two-letter top-level directory in the repo (`js/`,
   already claimed by an earlier, more specific "Core JS" rule, so the
   fallback never reaches it) and re-run against this week's 34 PRs, which
   now classify with **zero** Unclassified signal. This closes the
   classifier half of this gap permanently — a future locale launch needs no
   `LANE_RULES` patch at all. The documentation-home half (a dedicated i18n
   governing doc) is still open, and is now the only thing left in this gap.
5. **Platform pages lane is undocumented** — the twelve social-network generator
   pages (`/discord/`, `/instagram/`, `/x/`, `/threads/`, …) receive active SEO
   updates (`alternateName`: PR #277; FAQ structured data: PR #290) but have no
   governing workflow, backlog, or generator. **Update (2026-07-25):** Threads
   joined the lane this week (PR #622, `threads/index.html`) but `threads/`
   was missing from `LANE_RULES`'s explicit platform-directory list, so the
   PR surfaced as partially Unclassified — added now. The classifier
   otherwise correctly routes established platform directories to "Platform
   pages" via path rules in `LANE_RULES`.
6. ~~**Pinterest off-system patterns (two).**~~ **Closed (2026-08-22)** — both
   halves are superseded, not migrated in place: PR #648 ("generate 12,429
   opportunity-weighted Pinterest pin variants," merged 2026-08-18 after
   sitting since before the R2 migration) landed carrying the
   Cloudflare R2 migration itself in the same branch. Resolving that
   branch's conflicts against `main` **deleted** the 2,942 committed PNGs
   the old branch had staged, rather than reintroducing them — confirmed via
   `git diff-tree --diff-filter=D` on the merge commit. `assets/pinterest/`
   and `assets/collection-pins/` are both empty and gitignored on `main` now
   (0 tracked files under either, verified via `git ls-tree`), and the
   migration's own validation report
   (`docs/pinterest-r2-migration-validation.md`) confirms all 15,376
   pre-existing images (base/variants/boards/collection) landed byte-identical
   on R2. (b)'s "~334 flat root pins" were the `base` category (2,411 files,
   `scripts/generate-pinterest.py`) and now live at `pinterest/base/<slug>.png`
   object keys instead of a bare `assets/pinterest/` root. (a)'s `pinterest-kit/`
   directory does not exist anywhere in the current tree, and the Spanish
   board already runs through the standard per-board generator pattern
   (`scripts/generate-es-pins.py`, one of the ~15 dedicated board generators
   PR #648 updated to the R2 client) — no evidence a bespoke off-pipeline
   Spanish generator survived to be migrated; if one existed it was already
   gone before this window. See `docs/pinterest-r2-migration.md`.
7. ~~**Homepage (`index.html`, `_root.html`) has no lane or owner.**~~ **Closed
   (2026-07-10)** — given its own row in the page-type table ("Root pages":
   `index.html`, `_root.html`, `404.html`, `about/`, `contact/`, `privacy/`,
   `terms/`, site icons) and matching `LANE_RULES` entries, resolving repeated
   unclassified signal across PRs #365, #367, #369, #372, #384, #389, #396,
   #397. It's still hand-built with no generator or governing doc — that
   remains open, tracked the same as the other undocumented lanes above.
8. **Visual/printable output mode has principles but no pipeline.** The second
   output mode ([`jtbd-principles.md`](./jtbd-principles.md) §10) is live across
   three surfaces — the curved/arc tool (`/curved-text/`), printable bubble
   letters (`/category/bubble-fonts/`), and cursive practice sheets
   (`/category/cursive-fonts/`) — but each was hand-built with its own module.
   There is **no shared SVG/PNG export helper, no generator/validator, and no
   dedicated governing doc** (it's governed only by §10 + the `CLAUDE.md` scope
   note). PRs touching it now classify — `scripts/weekly_pr_digest.py` has
   `LANE_RULES` entries for `curved-text/` and `js/curved|bubble|cursive/` → the
   "Visual & printable assets" lane — but the `/curved-text/` top-level namespace
   is still absent from the page-type table. Decide: promote to a full lane
   (shared export util + a governing doc) or keep it a principle-governed
   cross-cutting track. **Update (2026-07-11):** the *other* half of this gap
   just surfaced hard — the `/printables/` page-type namespace (already a row
   in the table above) had **no** `LANE_RULES` entry at all, so every
   printables PR this week classified as "Unclassified" (15 of ~73 merged
   PRs: #420, #423–#426, #428, #429, #440–#445, #447, #468 — coloring pages,
   dot-to-dot, tracing, banner/name-puzzle makers, bubble letters, all A–Z
   variants). Added `("printables/", "Printables")` to `LANE_RULES` to close
   the classifier gap; the underlying gap (no shared export helper, no
   generator/validator, no governing doc, still fully hand-built) remains
   open and is now the highest-volume hand-built lane in the repo.
   **Update (2026-08-29):** the "no generator/validator" half has real
   first movement — PR #811 de-templated four of the printables generators
   (alphabet coloring, bubble letters, bubble numbers, dot-to-dot — labeled
   "Batch A," implying more to come) onto a shared template and added
   `scripts/lib/printables_parity.py` + a gating parity test
   (`test:printables-parity`) so re-running a generator can no longer
   silently delete a page's own hand-shipped repair. This is scoped to
   four of the printables page types, not the whole lane — there's still
   no shared SVG/PNG *export* helper, and no governing doc or backlog
   integration. Worth tracking future batches here as they land.
   **Update (2026-09-05):** PR #849 renamed the guard to
   `scripts/lib/generator_parity.py`/`generator_parity.test.py`
   (`npm run test:generator-parity`, replacing `test:printables-parity`
   everywhere including `validate.yml`'s step id) because, per the file's
   own header, "nothing in it was ever printables-specific; the name was" —
   it picked up a fifth caller, `generate_library_page_from_spec.py`, so the
   guard now also protects the site's highest-volume generator, not just the
   four printables ones. Still scoped to refuse-to-overwrite regression
   checks, not a shared export helper — that half of this gap is unchanged
   and still open.
   **Update (2026-09-19):** heaviest single week for this lane yet — 11 of
   the week's 18 non-review PRs touch `printables/` (#880–#884, #886,
   #888–#895): a new `printables/letter-tracing/` page (with Rule 3
   de-targeting applied to `printables/name-tracing/`'s own competing
   sections in the same change), DE/FR family-page expansion, a from-scratch
   QR encoder (`js/printables/qr.js`) plus a print-credit footer and print
   settings that now actually drive `printArea()` instead of hardcoded
   8.4in/8.2in heights, a conversion of every print button to PDF-only
   output, and a full UX rebuild of `coloring-page-maker` off a 27-item
   audit. Real infra consolidation landed alongside the product work — the
   QR/credit code and `applySheetMetrics()`'s measured (not estimated)
   page-height custom properties are now shared across every printable
   family that calls into `printablesEngine.js` — but there is still no
   site-wide SVG/PNG *export* helper spanning the handful of engines that
   don't (`monogramEngine.js`, `crossStitchEngine.js` each grew their own
   QR wiring rather than sharing the printables one), and still no governing
   doc. Separately, `data/core_parent_set.json` re-tiered `printables/*`
   from `gated` to `core` on 2026-09-10 (D15, PR #881) after a revenue
   precondition was met at scale (40.5% of ad revenue, 11.6x RPU), then
   corrected its per-family-child carve-outs two days later (PR #883, user
   decision): block/bubble/coloring/dot-to-dot children are legitimate
   localizable products and mirror by default, while cursive/calligraphy
   children stay `gated` because national handwriting models differ by
   market. That is a real, load-bearing change to this whole page type's
   default locale-mirroring behavior, decided entirely in the Locale Parent
   Governance registry with no corresponding change to this map's Printables
   row (maturity column still reads "backlog, no generator") — worth a
   human look at whether that row should now say more than it does.
9. **Ads / monetization track has no governing doc — and has now fully
   reversed once.** PRs #366–#368 stood up Journey ads (replacing AdSense);
   PR #508 (2026-07-12) switched back to Google AdSense; PR #544
   (2026-07-13) found the leftover daily `update-ads-txt.yml` cron was still
   pulling Journey's `ads.txt` and force-committing it over the AdSense
   version every night, undoing the migration silently (`ads.txt` sat
   Unauthorized). That PR removed the dead Journey cron/script and taught
   `check-ads.js` to guard `ads.txt` itself against Journey lines
   reappearing. Two full monetization-provider switches inside two weeks,
   one of which shipped a live silent-regression bug, is exactly the kind of
   churn a decision doc (why AdSense over Journey, revenue-share terms, page
   exclusions) would have made safer to reason about — still doesn't exist.
   The operational-tracks table row above reflects the current AdSense state.
   **Update (2026-08-01):** a related but distinct gap appeared this week —
   PR #660 deployed a Google Funding Choices consent/ad-blocking-recovery
   tag site-wide (every HTML page), with a checker script
   (`check-funding-choices.js`) committed alongside it, but unlike
   `check-gtm.js` that checker was never wired into a CI workflow — nothing
   currently stops a new page from shipping without the tag. Added its own
   Operational tracks row above rather than folding it into this gap (it's a
   site-wide script deployment, not a revenue/provider decision), but the
   still-missing governing doc and the missing CI wiring are both open.
   **Update (2026-08-08):** the missing-CI-wiring half is now closed —
   `check-funding-choices.js` became a gating step in `validate.yml`
   2026-08-06, in the same pass that fixed the pipefail bug in Known gaps
   #16. The delay had a real cost: 37 pages across three unrelated PRs
   shipped without the tag before the gap was noticed, because nothing
   enforced it in the meantime. The governing-doc half (why AdSense over
   Journey, revenue-share terms, page exclusions) is still open.
10. **New this week: Events (seasonal/holiday pages) is a genuinely new lane,
    not just an unclassified PR.** PR #457 added ten English `/events/<slug>/`
    pages (Christmas, Halloween, Diwali, Eid Mubarak, Lunar New Year, etc.)
    plus a hub, and companion Spanish pages already exist at `/es/events/`
    with three matching `/es/answers/` spokes. It runs on real infrastructure
    — `scripts/generate_event_page_from_spec.py` (mirrors the library
    generator, validation built in) reading `data/event_page_specs/*.json`,
    and a dedicated `js/events/eventPageController.js` — but has no page-type
    row, no governing doc, and no demand-backlog entry (no `page_type=events`
    rows exist in the internal opportunity backlog). Added a row to the page-type
    table above and a `LANE_RULES` entry (`events/` → "Events"); the
    governing doc and backlog integration are still open.
11. **Root-level standalone tool pages, no naming convention — still
    appearing.** `/ascii-art-generator/`, `/ascii-converter/` (PRs #453,
    #455) and `/kaomoji-dictionary/`, `/kaomoji-generator/` (PR #438) were
    four `WebApplication` tool pages hand-built at the repo root instead of
    under `/category/` — the same JTBD as a Category page, different URL
    shape. **Update (2026-07-18):** three more landed this week —
    `/character-counter/` (PR #479, later extended to 26 platforms in #541),
    `/hiragana-chart/` and `/katakana-chart/` (both touched in PR #483; the
    charts page itself first shipped as PR #434 the *prior* week, already
    flagged unclassified then too — this is its second consecutive
    appearance). Added all three directory names to `LANE_RULES` as "Category
    pages" (same case-by-case pattern used for `roblox/` under Platform
    pages), bringing the total to seven root-level tool pages. The classifier
    gap is patched each time; the actual question — fold these under
    `/category/`, or treat "shorter root slug" as an intentional, now
    seven-times-repeated pattern that deserves its own naming rule — is still
    undecided and now the more pressing half of this gap. **Update
    (2026-08-15):** two more landed this week — `/calligraphy/` and
    `/fancy-letters/` (both `WebApplication` schema, both PR #739, "Add
    Calligraphy Font Generator & Fancy Letters pages"), both surfacing as
    Unclassified in this week's digest. Added both directory names to
    `LANE_RULES` as "Category pages," bringing the total to **nine**
    root-level tool pages across five weekly reviews now (2026-07-18 and
    2026-08-15 both added new ones). The naming-convention question this gap
    has flagged since 2026-07-18 is unchanged and, at nine unplanned
    instances, is now itself the recurring-3+-weeks candidate the review's
    own step 4 says to systematize.
12. ~~**`/symbol/` lane missing from the map and the classifier.**~~ **Closed
    (2026-07-18)** — `/symbol/` has been documented at length in `CLAUDE.md`
    (its own "Library vs Symbol" section, own generator routing via
    `page_type: "symbol"`, own `sync_symbol_spoke_links.py`, own validator
    coverage) since before this review's window, but never got a page-type
    table row here, nor a `LANE_RULES` entry in `scripts/weekly_pr_digest.py`.
    It was the single largest source of this week's classifier noise: 542
    file touches across 31 of the week's 42 unclassified PRs (symbol pages
    now exist for 79 English slugs, with heavy localization traffic this
    week — e.g. PR #582 "close IT and PT /symbol/ pillar gaps to 77/77",
    PR #576 "Add 60+ German symbol pages", PR #562 "Fix remaining
    library/symbol lane mismatches"). Added a **Symbol** row to the
    page-type table above and
    `("symbol/", "Symbol pages")` to `LANE_RULES`.
13. ~~**`/updates/` lane missing from the map and the classifier.**~~ **Closed
    (2026-07-25)** — same shape of gap as #12: `updates/` (the dated
    Unicode/platform/game rule-change log) is already documented at length
    in `.claude/rules/content-architecture.md` and [`decisions/content-lanes.md`](./decisions/content-lanes.md) — including a same-day
    schema revision (`Article` → `NewsArticle`) — but never got a page-type
    table row here, nor a `LANE_RULES` entry. It was this week's single
    largest source of classifier noise: 10 of the week's 59 merged PRs
    (#607, #608, #610, #615, #616, #619, #620, #628, #634, #646) touch
    `updates/`. Added an **Updates** row to the page-type table above and
    `("updates/", "Updates")` to `LANE_RULES`. The governing-doc gap is only
    half-closed — the content-type rules live in `CLAUDE.md`, not in a
    `docs/` file this map can link to; consider porting/cross-linking it.
14. **New this week: `/learn/` is a genuinely new, wholly undocumented
    lane.** PRs #625 and #650 shipped a "Learn" education pillar —
    `learn/index.html` hub, `learn/handwriting/` sub-hub + 9 articles,
    `learn/dot-to-dots/`, `learn/coloring-and-fine-motor/` — on `Article` +
    `BreadcrumbList` + `FAQPage` schema, hand-built with its own hero/OG
    assets but no generator, no backlog row, and no mention anywhere in
    `CLAUDE.md` or this map. Added a **Learn** row to the page-type table
    above and `("learn/", "Learn")` to `LANE_RULES` to close the classifier
    gap; the governing-doc and backlog-integration halves are still open,
    same as the `Events` gap was the week it launched. Also worth an
    explicit look (not resolved here): the content is *about*
    handwriting/tracing/pre-writing/coloring rather than a printable
    itself, which sits close to — arguably on the wrong side of — the
    "Printables scope boundary" in `CLAUDE.md` (shape-only tracing,
    pre-writing motor-skill strokes, and coloring pages with no letterform
    are explicitly called out there as out of scope for this repo). Whether
    `/learn/` content stays within the typography-native line the
    boundary draws is an editorial call for a human, not something this
    review resolves.
15. **This map had drifted from the CI it's supposed to describe.** Five
    operational tracks were fully built, fully documented in `CLAUDE.md`,
    and (in four of five cases) already wired into `validate.yml` as
    required gates — **Translation Parity** (2026-07-23), **Locale mesh**
    and **Locale Parent Governance** (2026-07-24), **FAQ schema visibility**
    (2026-07-26), and **Local Language Intelligence** (2026-07-25, data-only,
    no CI gate) — with zero footprint in this file until now. None of this
    was "new this week" in the usual sense (three of the five predate this
    review's 7-day window); it went unnoticed because past reviews checked
    PR file paths against `LANE_RULES`, which correctly classified all of
    it as `Scripts / tooling` / `Data / backlog` / `Docs` and surfaced no
    Unclassified signal — a page-type/lane classifier has no way to notice
    that a *cross-cutting* track is missing a map row. Added all five to the
    Operational tracks table above, and corrected the `validate.yml` row in
    Automated workflows (below) to list its actual current gate set instead
    of the three it shipped with. No systematic fix for the underlying blind
    spot (classifier-driven review can't catch operational-track drift) is
    proposed here — noting it so a future review doesn't have to rediscover
    it from scratch.
16. **Two silent-guard blind spots this week, one shared shape: a check
    that looks like it covers a case has a hole, and nothing detects the
    hole itself.**
    - **`validate.yml`'s gating never actually gated.** Every validator
      step is `<validator> | tee <name>.log`; a pipeline's exit status is
      its *last* command's, and `tee` always succeeds, so
      `steps.<id>.outcome` was `'success'` regardless of what the
      validator itself exited with. GitHub's default `run:` shell
      (`bash -e {0}`) has no `pipefail`; naming the shell explicitly
      (`defaults.run.shell: bash`) does. That means every "required,
      blocking gate" this map has ever described — hreflang, translation
      parity, locale mesh, FAQ schema, new-page images, locale-parent-gap,
      and everything added since — was silently non-blocking from
      2026-07-22 (when the workflow was written) until PRs #714/#715
      (2026-08-05/06) found and fixed it. **A green "Validate Site" check
      on any PR merged before 2026-08-06 carries no information** — do not
      cite one as evidence a page passed anything. (This same warning now
      also lives in `CLAUDE.md` and in the workflow file's own header —
      recorded here too so this map doesn't contradict them.)
    - **`wire-site-art.py`'s hero-figure guard had a matching hole.** It
      only treated a page as a wiring candidate if it still referenced the
      generic `/logo.png` placeholder or already carried a `data-uthero`
      figure — true when the only way to lack a figure was to still be on
      the generic card, false the moment a page got its OG art some other
      way (a spec generator, a hand fix) without a figure ever being
      inserted. A page in that state matched neither arm, so re-running the
      script could never surface it: 37 cs/hr/pt/ro pages accumulated
      silently before PR #713 (2026-08-06) found and wired them, and added
      an explicit `--files` opt-out so naming a page is itself the decision
      that it needs wiring.
    - **The recurring cost worth systematizing (review step 4):** this
      map's own `validate.yml` row (Automated workflows, above) has now
      gone stale and been hand-corrected on **four** separate review cycles —
      2026-07-31 (row didn't exist yet for 5 shipped gates), 2026-08-01
      (gap #15, row rebuilt), 2026-08-08 (`audit-hreflang-completeness.js`,
      `check-funding-choices.js`, `check-counter-claims.js`, and
      `check-external-refs.js` had all shipped as live gates with zero
      footprint here), and this review (2026-08-15: three more —
      `check-document-head.py`, `check-tile-codepoints.py`,
      `check_locale_spec.py` — plus the entire `workflow-lint.yml` workflow
      discovered with **no row at all**, not just a stale one, the same
      blind spot one level up). Each fix so far has been a manual read of
      the workflow files. A script that diffs each workflow's own step
      `id`s (and the set of workflow files itself) against this table — or
      generates the rows directly — would close this permanently instead of
      relying on a reviewer to notice drift again next month. Four
      consecutive weekly recurrences is well past this review's own "3+
      weeks" threshold for flagging systematization; repeating the
      recommendation a fifth time without escalating it is no longer
      pulling its weight — the next review that finds this row stale again
      should treat building the generator as the fix, not another hand-edit.
    - **The digest-staleness gap this review flagged last week recurred,
      unchanged, exactly as predicted.** `infra-review/latest.md` covered
      2026-08-03 → 2026-08-10 (the last automated Monday run) when this
      review fired 2026-08-15, five days later — the identical five-day gap
      the 2026-08-08 review found and warned would recur if the routine's
      cadence wasn't checked against `weekly-pr-digest.yml`'s Monday 06:00
      UTC run. It wasn't checked: this review's own trigger date (2026-08-08)
      and this one (2026-08-15) are both **Saturdays**, five full days after
      each Monday digest, so every future firing on this cadence will open
      the exact same gap. Rather than review a stale window, this pass again
      reconstructed the actual last-7-days PR set (2026-08-08 → 2026-08-15,
      32 PRs) directly from `git` and regenerated `infra-review/2026-08-15.md`
      + `latest.md` from it. This is now confirmed as recurring, not
      hypothetical — moving the routine's weekly trigger to Monday
      (shortly after 06:00 UTC, matching `weekly-review-prompt.md`'s own
      stated intent) at `claude.ai/code/routines` would close it; that
      change lives outside this repo, so it isn't made here, but it no
      longer needs "checking" — it needs doing.
    - **Both blind spots recurred again this review (2026-08-22), a fifth
      and third consecutive occurrence respectively.** The `validate.yml`
      row was found stale again — three gates short this time
      (`check-locale-translation.js`, `build-static-footer.js`,
      `build-library-directory.js`) — and hand-corrected again in the
      Automated workflows table above, even though this entry already said
      the next occurrence should be a generator instead: this review's own
      mandate was scoped to a small, additive diff to this file, so the
      generator wasn't built here, but the recommendation is now
      unambiguously overdue rather than newly discovered. Separately,
      `infra-review/latest.md` was still 2026-08-10 → 2026-08-17 (the last
      Monday digest) when this review fired 2026-08-22, five days stale —
      the identical gap flagged 2026-08-08 and confirmed recurring
      2026-08-15. This review again reconstructed the true last-7-days PR
      set directly from `git` rather than reviewing a stale window (see the
      commit message for the reconstruction method: `git log --first-parent
      --merges` since the prior review's merge commit, cross-checked against
      `git diff-tree` file lists and `weekly_pr_digest.py`'s own classifier).
      The fix (move the routine's trigger to Monday, after the digest's
      06:00 UTC run) lives outside this repo and still hasn't been made,
      three occurrences in.
    - **Both patterns recurred a fourth time this review (2026-08-29).** The
      `validate.yml` row was found stale again — eight gates short this
      time (see the Automated workflows row above for the full list);
      seven of the eight landed this week (2026-08-26/27); the eighth,
      `check-zalgo-decodes.js`, shipped 2026-08-22 — the same day as the
      *previous* review — and was missed by it. Separately,
      `infra-review/latest.md` was still 2026-08-17 → 2026-08-24 (the last
      Monday digest) when this review fired 2026-08-29 — five days stale
      yet again, the same gap flagged 2026-08-08, -15, and -22. This review
      again reconstructed the true last-7-days PR set directly from `git`
      (`git log --merges --grep` per PR number, file lists via
      `git diff --name-only <merge>^1...<merge>^2` — the triple-dot,
      merge-base form; a first pass using the two-dot direct-parents form
      produced a false `.tweet-queue-state.json` "Unclassified" signal on
      four PRs, an artifact of this repo's frequent "merge origin/main into
      branch" reconciliation commits, not a real classifier gap — worth
      remembering the next time this reconstruction is done by hand) rather
      than reviewing the stale window; it classified cleanly with zero
      Unclassified PRs. The routine-cadence fix (move the trigger to
      Monday, after the digest's 06:00 UTC run) still lives outside this
      repo and still hasn't been made, four occurrences in — at this point
      it is the single most-repeated unresolved recommendation in this
      entire file and warrants doing rather than flagging a fifth time.
    - **Both patterns recurred a fifth time this review (2026-09-05).** The
      `validate.yml` row was found stale again — eleven gates short this
      time, all landed 2026-09-01 through 2026-09-03 (see the Automated
      workflows row above for the corrected list and per-gate PR
      attribution) — so the entire gap accumulated inside one review
      window rather than being missed across several. Separately,
      `infra-review/latest.md` was still 2026-08-24 → 2026-08-31 (the last
      Monday digest) when this review fired 2026-09-05 — five days stale
      yet again, the same gap flagged on every review since 2026-08-08.
      This review again reconstructed the true last-7-days PR set directly
      from `git` (`git log --first-parent --merges` since the prior
      review's merge commits, #816/#817; file lists per PR via
      `git diff --name-only <parent1>...<parent2>` on each merge commit —
      the triple-dot, merge-base form the fourth occurrence's note above
      says to use) rather than reviewing the stale window: 44 merges
      (#818–#862, plus two older branches merged out of order, #775 and
      #819), 6 of them carrying a genuine Unclassified signal — a sharper
      jump than the zero the fourth occurrence found, see Known gaps #17
      and #18 below. The routine-cadence fix still lives outside this repo
      and still hasn't been made — five occurrences in, and the prior
      review already judged a sixth flagging not worth its weight, so this
      one stays terse rather than repeating the case again.
    - **Closed (2026-09-20) — the `validate.yml` row escalation ends here.**
      PR #911 built exactly the generator this entry proposed after its
      fourth cycle: the row above is now produced by
      `scripts/build-gate-inventory.py` between `<!-- gate-inventory:begin -->`
      / `<!-- gate-inventory:end -->` markers and gated by
      `check:gate-inventory`, so it is regenerated rather than hand-corrected
      and cannot go stale by omission again. Nine consecutive review cycles
      (2026-07-31 through 2026-09-19) is the count this pattern reached
      before the fix landed — recorded so a future session sees why the row
      stopped needing this section's attention rather than assuming it was
      dropped.
17. **New this week: `.claude/skills/` is a genuinely new, wholly undocumented
    lane — and it's process infrastructure, not a page type.** PR #834 (two
    commits: `feat: add a repo-level steward skill encoding the repository's
    own operating rules`, then `feat: add locale-batch and ship-page workflow
    skills alongside steward`) added `.claude/skills/steward/SKILL.md`,
    `.claude/skills/locale-batch/SKILL.md`, and
    `.claude/skills/ship-page/SKILL.md` — repo-scoped Claude Code skills
    that encode this repo's own operating rules (steward) and two of its
    recurring workflows (locale-batch, ship-page) directly into files a
    Claude session loads before acting, rather than relying on a session
    having read `CLAUDE.md` in full. This is exactly the kind of thing this
    map exists to place: it surfaced as **Unclassified** on PR #834 (all 3
    files), because `scripts/weekly_pr_digest.py`'s `LANE_RULES` has no rule
    for `.claude/` at all. Not added to `LANE_RULES` in this pass — this
    review's mandate is a small, additive diff to this file only — but the
    fix is a one-line addition, `(".claude/skills/", "Repo-scoped Claude
    skills")`, ordered before the `docs/` catch-all has any chance to
    matter (it wouldn't match anyway, `.claude/` and `docs/` don't
    overlap). Open question for a human: does this deserve its own
    Operational tracks row (governing doc: the skill files themselves,
    cross-referenced from the repository GitHub integration notes, which
    already tells a PR-babysitting session to read `steward/SKILL.md` and
    `babysit/SKILL.md` if either exists) — this map doesn't decide that
    unilaterally, only places the signal.
    **Update (2026-09-26):** the footprint sharpened rather than closed.
    PR #925 (`refactor(context): split CLAUDE.md into root + path-scoped
    rules + skills + reference docs`) moved this file's own content into
    `.claude/rules/`, `.claude/skills/`, `.claude/hooks/` and
    `.claude/settings.json`, so `.claude/` is no longer just the two skill
    files this entry first described — it is now a whole tree PRs touch
    routinely. Nine of this week's PRs (#911, #925, #926, #928, #930, #931,
    #932, #934, #937) surfaced as Unclassified purely on `.claude/` paths,
    against the one PR (#834) that first flagged it. The fix named at first
    report is unchanged and still one line — `(".claude/", "Repo-scoped
    Claude Code config")`, ordered before the `docs/` catch-all, still no
    overlap — just proposed now against a roughly 4–5x larger footprint.
    Still not added here for the same additive-diff-to-this-file reason.
    **Closed in the classifier (2026-12-08, PR #1295):** see #24's closure
    note. The
    open question above (an operational-tracks row) is unchanged.
18. **New this week: two root-level test files unclassified — the counter
    test convention extending beyond `js/`, and the classifier not learning
    it.** PR #824 added `accent-notice.test.html` (repo root, alongside
    `accent-notice.js`) and PR #849 added `header.test.js` (repo root,
    alongside `header.js`) — both following the exact zero-dependency
    `.test.js`/`.test.html` convention the Testing section already
    documents for `js/counter/` and `js/vertical/`, just for two Core JS
    modules that live at the repo root rather than under `js/`. Both
    surfaced as **Unclassified** because `LANE_RULES` matches `accent-
    notice.js` and `header.js` by prefix, and neither `accent-
    notice.test.html` nor `header.test.js` starts with those strings.
    Not fixed here for the same reason as #17 above (two explicit entries,
    `("accent-notice.test.html", "Core JS")` and `("header.test.js", "Core
    JS")`, would close it) — but worth naming the general shape rather than
    only the two instances: this is the same "classifier hasn't learned a
    path convention yet" gap `LOCALE_DIR_RE` was built to close for locale
    directories (Known gaps #4) and `ROOT_VERIFICATION_RE` was built to
    close for search-engine verification stubs — a pattern rule (any
    `<name>.test.js`/`<name>.test.html` at the repo root inherits `<name>.js`'s
    own lane, checked after the exact-match rules) would close this
    permanently instead of one entry per new root-level test file. Not
    urgent at two instances; worth it if a third shows up.
    **Update (2026-09-26):** a third and fourth touch, past this entry's own
    "worth it if a third shows up" threshold. `header.test.js` (added by
    PR #849, not a new file this week) was modified by two more PRs this
    week — #925 and #936 — and surfaced as Unclassified both times; the
    classifier still hasn't learned the path. `accent-notice.test.html` did
    not recur this week. The one-line fix named at first report,
    `("header.test.js", "Core JS")`, is unchanged; still not added here for
    the same additive-diff-to-this-file reason as every prior occurrence.
    **Closed (2026-12-08, PR #1295) by the pattern rule this entry
    proposed:** a root
    `<module>[.<case>].test.(js|html)` inherits `<module>.js`'s lane; see
    #24's closure note.
19. **Self-corrected this week, worth a line so it isn't rediscovered from
    scratch: a `node_modules` symlink was briefly committed to `main`, and
    two parallel sessions fixed it independently.** PR #849's branch tip
    (commit `8380aa483`) committed `node_modules` as a symlink pointing at a
    sandbox container path (`/home/user/ultratextgen/node_modules`) —
    almost certainly an `npm install` artifact swept up by a broad
    `git add`. On any other checkout that path is self-referencing, so
    `require(...)` fails with `MODULE_NOT_FOUND` for every npm-based CI gate
    until `npm install` overwrites the tracked link. Caught and fixed the
    same day (2026-09-02), by two different branches that had each pulled
    the bad commit in independently: PR #856 landed the real fix (`994b8d693`
    untracks the symlink, `495ede641` hardens `.gitignore` with a bare
    `node_modules` line, since a symlink of that name isn't matched by the
    conventional `node_modules/`-with-slash pattern, which only matches a
    directory) and PR #857 landed a second, redundant untrack of the same
    file (`5c7b7ee35`) — a no-op by the time it merged, but the same shape
    as "Parallel sessions build the same thing under different names"
    (`CLAUDE.md`), just for a one-line repo-hygiene fix instead of a page.
    Confirmed not tracked on `main` as of this review. The only remaining
    artifact is cosmetic: a few other PRs merged in the same window (#848,
    #856, #857) show a spurious create/delete of `node_modules` in their own
    `git diff <parent1>...<parent2>` file lists — the same "merge
    origin/main into branch" reconciliation-commit artifact the fourth
    occurrence's note under #16 already warns about, not a real regression.
    No action needed; recorded for the next person who sees `node_modules`
    in a diff and wonders if it shipped again.
20. **`infra-review/latest.md` was stale again — sixth occurrence, terse per
    the prior review's own note that a further flagging isn't worth its
    weight.** It still held the 2026-08-31 → 2026-09-07 digest when this
    review ran 2026-09-12, so the true last-7-days PR set (#865–#876) was
    reconstructed directly from the GitHub API instead. The routine-cadence
    fix still lives outside this repo and still hasn't been made.
21. **New this week: a root-level module with no `LANE_RULES` entry —
    `404.js`.** Known gap #18 named this exact shape for `accent-
    notice.test.html`/`header.test.js` (both root-level `Core JS` modules
    the classifier doesn't recognize because they don't start with an
    existing rule's prefix) and proposed a pattern rule for `.test.js`/
    `.test.html` specifically. `404.js` is a third instance but a different
    shape — it's the page's actual production script, not a test file, so
    that proposed pattern rule wouldn't cover it either. PR #873 touched it
    (fixing a missing-`defer` bug that had left the 404 page's entire
    interactive half dead on every locale) and it surfaced as
    **Unclassified** alongside `accent-notice.test.html`. The fix is a
    third one-line `LANE_RULES` entry, `("404.js", "Core JS")`, in the same
    style as `accent-notice.js`/`header.js`/`footer.js`/`i18n.js` above it —
    not added here per this review's own additive-diff-to-this-file mandate,
    but worth naming since it's now three distinct root-level files the
    classifier has missed in as many weeks.
    **Closed (2026-12-08, PR #1295):** `404.js` places in Core JS by its
    exact name; see #24's closure note.
22. **New this week: a second root-level verification-stub shape the
    classifier can't see, same root cause as #18/#21.** PR #885 added
    `ad9fa2628bb77566a98c808d72c720c4.txt` — the IndexNow key file, which
    the protocol requires to be a world-readable, hex-named file at the repo
    root (see the IndexNow submission row above). `ROOT_VERIFICATION_RE` in
    `LANE_RULES` was written for exactly this shape of file — Naver's own
    verification stub, `naverfc08aab480545cfd1d61489b3536a5e6.html` — but the
    regex is `^[a-z]+[0-9a-f]{12,}\.html$`, hardcoded to `.html`. A `.txt`
    stub matches no `LANE_RULES` prefix and no locale-directory pattern
    either, so it classifies as Unclassified. Not fixed here (this review's
    mandate is a small, additive diff to this file only); the one-line fix
    is widening the regex to `\.(html|txt)$`, which the file's own comment
    already frames as "not another one-off entry per engine" — the same
    lesson this exact regex was built to teach and has now needed to
    generalize once already.
    **Closed (2026-12-08, PR #1295):** `ROOT_VERIFICATION_RE` takes the
    `.txt` key and two more stub shapes, each narrowed so that a date, a
    number, a plain word or a word plus a timestamp does not pass; see #24's
    closure note.
23. **`infra-review/latest.md` stale again — seventh occurrence, terse as
    the sixth's own note said a further flagging isn't worth its weight.**
    It still held the 2026-09-07 → 2026-09-14 digest when this review ran
    2026-09-19, so the true last-7-days PR set (#877–#878, #880–#895, 18 PRs
    excluding this routine's own prior run, #879) was reconstructed directly
    from the GitHub API instead. The routine-cadence fix (move the trigger
    to Monday, after the digest's 06:00 UTC run) still lives outside this
    repo and still hasn't been made.
24. **New this week: root-level `llms.txt` has no `LANE_RULES` entry.**
    `llms.txt` is a generated artifact — `npm run build:llms -- --write`,
    gated by `check:llms` (see `.claude/rules/generated-artifacts.md` and
    PR #920, "a generated llms.txt hierarchy across every locale and
    section") — that gets touched on the same kind of tree-wide pass as
    `sitemap.xml` and `robots.txt`, but only those two have a `LANE_RULES`
    row. Six PRs this week (#916, #920, #929, #933, #935, #940) touched the
    root `llms.txt` file and surfaced as Unclassified because of it alone;
    the per-locale and per-section `llms.txt` files the same generator
    writes are unaffected, because their paths already match a locale or
    lane prefix. The fix is a one-line addition, `("llms.txt", "SEO /
    sitemap")`, in the same style as the `sitemap.xml`/`robots.txt` rows
    already there; not added here per this review's own
    additive-diff-to-this-file mandate.
    **Closed (2026-12-08, PR #1295), with #17, #18, #21, #22, #25, both
    #26 entries and the Petal stub of #30.** `scripts/weekly_pr_digest.py`
    now places root `llms.txt` (SEO / sitemap), `.claude/` and
    `.github/prompts/` (Repo-scoped Claude Code config), `reportcard.md`
    (Docs), `compare/` (Compare pages), `ai-writing-footprint-checker/`
    (Category pages), `404.js` and `decorations-showcase.js` (Core JS) and
    `package-lock.json` (Scripts / tooling), plus the three tracked root
    files no rule placed yet: `404.css`, `logo.png` and
    `.tweet-queue-state.json`. A single root file is matched by its whole
    name (`ROOT_FILE_LANES`), so a sibling such as `404.json` still raises
    the signal. Two pattern rules replace one-off entries: a root
    `<module>[.<case>].test.(js|html)` inherits the lane of `<module>.js`
    (a test of a module with no rule stays Unclassified), and
    `ROOT_VERIFICATION_RE` takes the bare-hex stubs (IndexNow, Petal
    Search), the hyphenated-token stub (Seznam) and `yandex_<hex>`. Each
    token must switch between a letter and a digit at least three times,
    as an engine's random token does, so a date, a number, a plain word or
    a word plus a date or timestamp (`backup20261208120000`, `08dec2026`)
    does not pass as a stub. A name that looks random (`a1b2c3d4.txt`)
    still does, and a real token that switches less often reads
    Unclassified (about one random 10-character hex token in 7), which
    errs toward the signal. A PR that reports no files gets its own "No
    files reported" note instead of an Unclassified flag with no path
    behind it (#1200, see #30). Replayed over the 322 PRs (#942-#1292)
    merged to `main` from 2026-09-26T00:00Z through `ffa30cd5d0` (the
    first-parent merge commits, each PR's files from
    `git diff <merge>^1 <merge>`): 136 carried an Unclassified path before
    and none after; the digest's new-lane banner goes from 137 PRs to none,
    with #1200 in the no-files note. Every tracked path places (18,741 at
    this PR's head, 18,740 on `main` at `ffa30cd5d0`), and no path that
    placed before changed lane.
    The digest also names the paths behind each Unclassified flag, so a
    review no longer rebuilds per-PR file lists by hand to find them.
    Pinned by `npm run test:weekly-pr-digest` (gating): each new placement,
    the lane of all 80 rules `main` had, that no rule sits under a broader
    one, and that a genuinely new path still raises the signal. `compare/`
    was a genuine new lane at its first PR (#973), which added the Compare
    row; it kept being flagged afterwards only because no rule followed.
    Whether `.claude/` gets its own operational-tracks row (#17's open
    question) stays a human call; the classifier label decides nothing
    there.
25. **Review of 2026-10-03 (PRs #942-#992, 44 merged): the same classifier
    gaps, now with counts, plus two new Unclassified paths.** 25 of 44 PRs
    surfaced as Unclassified, and every one of them traces to five path
    groups, none of them a new content lane:
    - root `llms.txt`, 14 PRs (#943, #945, #948, #949, #950, #953, ...):
      gap #24 is still open, and its count has gone from six PRs to 14.
    - `.claude/rules/` and `.claude/skills/`, 13 PRs (#942, #943, #945,
      #948, #950, #952, ...): the `.claude/` footprint recorded in the
      2026-09-26 update to the skills-tree entry has not closed.
    - `reportcard.md` (#965, #971) and `.github/prompts/` (#966, #970,
      #971): **new.** `reportcard.md` is the public report card of user-facing
      improvements, kept current by a weekly Claude Code Routine whose
      instruction file is `.github/prompts/reportcard-weekly.md`. It is
      documentation, so it belongs in the "Docs" lane, and the prompt file
      is routine configuration kept in the repo, a sibling of the
      `.claude/` tree rather than of `.github/workflows/`.
    - `compare/` (#973): the Compare lane has a row in the lane table
      (added 2026-09-29) but no `LANE_RULES` prefix, so its first PR
      classified as Unclassified.
    The fix for all five is `LANE_RULES` entries in
    `scripts/weekly_pr_digest.py`: `("llms.txt", "SEO / sitemap")`,
    `(".claude/", ...)`, `("reportcard.md", "Docs")`,
    `(".github/prompts/", ...)` and `("compare/", ...)`. Not made here, per
    this review's mandate of a small, additive diff to this file only. Until
    it is made, more than half of every weekly digest reads as a signal that
    is not one, which is how a real new lane would get lost in it.
    Input note: `gh pr list` is unavailable in sandboxed sessions (it
    needs GraphQL), so this review rebuilt the same JSON from the REST
    `pulls` endpoints and fed it to `weekly_pr_digest.py` on stdin.
    **Closed (2026-12-08, PR #1295):** all five path groups place; see
    #24's closure note.
26. **Review of 2026-10-10 (PRs #991-#1052, 59 merged): no new lane; the
    Unclassified signal is still the unfixed gaps #24/#25, plus four
    one-off root paths.** 34 of 59 PRs surfaced as Unclassified, and none of
    it is a content lane:
    - root `llms.txt`, 21 PRs (gap #24, now 6 → 14 → 21): still open.
    - `.claude/rules/` and `.claude/skills/`, 10 PRs: gap #25, still open.
    - `reportcard.md` (#1004) and `compare/` (#1009): gap #25, still open.
    - **New, all one PR each:** root `*.test.js` unit tests
      (`header.test.js`, `renderer.case.test.js`; 6 PRs: #1002, #1027, #1039,
      #1045, #1048, #1052), which belong with "Scripts / tooling" or "Core
      JS"; the Seznam verification stub `seznam-wmt-<hash>.txt` (#1005), a
      third verification-stub shape that `ROOT_VERIFICATION_RE` (`.html`
      only) does not cover (compare gap #22); `package-lock.json` (#995);
      and root `decorations-showcase.js` (#1045), the second root-level
      module with no rule after gap #21.
    Placed this week, no map change needed: the Kaomoji lane
    (#1042, #1046, #1049, #1052), the Ukrainian locale (#1028), the Japanese
    printables platform (#1003), and the Free Fire player board
    (#998, #999) all sit in lanes the map already names; `check:runtime-smoke`
    (#995) is already in the generated gate inventory.
    Still unmade, per this review's additive-diff-to-this-file mandate: the
    `LANE_RULES` additions named in #24/#25, plus `("*.test.js", ...)` for
    root tests and a `.txt` arm on `ROOT_VERIFICATION_RE`; with them, nearly
    all of this week's 34 Unclassified PRs would have classified.
    Input note: `gh` is unavailable here, so the PR set was rebuilt from
    `origin/main` merge commits (`git diff --name-only <parent> <merge>`)
    and cross-checked against the GitHub PR search (60 merged since
    2026-10-03); the digest in `infra-review/` was not regenerated.
    **Closed (2026-12-08, PR #1295):** root tests, the Seznam stub,
    `package-lock.json` and `decorations-showcase.js` all place; see #24's
    closure note.

26. **Review of 2026-10-17 (PRs #1055-#1074, 19 merged): two lane-table
    updates and the classifier gaps again, now on a smaller sample.** 9 of 19
    PRs surfaced as Unclassified; none is a new content lane.
    - **Research grew from five studies to seven.** #1065/#1066 (Study 4,
      AI writing footprint, v1.1), #1067/#1072 (Study 5, Unicode rendering
      support, v1.1), #1068 (Study 6, `emoji-name-drift`) and #1074 (Study 7,
      `kaomoji-unicode-rendering-study`). The Research row above still says
      "five studies"; the two new slugs are not listed there. (Corrected
      2026-10-28: the row now lists all eight studies, and the `/research/`
      hero text covers studies 6 to 8 as well.) Four of the six
      Research PRs are corrections to a study shipped days earlier (v1.1),
      the pattern `build-research-pdf.js` already warns about: the PDF and
      the page must change in one commit.
    - **Root-level tool page `/ai-writing-footprint-checker/`** (#1057,
      #1065, #1066, #1067, #1074) has no `LANE_RULES` prefix, the same
      shape as gap #11 (root-level standalone tool pages). Its engine under
      `js/writing-footprint/` is already documented in the operational-tracks
      table; only the page directory is unplaced.
    - **Open classifier gaps, unchanged:** root `llms.txt` (5 PRs; gap #24),
      `.claude/rules/` (1 PR; gap #25), `reportcard.md` (#1061; gap #25), and
      root `renderer.case.test.js` (#1055; gap #18's root-level test file
      shape, now a third example).
    The fix is still `LANE_RULES` entries in `scripts/weekly_pr_digest.py`:
    `("ai-writing-footprint-checker/", "Category pages")`,
    `("llms.txt", "SEO / sitemap")`, `(".claude/", ...)`,
    `("reportcard.md", "Docs")` and a root `*.test.js` rule. Not made here,
    per this review's mandate of a small, additive diff to this file only.
    Input note: `gh pr list` is blocked (GraphQL), so the digest was rebuilt
    from the REST `pulls` and `pulls/<n>/files` endpoints and fed to
    `weekly_pr_digest.py` on stdin, as in #25.
    **Closed (2026-12-08, PR #1295):** each path named above places; see
    #24's closure note.
27. **Review of 2026-10-24 (PRs #1075-#1085, 12 merged since the 10-17
    review): no new lane; the symbol lane's gate changed, and the classifier
    gaps are unchanged.**
    - **Symbol pages gained a state gate** (#1083): `check-symbol-pages.py`
      grew a page-state check, with `audit-symbol-pages.py` and
      `test-symbol-pages.py` beside it, all wired into `validate.yml`. The
      same PR put a codes-and-typing table on about 700 symbol pages across
      the locales and moved the FAQ block above the footer on 263. Follow-ups
      #1084 and #1085 are content fixes in the same lane. The gate is already
      in the generated inventory; the lane row's validator column is the only
      place that may now read short.
    - **Open classifier gaps, unchanged:** root `llms.txt` (#1079, #1080;
      gap #24), `reportcard.md` (#1078; gap #25) and root `renderer.case.test.js`
      (#1080; gaps #18 and #26). The `LANE_RULES` additions named in #24, #25
      and #26 are still unmade; nothing here is a new lane.
      **Closed 2026-12-08 (PR #1295):** see #24's closure note.
    - **Placed, no map change:** the French Fortnite name checker and
      `vi/library/ky-tu-no` (#1079, #1081), the Wave 0 repairs (#1080, #1062)
      and the character-counter emoji note (#1076).
    Input note: `gh` and the API file lists were too large to use, so the PR
    set came from the REST merged-PR search (15 merged since 2026-10-17) and
    per-PR file lists from `origin/main` merge commits; the digest was not
    regenerated.
28. **Review of 2026-10-31 (PRs #1086-#1160, 73 merged since 10-24): no new
    lane; three cross-cutting mechanisms are missing from the operational-tracks
    table, and the classifier gaps are unchanged.**
    - **Locale-aware case policy** (#1146, plus the 7-page rollout #1147):
      `check-case-policy.js` and `check-case-policy-browser.js` with a shared
      harness under `scripts/lib/case-policy-*`, a legacy-digest fixture built
      by `build-case-legacy-snapshot.js`, and the recorded decision
      `docs/decisions/locale-case-policy.md`. Both checks are in the generated
      gate inventory; the operational-tracks table has no row naming the lane
      or the decision.
    - **Copy-tile Unicode well-formedness** (#1097): `audit-tile-unicode.py`,
      `test-tile-unicode.py` and `scripts/lib/tile_unicode.py` audit every copy
      tile for well-formed, assigned code points and entity-encode NFC-fragile
      ones. #1089 and #1100 fixed unassigned code points found by hand, which is
      the failure this audit exists for. Related to `check-tile-codepoints.py`
      (CI step already present) but a different check; no row distinguishes them.
    - **Generated Unicode reference data** (#1098, #1101, #1103):
      `data/emoji_sequences.json` (from `build-emoji-sequences.py`), the
      skin-tone fixture (`build-skin-tone-fixture.py`,
      `js/skintone/skinToneExpected.json`) and `test-unicode-reference-sets.py`
      back the opt-in skin-tone picker and the complete-set library pages. The
      two builders are generators, so they belong in
      `.claude/rules/generated-artifacts.md`, where neither is listed.
    - **Printables name-labels journey** (#1107, #1108, #1116, #1156, #1159,
      #1121): a name-first flow, a fold-over desk plate, a remembered class and
      a shared word list (`js/printables/wordList.js`) carried between
      activities (#1158, #1159). All of it sits in the existing Printables
      lane and `js/printables/`; no map change beyond this note.
    - **Placed, no map change:** the Wave 0 / Unicode-depth content passes
      (#1099, #1103), the locale accuracy passes (#1122, #1126, #1127, #1134,
      #1135, #1138, #1141, #1142), contextual-link rollouts (#1143-#1145, #1154),
      and Research Study 8 (#1102).
    - **Open classifier gaps, unchanged:** root `llms.txt` (gap #24),
      `.claude/rules/` and `reportcard.md` (gap #25) and root
      `renderer.case.test.js` (gaps #18 and #26). 13 of 73 PRs carry at least
      one unclassified path; the unclassified paths are only these, so the
      `LANE_RULES` additions named in #24, #25 and #26 would clear the signal.
      Still unmade, per this review's small, additive mandate.
      **Closed 2026-12-08 (PR #1295):** see #24's closure note.
    Input note: `gh` is not installed; the PR set came from `origin/main`
    first-parent merge commits (73 since 2026-10-24) with per-PR files from
    `git diff <merge>^1 <merge>`, fed to `weekly_pr_digest.py` on stdin. The
    window overlaps the 10-24 review by a few days.
29. **Review of 2026-11-07 (PRs #1161-#1175, 13 merged since 10-31): no new
    lane; the Events row is stale, and every unclassified path is an already
    tracked classifier gap.**
    - **Events is now a product segment, not "generator exists, no governing
      doc"** (#1164). The lane row still describes the PR #457 state. It now
      has a capability config (`data/event_capabilities.json`), a governing doc
      (`docs/events-capability-matrix.md`), a validator
      (`scripts/check-event-capabilities.js`, in the generated gate inventory),
      a static pre-render (`scripts/lib/event-prerender.js`), and the helpers
      `refresh-event-pages.py`, `sync_events_hub.py` and
      `verify-event-pages.js` beside `generate_event_page_from_spec.py`. The
      row's governing-doc and validator cells should be updated by a human; not
      edited in place here per this review's small, additive mandate.
    - **Redirect twins** (#1174): `check-redirects.js` and
      `scripts/lib/redirects-parse.js` now gate `_redirects`; the rule
      `.claude/rules/discovery-and-routing.md` was updated with it. Placed in
      the Routing lane; no map change beyond this note.
    - **Printables translation key parity** (#1169): an i18n gate for
      `js/printables/`, already in the generated inventory as
      `check:printables-i18n-parity`. Placed.
    - **Placed, no map change:** the Printables number-tracing, word-list and
      word-search work (#1163, #1165, #1168, #1171), ASCII tool-first banner
      (#1161), share-surface fixes (#1172, #1173), and the gate-inventory
      one-line-per-gate change (#1175, generator
      `npm run build:gate-inventory`).
    - **Open classifier gaps, unchanged:** 6 of 13 PRs carry an unclassified
      path, and each is already named: `llms.txt` (gap #24), `.claude/` rules
      and skills plus `reportcard.md` (gap #25) and root `*.test.js` such as
      `header.test.js` (gap #26). The `LANE_RULES` additions those gaps name
      would clear the signal. Still unmade, per this mandate.
      **Closed 2026-12-08 (PR #1295):** see #24's closure note.
    Input note: `gh` is not installed; the PR set came from the GitHub MCP
    closed-PR list (13 merged since 2026-10-31) with per-PR files from
    `git diff <merge>^1 <merge>`, fed to `weekly_pr_digest.py` on stdin.
30. **Review of 2026-11-14 (PRs #1167-#1200, 27 merged since 11-07): no new
    lane; one workflow was missing from the workflows table, one new
    verification-stub shape, and the classifier gaps are unchanged.**
    - **`stranded-work.yml` had no row in the workflows table** although the
      workflow has existed since 2026-09-19. Three PRs reworked it this week
      (#1196, #1199, #1200): it now files one recovery issue per stranded
      branch, fails only on newly stranded work, and measures branches cut
      before main's 2026-07-10 history rewrite by content instead of reporting
      them as unmeasurable. The row is added above in this review. #1200 merged
      with no net diff, because its branch took #1199's detector before merging.
    - **A stranded gate was recovered** (#1191): `check:tile-unicode` and
      `test:tile-unicode` were built on a branch whose PR had already merged,
      so they never reached main. Review #28 above described the tile Unicode
      audit as shipped in #1097; the delta gate half of it only reached main
      this week. Both are in the generated gate inventory now.
    - **Link reachability is a new gate in the Routing and discovery area**
      (#1176): `check-link-reachability.js` and `audit-link-reachability.js`
      over `scripts/lib/link-graph.js` fail a PR that leaves an indexable page
      unreachable from `/`, with the ledger
      `data/link_reachability_exceptions.json`. It is in the generated
      inventory (`check:link-reachability`, `test:link-graph`) and in
      `.claude/rules/ledgers.md`; the operational-tracks table has no row
      naming it. The closest row, "Link health / link rot", is about external
      sources and is a different question.
    - **A fourth verification-stub shape** (#1195, #1197): Petal Search
      verifies at `/ff044916b7.html`, a 10-character hex name with no engine
      prefix. The token lives in `ff044916b7.txt` and a `200` rewrite in
      `_redirects` answers the `.html` URL, because Pages redirects a real
      `.html` file to its extensionless path. Neither file matches
      `ROOT_VERIFICATION_RE` (letters, then 12 or more hex characters, `.html`
      only), so both are unclassified; same root cause as gap #22. The
      Search-engine webmaster verification row and its doc do not name Petal
      Search yet.
    - **CI cost** (#1193): `validate.yml` now cancels a superseded run on the
      same pull request, and `workflow-lint.yml` uses a sparse checkout. No
      gate changed; the `validate.yml` row does not mention the concurrency
      group.
    - **Privacy of typed text** (#1180, #1184, #1187, #1167): typed text, the
      kaomoji face and printable names no longer travel in the address bar or
      share links. The invariant is recorded in
      `.claude/rules/copy-share-analytics.md`; placed in the Distribution
      loops track, whose row still describes `?q=` sharing and should be read
      against that rule by a human.
    - **Placed, no map change:** the Printables calibration bar and crossword
      fix (#1170, #1194), the copy and tile repairs (#1179, #1182, #1183,
      #1186, #1198), locale corrections (#1185, #1189), the Minecraft section
      sign table and its 16 locale mirrors (#1192), and the docs-only PRs
      (#1177, #1178, #1181, #1188, #1190).
    - **Open classifier gaps, unchanged, and now recurring manual work:** 12
      of 27 PRs carry an unclassified path. Apart from the Petal stub above,
      each is already named: `.claude/` rules and skills plus `reportcard.md`
      (gap #25), root `*.test.js` (gap #26) and root `decorations-showcase.js`
      (gap #26). Seven consecutive reviews have re-listed these by hand and
      left `LANE_RULES` unedited, which passes this section's own threshold of
      three weeks for systematizing. Step 2 of the review already permits a
      `LANE_RULES` edit; the routine prompt limits the diff to this file. One
      of the two has to give: either a human lands the rules, or the
      routine prompt is widened to include `scripts/weekly_pr_digest.py`.
      **Resolved 2026-12-08 by the first option:** the rules landed through
      PR #1295, the Petal stub included; see #24's closure note.
    Input note: `gh` is not installed; the PR set came from `origin/main`
    first-parent merge commits (27 since 2026-11-07, titles cross-checked
    against the GitHub closed-PR list) with per-PR files from
    `git diff <merge>^1 <merge>`, fed to `weekly_pr_digest.py` on stdin.
31. **`unsave_style` reaches the page but never reaches GA4 — a GTM container
    gap.** `js/saved/saved-items.js` pushes `unsave_style` and
    `js/saved/savedItems.test.js` asserts it fires, so the client side works and
    is tested. GA4 has recorded **zero** `unsave_style` events in the property's
    entire life, against **2,808 `save_style` events since 2026-08**. Thousands
    of saves with no un-saves is not plausible behaviour, so the event is dropped
    between `dataLayer` and GA4 — almost certainly no forwarding tag. Until it is
    fixed, save→return cannot be measured as a round trip. The container is a
    GTM setting, not a tracked file, so this cannot be closed from the repo. See
    [`measurement-ga4.md`](./measurement-ga4.md#findings-2026-11-19).
32. **No lane checks a shipped page against measured demand.** Joining the first
    GA4 snapshot (2026-11-09→15) to the 836 tracked specs: **293 (35%) took zero
    views that week**, and all spec-generated pages together are **15.5% of site
    views**. The lane's measured head is Korean and Russian —
    `serdechko-iz-simvolov` (ru), `aipon-imoji`, `maljurimpyo-giho`,
    `christmas-giho`, `dal-giho`, `nickname-giho` (ko) — not the English catalog.
    `data/ga4/page_performance.csv` now makes this a query rather than a research
    project; nothing yet *acts* on it. One week is thin for a long-tail catalog:
    re-run after 4+ snapshots before pruning anything.
33. **The locale tiers have never been checked against measured traffic.**
    Measured in the window 2026-11-09→15: `id` 6,390 → `en` 3,850 →
    **`ko` 2,754** → `es` 1,923 → **`ru` 1,064** → `fr` 813 views, across 32
    locale buckets with traffic. Both `ko` and `ru` are properly registered
    (`locales/*.json`, and `data/locale_qualification_tiers.json` puts each at
    **tier 2, `qualify-then-mirror-core`**) — so this is not a documentation
    gap. It is an **allocation** question: Korean is the site's #3 locale and
    carries the library/symbol lane's best-performing pages, while the standing
    60% near-term allocation sits with tier-1 `id`. The tier registry is a
    decision ledger and is not edited here; `data/ga4/locale_performance.csv`
    simply makes the next tier review answerable with measurement instead of
    estimate.
34. **Review of 2026-11-21 (PRs #1201-#1247, 31 merged since 11-14): no new
    lane; three new gating tracks had no operational-tracks row, and IndexNow
    had been silently announcing nothing for six weeks.**
    - **Rows added above** for canonical intents (#1203), functional parity
      (#1216) and spec drift (#1235). All three were already in the generated
      gate inventory; none was placed in the tracks table.
    - **IndexNow outage** (#1221): no submission between 2026-10-05 and
      2026-11-17 while `update-sitemap.yml` stayed green, because a
      verification token (gap #22's family of root stubs) made key discovery
      ambiguous. Another instance of hard line 8. The run now fails loudly and
      the backlog drains through `data/indexnow-pending.json`; the row above
      carries the detail. The queue read empty at review time.
    - **New locale:** Kazakh (`kk`, #1236, 5 pages, owner-approved), plus
      `/uk/` made reachable from `/` (#1237). The i18n row's directory count
      is corrected to 32.
    - **Redirects** (#1220): the `/404` rewrite that looped was removed and
      the shape is gated by `check:redirects`; the existing Redirects row
      covers it. **`run-ci-gates --only`** now refuses a non-gating id (#1240).
    - **Measurement:** GA4 ingestion gained a daily backfill, intent join and
      weekly report, and re-runs on a recorded window (#1243, #1245, #1247).
      `ga4-weekly-snapshot.yml` remains weekly; its row does not mention the
      daily files under `data/ga4/daily/`.
    - **Placed, no map change:** eight Korean library PRs (#1202, #1227-#1233),
      stranded-work recovery and policy (#1219, #1224, #1225), copy and
      counter repairs (#1217, #1223, #1226, #1234, #1237), the bulletin-board
      printable fix (#1239) and docs-only PRs (#1201, #1214, #1215, #1222).
    - **Classifier gaps, unchanged, eighth review running:** 18 of 31 PRs
      carry an unclassified path, every one already named: root `llms.txt`
      (gap #24; 9 PRs this week), `.claude/` rules and skills plus
      `reportcard.md` (gap #25), root `*.test.js` and
      `decorations-showcase.js` (gap #26). The decision review #30 asked for
      (land the `LANE_RULES` lines, or widen the routine prompt to
      `scripts/weekly_pr_digest.py`) is still open.
      **Closed 2026-12-08 (PR #1295):** see #24's closure note.
    Input note: `gh` is unavailable for PR listing; the PR set came from the
    GitHub search API (31 merged since 2026-11-14), with per-PR files from
    `git diff <merge>^1 <merge>` on `origin/main`, fed to
    `weekly_pr_digest.py` on stdin.
35. **Review of 2026-11-28 (PRs #1238-#1265, 19 merged since 11-21): no new
    lane; one new governance mechanism, one hand sweep to systematize.**
    - **Rule B exception** (#1263-#1265): Tier 3 no longer stops every page
      in a locale. 17 `rule-b-exception` and 10 `rule-b-experiment` page
      entries shipped across 520 changed files. Placed in the Locale parent
      governance row above; no new gate (it extends `check:locale-parent-gap`).
      **Dated follow-up:** the 10 experiment pages all carry `recheckDate`
      2027-02-24, and nothing scheduled reads that date yet; the review on or
      after it should check whether the cohort's verdicts were re-evaluated.
    - **Copy confirmation, a module-by-module sweep (systematize candidate):**
      three PRs in four days (#1249, #1256, #1262) each found copy buttons
      that said "Copied" when both clipboard paths failed, fixed them to the
      `writeClipboard` contract, and added a `check:runtime-smoke` case for
      the modules touched (`docs/architecture/copy-share-save.md`). The
      check is per-module, so the next unfixed module is found only by the
      next hand audit. 19 non-script files still call
      `execCommand('copy')`; not all are known-broken, but none is checked
      for the contract as a class. Candidate: a static whole-site check that
      every copy fallback reads `execCommand`'s return value (via
      `build-a-gate`).
      **Closed 2026-12-18 (PR #1299, integrated by #1306):** see #37.
    - **Per-card coverage line** (#1254): new generated
      `js/style-coverage.js` (`npm run build:style-coverage`) with
      `check:style-coverage` and `test:coverage-line`; already in the gate
      inventory and in `.claude/rules/generated-artifacts.md`. No row needed.
    - **Placed, no map change:** username rules for four platforms (#1251,
      `test:game-rules`) and the Snapchat rule copy (#1252); export/input
      repairs (#1238); case-converter policy for fr/de (#1250); subscript
      copy (#1253); muted-text contrast (#1261, WCAG 1.4.3); saved-strip and
      Arabic search UX (#1259); docs-only PRs (#1246, #1248, #1255, #1258,
      #1260).
    - **Classifier gaps, unchanged, ninth review running:** 5 of 19 PRs carry
      an unclassified path, every one already named: root `llms.txt` (gap
      #24; #1263-#1265), `.claude/rules/` and `reportcard.md` (gap #25;
      #1254, #1255, #1263), root `script.coverage-line.test.js` (gap #26;
      #1254). The `LANE_RULES` decision from review #30 is still open; this
      routine's prompt limits the diff to `docs/README.md`.
      **Closed 2026-12-08 (PR #1295):** see #24's closure note.
    Input note: as last week, the PR set came from the GitHub search API
    (19 merged since 2026-11-21), per-PR files from
    `git diff <merge>^1 <merge>` on `origin/main`, fed to
    `weekly_pr_digest.py` on stdin.
36. **Review of 2026-12-05 (PRs #1266-#1285, 19 merged since 11-28; nothing
    merged after 11-29): no new lane; the counter became a hub with spokes
    its hub does not link yet, and earnings left the public tree.**
    - **Counter spoke family** (#1274, #1275, #1277, #1284): four English
      spokes under `/character-counter/` (`chinese/`, `sms/`,
      `sentence-counter/`, `frequency/`) plus `/x/character-counter/`, all
      on the shared `js/counter/` engine with every engine change opt-in per
      page. The classifier places them (Category pages, Platform pages) and
      `test:counter` now also runs `counterFrequency.test.js`, so no row or
      rule is needed. **Open follow-up, undated:** the hub
      `/character-counter/` links none of the four on purpose ("the hub has
      open measurements, and its links to the spokes wait for their first
      readout"). Until then each spoke's shortest static path from `/` runs
      through `/x/` and `/x/character-counter/` (`check:link-reachability`
      passes). Nothing records when that readout
      is due, so a later review should check that the hub links landed or
      that the deferral was renewed. This is also gap #11's shape growing
      a second level: a root-level tool with its own sub-pages.
    - **Earnings removed from the tree** (#1268): placed in the Measurement
      row above. The PR states the removed figures remain in git history
      and that rewriting history is a separate decision; that decision is
      not recorded anywhere yet.
    - **Updates scan** (#1267): the routine no longer writes to this
      repository; `docs/updates-scan/` is gone and the routines table above
      already says so. No further change.
    - **Locale copy repairs, a hand sweep** (#1270, #1279, #1276): 165
      file changes across three PRs for double-escaped ampersands (`&amp;amp;`
      rendering as a literal `&amp;`, and entity text inside JSON-LD),
      English strings left in locale JSON-LD, and body links that left the
      locale. Root cause of the first: a spec stored an already-escaped
      title and the generator escaped it again. The sweep covered `de/`,
      `fr/` and `nl/` only. At review time 28 pages still carry
      `&amp;amp;`: 26 are intentional entity demos (the ampersand symbol
      pages, the HTML-entities library pages and cards describing them),
      and **two are the same defect, still live**:
      `pt/library/simbolos-para-twitter/` and `pt/library/emoji-de-flores/`
      both render the related-card heading `Kaomoji &amp; carinhas
      japonesas`, and three specs store the escaped title
      (`pt-x-twitter-symbols`, `pt-sad-emoji`, `pt-flower-symbols`). Not
      fixed here: this review's diff is limited to this file.
      `check:symbol-pages` catches `&amp;amp;name;` on symbol pages only;
      no check covers library pages, hand-built heads or JSON-LD strings,
      which is why a three-locale grep was the only instrument. First week
      observed, so not yet a 3-week candidate; a backlog of two is the
      cheap moment to gate it (via `build-a-gate`).
    - **Placed, no map change:** Unicode 19.0 emoji entry (#1266);
      `run-ci-gates` keeps a stacked base's full branch path (#1278);
      joiner-terminated styles keep a combining mark with its letter
      (#1272); 24px tap targets (#1271); `symbol-explorer.css` on the
      LinkedIn symbol library page (#1273); join-wrapped-lines on 15 locale
      counters (#1280); X weighting and first-party limit sources (#1281,
      #1282); docs-only PRs (#1269, #1285).
    - **Copy-confirmation gate** (review #35's candidate): no PR this week;
      still open.
    - **Classifier gaps, unchanged, tenth review running:** 7 of 19 PRs
      carry an unclassified path, every one already named: root `llms.txt`
      (gap #24; #1266, #1274, #1275, #1277, #1284), `reportcard.md` (gap
      #25; #1285), root `renderer.unicode.test.js` (gap #26; #1272). The
      `LANE_RULES` decision from review #30 is still open; this routine's
      prompt limits the diff to `docs/README.md`.
    Input note: as last week, the PR set came from the GitHub API (19
    merged since 2026-11-28), per-PR files from `git diff <merge>^1
    <merge>` on `origin/main`, fed to `weekly_pr_digest.py` on stdin.
37. **Review of 2026-12-19 (PRs #1283-#1311, 16 merged since 12-12): no new
    lane, the first week with no unclassified path, two sweeps turned into
    gates, and one commercial outbound link with no governing rule.**
    (Numbered after #36, which is the 2026-12-05 review in PR #1289, still
    open at review time. No review PR exists for 2026-12-12.)
    - **Classifier: zero unclassified PRs.** The first clean digest since
      the gap #24-#26 fix (#1295, 2026-12-08); every path of all 16 PRs
      matched a lane. Confirms the fix rather than assuming it.
    - **Copy confirmation, systematized** (#1297, #1299, #1301, integrated
      by #1306): review #35's candidate shipped as `check:copy-fallback`
      (gating, delta against the merge base; 3 standing discards on `main`
      are printed, not counted), `audit:copy-fallback` (whole-site,
      informational) and `test:copy-fallback`. Already in the generated
      gate inventory; the Copy/Save/Share row above covers the surface.
    - **Double escaping, systematized** (#1296): review #36's open item
      (two `pt/` pages still rendering `&amp;` as text) is answered by a
      24-page, 9-language repair and `check:double-escape` /
      `test:double-escape` for the two unambiguous shapes. The other shapes
      (`&amp;lt;`, single references in JSON-LD, FAQ answer text) are a
      review item by design, not a gate; the PR's "Not gated" section is
      the record.
    - **Gate base fetch** (#1302): new `scripts/lib/fetch-base.js` is the
      one policy for the 21 diff-scoped gates that fetch a missing
      `origin/main`. A full clone fetches without depth; **a shallow clone
      is never fetched into** and the gate exits 2 (UNKNOWN) naming the
      fetch to run by hand. Sessions work shallow clones, so a local
      UNKNOWN from a gate is now the expected signal to fetch the base,
      not a broken gate. CI (`fetch-depth: 0`) is unaffected.
    - **Formula mode** (#1283, superseded by #1311): a "Chemical formula"
      card on the subscript/superscript pages and their five de/ko/id
      siblings, via `renderFormula` in `renderer.js`; `renderAny` never
      calls it. Parity closed by building the locale cards, not by a
      ledger exception. Placed in Category pages; no row needed.
    - **New gap: commercial outbound links have no rule** (#1305, #1307):
      `/id/usecase/nama-pubg-keren/` now carries a section linking to a
      third-party top-up seller (anchor `uc PUBG`) with **no `rel`
      attribute**, while 624 links elsewhere on the site carry
      `nofollow noopener`. No rule or decision doc says whether a supplied
      commercial link is allowed, which lanes may carry one, or whether it
      takes `rel="sponsored"`; `check:external-refs` and the ads gate do
      not look at it. The page is not changed here (this review's diff is
      limited to this file). Needs an owner decision recorded in
      `docs/decisions/`, then a rule, before a second such link ships.
    - **Placed, no map change:** Kazakh pages load the localization rule
      (#1300); recent word-tool sheet naming (#1303); symbol-explorer
      selection copies counted once per copy (#1294); held names and Xbox
      copy (#1288); ASCII table pages show all 52 letters in it/pl/zh-tw
      (#1291); Korean arrow page keyboard answer after its readout (#1293).
    - **Recurring manual work (systematize candidate, 11th week):** the
      documented `gh pr list` command is GraphQL and is refused in the
      routine's environment, so each review from #34 on rebuilds the
      digest's JSON by hand from the REST search and per-PR files
      endpoints. The script stays network-free; a checked-in REST recipe
      (or a tiny fetch script beside it) would end the hand step.
    Input note: PR set from the GitHub search API (16 merged since
    2026-12-12), per-PR files from `pulls/<n>/files`, fed to
    `weekly_pr_digest.py` on stdin.

38. **Review of 2027-01-02 (PRs #1342-#1416, 67 merged since 12-26): no new
    lane.** The digest, regenerated from the API, had 0 Unclassified paths.
    Numbers 36 and 37 belong to the 2026-12-05 and 2026-12-19 reviews, in
    #1289 and #1313, both still open. No review PR covers the 29 PRs merged
    2026-12-20 to 12-25.
    - **New generated file:** `ko/rss.xml` (#1354), rebuilt by
      `update-sitemap.yml`. Its test runs only in that workflow, not as a PR
      gate.
    - **Hand sweeps that gained a check:** cut-off meta tags
      (`check:document-head`) and repeated hreflang entries
      (`check:hreflang`) in #1349; sideways scroll at 320px on seven sample
      pages (#1379, `check:runtime-smoke`).
    - **Recurring manual step, a candidate to systematize:** browser gates
      that cannot start inside a local `check:ci-gates` run, then get rerun
      by hand against an installed Chromium. A text match over this week's
      PR bodies finds it in about 27 of 67. `scripts/smoke-runtime.js` calls
      `chromium.launch()` with no executable path, and CI pins Playwright
      1.56.1. A documented override, or a runner that finds the installed
      browser, would remove the step.
    - **`check:pr-overlap` returned UNKNOWN (API 401)** in #1373, #1384,
      #1388, #1408 and #1410, so overlap was compared by hand or not at all.
    - **Left open by their PRs:** the English and Korean pages for ≈ and ∫
      are not hreflang-paired (#1416); spiral, heart, star and other curved
      shapes can still drop characters on long input (#1373).

---

## Weekly infrastructure review

The routine that keeps this map honest and lets structure emerge from real work
instead of up-front design. It runs in **two parts** ("digest feeds AI"), wired
up under [`infra-review/`](./infra-review/):

- **Digest (automated).** The
  [`weekly-pr-digest.yml`](../.github/workflows/weekly-pr-digest.yml) Action
  runs every Monday, classifies the past 7 days of merged PRs by lane (via
  [`scripts/weekly_pr_digest.py`](../scripts/weekly_pr_digest.py)), and writes
  `infra-review/<date>.md` + `infra-review/latest.md`. PRs that don't match a
  known lane are flagged as a **signal**.
- **Review (judgment).** A scheduled Claude session consumes the digest via
  [`infra-review/weekly-review-prompt.md`](./infra-review/weekly-review-prompt.md),
  updates this map, and opens a PR.

**Cadence:** weekly.

**Input: the review REGENERATES its own digest. Do not read `latest.md` as-is.**

`latest.md` was reported stale by **seven consecutive reviews**, each of which
worked around it by reconstructing the PR set from the GitHub API by hand. The
generator is not broken and never was: it runs **Mondays 06:00 UTC**, while the
reviews ran Friday 2026-09-12 and Saturday 2026-09-19, so the committed digest
is *by construction* several days behind the week it is being asked to describe.
Known gap #23 named the fix — move the review's trigger to Monday — and then
named why it never happened: that trigger is a scheduled Routine that **lives
outside this repo**, so no session reading this file can change it.

So the review stops depending on a schedule it cannot see. `weekly_pr_digest.py`
reads PRs on **stdin** and defaults to the last 7 days, which is exactly the API
pull those seven reviews were already doing by hand — they were performing the
expensive half and then not feeding it to the classifier:

```sh
gh pr list --base main --state merged \
    --search "merged:>=$(date -u -d '7 days ago' +%F)" \
    --json number,title,url,mergedAt,labels,files --limit 200 \
  | python3 scripts/weekly_pr_digest.py > /tmp/digest.md
```

(Without `gh`, the same JSON from any GitHub API client works — the script is
network-free on purpose.) `infra-review/<date>.md` remains the committed
archive; `latest.md` remains what the Monday Action writes. Neither is the
review's input any more.

**Steps (the review session):**

1. Regenerate the digest as above, then read its lane classification of the
   week's merged PRs.
2. For any PR flagged **Unclassified**, that's a **signal**: either a new lane is
   emerging (add a row to the tables above) or the classifier should learn the
   path (add a rule to `LANE_RULES` in `scripts/weekly_pr_digest.py`).
   A single root file takes a whole-name entry in `ROOT_FILE_LANES` instead,
   so a sibling of it still raises the signal. A PR listed under "No files
   reported" is not a new-lane signal: confirm by hand that its merge had no
   net diff.
3. If a PR closed a gap, tick it off / update the maturity column.
4. Note recurring manual work — anything done by hand 3+ weeks running is a
   candidate to systematize (script, backlog column, or doc).
6. Open a PR with the updated map on a `claude/infra-review-<date>` branch — a
   small, additive diff. **Do not merge** (golden rule: a human reviews and
   merges). If the past 7 days produced no changes worth recording, say so and
   open nothing.

**Output:** a PR updating this map + a current [Known gaps](#known-gaps) list,
or an explicit "no changes" note. The goal is not to design the whole system
now — it's to make sure every new piece of work is *placed*, so the structure
reveals itself over time.

### Running it as a scheduled routine

This review runs as a **[routine](https://code.claude.com/docs/en/routines)**
(weekly schedule trigger), not a GitHub Action — creating/editing it lives in
the Claude Code web UI at [claude.ai/code/routines](https://claude.ai/code/routines),
not in this repo. The routine's prompt is intentionally thin and points back
here so the *process* stays version-controlled in this file. Paste this as the
routine prompt:

> Run the UltraTextGen **Weekly infrastructure review** exactly as documented in
> `docs/README.md` (the "Weekly infrastructure review" section). Input: all PRs
> merged to `main` in the last 7 days. Follow steps 1–6 there. Open a PR on a
> `claude/infra-review-<date>` branch with a small, additive diff to
> `docs/README.md`; **do not merge** — a human reviews it. If nothing this week
> warrants a map change, open no PR and end with a one-line "no changes" summary.
