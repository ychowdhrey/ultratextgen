#!/usr/bin/env python3
"""Gate: a page or library page spec a PR adds or edits must not carry text that was HTML-escaped twice.

`Kaomoji &amp;amp; faces` shows the reader the literal text `Kaomoji &amp; faces`. The definition, the two
gated shapes and what counts as a deliberate demonstration of a reference: scripts/lib/double_escape.py.

A STATE check on changed files, not a delta: after the 2026-12-07 repair the whole tree stands at zero for
both shapes, so there is no backlog for it to be permanently red against.

  python3 scripts/check-double-escape.py               # files changed vs origin/main
  python3 scripts/check-double-escape.py --base main   # another base ref
  python3 scripts/check-double-escape.py --all         # every tracked page and spec (whole-tree state)

Exit: 0 clean, 1 a checked file has a defect, 2 UNKNOWN (the base ref or the file list cannot be read, a
changed spec is not readable JSON, or --all found no pages to check). UNKNOWN is never 0.
"""
import argparse
import os
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
import double_escape as de  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")


def changed(base):
    if git("rev-parse", "--verify", base).returncode != 0:
        return None
    r = git("diff", "--name-only", "--diff-filter=AM", "-z", base + "...HEAD")
    if r.returncode != 0:
        return None
    return [p for p in r.stdout.split("\0") if p]


def tracked():
    r = git("ls-files", "-z")
    if r.returncode != 0:
        return None
    return [p for p in r.stdout.split("\0") if p]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--all", action="store_true")
    a = ap.parse_args()

    rels = tracked() if a.all else changed(a.base)
    if rels is None:
        what = "the tracked file list" if a.all else f"base ref {a.base!r} (shallow clone or wrong name)"
        print(f"UNKNOWN: cannot read {what}; this is not a pass")
        return 2
    pages = sorted(r for r in rels if de.is_page(r))
    specs = sorted(r for r in rels if de.is_spec(r))
    if a.all and not pages:
        print("UNKNOWN: --all found no .html page to check; this is not a pass")
        return 2

    bad = 0
    unknown = 0
    for rel in pages:
        try:
            src = open(os.path.join(ROOT, rel), encoding="utf-8", newline="").read()
        except (OSError, UnicodeDecodeError) as e:
            unknown += 1
            print(f"UNKNOWN: cannot read {rel} ({e})")
            continue
        for shape, line, detail in de.check_page(src):
            bad += 1
            print(f"{rel}:{line}: {shape}: {detail}")
    for rel in specs:
        try:
            findings = de.check_spec(open(os.path.join(ROOT, rel), encoding="utf-8").read())
        except (OSError, UnicodeDecodeError, ValueError) as e:
            unknown += 1
            print(f"UNKNOWN: cannot read {rel} as JSON ({e})")
            continue
        for shape, field, detail in findings:
            bad += 1
            print(f"{rel}: {field}: {shape}: {detail}")

    print(f"checked {len(pages)} page(s) and {len(specs)} spec(s): {bad} double-escaped reference(s)")
    if bad:
        print("\nFix: a spec stores the plain character (& not &amp;) in every field but `paragraphs`; a page carries one\n"
              "level of escaping (&amp; for &, &#39; for an apostrophe). If the page is generated, fix its generator\n"
              "or its source and regenerate. A page that is showing the reference itself names HTML beside it or sets\n"
              "it in <code>. Definitions: scripts/lib/double_escape.py")
    if unknown:
        return 2
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
