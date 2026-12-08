#!/usr/bin/env python3
"""Gate: a page or library page spec a PR adds or edits must not GAIN text that was HTML-escaped twice.

`Kaomoji &amp;amp; faces` shows the reader the literal text `Kaomoji &amp; faces`. The definition, the two
gated shapes, the places they are read (page text and attributes, JSON-LD plain-text fields, spec fields) and
what counts as a deliberate demonstration of a reference: scripts/lib/double_escape.py.

A DELTA check, not a state check: main carries findings on pages that are not repaired yet, and a gate that is
red whenever a PR touches one of them is a gate people learn to ignore. Only findings a PR ADDS count, measured
per file against the merge base (a new file's baseline is empty; a renamed file is compared with its old path).
Findings a changed file already had are printed as pre-existing and never fail. Same shape as
scripts/check-tile-unicode.py and the answer half of scripts/check-faq-schema.js.

  python3 scripts/check-double-escape.py               # files changed vs origin/main
  python3 scripts/check-double-escape.py --base main   # another base ref
  python3 scripts/check-double-escape.py --all         # report every finding in the tree; never fails on them

Exit: 0 nothing added, 1 a changed file gained a finding, 2 UNKNOWN (the base ref, the merge base or the file
list cannot be read, a changed file or its base version cannot be read, a changed spec is not readable JSON, or
--all found no page to read). UNKNOWN is never 0.
"""
import argparse
import os
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import double_escape as de  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")


def merge_base(base):
    if git("rev-parse", "--verify", "--quiet", base + "^{commit}").returncode != 0:
        return None
    r = git("merge-base", base, "HEAD")
    return r.stdout.strip() if r.returncode == 0 and r.stdout.strip() else None


def changed(mb):
    """-> [(status, base_path, head_path)] for files added, copied, modified or renamed since mb, or None."""
    r = git("diff", "--name-status", "-z", "-M", "--diff-filter=ACMR", mb, "HEAD")
    if r.returncode != 0:
        return None
    parts = r.stdout.split("\0")
    out, i = [], 0
    while i < len(parts) and parts[i]:
        status = parts[i][0]
        if status in "RC":
            out.append((status, parts[i + 1], parts[i + 2]))
            i += 3
        else:
            out.append((status, parts[i + 1], parts[i + 1]))
            i += 2
    return out


def findings(rel, src):
    """Findings for one file's text; raises ValueError for a spec that is not JSON."""
    return de.page_findings(src) if de.is_page(rel) else de.spec_findings(src)


def where(rel, f):
    return f"{rel}:{f[1]}" if de.is_page(rel) else f"{rel}: {f[1]}"


def audit():
    r = git("ls-files", "-z")
    if r.returncode != 0:
        print("UNKNOWN: cannot read the tracked file list; this is not a pass")
        return 2
    rels = sorted(p for p in r.stdout.split("\0") if p and (de.is_page(p) or de.is_spec(p)))
    if not any(de.is_page(p) for p in rels):
        print("UNKNOWN: --all found no .html page to read; this is not a pass")
        return 2
    total, files, unknown = 0, 0, 0
    for rel in rels:
        try:
            found = findings(rel, open(os.path.join(ROOT, rel), encoding="utf-8", newline="").read())
        except (OSError, UnicodeDecodeError, ValueError) as e:
            unknown += 1
            print(f"UNKNOWN: cannot read {rel} ({e})")
            continue
        files += bool(found)
        for f in found:
            total += 1
            print(f"{where(rel, f)}: {f[0]}: {f[2]}")
    print(f"audit: {len(rels)} page(s) and spec(s), {total} finding(s) in {files} file(s); report only, nothing fails")
    return 2 if unknown else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--all", action="store_true", help="report every finding in the tree (exit 0 unless unreadable)")
    a = ap.parse_args()
    if a.all:
        return audit()

    mb = merge_base(a.base)
    if mb is None:
        print(f"UNKNOWN: cannot resolve base ref {a.base!r} or its merge base with HEAD "
              "(shallow clone or wrong name); this is not a pass")
        return 2
    entries = changed(mb)
    if entries is None:
        print("UNKNOWN: git diff against the merge base failed; this is not a pass")
        return 2
    entries = [e for e in entries if de.is_page(e[2]) or de.is_spec(e[2])]

    added, kept, unknown = 0, 0, 0
    for status, base_rel, rel in entries:
        try:
            head = findings(rel, open(os.path.join(ROOT, rel), encoding="utf-8", newline="").read())
        except (OSError, UnicodeDecodeError, ValueError) as e:
            unknown += 1
            print(f"UNKNOWN: cannot read {rel} ({e})")
            continue
        if status == "A":
            base = []
        else:
            shown = git("show", f"{mb}:{base_rel}")
            if shown.returncode != 0:
                unknown += 1
                print(f"UNKNOWN: cannot read {base_rel} at the merge base {mb[:10]}")
                continue
            try:
                base = findings(base_rel, shown.stdout)
            except ValueError as e:
                unknown += 1
                print(f"UNKNOWN: {base_rel} at the merge base is not readable JSON ({e})")
                continue
        new = de.new_findings(base, head)
        kept += len(head) - len(new)
        for f in new:
            added += 1
            print(f"{where(rel, f)}: {f[0]}: {f[2]}")

    pages = sum(1 for e in entries if de.is_page(e[2]))
    print(f"checked {pages} page(s) and {len(entries) - pages} spec(s) changed since {mb[:10]}: "
          f"{added} new double-escaped reference(s); {kept} pre-existing (reported by --all, not failed)")
    if added:
        print("\nFix: a spec stores the plain character (& not &amp;) in every field but `paragraphs`; a JSON-LD\n"
              "headline, name or description holds the character, not a reference; a page carries one level of\n"
              "escaping (&amp; for &, &#39; for an apostrophe). If the page is generated, fix its generator or its\n"
              "source and regenerate. A page that is showing the reference itself names HTML beside it or sets it\n"
              "in <code>. Definitions: scripts/lib/double_escape.py")
    if unknown:
        return 2
    return 1 if added else 0


if __name__ == "__main__":
    sys.exit(main())
