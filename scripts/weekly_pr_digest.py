#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Weekly PR digest generator.

Reads a JSON array of merged pull requests (as produced by
`gh pr list --json number,title,url,mergedAt,labels,files,changedFiles`) on **stdin** and
writes a markdown digest that classifies each PR into an infrastructure
**lane** by its changed file paths. The digest is the deterministic input the
weekly infrastructure review consumes (see docs/README.md →
"Weekly infrastructure review").

Reading PRs from stdin (rather than calling the API directly) keeps this script
network-free and unit-testable with a fixture.

Usage:
    gh pr list --base main --state merged \
        --search "merged:>=2026-06-10" \
        --json number,title,url,mergedAt,labels,files --limit 200 \
      | python3 scripts/weekly_pr_digest.py --since 2026-06-10 --until 2026-06-17 \
      > docs/infra-review/2026-06-17.md
"""

import argparse
import datetime as dt
import json
import re
import sys

# Path-prefix → lane. Ordered: the FIRST matching rule wins, so put the more
# specific prefixes before generic ones. Lanes mirror docs/README.md.
LANE_RULES = [
    ("library/", "Library pages"),
    ("symbol/", "Symbol pages"),
    ("category/", "Category pages"),
    ("answers/", "Answer pages"),
    ("usecase/", "Usecase pages"),
    ("guide/", "Guide pages"),
    ("learn/", "Learn"),
    ("research/", "Research"),
    # Tool comparisons, each resting on a /research/ study (the "Compare" row
    # of docs/README.md's page-type table, added 2026-09-29). Its first PR
    # (#973) read as Unclassified; see Known gaps #25.
    ("compare/", "Compare pages"),
    ("printables/", "Printables"),
    ("events/", "Events"),
    ("updates/", "Updates"),
    ("curved-text/", "Visual & printable assets"),
    # Root-level site-wide pages (homepage, legal, 404, site icons) — no
    # dedicated page-type namespace; see docs/README.md Known gaps.
    ("index.html", "Root pages"),
    ("_root.html", "Root pages"),
    ("404.html", "Root pages"),
    ("about/", "Root pages"),
    ("contact/", "Root pages"),
    ("privacy/", "Root pages"),
    ("terms/", "Root pages"),
    ("favicon.ico", "Root pages"),
    ("apple-touch-icon.png", "Root pages"),
    ("discord/", "Platform pages"),
    ("facebook/", "Platform pages"),
    ("instagram/", "Platform pages"),
    ("linkedin/", "Platform pages"),
    ("pinterest/", "Platform pages"),
    ("snapchat/", "Platform pages"),
    ("telegram/", "Platform pages"),
    ("threads/", "Platform pages"),
    ("tiktok/", "Platform pages"),
    ("whatsapp/", "Platform pages"),
    ("x/", "Platform pages"),
    ("youtube/", "Platform pages"),
    ("roblox/", "Platform pages"),
    # Root-level single-purpose tool pages (WebApplication, same pattern as
    # /category/ generators, just hosted at the repo root) — added one at a
    # time as they appear; see docs/README.md Known gaps.
    ("ascii-art-generator/", "Category pages"),
    ("ascii-converter/", "Category pages"),
    ("letters-to-numbers/", "Category pages"),
    ("image-to-ascii/", "Category pages"),
    ("kaomoji-dictionary/", "Category pages"),
    ("kaomoji-generator/", "Category pages"),
    ("character-counter/", "Category pages"),
    ("hiragana-chart/", "Category pages"),
    ("katakana-chart/", "Category pages"),
    ("calligraphy/", "Category pages"),
    ("fancy-letters/", "Category pages"),
    ("ai-writing-footprint-checker/", "Category pages"),
    ("embed/", "Image backlinks"),
    ("assets/", "Image SEO"),
    # CI audit-artifact output (css-audit.yml uploads reports/ as an
    # artifact, but PRs also commit it directly — see docs/README.md
    # "CSS audit" operational track).
    ("reports/", "CSS audit"),
    ("data/", "Data / backlog"),
    (".github/workflows/", "CI / automation"),
    # The repo's own Claude Code layer: path-scoped rules, skills, hooks and
    # settings (.claude/), and the routine prompts kept beside them
    # (.github/prompts/, e.g. the weekly report card routine). Process
    # infrastructure, not a page type; see Known gaps #17 and #25.
    (".claude/", "Repo-scoped Claude Code config"),
    (".github/prompts/", "Repo-scoped Claude Code config"),
    ("scripts/", "Scripts / tooling"),
    ("docs/", "Docs"),
    ("CLAUDE.md", "Docs"),
    ("README", "Docs"),  # README.md + locale variants (README.<lang>.md)
    ("style.css", "Styling"),
    ("symbol-explorer", "Symbol explorer"),
    ("renderer.js", "Core JS"),
    ("styles.js", "Core JS"),
    ("script.js", "Core JS"),
    ("header.js", "Core JS"),
    ("footer.js", "Core JS"),
    ("fonts.json", "Core JS"),
    ("gothic-tools.js", "Core JS"),
    ("accent-notice.js", "Core JS"),
    ("i18n.js", "Core JS"),
    ("decorators.js", "Core JS"),
    ("ads.txt", "Ads / monetization"),
    (".gitignore", "CI / automation"),
    # Visual/printable output modules (must precede the generic "js/" rule).
    ("js/curved/", "Visual & printable assets"),
    ("js/bubble/", "Visual & printable assets"),
    ("js/cursive/", "Visual & printable assets"),
    ("js/", "Core JS"),
    ("package.json", "Scripts / tooling"),
    ("sitemap.xml", "SEO / sitemap"),
    ("robots.txt", "SEO / sitemap"),
    ("_redirects", "Routing"),
    ("_routes.json", "Routing"),
    ("_headers", "Routing"),
    ("functions/", "Routing"),
    ("locales/", "i18n"),
]

# Root-level files matched by their WHOLE name, not as a prefix. Every
# LANE_RULES entry is a prefix, so a `404.js` entry there would also place
# `404.json` or `404.js.map`, and a stray sibling would lose the Unclassified
# signal. The older root-file entries in LANE_RULES stay prefixes on purpose:
# `README` places README.<lang>.md and `symbol-explorer` places its .js and
# .css. Added 2026-12-08 for files the weekly reviews kept listing as
# Unclassified (docs/README.md, Known gaps #21, #24-#26), plus the three
# tracked root files no rule placed yet (`logo.png`, `404.css`,
# `.tweet-queue-state.json`).
ROOT_FILE_LANES = {
    # The root of the generated llms.txt tree (npm run build:llms). Its
    # per-locale and per-section files already match a locale or lane
    # prefix; the root file read as Unclassified on six PRs in its first
    # week and on 21 in its third. Known gaps #24.
    "llms.txt": "SEO / sitemap",
    "reportcard.md": "Docs",                  # the public report card; #25
    "404.js": "Core JS",                      # the 404 page's own script; #21
    "404.css": "Styling",
    "decorations-showcase.js": "Core JS",     # #26
    "logo.png": "Root pages",
    "package-lock.json": "Scripts / tooling",  # #26
    # State file of the (paused) tweet-queue workflow, written by its runs.
    ".tweet-queue-state.json": "CI / automation",
}

# Locale directories (`fr/`, `zh-tw/`, ...) used to be enumerated here one at
# a time, and a new locale launch reliably showed up as Unclassified until
# someone patched this list by hand — five consecutive weekly reviews
# (2026-07-10, -11, -18, -22, -25) flagged the exact same recurring cost
# before this pattern rule replaced the enumeration (2026-08-01). Any
# two-letter or `xx-xx` top-level directory is treated as a locale UNLESS a
# more specific rule above already claimed it — `classify_paths` only
# consults this after the LANE_RULES loop finds no match, so a real
# non-locale two-letter directory (currently just `js/`, claimed by the
# "Core JS" rule above) is never miscaptured.
LOCALE_DIR_RE = re.compile(r"^[a-z]{2}(-[a-z]{2})?/")

# Search-engine site-ownership verification stub files, dropped at the repo
# root by each engine's HTML-file-upload method (Google, Naver, Yandex, ...).
# First seen 2026-08-22: `naverfc08aab480545cfd1d61489b3536a5e6.html` (PR
# #793) surfaced as this week's only Unclassified signal. These aren't a new
# lane — they're the same "Root pages" bucket as favicon.ico/robots.txt, just
# with an engine-generated filename instead of an enumerable one, so a
# pattern rule (not another one-off entry per engine) is the fix — same
# reasoning as LOCALE_DIR_RE below. See docs/README.md's "Search-engine
# webmaster verification" operational-tracks row.
#
# Widened 2026-12-08 for the stub shapes that read as Unclassified on review
# after review (Known gaps #22, #26, #30), and narrowed in the same change so
# that an ordinary root file still raises the signal. An engine's token is
# random, so it switches between a letter and a digit again and again. A
# word, a number, a date, or a word plus a date or timestamp switches twice
# at most (`backup20261208120000`, `08dec2026`, `2026abcdef1234`), so every
# token must switch at least three times. One alternation per shape, root
# level only:
#   1. engine prefix + a hex token of 12 or more, `.html`: `naver<hex>`,
#      `google<hex>`, `yandex_<hex>` (`yandex_aa326290e0338f4f.html` is in
#      this repo's history). The lookahead/backreference pair takes the whole
#      run of lowercase letters as the prefix and never hands letters back,
#      so a word ending in a-f ("code") cannot lend them to the token.
#   2. a bare hex token of 8 or more, `.html` or `.txt`: the IndexNow key
#      (`ad9fa…c4.txt`, PR #885) and Petal Search (`ff044916b7.txt` /
#      `.html`, PRs #1195 and #1197).
#   3. a hyphenated engine prefix + a token of 24 or more holding a lowercase
#      letter and a capital, `.html` or `.txt`: Seznam
#      (`seznam-wmt-<32 characters>.txt`, PR #1005). An ISO timestamp
#      (`20261208T120000Z`) holds no lowercase letter.
# What still passes is a name that looks random (`a1b2c3d4.txt`), or a
# hyphenated name ending in a CamelCase run of 24 or more that switches
# three times (`notes-ReleaseNotesVersion2026Q4Final.txt`). A real token can
# also fall short and read Unclassified, which errs toward the signal: about
# one random 10-character hex token in 7, one 16-character token in 74, one
# 32-character mixed-case token in 32. A token whose leading a-f letters
# join the prefix in shape 1 can fall short of 12 the same way.
_HEX_SWITCHES = r"(?=(?:[0-9a-f]*?(?:[a-f](?=[0-9])|[0-9](?=[a-f]))){3})"
_MIXED_SWITCHES = r"(?=(?:[A-Za-z0-9]*?(?:[A-Za-z](?=[0-9])|[0-9](?=[A-Za-z]))){3})"
ROOT_VERIFICATION_RE = re.compile(
    r"^(?:"
    r"(?=(?P<engine>[a-z]+))(?P=engine)_?" + _HEX_SWITCHES + r"[0-9a-f]{12,}\.html"
    r"|" + _HEX_SWITCHES + r"[0-9a-f]{8,}\.(?:html|txt)"
    r"|[a-z]+(?:-[a-z]+)*-(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*[A-Z])"
    + _MIXED_SWITCHES + r"[A-Za-z0-9]{24,}\.(?:html|txt)"
    r")$"
)

# Zero-dependency unit tests that sit at the repo root beside the module they
# test (`header.test.js`, `renderer.case.test.js`, `accent-notice.test.html`,
# `script.coverage-line.test.js`, ...). A test inherits the lane of the module
# named by its first dotted part (`renderer.case.test.js` -> `renderer.js`).
# Before this rule each new root test read as Unclassified (Known gaps #18,
# #26) because exact-prefix rules such as `header.js` never match
# `header.test.js`. A test whose module has no rule stays Unclassified, so the
# signal for a genuinely new root module survives. Only `.test.js` and
# `.test.html` qualify, the two kinds the root holds: a root `.test.py` would
# not belong to `<module>.js`, so it stays a signal.
ROOT_TEST_RE = re.compile(
    r"^([A-Za-z0-9_-]+)(?:\.[A-Za-z0-9_-]+)*\.test\.(?:js|html)$"
)

# A lane label used when no rule matched any of a PR's files. These are the
# signal the review is looking for: work that doesn't fit a known lane.
UNCLASSIFIED = "Unclassified — possible new lane (signal!)"

# A PR whose input carried no file list at all: a merge with no net diff
# (#1200 merged that way, Known gaps #30), or a list the API did not return.
# It cannot be a new lane, so it gets its own label and its own note rather
# than the Unclassified flag with no path behind it.
NO_FILES = "No files reported"


def _rule_lane(path):
    """The lane of an exact ROOT_FILE_LANES name, else of the first LANE_RULES
    prefix `path` starts with, else None."""
    if path in ROOT_FILE_LANES:
        return ROOT_FILE_LANES[path]
    for prefix, lane in LANE_RULES:
        if path.startswith(prefix):
            return lane
    return None


def classify_path(p):
    """Return the lane of one file path, or UNCLASSIFIED."""
    matched = _rule_lane(p)
    if not matched and LOCALE_DIR_RE.match(p):
        matched = "i18n"
    if not matched and "/" not in p and ROOT_VERIFICATION_RE.match(p):
        matched = "Root pages"
    if not matched and "/" not in p:
        m = ROOT_TEST_RE.match(p)
        if m:
            matched = _rule_lane(m.group(1) + ".js")
    return matched if matched else UNCLASSIFIED


def classify_paths(paths):
    """Return the set of lanes a list of file paths touches."""
    # If a PR touched real lanes *and* something unclassified, keep both — the
    # unclassified part is still a signal worth surfacing.
    return {classify_path(p) for p in paths}


def unclassified_paths(paths):
    """The paths no rule placed, in input order: what a reviewer must look at."""
    return [p for p in paths if classify_path(p) == UNCLASSIFIED]


# How many unclassified paths one PR's entry lists before summarising the rest.
UNCLASSIFIED_LIST_CAP = 10


def pr_files(pr):
    """Extract changed file paths from a gh PR json object (tolerant of shape)."""
    files = pr.get("files") or []
    out = []
    for f in files:
        if isinstance(f, str):
            out.append(f)
        elif isinstance(f, dict):
            path = f.get("path") or f.get("filename")
            if path:
                out.append(path)
    return out


def build_digest(prs, since, until):
    lines = []
    lines.append(f"# Weekly PR digest — {since} → {until}")
    lines.append("")
    lines.append(
        "Auto-generated by `scripts/weekly_pr_digest.py` "
        "(workflow: `.github/workflows/weekly-pr-digest.yml`). "
        "Input for the [weekly infrastructure review](../README.md#weekly-infrastructure-review)."
    )
    lines.append("")

    if not prs:
        lines.append("_No PRs merged to `main` in this window._")
        lines.append("")
        return "\n".join(lines)

    # Group PRs by lane.
    by_lane = {}
    for pr in prs:
        lanes = classify_paths(pr_files(pr)) or {NO_FILES}
        for lane in lanes:
            by_lane.setdefault(lane, []).append(pr)

    # Summary table (lanes by PR count), unclassified last but highlighted.
    lines.append("## Lanes touched this week")
    lines.append("")
    lines.append("| Lane | PRs |")
    lines.append("|---|---|")
    last = {NO_FILES: 1, UNCLASSIFIED: 2}
    ordered = sorted(
        by_lane.items(),
        key=lambda kv: (last.get(kv[0], 0), -len(kv[1]), kv[0]),
    )
    for lane, items in ordered:
        lines.append(f"| {lane} | {len(items)} |")
    lines.append("")

    if UNCLASSIFIED in by_lane:
        lines.append(
            f"> ⚠️ **{len(by_lane[UNCLASSIFIED])} PR(s) didn't map to a known "
            "lane.** Review these first — they may signal an emerging lane that "
            "belongs in `docs/README.md`."
        )
        lines.append("")
    if NO_FILES in by_lane:
        nums = ", ".join(f"#{p.get('number', '?')}" for p in
                         sorted(by_lane[NO_FILES], key=lambda p: p.get("number", 0)))
        lines.append(
            f"> **{len(by_lane[NO_FILES])} PR(s) reported no changed files** "
            f"({nums}): a merge with no net diff, or a file list the input did "
            "not carry. Not counted as a new lane; check them by hand."
        )
        lines.append("")

    # Per-PR detail.
    lines.append("## Merged PRs")
    lines.append("")
    for pr in sorted(prs, key=lambda p: p.get("number", 0)):
        num = pr.get("number", "?")
        title = pr.get("title", "(no title)")
        url = pr.get("url", "")
        lanes = sorted(classify_paths(pr_files(pr)) or {NO_FILES})
        files = pr_files(pr)
        head = f"- **#{num}** [{title}]({url})" if url else f"- **#{num}** {title}"
        lines.append(head)
        lines.append(f"  - Lanes: {', '.join(lanes)}")
        total = pr.get("changedFiles") or 0
        if total > len(files):
            lines.append(f"  - Files: {total} changed (only {len(files)} listed: lanes may be missing)")
        else:
            lines.append(f"  - Files: {len(files)} changed")
        # Name the paths behind an Unclassified flag. Until 2026-12-08 the
        # digest gave only the lane, so every weekly review rebuilt each PR's
        # file list by hand to find the one path that tripped it.
        stray = unclassified_paths(files)
        if stray:
            shown = ", ".join(f"`{p}`" for p in stray[:UNCLASSIFIED_LIST_CAP])
            more = len(stray) - UNCLASSIFIED_LIST_CAP
            if more > 0:
                shown += f" (+{more} more)"
            lines.append(f"  - Unclassified paths: {shown}")
        lines.append("")

    lines.append("## Review checklist")
    lines.append("")
    lines.append(
        "1. For each **Unclassified** PR: is this a new lane, or a path the "
        "classifier should learn? Update `docs/README.md` and/or `LANE_RULES` "
        "(`ROOT_FILE_LANES` for a single root file)."
    )
    lines.append(
        "2. Did any PR close a gap in `docs/README.md` → Known gaps? Tick it off."
    )
    lines.append(
        "3. Any manual work recurring 3+ weeks? Flag it to systematize."
    )
    lines.append("")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    today = dt.date.today()
    ap.add_argument("--since", default=str(today - dt.timedelta(days=7)))
    ap.add_argument("--until", default=str(today))
    args = ap.parse_args(argv)

    raw = sys.stdin.read().strip()
    prs = json.loads(raw) if raw else []
    if not isinstance(prs, list):
        sys.stderr.write("[error] expected a JSON array of PRs on stdin\n")
        return 1

    sys.stdout.write(build_digest(prs, args.since, args.until))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
