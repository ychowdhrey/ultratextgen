#!/usr/bin/env python3
"""The part of validate.yml's job summary that carries step output.

GitHub drops a step summary over 1024k, all of it. Until 2027-01-02 the workflow
`cat` every log in full, the file passed the limit, and the summary the failing
job points at was gone. So output is printed only where someone has to read it,
and every cut is said:

  * a failed gating step: the start and the end of its log, failures first;
  * a failed informational step (not named by the "Fail the job" expression):
    its marker count and the start of its log;
  * PR file-overlap: its log whatever the outcome (it exits 0 with findings);
  * every other step: nothing here (the workflow lists its outcome).

Logs are found from the workflow itself (`| tee x.log` per step id), so a new
step needs no edit here. The full output stays in the job log.

Usage:
    STEPS_JSON='${{ toJSON(steps) }}' python3 scripts/build-step-summary.py
    STEPS_JSON=... python3 scripts/build-step-summary.py --failed   # ids, one line

Exit 2 (UNKNOWN) when STEPS_JSON is missing or unreadable.
"""
import argparse
import json
import os
import re
import sys

WORKFLOW = '.github/workflows/validate.yml'
LIMIT = 900_000            # bytes for everything printed here; GitHub's cap is 1,048,576
PER_FAILED = 20_000        # bytes of one failed gating step
PER_INFO = 4_000           # bytes of one informational step
ALWAYS_SHOW = ('pr_overlap',)


def parse_workflow(text):
    """({step id: [log files]}, [step ids in order], {gating ids})."""
    logs, order = {}, []
    for block in re.split(r'(?m)^      - (?=\S)', text)[1:]:
        m = re.search(r'(?m)^(?:        )?id:\s*(\w+)\s*$', block)
        if not m:
            continue
        sid = m.group(1)
        order.append(sid)
        code = '\n'.join(l for l in block.splitlines() if not l.lstrip().startswith('#'))
        if sid not in logs:
            logs[sid] = re.findall(r'\|\s*tee\s+(?:-a\s+)?([\w.-]+\.log)', code)
    gating = set(re.findall(r"steps\.(\w+)\.outcome\s*==\s*'failure'", text))
    return logs, order, gating


def failed_gates(steps, order, gating):
    return [s for s in order if s in gating and steps.get(s, {}).get('outcome') == 'failure']


def clip(data, cap, tail=True):
    """At most `cap` bytes: the start, and with `tail` mostly the end."""
    if len(data) <= cap:
        return data.decode('utf-8', 'replace')
    head = cap // 5 if tail else cap
    out = data[:head].decode('utf-8', 'ignore')
    out += f'\n[... {len(data) - cap} bytes cut; the job log has the full output ...]\n'
    if tail:
        out += data[-(cap - head):].decode('utf-8', 'ignore')
    return out


def read_log(directory, name):
    try:
        with open(os.path.join(directory, name), 'rb') as fh:
            data = fh.read()
    except OSError:
        return None
    # check:locale-spec prints one "known" line per already-recorded finding.
    return b'\n'.join(l for l in data.split(b'\n') if not l.startswith(b'  known  '))


def section(directory, sid, files, cap, tail, note):
    parts = [f'#### `{sid}` {note}']
    if not files:
        parts.append('_This step writes no log file; see the job log._')
    for name in files:
        data = read_log(directory, name)
        if data is None:
            parts.append(f'_{name}: not written._')
            continue
        marks = sum(1 for l in data.split(b'\n') if l.lstrip().startswith('✗'.encode()))
        count = f', {marks} lines marked ✗' if marks else ''
        parts.append(f'{name}: {len(data)} bytes{count}')
        parts.append(f'~~~~~~\n{clip(data, cap // len(files), tail).rstrip()}\n~~~~~~')
    return '\n\n'.join(parts) + '\n\n'


def build(steps, text, directory='.', limit=LIMIT):
    logs, order, gating = parse_workflow(text)
    failed = failed_gates(steps, order, gating)
    info = [s for s in order if s not in gating and
            (s in ALWAYS_SHOW and s in steps or
             steps.get(s, {}).get('outcome') == 'failure')]

    sections = []
    cap = min(PER_FAILED, limit // (len(failed) + 1))
    for sid in failed:
        sections.append(section(directory, sid, logs[sid], cap, True, '(failed, gating)'))
    for sid in info:
        note = f'(informational, {steps[sid].get("outcome")}; does not fail the job)'
        sections.append(section(directory, sid, logs[sid], PER_INFO, False, note))

    head = (f'### Failed gating steps: {len(failed)}\n\n'
            + (', '.join(f'`{s}`' for s in failed) or 'none') + '\n\n')
    out, used, dropped = [head], len(head.encode()), 0
    for s in sections:
        size = len(s.encode())
        if used + size > limit:
            dropped += 1
            continue
        out.append(s)
        used += size
    if dropped:
        out.append(f'_{dropped} section(s) left out to stay under the summary limit; see the job log._\n')
    return ''.join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--failed', action='store_true', help='print only the failed gating step ids')
    ap.add_argument('--workflow', default=WORKFLOW)
    args = ap.parse_args(argv)
    try:
        steps = json.loads(os.environ['STEPS_JSON'])
        with open(args.workflow, encoding='utf-8') as fh:
            text = fh.read()
    except (KeyError, ValueError, OSError) as e:
        print(f'build-step-summary: UNKNOWN, cannot read the steps or the workflow: {e!r}', file=sys.stderr)
        return 2
    if args.failed:
        _, order, gating = parse_workflow(text)
        print(' '.join(failed_gates(steps, order, gating)))
    else:
        sys.stdout.write(build(steps, text))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
