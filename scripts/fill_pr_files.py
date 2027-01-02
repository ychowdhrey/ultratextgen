#!/usr/bin/env python3
"""Complete the file lists `gh pr list --json files` cuts at 100 paths.

    python3 scripts/fill_pr_files.py prs.json      (rewrites it in place)

Each PR whose `changedFiles` exceeds its list is re-read from the paginated REST
endpoint. A failed request exits non-zero. A list still short afterwards (REST
stops at 3000) is kept; the digest says so on that PR.
"""
import json
import os
import subprocess
import sys


def gh_files(number):
    repo = os.environ.get('GITHUB_REPOSITORY') or '{owner}/{repo}'
    out = subprocess.run(
        ['gh', 'api', '--paginate', f'repos/{repo}/pulls/{number}/files?per_page=100', '--jq', '.[].filename'],
        check=True, capture_output=True, text=True).stdout
    return [line for line in out.split('\n') if line]


def fill(prs, fetch=gh_files):
    """Fill `prs` in place; return the numbers re-read."""
    done = []
    for pr in prs:
        if (pr.get('changedFiles') or 0) > len(pr.get('files') or []):
            pr['files'] = [{'path': p} for p in fetch(pr['number'])]
            done.append(pr['number'])
    return done


def main(argv):
    with open(argv[0], encoding='utf-8') as fh:
        prs = json.load(fh)
    done = fill(prs)
    with open(argv[0], 'w', encoding='utf-8') as fh:
        json.dump(prs, fh)
    print(f'Re-read the file list of {len(done)} PR(s): {done}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
