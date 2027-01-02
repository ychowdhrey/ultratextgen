#!/usr/bin/env python3
"""Tests for scripts/build-step-summary.py: validate.yml's summary stays under
GitHub's 1024k limit and still shows what failed.

    python3 scripts/test-step-summary.py          (exit 1 on any failure)
"""
import importlib.util
import pathlib
import re
import tempfile

REPO = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('summary', REPO / 'scripts' / 'build-step-summary.py')
summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summary)

FAILS = []


def expect(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        FAILS.append(msg)


text = (REPO / summary.WORKFLOW).read_text(encoding='utf-8')
logs, order, gating = summary.parse_workflow(text)

code = '\n'.join(l for l in text.splitlines() if not l.lstrip().startswith('#'))
teed = set(re.findall(r'\|\s*tee\s+([\w.-]+\.log)', code))
mapped = {f for files in logs.values() for f in files}
expect(teed and teed == mapped, f'every tee log belongs to a step id (unmapped: {sorted(teed - mapped)})')
expect(gating and gating <= set(order), f'every gating id is a step (missing: {sorted(gating - set(order))})')
expect('cat ' not in text.split('name: Build step summary')[1].split('name: Fail the job')[0],
       'the summary step cats no log itself')

with tempfile.TemporaryDirectory() as tmp:
    for name in teed:
        pathlib.Path(tmp, name).write_text('✗ a finding\n' * 40_000 + f'END-OF {name}\n', encoding='utf-8')

    out = summary.build({s: {'outcome': 'failure'} for s in order}, text, tmp)
    expect(len(out.encode()) <= summary.LIMIT, f'every step failing stays under the limit ({len(out.encode())})')
    expect(all(f'`{s}`' in out for s in gating), 'and every failed gating step is still named')

    one = {s: {'outcome': 'success'} for s in order}
    one['hreflang']['outcome'] = 'failure'
    one['images']['outcome'] = 'failure'
    out = summary.build(one, text, tmp)
    expect('END-OF hreflang-audit.log' in out, 'a failed gate shows the end of its log')
    expect('END-OF image-assets.log' not in out and '40000 lines marked' in out,
           'an informational failure shows a count and the start only')
    expect('END-OF qr-tests.log' not in out, 'a passing step prints no output')
    expect(len(out.encode()) < 60_000, f'one failure makes a small summary ({len(out.encode())})')
    expect(summary.failed_gates(one, order, gating) == ['hreflang'], 'informational ids are not listed as failed gates')

    pathlib.Path(tmp, 'locale-spec.log').write_text('  known  old\n  NEW  real\n', encoding='utf-8')
    one['locale_spec']['outcome'] = 'failure'
    out = summary.build(one, text, tmp)
    expect('NEW  real' in out and 'known  old' not in out, 'recorded locale-spec findings are left out')

print(f'\n{len(FAILS)} failure(s)')
raise SystemExit(1 if FAILS else 0)
