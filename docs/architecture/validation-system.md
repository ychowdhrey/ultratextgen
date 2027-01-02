# The validation system — how gates are built, and every way they have failed

Invariants: `.claude/rules/tooling-and-gates.md`. Procedure: the `build-a-gate`
skill. **The authoritative list of gating checks is generated** into `docs/README.md`
between the `gate-inventory` markers, from `.github/workflows/validate.yml`, by
`scripts/build-gate-inventory.py`. Never restate it in prose.

## The shape of the system

For most concerns there are three scripts and one shared library:

- **`audit:*`** — whole-site dashboard, **informational**, never gating.
- **`check:*`** — the **diff-scoped** CI gate.
- optionally **`fix:*` / `sync:*` / `build:*`** — the idempotent repair pass.
- **`scripts/lib/<concern>.js|py`** — the one definition of what a defect is, shared
  by all of the above, **so the audit and the gate can never disagree.**

Which one a new check should be is decided by the **backlog, not by severity**. The
full reasoning is in `.claude/rules/tooling-and-gates.md`; the short version is that
a gate red regardless of what a PR touches is a gate people learn to ignore, so a
concern with a standing backlog informs or measures a delta, and a concern standing
at zero gates.

## The one lesson, and its instances

> **A check that reports nothing is indistinguishable from a check that passes.**

### 1. The whole workflow was inert (found 2026-08-06)

Every validator step in `validate.yml` was `<validator> | tee X.log`. A pipeline
exits with its **last** command's status, `tee` always succeeds, and GitHub's default
`run:` shell is `bash -e {0}` — `-e` but **no pipefail**. So every step recorded
`outcome == 'success'` no matter what the validator exited with, and the final "fail
the job if any gating validator reported problems" step, which keys off exactly those
outcomes, **could never fire**. Fixed by declaring `defaults.run.shell: bash` on the
job, which is `bash --noprofile --norc -eo pipefail {0}`.

Two consequences worth carrying forward:

- **A green "Validate Site" on any PR before 2026-08-06 carries no information.** Do
  not cite one as evidence a page passed anything.
- **Adding a validator script is not the same as gating on it.** Every gate had been
  reasoned about, documented and wired, and none of them worked.

Wired the same day: `check:funding-choices`, which existed but was never added to the
workflow — which is how 37 pages shipped without the ad-blocking-recovery tag.

### 2. The workflow stopped parsing (2026-08-07)

An `if:` written at column 0 and a `run: |` folded onto the line above left
`validate.yml` invalid YAML. It sat broken for a day, and every PR merged in that
window was unchecked, including a 22-page locale batch.

**Where an unparseable workflow does and does not show up** — verified against the
real runs, because the intuitive answer is wrong in both directions:

- On **`push`**, GitHub *does* create a failed run, named after the file path rather
  than its `name:` (the `name:` is inside the file it could not parse). Nine of these
  accumulated across 08-07.
- On **`pull_request`**, it creates **nothing**. GitHub cannot know the file wanted to
  run on `pull_request` — that trigger is also inside the unparsed file. So the entry
  simply disappears from the PR's checks list. For three commits the PR checks were
  CSS Audit, GTM Check, Ads Check, and nothing else.

**That asymmetry is the whole trap**: the failure was loud in the Actions tab, where
nobody looks, and absent from the PR checks list, which is what merges gate on. **A
vanished check reads exactly like a check that was never required.**

`npm run check:workflows` closes it, with two rules encoding both incidents
(pipefail, and a `continue-on-error` step whose outcome nobody reads) plus the shape
Actions actually needs. It runs from **two places on purpose** — a step inside
`validate.yml` cannot catch `validate.yml` failing to parse, so the lint also runs
from its own `workflow-lint.yml`. **Do not consolidate them.**

Verified against four deliberately broken inputs: the real parse break, the real
missing `defaults.run.shell`, a `continue-on-error` step with no `id`, and a step with
neither `uses` nor `run`. Its first real run also found the pipefail bug live in a
**second** workflow, `css-audit.yml`, which had been reporting success regardless of
what the audit found.

### 3. A backtick touching a `${{ }}` expression (2026-08-22)

In a double-quoted bash string a backtick is **command substitution**. A step-summary
line written as ``echo "### Check — `${{ steps.x.outcome }}`"`` makes bash try to
*run* the expanded value: the log records `success: command not found` and the summary
renders an empty value. Every neighbouring line escaped its backticks and only the
new one did not, so the job stayed green while its own summary under-reported.

The rule is scoped to a backtick touching a `${{ }}` expression, because you can never
usefully command-substitute one — so there are no legitimate hits. Verified by
re-injecting the exact line that shipped.

### 4. A validator's answer half was dead

See `docs/architecture/faq-schema.md` — the shared library computed an answer
comparison the gate never read.

### 5. A direction pass `continue`d past the absence it was meant to catch

See `docs/architecture/translation-parity.md` §8 — `x-default not pointing at EN: 0`
while 30 pages carried no `x-default` at all.

### 6. A gate's `main()` fell off the end

The first draft of the hub→spoke locale check defined its new function *inside*
`main()`, so `main()` was never called and **the whole gate exited 0 in silence**.
`ast.parse` was happy. **Confirm structure, not syntax.**

### 7. The gating probe matched no step (2026-11-18)

`python3 scripts/run-ci-gates.py --only <id>` is how every new gate is proved to
gate. It filtered the gating steps by the ids given and ran what was left, so an id
that matched nothing ran **zero** checks and printed `All 0 gating checks pass. ✓`,
exit 0. Observed while proving a new step: `--only poster_tiles_tests` returned 0
before the step was in `validate.yml` at all, and 0 again with its module
deliberately broken. Reproduced against `main` on 2026-11-19: the same 0 for
`--only definitely_not_a_step` and for `--only images`, a real step that is
informational. The probe could not tell "gates and passes" from "does not gate" from
"does not exist", on the one command this repo's rules prescribe for exactly that
question.

*(2026-11-19)* Every `--only` id is now resolved before anything runs. An id that is
a step but is not named in the "Fail the job" expression is reported as **not
gating**; an id that is no step is reported as such, with the step ids it most
resembles; either stops the run with **exit 2 (UNKNOWN)** and nothing runs, even
when other ids in the same call are real. `--only` with no id is a usage error rather
than a run of every gate. `scripts/test-run-ci-gates.py` (`npm run test:ci-gates`,
gating as `run_ci_gates_tests`) drives the runner over a throwaway workflow with a
passing gate, a failing gate and an informational step, checks from marker files
what actually ran, and replays the observed call against the real workflow. Proved
red three ways, each read directly: the runner as it stood before the repair (14
assertions fail, and `run-ci-gates.py --only run_ci_gates_tests` returns 1); the
repair returning 0 instead of 2 (6 fail, the probe returns 1); and the step dropped
from the "Fail the job" expression (its own wiring assertion fails, and the probe now
answers 2, "not gating", where the old runner answered 0). Negative control: adding
an unrelated gating step and an informational step leaves the suite green, and
`--only` on the new gate returns 0. Clean tree: the probe returns 0.

### 8. Diff-scoped gates passed on a base they could not read (2026-12-08)

A diff-scoped gate compares the branch with its merge base. When the base cannot be
read (a ref that does not exist, or one that shares no history with HEAD, which is
what a shallow clone past the graft looks like to `git merge-base`), nothing is
compared. Probing the 29 gating steps that take a base with both broken bases found
five that exited 0, so `run-ci-gates.py` reported each as a pass:

- `check-accessibility.js`, `check-collection-grid-prerender.js` and
  `check-country-flag-prerender.js` printed "Could not compute merge-base" to stderr
  and exited 0 on purpose ("no base to compare against is not this check's
  failure", a line dating from 2026-09-06, before the UNKNOWN rule);
- `check-numeric-parity.js` and `check-printable-tool-duplication.js` fell back from
  the requested `--base` to `origin/main` and printed a pass ("No numeric value
  changes in this branch. ✓") measured against a base nobody asked for.

`check-symbol-pages.py` crashed with a traceback (exit 1) on the no-merge-base case.
CI checks out full history, so the base resolves there and none of this fired in CI.
The exposure was local runs in a shallow clone, where 23 of the other gates answer
UNKNOWN and these five read green.

*(2026-12-08)* All six print UNKNOWN and exit 2. `scripts/test-gate-base-unknown.py`
(`npm run test:gate-base-unknown`, gating as `gate_base_unknown_tests`, last in the
job because it runs the other gates' commands) reads the gating steps through
`run-ci-gates.py`'s own workflow reader. It runs every step that takes a base with
both broken bases, through the runner's own base substitution, and requires exit 2
from each. It reads the list on every run, so a gate added later is covered without
editing the suite, and an empty list fails. Proved red with three shapes restored
from `main` at once, read directly: the exit-0 design (`accessibility`, both bases),
the fallback (`numeric_parity`, both bases) and the traceback (`symbol_pages`, no
merge base). That gave 5 failures, each named, and `run-ci-gates.py --only
gate_base_unknown_tests` returned 1. Clean tree: 0 failures over 29 steps, and the
probe returns 0. The suite takes about 50 seconds.

### 9. The fetch for a missing base damaged the clone it ran in (2026-12-08)

When its base ref is missing, a diff-scoped gate fetches it and tries again. 21 gates
(16 JavaScript, 5 Python) did that with `git fetch --depth=200 origin <branch>`. A
depth fetch writes a shallow boundary 200 commits below the fetched tip even when that
lands inside history the clone already holds. Measured on fixture repositories:

| Clone | After `--depth=200` |
|---|---|
| full, made with `--single-branch` (261 commits) | shallow, HEAD's own history cut to 201, and still no `origin/main`, because a bare branch name only fills `FETCH_HEAD` under a single-branch refspec |
| shallow, deepened to 260 commits with `git fetch --deepen` | cut back to 201 |
| shallow, forked 340 commits behind `main` | `main`'s newest 200 commits and no merge base, so UNKNOWN on a base just fetched |

CI checks out full history (`fetch-depth: 0`), so the base resolves and the fetch never
ran there. The exposure was local runs: a developer's full clone made shallow without a
word, and a session's deliberate `--deepen` (the remedy for a wrong first-add date, see
`.claude/rules/tooling-and-gates.md`) silently undone.

*(2026-12-08)* The 21 gates share `scripts/lib/fetch-base.js`, and what it does depends
on the clone:

- **A full clone** fetches with no depth and an explicit refspec
  (`+refs/heads/<b>:refs/remotes/origin/<b>`). Only the commits the clone lacks travel,
  no shallow boundary is written, the clone stays full, and `origin/<b>` exists
  afterwards whatever refspec the clone was made with. CI checks out full history, so
  this is the only path CI can take. For a branch that shares no history with the base,
  the commits it lacks are the base's whole history: they all travel (a 20-commit
  fixture clone took in all 300 of `main`'s) and the gate still finds no merge base and
  reports UNKNOWN. A full clone cannot know that before fetching, and loses nothing to
  it; the test pins the behaviour rather than endorsing it.
- **A shallow clone is not fetched into.** If it already has `origin/<b>` (a clone made
  with `--no-single-branch`, run with `--base main`), the gate uses that ref as it is.
  Otherwise the gate reports UNKNOWN (exit 2) and prints the module's error, which names
  the fetch to run by hand; the module prints nothing itself, so the remedy appears
  once. In a shallow clone every fetch either writes a shallow boundary or has no bound,
  and each did harm on the test's fixtures:

| Fetch in a shallow clone | Measured |
|---|---|
| `--depth=200` (the 21 gates until now) | as in the table above, and a side branch held in full (303 commits) and merged into HEAD (314) was cut to 103, HEAD to 205 |
| `--deepen=200` (this module's first version) | the same side branch cut to 112 and HEAD to 214: a deepen registers new shallow commits 200 below the current boundary, so a ref held deeper loses what lies below them |
| no depth, then `--deepen=200` while there is no merge base (its second version) | nothing cut, but a 10-commit clone of a branch with no history in common with `main` brought down all 300 of the fixture's `main` commits and still had no merge base (10 became 320) |
| no depth | the same download, 10 commits to 310 |

The download is not hypothetical here: on 2026-12-08, 381 of the repository's 1074
remote branches shared no history with `main`, whose full history is about 4 GiB, and
the gates ran their fetch with its output discarded. Which shallow clones a fetch would
harm cannot be known before fetching, because the missing base's history is exactly what
the clone lacks. So the module refuses them all and names the fetch,
`git fetch origin +refs/heads/<b>:refs/remotes/origin/<b>`, for the person to run
knowing what it may cost.

That fetch is not always enough. When the clone's own history stops above the commit
where HEAD left the base, the base arrives and there is still no merge base. So the
error names a second fetch for that case, `git fetch --unshallow`: with the base already
present, only HEAD's missing commits travel (2 on the fixture, whose clone kept all 150
of `main`'s commits and gained a merge base). A deepen reaches the merge base too, but
in that clone the base just fetched is held deeper than HEAD's boundary, and
`--deepen=10` cut it from 150 commits to 58.

The Python gates run it as `node scripts/lib/fetch-base.js <branch>`, so the rule has
one definition. When `node` is not on `PATH` (a hook, a cron job, a `sudo` secure
path), each treats the fetch as failed and reaches its own UNKNOWN (exit 2) rather
than dying with a traceback and exit 1. When git refuses a fetch, the command reports
git's first `fatal:` or `error:` line rather than its last, which for a multi-line error
is boilerplate ("and the repository exists.").

`scripts/lib/fetch-base.test.js` runs eleven clone shapes and the command form on fixture
repositories:
- a full `--single-branch` clone and a linked worktree of one are fetched and stay full,
  and a remote without the base fails cleanly;
- a full clone of a branch with no history in common is fetched, takes in all of `main`
  and still has no merge base (pinned, see above);
- a shallow clone that already has `origin/main` is used as it is, with nothing fetched;
- a deepened shallow clone, one forked 340 commits behind `main`, one holding a side
  branch merged into HEAD, one with no history in common and one whose history stops
  above the fork are each refused. In each, the error names the fetch to run and the
  module prints nothing, and the shallow file, the commit count, every ref, the object
  store and `FETCH_HEAD` are checked unchanged, so a fetch that writes no ref is seen too;
- for the last shape, the printed remedy is then followed step by step, as above.

The fixtures run with the caller's `GIT_DIR` and related variables removed, an empty
global config and no hooks: an earlier version, run from `rebase -x`, a `!` alias or a
hook in a linked worktree, wrote its fixture commits into the real repository.

The test also sweeps `scripts/` with a regular expression for a fetch or pull written as
code, followed within 300 characters by `--depth`, `--shallow-since` or
`--shallow-exclude`. Code here means a quoted argv element, a command string that starts
with one, or a `git [global options] fetch` line. So an argv split over lines, or a flag
pushed onto the argv later, is caught. The shapes it must name and must pass are tested
before the sweep runs. It cannot see a flag held in a variable defined before the argv,
a git binary named through a variable, or a flag more than 300 characters on, and it
names prose that quotes such a command, which fails loudly. `--deepen` is not swept: it
cannot make a full clone shallow, and six gates print it in their remedy for a missing
merge base.

`test-gate-base-unknown.py` runs it. It also runs every gate that calls the module, all 16
JavaScript and 5 Python, against a shallow fixture clone that lacks the base, pointed at
through `GIT_DIR`, and requires exit 2 with the remedy printed exactly once. And it runs
each Python gate with a missing base and no `node` on `PATH`. It gates as
`gate_base_unknown_tests`.
Proved red, each policy run through the real test (88 checks; each fetch policy below
swapped into an otherwise identical module, so only the policy differs):
- `--depth=200 origin <b>` (what the 21 gates ran): 32 failures, in every case but the
  missing base. HEAD was cut from 261 commits to 201, the deepened clone from 260 to 201,
  and the side branch to 103 with HEAD at 205;
- deepen a shallow clone straight away: 36 failures, the side branch cut to 112, HEAD to
  214 and the unrelated clone grown from 10 commits to 320;
- no depth, then deepen without a merge base: 30 failures, the unrelated clone grown to
  320 and the clone 340 behind to 350;
- no depth in a shallow clone: 26 failures, the unrelated clone grown to 310;
- this module as first reviewed, which refused every shallow clone and printed the
  remedy itself: 8 failures. The remedy was printed by the module in five refused shapes,
  a shallow clone that has `origin/main` was refused by the function and the command,
  and no fetch was named for a missing merge base;
- a module that fetches into `FETCH_HEAD` alone before refusing: 6 failures, from the
  object store and `FETCH_HEAD` in every refused shape and in the command;
- the sweep over `main`'s `scripts/` names exactly the 21 gates and none of the six
  `--deepen` remedies, and a planted `git --no-pager fetch --depth=200` is named;
- the shallow-clone section of `test-gate-base-unknown.py`, run against the gates as first
  reviewed: 18 failures. Fourteen JavaScript gates printed the remedy twice, and four
  Python gates captured the module's output and printed it zero times.

Negative control: a base the remote lacks still fails the fetch and leaves the clone
unchanged.

### 10. A test suite that no workflow ran (2026-12-19)

`js/search/siteSearch.test.js` shipped on 2026-10-02 with its own npm alias,
`test:site-search`, and `.claude/rules/generated-artifacts.md` names it as one of the
two validators of the header search index. No workflow ran it: `git log -S` over
`.github/workflows/`, back to the start of the history this clone holds (2026-03-01),
finds no mention before 2026-12-19. For 78 days its assertions on the engine, the
no-result reporter and the index (every indexed path is a page in the tree) guarded
nothing. It passes on `main`, so what was missing was the guard, not a fix.

*(2026-12-19)* It gates as `site_search_tests`, whole-tree, because it reads the
generated indexes and stands at zero on `main`. Proved with
`run-ci-gates.py --only site_search_tests`: 1 with the search module's second pass
removed, 1 with one row pointing at a missing page added to
`js/search/index/en.json`, 0 for a comment-only edit to the module (the negative
control), 0 on the clean tree, and 2 for a misspelt id.

A sweep of `package.json` the same day for `test:` and `check:` scripts that no
workflow runs, directly or through another script, found six more. Five are not gaps:
`check:ci-gates` is the local runner itself; `check:locale-parent-tier` is a lookup
that takes a page and a locale; `check:stranded-work-ledger` is a subset of what
`stranded-work.yml` already runs; `check:locale-library-directory` is the check
`check:library-hub` replaced on 2026-08-31, and now says it verified nothing and exits
1; and `check:search-index` is left to the nightly sitemap workflow, which regenerates
the index (as a PR gate it would fail every PR that adds or retitles a page without
regenerating it). The sixth is this entry's gap again: on 2026-12-19 no workflow ran
`test:page-infra-targets` (38 assertions, passing).

## Never assemble the gate list by hand

`npm run check:ci-gates` (`scripts/run-ci-gates.py`) parses `validate.yml`, reads the
step ids named in the final "fail the job" `if:` expression, and runs exactly those,
substituting CI's own `--base origin/<base ref>` so the diff-scoped checks resolve the
merge base CI resolves. Add a gate to the workflow and it appears there for free; make
one informational and it disappears.

**A list written out in prose drifts**, and it drifted twice: one gate was missing
from a hand-maintained list on 2026-08-13, and on 2026-08-31 a session ran a 26-check
sweep straight from the prose list, got a clean pass, and was still red in CI on
**`check:static-footer`** — a gate that list had never named. Two new pages had
shipped with an empty `<div class="footer-inner">`, i.e. no crawlable footer link
block at all. **The sweep was thorough and it was reconstructed from prose, which is
the whole failure.**

The same reasoning produced `scripts/build-gate-inventory.py`. The gate-inventory
sentence in `docs/README.md` was hand-maintained and went stale, hand-corrected on
**nine consecutive** weekly review cycles (37 → 46 → 49 against a real 54) — and by
the ninth its own text said the next recurrence should be a generator rather than
another hand-edit. It reuses `run-ci-gates.py`'s own `load_gates()`, so the inventory,
the local runner and CI can never disagree about what gates.

*(2026-11-01)* The inventory used to be one sentence inside a table cell with a
total ("blocking gates (95)"). Every PR that added a gate rewrote that same line,
so each merge left every other open gate-adding PR conflicted on `docs/README.md`
or red on this check, and fixing one re-broke the next (five open PRs at once).
It is now its own `### Gate inventory` section, one gate per line, with no total:
PRs adding different gates edit different lines and git merges them unaided
(checked with two throwaway branches). The check is still blocking.

## If a defect keeps recurring despite a green gate

Check whether the job is a **required status check** in branch protection for the
target branch. That is a repository setting, not something in this repo's tracked
files. A related case: `check_locale_spec.py` **did** error on 20 spec files and the
batch merged anyway.

## Reading a probe's result

**Never read an exit status through a pipe.** `$?` after `| head`, `| tail` or
`| grep` is the *pager's* status. That has produced a false `EXIT=0` at least four
times here — on the FAQ probe, on both saved-store probes, and on a share-core probe.
Run the command directly.

## Probe design

- **Build the probe as a real pair.** A first attempt at a locale-translation probe
  injected a different string on each side, so there was nothing to survive and it
  passed for the wrong reason.
- **Replay a real regression against a base that does not already carry it.** A
  delta-scoped gate correctly exits 0 when the defect is still live on `main`. And
  note `run-ci-gates.py` prefixes `origin/`, so `--base HEAD` silently becomes
  `origin/HEAD`.
- **Probe pages outside the branch's changed set.** A first attempt at four parity
  probes used pages the branch had already touched, where a touched sibling
  legitimately counts as the sync, and three came back exit 0 — a false green.
- **Sweep page *types*, not one page.** The 300-page share/save order bug was
  invisible on the homepage, on a library page and on the zalgo page, and only
  appeared once the sweep included a page loading both hosts.
- **Use two browser engines for a rendering question.** Chromium and Firefox drew the
  same page from the same font file differently — stem p10 50 vs 47, and a lowercase
  counter 334 vs 436, a 23% divergence in the hole a child colours in. Chromium alone
  could not have shown the defect.
- **Decode, do not look.** A QR too small to scan looks exactly like a QR.
- **Compare against a served worktree of the base commit**, not against expectation.
  That is what surfaced the latent flag-tile attach race nobody had reported.

## Why the counter has tests when most surfaces do not

It is the one surface whose entire value proposition is numerical correctness, and it
**shipped a wrong number**: one platform was billing code points while the page's own
reference table said graphemes, so 👨‍👩‍👧‍👦 cost 7 instead of 1. A visual check
cannot catch that.

Any page that *asserts facts* — limits, counts, encodings, decodes — deserves the same
treatment; a page that merely renders copy does not. See
`docs/architecture/check-surfaces.md`.

## Symbol page state check (`check:symbol-pages`)

Added 2026-10-20 after a whole-lane audit of 1,770 symbol pages. It gates the changed pages on three deterministic
defects that stood at zero after the repair pass: FAQ below the footer, a copied code point the pinned Unicode table does
not assign, and a double-escaped entity. Two heuristics (`tile-glyph-mismatch`, `alt-code-mismatch`) were measured at 13
pages, every one a legitimate mention of another character or a paired tile such as `<>`; they stay in
`audit:symbol-pages` because a gate red on them would train people to ignore it. Proof it gates: three differently shaped
broken inputs each returned 1 through `run-ci-gates.py --only symbol_pages`, a clean tree returned 0. Detector lesson: the
first FAQ check keyed on `id="faq"` and undercounted 263 pages as 79; a blind read of 38 pages found it.


## Double-escape delta check (`check:double-escape`)

Added 2026-12-07. Text escaped twice shows the reader the reference itself: `Kaomoji &amp;amp; carinhas` renders
`Kaomoji &amp; carinhas`. Two repair passes had already fixed it by hand on de, fr and nl pages; it was live again on
two pt pages, and the sweep behind this gate found four sources, not one: a page spec that stored `&amp;` in a field
its generator escapes again; the library hub builder's `decode()` in `scripts/lib/library-hub-data.js`, which knows
`&#39;` but not `&#x27;` and reads its own output, so hub cards show `d&#x27;amour` or turn a cited `&lt;` into a bare
`<` (not changed yet: the builder and the hubs it writes are one later change); a copy step that escaped text which
already was HTML (FAQ answers and taglines on ja, ko and th symbol pages); and hand edits. The same class reaches
JSON-LD, which is not HTML-decoded: `"headline": "Kuss Emoji ... Emoticons &amp; Combos"` gives a structured-data
reader the text `&amp;`. Review found a fifth writer: `scripts/fix-source-attribution.js`, which turns each Sources
link into a JSON-LD citation named after its anchor text, decoded six references, so `&rsquo;` and `&ldquo;` reached
the name as text. Its decoder now reads every numeric reference and the named references the site's citations use,
each exactly once. `&#128;` to `&#159;` give the Windows-1252 characters a browser shows (the five that have none
are left as written), and `&nbsp;` gives the no-break space `&#160;` gives. A name it does not know is left as
written, and the fixer prints a warning naming it. A `<` in a citation name is written `\u003c`, so a name
cannot close its script element.
`npm run test:source-attribution` covers the decoder and one fixer run end to end.

`scripts/lib/double_escape.py` is the one definition. It gates **two shapes**:

- an ampersand used as "and": `&amp;amp;` with whitespace on both sides, or, in a script written without spaces, a
  Han, kana, Hangul, Thai, Lao, Khmer or Myanmar letter or CJK punctuation on a side (`コピー&amp;amp;ペースト`);
- a double-escaped apostrophe or quotation mark.

It reads them in page text and in attribute values (double or single quotes). It reads them one level down (the
reference itself) in the JSON-LD fields that are plain text (`headline`, `alternativeHeadline`, `name`,
`description`, `caption`), and in every library spec field except `paragraphs` and `sources`, which the generator
emits as HTML, and `symbols`, the copy tiles, skipped as tile labels are.

A hit is a demonstration, and is not reported, when:

- it sits inside `<code>`, `<kbd>`, `<pre>` or `<samp>`;
- it is on a copy tile's label (a `symbol-tile` aria-label, or a `flag-label` that begins with the reference it
  names);
- it stands next to another reference escaped the same way;
- its sentence lists references (three or more in a run, at any escaping level);
- its own sentence names HTML, XML or an entity word BEFORE it.

Only visible text counts for the last two: not a tag, a class name, or a URL or slug inside an attribute (a URL
written out in the visible text does count). A sentence ends at `.` `!` `?` before a space, at a terminator such as
`。`, or at a tag that is not inline (a paragraph, a heading, a list item, a table cell, the block inside a card), so
text never runs from one block card or table cell into the next. Inline elements (a link, a span, an image, ruby) do
not end it, so the links of one chip row or breadcrumb read as one sentence. The same holds for a grid of cards built
only from inline elements (sibling links that each hold an image and a span, with no block inside): one card's words
can excuse the next card's hit. No page has such a grid today; a card with a block inside does not carry. Thai marks a
sentence end with a space, not a character, so a Thai block reads as one sentence, of which the last 300 characters
before the hit count.

**One generated hub finding is reported, never failed.** On a library hub (`library/index.html`,
`<locale>/library/index.html`), `scripts/build-library-hub.js` writes the text between its own markers
(`<!-- library-hub:begin (generated by scripts/build-library-hub.js) -->` and `<!-- library-hub:end -->`) from each
page's title and description. Its `decode()` reads `&#39;` and `&quot;` but leaves `&#x27;`, `&apos;`, `&#34;`,
`&#x22;` and the curly-quote references as written, then escapes the text, so a page whose description holds
`&#x27;` gives its hub card `&amp;#x27;`. The hub has to be rebuilt when a library page is added (its `--check` fails
otherwise), and the author of that change cannot fix generated output by hand. That finding, and only that one, is
printed as "generated hub card; reported, not failed"; the page the card is built from is still read on its own.
Anything else inside the block fails as on any page: an ampersand used as "and", `&amp;#39;` or `&amp;quot;`, the
same markers on a page that is not a hub, or a block opened by any other comment. Those come from the builder, its UI
strings in `data/library_hub_i18n.json` or a hand edit, and a change can fix them. The rule tells a card by the
shape of its finding, not by where the text came from, so a UI string stored with one of the references `decode()`
leaves (`&#x27;`, say) would be excused as a card too. `data/library_hub_i18n.json` holds no character reference
today; write its strings as plain text.

**A delta, not a state.** Measured over 4,993 pages and 1,766 specs with this definition: 107 findings in 27 files at
`29a1de8b67`, before the 2026-12-07 repair, none a demonstration:

- 40 in page text on 6 pages;
- 29 in the generated blocks of 4 library hubs;
- 33 in JSON-LD on 13 pages;
- 5 in 5 specs.

After the repair: 50 findings in 15 files.

- 14 in page text on 5 pages;
- the same 29 in hub cards, all of them `&amp;#x27;`, the one finding the hub rule reports and does not fail;
- 4 in JSON-LD on 3 pages;
- 3 in 3 specs.

All 50 are on pages, hubs and specs left for a later change. Main carries findings, so the gate counts, per changed
page or spec, only the findings beyond those the same file had at the merge base. A new file's baseline is empty, and
so is that of a file renamed from a path that was not the same kind of file (a draft renamed into a page); any other
renamed file keeps its old path's. This is the counting `check:tile-unicode` uses. Findings a file already had are
counted in the summary line, not printed, and never fail; `npm run audit:double-escape` lists them all and exits 0.
The gate fails closed: each of these exits 2:

- an unresolvable base or merge base;
- a failed diff;
- an unreadable file or base version, or one that is not UTF-8;
- a spec that is not JSON.

**What it does not gate, and why.**

- In page text, `&amp;lt;`, `&amp;gt;`, `&amp;nbsp;` and symbol references such as `&amp;copy;`. Counted in
  visible text outside `<code>` at `29a1de8b67`: 1,519 double-escaped references on 526 pages, 1,245 of them symbol
  references and 116 `&amp;lt;` or `&amp;gt;`. Reference pages use them on purpose in running prose in every locale
  ("In HTML, use the entity `&amp;copy;`"), and on the two less-than pages that were repaired a defect and a
  demonstration sat in one sentence. No rule over those references separates the two, so they stay a review item.
- In JSON-LD, a single reference other than the two shapes (`&gt;:(` in a description).
- FAQ answer `text` in JSON-LD. The library generator writes answers as plain text, but schema.org lets an answer
  carry HTML, and some pages write it that way. A reference there is not a finding until the site settles on one
  convention.
- An ampersand between two Latin letters (`Q&amp;amp;A`) or right after a tag.

Proof it gates (re-run 2026-12-08 on the final code) goes through `run-ci-gates.py --only double_escape`, with
the branch head as the base. Each row is one probe commit on top of it, except the two draft rows, whose base is a
probe commit that adds the draft, and the last two rows, which need no commit:

| Probe | Exit |
|---|---|
| The pt card heading replayed on a sibling page | 1 |
| `&amp;` written into a JSON-LD headline | 1 |
| Quotation marks escaped twice in a ko meta description, plus an apostrophe in a French one (three findings) | 1 |
| The `ko/symbol/hwilcheeo-giho` answer whose NEXT sentence names HTML | 1 |
| `コピー&amp;amp;ペースト` in a ja meta description | 1 |
| A tr hub heading escaped twice outside the generated block (the block's 12 pre-existing card findings counted, not failed) | 1 |
| A card with `&amp;#x27;` inside the generated block | 0 |
| An it page description with `&#x27;`, its hub rebuilt with the builder | 0 |
| A whitespace edit to a hub that already has cards with findings | 0 |
| The hub builder's `decode()` no longer reading `&amp;`, three hubs rebuilt (13 conjunctions in generated cards) | 1 |
| A de hub UI string stored as `&amp;`, the hub rebuilt | 1 |
| `&amp;#39;` and `&amp;quot;` inside a hub's generated block | 1 |
| The hub markers wrapped around a heading escaped twice on a content page | 1 |
| A comment that only looks like the opening marker, on a hub, around `&amp;#x27;` | 1 |
| A breadcrumb escaped twice after the stray ASCII quotes in `nl/symbol/aanhalingsteken`'s meta description | 1 |
| A draft that is not a page renamed into a page path | 0 |
| The same rename, with a heading escaped twice in the draft | 1 |
| A page with a finding renamed to a new slug | 0 |
| A whitespace edit to the English HTML entities page, plus a new "In HTML, escape the ampersand as `&amp;amp;`" demonstration on another page | 0 |
| The clean tree | 0 |
| A base ref that does not resolve (the gate's UNKNOWN, through the runner) | 1 |

Detector lessons:

- The first "names an entity" test matched `entit` anywhere, which is inside `identité` and `identity`, and a French
  meta description probe passed for that reason. The match is anchored to the start of a word, with a test.
- The first demonstration rule, "HTML within 300 characters on the same source line", excused a ko answer whose
  next sentence said HTML. On a hub's one-line card grid, one card's "HTML entities" would have excused the next
  card. The rule now reads only the hit's own sentence, before the hit, in visible text.
- The first hub rule excused every finding between the two markers, on any page. Breaking the builder's `&amp;`
  decoding, storing a UI string as `&amp;`, and wrapping the markers around a defect on a content page all passed.
  The rule now excuses only the references the builder's `decode()` leaves as written, in the builder's own block on
  a hub, with tests for the shapes those probes produced.
- The tag reader opened a quoted run at any quote inside a tag. A stray ASCII quote inside an attribute value then
  paired with a quote in a later tag and hid the text between from the gate (on `nl/symbol/aanhalingsteken`, two
  stretches of 23 and 101 lines of the text the gate reads). A quote now opens a run only where it starts an attribute
  value, after `=`, with a test.
- A rename was compared with its old path's findings whatever that file was, so a draft renamed into a page path was
  read as a spec and the gate ended UNKNOWN. A file renamed from another kind of path now has an empty baseline.
- Each demonstration test, in page text, in JSON-LD and in a spec, has a twin with the exemption taken away, and the
  twin must fire. Each of 35 mutations of the detector and the gate (an exemption, a rule or a fix taken out or
  changed) fails at least one test. The gate tests build a throwaway git repository, so the suite gives the same
  result wherever it runs.

## JSON-LD parse check (`check:jsonld-parse`)

Added 2026-11-07. Every script that reads JSON-LD here (`faq-schema-audit.js`, `llms-index.js`, the generators) wraps
`JSON.parse` in a try/catch and skips the block on failure, so a block that does not parse passed every structured-data
gate: none of them could see it. That is how `library/steam-symbols` shipped a FAQPage block with an unescaped `"math"`
inside a string, unreadable by any consumer, until a site-wide crawl found it (fixed in `da0a3f5ca5`).
`scripts/lib/jsonld-parse.js` is the one definition: a `<script type="application/ld+json">` whose text is empty, fails
`JSON.parse`, or parses to a bare value. The text is taken as an HTML parser hands it over (content up to the first
`</script`, no entity decoding, nothing inside an HTML comment). Backlog when it landed: 0 of 12,719 blocks on 4,894
tracked pages (test pages and `scripts/` excluded). It is still a delta gate, as specified: a changed page fails only on
an unreadable block whose text was not already unreadable on that page at the merge base (renames compared against the
old path); pre-existing failures, on changed pages and site-wide, are printed every run and never fail.

Proof it gates (`run-ci-gates.py --only jsonld_parse`): the real regression replayed (the pre-fix steam-symbols page
restored onto the fixed base) returned 1; a new `de/` page with a trailing comma, an empty block on a symbol page and a
bare-string block on a guide returned 1 with all three named; a negative control (an edited but valid block, a broken
block inside an HTML comment, a `data-type` attribute, a `text/plain` script) returned 0. Against a base that already
carries the broken page, touching it, renaming it, and touching another page each returned 0 with the failure reported.
An unresolvable base returns 2. The same pass wired `test:sitemap-images` (23 assertions, previously run by no
workflow) into the gate set: disabling its decorative-figure rule returned 1.

**Type names (added 2026-12-19).** A whole-site sweep found six library pages whose FAQ block parsed but whose
`@type` had been translated with the page: `Häufige FragenPage` (`de/library/instagram-symbole`,
`de/library/weinendes-emoji`), `Domande FrequentiPage` (`it/library/simboli-instagram`, `it/library/emoji-pianto`),
`よくある質問Page` (`ja/library/naku-emoji`) and `Veelgestelde VragenPage` (`nl/library/huil-emoji`). No consumer
recognises those types, and `faq-schema-audit.js` collects questions only from nodes typed `FAQPage` or `QAPage`,
so `check:faq-schema` had never looked at the six FAQs either: every structured-data gate was green on markup that
said nothing. With the type restored, all 26 questions are visible on their pages and no answer drifts. The
definition now also fails an `@type` that is not a string, or a string that is not a term or keyword (`FAQPage`,
`@json`) or an IRI (`https://schema.org/FAQPage`, `schema:FAQPage`, `xsd:date`); term definitions inside an inline
`@context` are skipped. It tests the shape, not the vocabulary: a translation that happens to be one ASCII word
(`Frage`) or a misspelling (`FAQpage`) still passes. Every other `@type` on the site (12,951 blocks on 4,984 pages)
already had that shape, and so did the pages added or changed by the open content PRs of the day, so the delta
and the state again agree at zero.

## Printables translation key parity (`check:printables-i18n-parity`)

The printables modules carry their own per-language UI tables (the engine's
`I18N` block read as `T.*`, `OPTIONS_I18N`, `AUDIENCE_I18N`, and in
`printPrefs.js` `CONTRAST_I18N`, `PANEL_I18N`, `SHARE_I18N` and others; 18
tables in 4 modules on 2026-11-01). Most are read as
`Object.assign({}, TABLE.en, TABLE[lang])`, so a key a language's row forgets
neither throws nor looks wrong in review: that page shows the English string.
No other gate read these tables.

`scripts/lib/printables-i18n.js` is the one definition. It sweeps every
`const NAME = { … }` literal, evaluates it in an empty VM context, and treats
an object keyed by `en` plus a registry language as a table. It classifies how
the module reads a missing row (`fallback` to English, or `gated`: no row means
the control is not mounted), compares key paths against `en` with plural-form
objects as one unit, and narrows a key to the pages that actually mount it:
the module's script tag first, then a short list of mount rules (the word
search keys need `#pt-search-input`, resolved through the engine's own `el`
map; the label maker's desk-plate keys need its chip). A rule that no longer
resolves is UNKNOWN (exit 2), as is a literal that cannot be evaluated alone.

Each gap carries its effect: `english`, `undefined`, or `optional` (every
caller tests for the key first, e.g. `if (W.sizeIs)`), and only the first two
gate. Backlog when it landed, after four `usLetter` gaps (es, fr, it, pt) were
closed with each language's own `printOpts.letter` string: one `english` gap,
the Japanese label page's print-only note (`PRINT_NOTE_I18N` has no `ja` row;
no attested Japanese string exists in the repo), and 69 `optional` word-search
and crossword hints in seven languages. Hence a delta gate.


## Printables sheet preview check (`check:printables-previews`)

**What it gates.** Every page `scripts/lib/printables_previews.py` discovers (a printables
landing or spoke, English or in one of its nine locale directories, that loads a printables
engine) carries its sheet preview: the PNG in `assets/printables-previews/` and the `<img>`
in the page's preview box. The definition is `wire-printables-previews.py --check`, so the
gate and the writer share one notion of "wired". Whole tree and state, not delta: the
backlog is zero, and a page missing its preview is the same defect whichever PR added it.

**Why.** The preview is the box's no-JavaScript content (hidden under
`@media (scripting: enabled)`, emptied by the engine before it draws), so it is what a crawler
that runs no JavaScript sees where the tool is, what `update-sitemap.js` declares for image
search, and the URL `printPrefs.sheetPreviewUrl()` gives Pin, which otherwise falls back to
the 1200x630 landscape brand card. On 2026-12-20, 24 of 392 pages had none: the four word
tools (word search, crossword, word scramble, spelling), their crossword, word-search and
scramble pages in de, es, fr, it, nl, pl and pt, and block letters in pl, pt, it and nl.
The report mode of the wiring script had failed on them for as long as they existed, and
nothing ran it. Two causes, both fixed in the same change: the capture listed only pages
that already had a PNG, so it could never take a first one, and neither the capture's
PDF buttons nor the wiring's preview boxes named the word tools' ids.

**What it does not fail.** A wired image whose markup differs from what `--write` would
write is listed as a note. Twelve locale pages carry a native alt written by hand that is
better than the generated `<H1>: <suffix>` one, and a blanket `--write` would replace it.

**What it cannot see: a preview that no longer matches the sheet.** It reads files, so a
PNG captured before an engine change passes. Measured 2026-12-20 with
`capture-printables-previews.js --all` on `main` at `0dd5f3a409`: 352 of the 368 stored
previews differ from a fresh capture, 1 is byte-identical, and 15 failed (below). About 300
differ by anti-aliasing and a re-encoded QR only; two runs of the same script differ on about
1 page in 8 for the same reason, so a byte or pixel difference is not by itself drift. The
visible changes, about 50 pages: the alphabet sets now print cut lines and a retitled header;
`fr/imprimables/prenom-a-tracer/` stored the Seyès ruling at the 2.03x scale the engine has
since fixed, where it now prints five names a row at 8 mm with the 2 cm bar; the cursive name
pages print three names a row, not two; `id/printables/huruf-bubble/`'s primary PDF is now a
name sheet, not the letter A; and all eight monogram previews still show the credit QR the
monogram deliberately stopped printing. Refreshing is `--only <slug>` per page, then a look:
the decision of which to refresh is a judgment, not a gate.

**Tools that refuse an untouched example.** Monogram and cross-stitch keep their example in
the field and `printPrefs.sampleGuard()` refuses to export it; the label maker starts empty and
asks for a name. Until 2026-12-20 the capture pressed their PDF button and got nothing ("no page
was rendered"), on all 15 such pages, so `--only` could not give a new one its first preview.
The capture now accepts the example the way a visitor would, only where those markers are up:
an `input` event on each field still holding its page value, and the page's own
`UTG_LABELS.sampleName` typed into the empty label name. All 15 capture; the sheet is each
page's own example (the labels lose the example class line, which only an untouched sheet
shows). On a page without either marker the step changes nothing in the page (it counts 0 and
does not wait). Measured on 40 such pages: old and new script wrote byte-identical files on 36,
and two runs of the new script alone differed on 5 of the same 40.

**Proof.** Exit 1 for: a new page's PNG removed; an established page's PNG removed
(`printables/bubble-letters/`, outside the changed set); the `<img>` stripped from an
established page; a preview box id renamed; a new engine page with no preview. Exit 0 for
the same page with its alt rewritten by hand. Exit 2 when discovery returns no page.
`python3 scripts/run-ci-gates.py --only printables_previews`: 1 on `main`'s pages at
`0dd5f3a409` (24 errors), 0 on the branch, 2 for a misspelt id.

## Link reachability (`check:link-reachability`)

Added 2026-11-01. A static link-graph walk from `/` that morning found 23
indexable sitemap pages no chain of links reached: the 9 `/hi/` pages, the 3
`/uk/` pages, four ko tool pages, `/de/nickname-generator/` and six pl/sv/zh-tw
Unicode 18 updates. Every gate was green. The inbound-link checks that existed
are lane-scoped (`validate_library_pages.py` for symbol spokes,
`check:library-hub-coverage` for hubs) and ask "does anything link this page?",
which an **island** passes: `/ko/araecheomja-byeonhwan/` and
`/ko/wicheomja-byeonhwan/` link each other and nothing reachable links either.
Reachability from `/` subsumes the zero-inbound orphan, so one rule covers both.

`scripts/lib/link-graph.js` is the one definition. A link is a static
`<a href>`, header, footer, breadcrumb and language switcher included;
hreflang, `sitemap.xml`, `llms.txt`, and anything in a script, style, template
or comment are not, and a `nofollow` page donates nothing. Static HTML is the
measure because the site has no runtime language menu and `header.js`'s
injected nav reaches no page the static graph misses. Each href is followed
through a model of Cloudflare Pages: `_redirects` first (parsed by
`redirects-parse.js`, static sources exact and slash-sensitive, splats in order,
applied even where a file exists), then `X/index.html` at `/X/` with `/X` and
`/X/index.html` 308ing there. The page set is the sitemap's own
(`update-sitemap.js` exports its `EXCLUDED_FOLDERS` and `NOINDEX_RE`); the audit
cross-checks it against `sitemap.xml` and matched it exactly (4,885).

It reproduced the 23 on the tree before #1174 and found **12** on `main` after
it, in 7 groups. Some stand deliberately, so the gate is a **delta**: a page
fails when the branch adds it (or removes its `noindex`), changes it visibly
(`content-significance.js`'s definition, so a static-footer rebuild or a
punctuation sweep never drags the backlog into an unrelated PR), or strands it
(reachable at the merge base, not on the branch). Pre-existing islands print on
every run. For a stranded page it names the merge base's route and the first
hop the branch removed. `data/link_reachability_exceptions.json` ships empty.

Proof it gates, each a worktree off the gate commit against `origin/main`:

| probe | shape | exit |
|---|---|---|
| revert `03ca80c5c` (HI in the tr/ja/zh-tw switchers) | a whole locale stranded by removed links; "broken here: /tr/ no longer links /hi/" | 1 (9 pages, one group) |
| revert `5b71b1107` (sv dirham update link) | a two-page `updates/` island cut off five hops down | 1 (2 pages) |
| two new ko pages that link only each other | an island added in one PR | 1 |
| visible `<h1>` edit to `/uk/nevydymyi-tekst/` | editing a page already in an island | 1 |
| two new pages linked from `/ko/` through a `_redirects` rule and a slashless href | negative control, and the redirect model | 0 |
| static-footer-only edit to `/uk/` | negative control: chrome is not a change | 0 |
| the `<h1>` probe with a ledger entry | ledger path | 1 → 0 |
| unparseable ledger; unresolvable base | UNKNOWN | 2 |

`run-ci-gates.py --only link_reachability` returned 1 on the HI and new-island
probes and 0 on the negative control and the clean branch. Three mutations of
the library (slash-insensitive rule matching, links inside `<script>` counted,
`noindex` pages counted as targets) each turned `test:link-graph` red.

## Research dataset check (`check:research-datasets`)

Added 2026-12-20. Every study under `/research/` publishes its data files, and a
dataset search engine finds them only through schema.org `Dataset` markup. Google's
Dataset documentation marks two properties as required, `name` and a `description`
of 50 to 5,000 characters, and says a page must include them to be eligible. On
`main` that day three studies declared a `Dataset` (nested in the `Article` as
`isBasedOn`) with no `description`, and five declared none, so none of the eight
could be listed. Every gate was green: `check:jsonld-parse` asks only whether a
block parses.

`scripts/lib/research-datasets.js` is the one definition. A study page is
`research/<slug>/index.html`; its data files are the links a reader sees (scripts
and comments stripped) to `/research/<slug>/data/` with a data extension (`.csv`,
`.csv.gz`, `.json`, `.jsonl`, `.tsv`, `.zip`), except anything under `data/scripts/`,
which holds code and its package manifests. Defects: a study that shows data files
and declares no `Dataset`; a `Dataset` anywhere on the site with no `name`, a
`description` outside 50 to 5,000 characters, or markup or a character reference
in either; a `url` that is not the page's canonical address, or whose fragment
names no element; a `distribution` entry that is not a `DataDownload`, names a file
that is not tracked, or carries a format that does not match its extension; and a
data file the page shows that no `DataDownload` lists. Where the `Dataset` sits
(top level, or nested) is not a defect, because the documentation does not say.

It is a **state** check on the whole tree, not a delta: the site stood at zero
once the eight studies were fixed, there are only eight study pages, and a study
can drift without its markup being touched (a data table that gains a file). It
exits 2 when the tree cannot be listed, holds no study page, or a block on a
checked page does not parse.

The fix gave each study a top-level `Dataset` block (`@id` `<page>#dataset`,
referenced from the `Article`'s `isBasedOn`) whose description is the study's
title, its summary and its own data table, file by file, in plain characters
(636 to 2,331 characters). The three existing names and the unicode study's six
downloads and `temporalCoverage` were kept. No `license` was added: no study page
states a data licence, and choosing one is the owner's decision. The study PDFs
were not rebuilt: they print the page body, and the markup sits in `<head>`.

Proof it gates (`run-ci-gates.py --only research_datasets`): `main`'s eight
study pages restored onto the branch returned 1 with 28 defects named; the fixed
pages returned 0. `test:research-datasets` (24 cases on scratch repositories)
covers fifteen defect shapes, five negative controls (a study with no data links,
a valid nested `Dataset`, code under `data/scripts/`, a data link inside a comment
or a script, a gzip file) and three UNKNOWN cases. Four mutations (the description
rule, the missing-Dataset rule, the `data/scripts/` exclusion, and exit 2 turned
into 0) each turned it red.


## 320px overflow cases (`check:runtime-smoke`, 12a)

The smoke check only measured overflow at 390px, so the 320px fixes of
2026-12-31 (PR #1366) had nothing holding them. Case 12a loads one page per
shared thing that was too wide, at 320px on a layout that cannot grow, and
requires that thing to be rendered before it compares widths, so a missing page
or an empty render cannot read as "fits".

Proof it fails: with the three stylesheets of that fix reversed, six of the seven
pages went red (322px to 414px wide); the homepage stayed green and is there as
the main tool, not as a replay. A forced 400px select, a hidden footer and a
removed page each turned their row red. The restored tree passed 14 of 14.
The block takes about 7 seconds.
