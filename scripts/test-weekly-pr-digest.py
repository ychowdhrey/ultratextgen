#!/usr/bin/env python3
"""Tests for scripts/weekly_pr_digest.py: the lane classifier behind the weekly digest.

The digest flags a merged PR "Unclassified - possible new lane (signal!)" when a path
matches no rule, and the weekly infrastructure review reads that flag first. From
2026-09 to 2026-12 the flag fired on paths that were never a new lane: the root
`llms.txt`, the `.claude/` tree, `reportcard.md`, root `*.test.js` files and three
verification-stub shapes (docs/README.md, Known gaps #17, #18, #21, #22, #24-#26, #30).
Replayed over the 317 PRs merged 2026-09-26..2026-12-08, 132 carried such a path; with
the rules pinned here, none does. Ten consecutive reviews re-listed them by hand.

What is pinned:
  1. each of those paths now lands in a named lane;
  2. existing rules keep their lanes (no rule added here shadows an older one);
  3. a genuinely new path still reads Unclassified, so the signal survives: no
     catch-all, a root test whose module has no rule stays Unclassified, and the new
     exact rules (`llms.txt`, `reportcard.md`, `compare/`) do not swallow siblings;
  4. the digest names the paths behind each Unclassified flag;
  5. the CLI: an empty input renders "no PRs", a non-array input exits 1.

The cases are fixtures, not a scan of the tree: a PR that adds a genuinely new lane
must not fail CI. That is what the weekly review is for.

No dependencies, no test runner:
    python3 scripts/test-weekly-pr-digest.py          (exit 1 on any failure)
"""
import importlib.util
import json
import pathlib
import subprocess
import sys

REPO = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = REPO / 'scripts' / 'weekly_pr_digest.py'

FAILS = []
CHECKS = [0]


def expect(cond, msg, detail=''):
    CHECKS[0] += 1
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        FAILS.append(msg)
        if detail:
            print('       ' + str(detail).strip().replace('\n', '\n       ')[:1200])


def load():
    spec = importlib.util.spec_from_file_location('weekly_pr_digest', SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# 1. Paths the classifier used to miss, with the lane each belongs to.
NEWLY_PLACED = [
    ('llms.txt', 'SEO / sitemap'),                                   # gap #24
    ('.claude/rules/css.md', 'Repo-scoped Claude Code config'),      # gap #17, #25
    ('.claude/skills/steward/SKILL.md', 'Repo-scoped Claude Code config'),
    ('.claude/hooks/warn-untracked-work.sh', 'Repo-scoped Claude Code config'),
    ('.claude/settings.json', 'Repo-scoped Claude Code config'),
    ('.github/prompts/reportcard-weekly.md', 'Repo-scoped Claude Code config'),  # gap #25
    ('reportcard.md', 'Docs'),                                       # gap #25
    ('compare/zalgo-generators/index.html', 'Compare pages'),        # gap #25
    ('ai-writing-footprint-checker/index.html', 'Category pages'),   # review of 2026-10-17
    ('header.test.js', 'Core JS'),                                   # gap #18
    ('i18n.test.js', 'Core JS'),
    ('accent-notice.test.html', 'Core JS'),                          # gap #18
    ('renderer.case.test.js', 'Core JS'),                            # gap #26
    ('renderer.unicode.test.js', 'Core JS'),
    ('script.coverage-line.test.js', 'Core JS'),                     # review of 2026-11-28
    ('script.format-marks.test.js', 'Core JS'),
    ('404.js', 'Core JS'),                                           # gap #21
    ('decorations-showcase.js', 'Core JS'),                          # gap #26
    ('404.css', 'Styling'),
    ('logo.png', 'Root pages'),
    ('package-lock.json', 'Scripts / tooling'),                      # gap #26
    ('.tweet-queue-state.json', 'CI / automation'),
    # verification stubs, one per shape
    ('naverfc08aab480545cfd1d61489b3536a5e6.html', 'Root pages'),    # the original shape
    ('ad9fa2628bb77566a98c808d72c720c4.txt', 'Root pages'),          # IndexNow key, gap #22
    ('ff044916b7.txt', 'Root pages'),                                # Petal Search, gap #30
    ('ff044916b7.html', 'Root pages'),
    ('seznam-wmt-OYYRrpCRT8ceh7oE7zNlN8u55zXFZyEW.txt', 'Root pages'),  # gap #26
    ('google0123456789abcdef.html', 'Root pages'),
    ('yandex_0123456789abcdef.html', 'Root pages'),
]

# 2. Paths older rules already placed: they must keep their lanes.
UNCHANGED = [
    ('library/arrow-symbols/index.html', 'Library pages'),
    ('symbol/heart/index.html', 'Symbol pages'),
    ('research/emoji-name-drift/index.html', 'Research'),
    ('printables/block-letters/index.html', 'Printables'),
    ('fr/llms.txt', 'i18n'),
    ('zh-tw/library/ascii-biao/index.html', 'i18n'),
    ('kk/index.html', 'i18n'),
    ('js/curved/curvedText.js', 'Visual & printable assets'),
    ('js/counter/counterRules.test.js', 'Core JS'),
    ('usecase/zalgo-text/zalgo-text.test.js', 'Usecase pages'),
    ('x/character-counter/index.html', 'Platform pages'),
    ('character-counter/sms/index.html', 'Category pages'),
    ('scripts/weekly_pr_digest.py', 'Scripts / tooling'),
    ('.github/workflows/validate.yml', 'CI / automation'),
    ('docs/README.md', 'Docs'),
    ('README.ko.md', 'Docs'),
    ('CLAUDE.md', 'Docs'),
    ('sitemap.xml', 'SEO / sitemap'),
    ('robots.txt', 'SEO / sitemap'),
    ('ads.txt', 'Ads / monetization'),
    ('symbol-explorer.css', 'Symbol explorer'),
    ('style.css', 'Styling'),
    ('header.js', 'Core JS'),
    ('package.json', 'Scripts / tooling'),
    ('data/canonical_intents.json', 'Data / backlog'),
    ('functions/_middleware.js', 'Routing'),
    ('locales/de.json', 'i18n'),
    ('index.html', 'Root pages'),
    ('reports/css-audit.md', 'CSS audit'),
]

# 3. Paths that must still raise the signal.
STILL_SIGNAL = [
    'newlane/index.html',                # an unknown top-level directory
    'brand-new-module.js',               # an unknown root module
    'brand-new-module.test.js',          # a root test whose module has no rule
    '.github/ISSUE_TEMPLATE/bug.md',     # no catch-all for .github/
    'notes.txt',                         # a root .txt that is not a stub shape
    'ffff.html',                         # too short to be a hex stub
    'deploy-2026.txt',                   # a hyphenated name without a long token
    'compare.js',                        # `compare/` does not swallow a root file
    'llms-full.txt',                     # `llms.txt` is exact
    'reportcard-2027.md',                # `reportcard.md` is exact
]


def lane_of(mod, path):
    """One path's lane, through classify_paths so an older classifier replays too."""
    lanes = mod.classify_paths([path])
    return next(iter(lanes)) if len(lanes) == 1 else lanes


def classification_cases(mod):
    print('classification')
    for path, lane in NEWLY_PLACED:
        got = lane_of(mod, path)
        expect(got == lane, f'{path} -> {lane}', got)
    for path, lane in UNCHANGED:
        got = lane_of(mod, path)
        expect(got == lane, f'{path} keeps {lane}', got)
    for path in STILL_SIGNAL:
        got = lane_of(mod, path)
        expect(got == mod.UNCLASSIFIED, f'{path} still reads Unclassified', got)
    # classify_paths keeps both halves of a mixed PR.
    lanes = mod.classify_paths(['llms.txt', 'newlane/index.html'])
    expect(lanes == {'SEO / sitemap', mod.UNCLASSIFIED},
           'a mixed PR keeps its real lane and its Unclassified signal', lanes)
    helper = getattr(mod, 'unclassified_paths', None)
    expect(callable(helper) and
           helper(['llms.txt', 'newlane/a.html', 'docs/x.md', 'newlane/b.html'])
           == ['newlane/a.html', 'newlane/b.html'],
           'unclassified_paths returns only the unplaced paths, in order')


def pr(number, files, title='t'):
    return {'number': number, 'title': title, 'url': f'https://example.invalid/pull/{number}',
            'files': [{'path': f} for f in files]}


def digest_cases(mod):
    print('digest')
    prs = [
        pr(1, ['llms.txt', 'newlane/a.html', 'newlane/b.html']),
        pr(2, ['library/x/index.html', 'header.test.js']),
        pr(3, [f'novel/{i:02d}.html' for i in range(12)]),
    ]
    out = mod.build_digest(prs, '2026-12-01', '2026-12-08')
    expect('Unclassified paths: `newlane/a.html`, `newlane/b.html`' in out,
           'a flagged PR names the paths behind its flag', out)
    expect('`llms.txt`' not in out.split('**#1**')[1].split('**#2**')[0],
           'a placed path is not listed as unclassified')
    entry2 = out.split('**#2**')[1].split('**#3**')[0]
    expect('Unclassified paths' not in entry2,
           'a fully placed PR carries no Unclassified-paths line', entry2)
    expect('(+2 more)' in out and '`novel/09.html`' in out and '`novel/10.html`' not in out,
           'a long list stops at the cap and counts the rest', out)
    expect("2 PR(s) didn't map to a known lane" in out,
           'the banner counts the flagged PRs', out)
    clean = mod.build_digest([pr(4, ['docs/README.md'])], '2026-12-01', '2026-12-08')
    expect("didn't map to a known lane" not in clean and 'Unclassified paths' not in clean,
           'a week with nothing unplaced shows no banner and no list', clean)
    # gh's own shape (files as {"path": ...}) and the REST shape ({"filename": ...}).
    rest = {'number': 5, 'title': 'r', 'files': [{'filename': 'reportcard.md'}]}
    expect(mod.classify_paths(mod.pr_files(rest)) == {'Docs'},
           'REST-shaped file entries ({"filename"}) are read too')


def cli_cases():
    print('cli')
    empty = subprocess.run([sys.executable, str(SCRIPT), '--since', '2026-12-01',
                            '--until', '2026-12-08'], input='', capture_output=True,
                           text=True, cwd=REPO)
    expect(empty.returncode == 0 and 'No PRs merged' in empty.stdout,
           'empty input renders the no-PR digest, exit 0',
           f'exit {empty.returncode}\n{empty.stdout}{empty.stderr}')
    bad = subprocess.run([sys.executable, str(SCRIPT)], input=json.dumps({'not': 'a list'}),
                         capture_output=True, text=True, cwd=REPO)
    expect(bad.returncode == 1, 'a non-array input exits 1',
           f'exit {bad.returncode}\n{bad.stdout}{bad.stderr}')
    one = subprocess.run([sys.executable, str(SCRIPT)],
                         input=json.dumps([pr(6, ['brand-new-module.js'])]),
                         capture_output=True, text=True, cwd=REPO)
    expect(one.returncode == 0 and 'Unclassified paths: `brand-new-module.js`' in one.stdout,
           'the CLI renders the unclassified path list',
           f'exit {one.returncode}\n{one.stdout}{one.stderr}')


def main():
    try:
        mod = load()
    except Exception as e:  # a script that no longer imports is a failure, not a skip
        print(f'  FAIL weekly_pr_digest.py loads ({type(e).__name__}: {e})')
        return 1
    for section in (classification_cases, digest_cases):
        try:
            section(mod)
        except Exception as e:  # a section that crashes still counts as failed
            expect(False, f'{section.__name__} completes ({type(e).__name__}: {e})')
    cli_cases()
    print()
    if CHECKS[0] == 0:
        print('UNKNOWN: no check ran')
        return 2
    if FAILS:
        print(f'{len(FAILS)} of {CHECKS[0]} failed')
        return 1
    print(f'all {CHECKS[0]} passed')
    return 0


if __name__ == '__main__':
    sys.exit(main())
