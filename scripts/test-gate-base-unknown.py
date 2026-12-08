#!/usr/bin/env python3
"""Every gating step that takes a base answers an unreadable one with UNKNOWN (exit 2).

A diff-scoped gate compares the branch with its merge base. When that base cannot be
read, nothing is compared, and the standing rule (.claude/rules/tooling-and-gates.md)
is that the gate says UNKNOWN and exits non-zero. On 2026-12-08, 29 gating steps in
validate.yml took a base; probed with a base that does not exist and with one that
shares no history with HEAD (what a shallow clone past the graft looks like to
`git merge-base`), five exited 0 and the gate runner reported each as a pass:

- accessibility, collection_grids, country_flags printed "Could not compute
  merge-base" and exited 0 on purpose ("no base to compare against is not this
  check's failure");
- numeric_parity and tool_duplication fell back from the requested base to
  origin/main and reported a pass against a base nobody asked for.

A sixth, symbol_pages, crashed with a traceback (exit 1) on the no-merge-base case.

This suite runs each base-taking gating step the way CI does, through
scripts/run-ci-gates.py's own workflow reader and base substitution, once per broken
base, and requires exit 2 from every one. It reads the step list from the workflow on
every run, so a gate added later is covered without editing this file. The list is
never allowed to come back empty: a parser that finds no steps is a failure, not a pass.

A gate whose base is missing fetches it first, and the fetch must not damage the clone.
Until 2026-12-08 21 gates fetched with `--depth=200`, which made a full clone shallow and
cut a deepened one back to 200 commits. They now share scripts/lib/fetch-base.js, and
this suite also runs its fixture test (scripts/lib/fetch-base.test.js), which fails if
any script fetches with --depth again, and runs each Python gate that calls the module
with no node on PATH, where a missing base must still be UNKNOWN.

    python3 scripts/test-gate-base-unknown.py          (exit 1 on any failure)
"""
import importlib.util
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

REPO = pathlib.Path(__file__).resolve().parent.parent
RUNNER = REPO / 'scripts' / 'run-ci-gates.py'
OWN_STEP = 'gate_base_unknown_tests'   # this suite's step id in validate.yml
UNKNOWN = 2
MISSING = 'origin/no-such-branch-gate-base-probe'
ORPHAN_REF = f'refs/remotes/origin/gate-base-probe-orphan-{os.getpid()}'
ORPHAN = ORPHAN_REF[len('refs/remotes/'):]

FAILS = []


def expect(cond, msg, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        FAILS.append(msg)
        if detail:
            print('       ' + detail.strip().replace('\n', '\n       ')[-900:])


def load_runner():
    spec = importlib.util.spec_from_file_location('run_ci_gates', RUNNER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def git(*args, env=None):
    return subprocess.run(['git', *args], cwd=REPO, capture_output=True, text=True,
                          check=True, env=env).stdout.strip()


def make_orphan():
    """A ref that resolves but shares no history with HEAD. Committer identity is set
    here because CI checkouts have none configured."""
    env = dict(os.environ, GIT_AUTHOR_NAME='gate-base-probe', GIT_AUTHOR_EMAIL='probe@example.invalid',
               GIT_COMMITTER_NAME='gate-base-probe', GIT_COMMITTER_EMAIL='probe@example.invalid')
    tree = subprocess.run(['git', 'mktree'], cwd=REPO, input='', capture_output=True, text=True,
                          check=True).stdout.strip()
    sha = git('commit-tree', tree, '-m', 'probe: a base with no merge base (test-gate-base-unknown)', env=env)
    git('update-ref', ORPHAN_REF, sha)
    return sha


def main():
    os.chdir(REPO)
    rcg = load_runner()
    steps, gating_ids = rcg.read_workflow()
    gates = rcg.gates_from(steps, gating_ids)
    based = [(sid, raw) for sid, raw in gates if '${{' in raw and sid != OWN_STEP]

    print('Gating steps that take a base, run with a base they cannot read')
    expect(len(gates) > 0, f'the workflow names gating steps ({len(gates)})')
    expect(len(based) > 0, f'some of them take a base ({len(based)})')
    expect(OWN_STEP in gating_ids, f'this suite ({OWN_STEP}) is itself a gating step')

    try:
        make_orphan()
        merge = subprocess.run(['git', 'merge-base', 'HEAD', ORPHAN], cwd=REPO, capture_output=True, text=True)
        expect(merge.returncode != 0, 'the orphan probe base really has no merge base with HEAD',
               merge.stdout + merge.stderr)
        missing = subprocess.run(['git', 'rev-parse', '--verify', '--quiet', MISSING + '^{commit}'],
                                 cwd=REPO, capture_output=True, text=True)
        expect(missing.returncode != 0, f'the missing probe base really does not resolve ({MISSING})')

        for sid, raw in based:
            for label, base in (('a base that does not exist', MISSING),
                                ('a base with no merge base', ORPHAN)):
                cmd = rcg.normalise(raw, base)
                proc = subprocess.run(cmd, shell=True, capture_output=True, text=True, cwd=REPO, timeout=600)
                expect(proc.returncode == UNKNOWN,
                       f'{sid}: {label} -> exit {proc.returncode} (want {UNKNOWN}, UNKNOWN)',
                       f'{cmd}\n{proc.stdout}\n{proc.stderr}')
    finally:
        subprocess.run(['git', 'update-ref', '-d', ORPHAN_REF], cwd=REPO, capture_output=True)

    print('\nA missing base is fetched without damaging the clone (scripts/lib/fetch-base.test.js)')
    fetch = subprocess.run(['node', str(REPO / 'scripts' / 'lib' / 'fetch-base.test.js')],
                           cwd=REPO, capture_output=True, text=True, timeout=600)
    expect(fetch.returncode == 0 and 'fetch-base: 0 failure(s)' in fetch.stdout,
           f'fetch-base.test.js -> exit {fetch.returncode} (want 0)', fetch.stdout + fetch.stderr)

    # A Python gate runs the module with node. Where node is not on PATH (a hook,
    # cron, a sudo secure path) the fetch cannot run; the gate must still say
    # UNKNOWN, not die with a traceback and exit 1.
    print('\nA Python gate that cannot run node to fetch its base still answers UNKNOWN')
    me = pathlib.Path(__file__).resolve()
    callers = sorted(p for p in (REPO / 'scripts').glob('*.py')
                     if p.resolve() != me and 'fetch-base.js' in p.read_text(encoding='utf-8'))
    expect(len(callers) >= 5, f'the Python gates that call fetch-base.js are found ({len(callers)})')
    with tempfile.TemporaryDirectory() as bindir:
        os.symlink(shutil.which('git'), os.path.join(bindir, 'git'))
        no_node = dict(os.environ, PATH=bindir)
        for script in callers:
            proc = subprocess.run([sys.executable, str(script), '--base', MISSING], cwd=REPO,
                                  capture_output=True, text=True, env=no_node, timeout=600)
            expect(proc.returncode == UNKNOWN,
                   f'{script.name}, no node on PATH, a missing base -> exit {proc.returncode} (want {UNKNOWN})',
                   proc.stdout + proc.stderr)

    print(f'\ngate-base-unknown: {len(based)} base-taking gating step(s), '
          f'{len(FAILS)} failure(s)')
    return 1 if FAILS else 0


if __name__ == '__main__':
    sys.exit(main())
