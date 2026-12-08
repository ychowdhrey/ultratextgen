#!/usr/bin/env python3
"""Tests for scripts/weekly_pr_digest.py: the lane classifier behind the weekly digest.

The digest flags a merged PR as Unclassified (a possible new lane) when one of its
paths matches no rule, and the weekly infrastructure review reads that flag first.
From 2026-09 to 2026-12 it fired on paths no review treated as a new lane: the root
`llms.txt`, the `.claude/` tree, `reportcard.md`, root `*.test.js` files, `compare/`
after its first PR, and three verification-stub shapes (docs/README.md, Known gaps
#17, #18, #21, #22, #24-#26, #30). Replayed over the 322 PRs (#942-#1292) merged to
`main` from 2026-09-26T00:00Z through ffa30cd5d0, 136 carried such a path under the
old rules and none does under these.

What is pinned:
  1. each of those paths now lands in a named lane;
  2. every rule `main` had at ffa30cd5d0 keeps its lane, frozen below as one
     representative path per rule (a deleted, re-laned or shadowed older rule fails);
  3. every rule the module has now reaches its own lane on its own representative
     path (a later rule placed under a broader one fails);
  4. a genuinely new path still reads Unclassified, so the signal survives: no
     catch-all, the exact root-file names do not place their siblings, a root test
     whose module has no rule stays Unclassified, and the verification-stub shapes
     do not take dates, numbers, plain words or another extension;
  5. the digest names the paths behind each Unclassified flag, in input order, up
     to a cap, and gives a PR that reported no files its own note, not the flag;
  6. the CLI: an empty input renders "no PRs", a non-array input exits 1.

The cases are fixtures, not a scan of the tree, and the signal cases use synthetic
names (`zz-...`) that a real rule will not claim, so a PR adding a genuinely new
lane does not fail CI. Changing an older rule's lane on purpose means updating its
pin in MAIN_RULE_PINS in the same PR.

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
    ('decorations-showcase.test.js', 'Core JS'),                     # a test of an exact-name module
    ('404.js', 'Core JS'),                                           # gap #21
    ('decorations-showcase.js', 'Core JS'),                          # gap #26
    ('404.css', 'Styling'),
    ('logo.png', 'Root pages'),
    ('package-lock.json', 'Scripts / tooling'),                      # gap #26
    ('.tweet-queue-state.json', 'CI / automation'),
    # verification stubs: every one this repository has carried, plus Google's shape
    ('naverfc08aab480545cfd1d61489b3536a5e6.html', 'Root pages'),    # the original shape
    ('yandex_aa326290e0338f4f.html', 'Root pages'),                  # in history
    ('ad9fa2628bb77566a98c808d72c720c4.txt', 'Root pages'),          # IndexNow key, gap #22
    ('0a1b2c3d.txt', 'Root pages'),                                  # IndexNow's minimum, 8
    ('ff044916b7.txt', 'Root pages'),                                # Petal Search, gap #30
    ('ff044916b7.html', 'Root pages'),
    ('seznam-wmt-OYYRrpCRT8ceh7oE7zNlN8u55zXFZyEW.txt', 'Root pages'),  # gap #26
    ('google0123456789abcdef.html', 'Root pages'),
]

# 2. Real paths older rules already placed: they must keep their lanes.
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

# 2b. Every LANE_RULES entry on `main` at ffa30cd5d0 (80 rules), frozen as one
# representative path each: the name itself for a file rule, `<dir>/zz-probe/
# index.html` for a directory rule. Frozen rather than read from `main` at run
# time, so the pin cannot move with the code it pins.
MAIN_RULE_PINS = [
    ('library/zz-probe/index.html', 'Library pages'),
    ('symbol/zz-probe/index.html', 'Symbol pages'),
    ('category/zz-probe/index.html', 'Category pages'),
    ('answers/zz-probe/index.html', 'Answer pages'),
    ('usecase/zz-probe/index.html', 'Usecase pages'),
    ('guide/zz-probe/index.html', 'Guide pages'),
    ('learn/zz-probe/index.html', 'Learn'),
    ('research/zz-probe/index.html', 'Research'),
    ('printables/zz-probe/index.html', 'Printables'),
    ('events/zz-probe/index.html', 'Events'),
    ('updates/zz-probe/index.html', 'Updates'),
    ('curved-text/zz-probe/index.html', 'Visual & printable assets'),
    ('index.html', 'Root pages'),
    ('_root.html', 'Root pages'),
    ('404.html', 'Root pages'),
    ('about/zz-probe/index.html', 'Root pages'),
    ('contact/zz-probe/index.html', 'Root pages'),
    ('privacy/zz-probe/index.html', 'Root pages'),
    ('terms/zz-probe/index.html', 'Root pages'),
    ('favicon.ico', 'Root pages'),
    ('apple-touch-icon.png', 'Root pages'),
    ('discord/zz-probe/index.html', 'Platform pages'),
    ('facebook/zz-probe/index.html', 'Platform pages'),
    ('instagram/zz-probe/index.html', 'Platform pages'),
    ('linkedin/zz-probe/index.html', 'Platform pages'),
    ('pinterest/zz-probe/index.html', 'Platform pages'),
    ('snapchat/zz-probe/index.html', 'Platform pages'),
    ('telegram/zz-probe/index.html', 'Platform pages'),
    ('threads/zz-probe/index.html', 'Platform pages'),
    ('tiktok/zz-probe/index.html', 'Platform pages'),
    ('whatsapp/zz-probe/index.html', 'Platform pages'),
    ('x/zz-probe/index.html', 'Platform pages'),
    ('youtube/zz-probe/index.html', 'Platform pages'),
    ('roblox/zz-probe/index.html', 'Platform pages'),
    ('ascii-art-generator/zz-probe/index.html', 'Category pages'),
    ('ascii-converter/zz-probe/index.html', 'Category pages'),
    ('letters-to-numbers/zz-probe/index.html', 'Category pages'),
    ('image-to-ascii/zz-probe/index.html', 'Category pages'),
    ('kaomoji-dictionary/zz-probe/index.html', 'Category pages'),
    ('kaomoji-generator/zz-probe/index.html', 'Category pages'),
    ('character-counter/zz-probe/index.html', 'Category pages'),
    ('hiragana-chart/zz-probe/index.html', 'Category pages'),
    ('katakana-chart/zz-probe/index.html', 'Category pages'),
    ('calligraphy/zz-probe/index.html', 'Category pages'),
    ('fancy-letters/zz-probe/index.html', 'Category pages'),
    ('embed/zz-probe/index.html', 'Image backlinks'),
    ('assets/zz-probe/index.html', 'Image SEO'),
    ('reports/zz-probe/index.html', 'CSS audit'),
    ('data/zz-probe/index.html', 'Data / backlog'),
    ('.github/workflows/zz-probe/index.html', 'CI / automation'),
    ('scripts/zz-probe/index.html', 'Scripts / tooling'),
    ('docs/zz-probe/index.html', 'Docs'),
    ('CLAUDE.md', 'Docs'),
    ('README', 'Docs'),
    ('style.css', 'Styling'),
    ('symbol-explorer', 'Symbol explorer'),
    ('renderer.js', 'Core JS'),
    ('styles.js', 'Core JS'),
    ('script.js', 'Core JS'),
    ('header.js', 'Core JS'),
    ('footer.js', 'Core JS'),
    ('fonts.json', 'Core JS'),
    ('gothic-tools.js', 'Core JS'),
    ('accent-notice.js', 'Core JS'),
    ('i18n.js', 'Core JS'),
    ('decorators.js', 'Core JS'),
    ('ads.txt', 'Ads / monetization'),
    ('.gitignore', 'CI / automation'),
    ('js/curved/zz-probe/index.html', 'Visual & printable assets'),
    ('js/bubble/zz-probe/index.html', 'Visual & printable assets'),
    ('js/cursive/zz-probe/index.html', 'Visual & printable assets'),
    ('js/zz-probe/index.html', 'Core JS'),
    ('package.json', 'Scripts / tooling'),
    ('sitemap.xml', 'SEO / sitemap'),
    ('robots.txt', 'SEO / sitemap'),
    ('_redirects', 'Routing'),
    ('_routes.json', 'Routing'),
    ('_headers', 'Routing'),
    ('functions/zz-probe/index.html', 'Routing'),
    ('locales/zz-probe/index.html', 'i18n'),
]

# 3. Paths that must still raise the signal. Synthetic where a real rule might one
# day claim the realistic name; the regex cases keep the shapes they test.
STILL_SIGNAL = [
    # no catch-all, no broadened directory rule
    'zz-newlane/index.html',                     # an unknown top-level directory
    'zz-new-module.js',                          # an unknown root module
    'zz-new-module.test.js',                     # a root test whose module has no rule
    '.github/zz-unplaced/x.md',                  # no catch-all for .github/
    '.claude-zz/x.md',                           # `.claude/` needs its slash
    'compare-zz/index.html',                     # `compare/` needs its slash
    'compare.zz',                                # nor does it take a root file
    'ai-zz-checker/index.html',                  # `ai-writing-footprint-checker/` is not `ai-`
    # the exact root-file names do not place their siblings
    'llms.txt.zz', 'reportcard.md.zz', '404.js.zz', '404.css.zz',
    'decorations-showcase.js.zz', 'logo.png.zz', 'package-lock.json.zz',
    '.tweet-queue-state.json.zz',
    # root tests: .js and .html only
    'script.test.py', 'header.test.mjs',
    # the verification-stub shapes
    'ffff.html',                                 # bare hex, too short
    'a1b2c3d.txt',                               # bare hex, one short of IndexNow's 8
    'deadbeef.txt',                              # bare hex, no digit
    '20261208.txt', '20261208.html',             # a date
    '1733650000.html', '12345678.txt',           # a plain number
    'ad9fa2628bb77566a98c808d72c720c4.js',       # a stub shape with another extension
    'zzbackup20261208120000.html',               # a word and a timestamp
    'zzcode20261208120000.html',                 # a word ending in a-f lends no letter
    'zzexport_20261208123456.txt',               # a word and a timestamp, as .txt
    'zzengine0123456789abcdef.txt',              # alt 1 is .html only
    'zz-team-responsibilities.html',             # a long lowercase word is no token
    'zz-changelog-december2026edition.txt',      # a digit but no capital
    'zz-site-InternationalizationGuide.html',    # a capital but no digit
    'zz-deploy-2026.txt',                        # a short token
    'zz-release-Build2026.txt',                  # a digit and a capital, but short of 16
    'vertical-text-guide.html',                  # a stray root page from history
]


def lane_of(mod, path):
    """One path's lane, through classify_paths so an older classifier replays too."""
    lanes = mod.classify_paths([path])
    return next(iter(lanes)) if len(lanes) == 1 else lanes


def representative(prefix):
    return prefix + 'zz-probe/index.html' if prefix.endswith('/') else prefix


def classification_cases(mod):
    print('classification')
    for path, lane in NEWLY_PLACED:
        got = lane_of(mod, path)
        expect(got == lane, f'{path} -> {lane}', got)
    for path, lane in UNCHANGED:
        got = lane_of(mod, path)
        expect(got == lane, f'{path} keeps {lane}', got)
    for path, lane in MAIN_RULE_PINS:
        got = lane_of(mod, path)
        expect(got == lane, f'main rule {path} keeps {lane}', got)
    for path in STILL_SIGNAL:
        got = lane_of(mod, path)
        expect(got == mod.UNCLASSIFIED, f'{path} still reads Unclassified', got)
    # classify_paths keeps both halves of a mixed PR.
    lanes = mod.classify_paths(['llms.txt', 'zz-newlane/index.html'])
    expect(lanes == {'SEO / sitemap', mod.UNCLASSIFIED},
           'a mixed PR keeps its real lane and its Unclassified signal', lanes)
    helper = getattr(mod, 'unclassified_paths', None)
    expect(callable(helper) and
           helper(['zz-b/x.html', 'llms.txt', 'docs/x.md', 'zz-a/x.html'])
           == ['zz-b/x.html', 'zz-a/x.html'],
           'unclassified_paths returns only the unplaced paths, in input order')


def rule_consistency_cases(mod):
    """Every rule the module has reaches its own lane: none sits under a broader one."""
    print('rule consistency')
    shadowed = []
    for prefix, lane in mod.LANE_RULES:
        got = lane_of(mod, representative(prefix))
        if got != lane:
            shadowed.append((prefix, lane, got))
    expect(not shadowed, f'each of the {len(mod.LANE_RULES)} LANE_RULES entries reaches its lane',
           shadowed)
    exact = getattr(mod, 'ROOT_FILE_LANES', None)
    expect(isinstance(exact, dict) and exact, 'ROOT_FILE_LANES exists and is not empty')
    for name, lane in (exact or {}).items():
        expect('/' not in name, f'{name} is a root file name')
        got = lane_of(mod, name)
        expect(got == lane, f'exact {name} -> {lane}', got)


def pr(number, files, title='t'):
    return {'number': number, 'title': title, 'url': f'https://example.invalid/pull/{number}',
            'files': [{'path': f} for f in files]}


def entry(out, number):
    """The per-PR block for one PR number, up to the next entry or section."""
    block = out.split(f'**#{number}**', 1)[1]
    return block.split('\n- **#', 1)[0].split('\n## ', 1)[0]


def digest_cases(mod):
    print('digest')
    prs = [
        pr(1, ['llms.txt', 'zz-newlane/b.html', 'zz-newlane/a.html']),
        pr(2, ['library/x/index.html', 'header.test.js']),
        pr(3, [f'zz-novel/{i:02d}.html' for i in range(12)]),
        pr(4, [f'zz-ten/{i:02d}.html' for i in range(10)]),
        pr(5, [f'zz-eleven/{i:02d}.html' for i in range(11)]),
        pr(6, []),
    ]
    out = mod.build_digest(prs, '2026-12-01', '2026-12-08')
    expect('Unclassified paths: `zz-newlane/b.html`, `zz-newlane/a.html`' in entry(out, 1),
           'a flagged PR names the paths behind its flag, in input order', entry(out, 1))
    expect('`llms.txt`' not in entry(out, 1), 'a placed path is not listed as unclassified')
    expect('Unclassified paths' not in entry(out, 2),
           'a fully placed PR carries no Unclassified-paths line', entry(out, 2))
    e3 = entry(out, 3)
    expect('(+2 more)' in e3 and '`zz-novel/09.html`' in e3 and '`zz-novel/10.html`' not in e3,
           'a long list stops at the cap and counts the rest', e3)
    e4 = entry(out, 4)
    expect('`zz-ten/09.html`' in e4 and '(+' not in e4,
           f'exactly {mod.UNCLASSIFIED_LIST_CAP} paths list in full, with no "(+0 more)"', e4)
    expect('(+1 more)' in entry(out, 5), 'one past the cap counts one more', entry(out, 5))
    expect("4 PR(s) didn't map to a known lane" in out,
           'the banner counts the flagged PRs, and only those', out)
    e6 = entry(out, 6)
    expect('Lanes: ' + mod.NO_FILES in e6 and mod.UNCLASSIFIED not in e6,
           'a PR with no files gets its own label, not the Unclassified flag', e6)
    expect('**1 PR(s) reported no changed files** (#6)' in out,
           'a PR with no files is named in its own note', out)
    lone = mod.build_digest([pr(7, [])], '2026-12-01', '2026-12-08')
    expect("didn't map to a known lane" not in lone and 'reported no changed files' in lone,
           'a week whose only odd PR has no files raises no new-lane banner', lone)
    clean = mod.build_digest([pr(8, ['docs/README.md'])], '2026-12-01', '2026-12-08')
    expect("didn't map to a known lane" not in clean and 'Unclassified paths' not in clean
           and 'reported no changed files' not in clean,
           'a week with nothing unplaced shows no banner, no list and no note', clean)
    # gh's own shape (files as {"path": ...}) and the REST shape ({"filename": ...}).
    rest = {'number': 9, 'title': 'r', 'files': [{'filename': 'reportcard.md'}]}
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
                         input=json.dumps([pr(10, ['zz-new-module.js']), pr(11, [])]),
                         capture_output=True, text=True, cwd=REPO)
    expect(one.returncode == 0 and 'Unclassified paths: `zz-new-module.js`' in one.stdout
           and 'reported no changed files** (#11)' in one.stdout,
           'the CLI renders the unclassified path list and the no-files note',
           f'exit {one.returncode}\n{one.stdout}{one.stderr}')


def main():
    try:
        mod = load()
    except Exception as e:  # a script that no longer imports is a failure, not a skip
        print(f'  FAIL weekly_pr_digest.py loads ({type(e).__name__}: {e})')
        return 1
    for section in (classification_cases, rule_consistency_cases, digest_cases):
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
