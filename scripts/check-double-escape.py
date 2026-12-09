#!/usr/bin/env python3
"""Gate: a page or library page spec a PR adds or edits must not GAIN text that was HTML-escaped twice.

`Kaomoji &amp;amp; faces` shows the reader the literal text `Kaomoji &amp; faces`. The definition, the two
gated shapes, the places they are read (page text and attributes, JSON-LD plain-text fields, spec fields),
what counts as a deliberate demonstration of a reference, and what is not gated: scripts/lib/double_escape.py.

A DELTA check, not a state check: main carries findings on pages that are not repaired yet, and a gate that is
red whenever a PR touches one of them is a gate people learn to ignore. Only findings a PR ADDS count, measured
per file against the merge base (a new file's baseline is empty, and so is that of a file renamed from a path
that was not the same kind of file, page or spec; any other renamed file is compared with its old path).
Findings a changed file already had are counted in the summary line, not printed, and never fail; --all lists
them. Same shape as scripts/check-tile-unicode.py and the answer half of scripts/check-faq-schema.js.

On a library hub, an apostrophe or quotation mark that scripts/build-library-hub.js wrote into a card because its
decode() leaves that reference as written is printed when new and never fails: an author cannot fix generated
output by hand, and the builder is its own change. Anything else inside the hub block is gated like any page
(double_escape.split_generated).

  python3 scripts/check-double-escape.py               # files changed vs origin/main
  python3 scripts/check-double-escape.py --base main   # another base ref
  python3 scripts/check-double-escape.py --all         # report every finding in the tree; never fails on them

Exit: 0 nothing added, 1 a changed file gained a finding, 2 UNKNOWN (the base ref, the merge base or the file
list cannot be read, a changed file or its base version cannot be read or is not UTF-8, a changed spec is not
readable JSON, or --all found no page to read). UNKNOWN is never 0.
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


def git_bytes(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True)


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
    """-> (gated, generated) findings for one file's text; raises ValueError for a spec that is not JSON."""
    if de.is_page(rel):
        return de.split_generated(rel, src, de.page_findings(src))
    return de.spec_findings(src), []


def kind(rel):
    return "page" if de.is_page(rel) else "spec" if de.is_spec(rel) else None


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
    total, generated, files, unknown = 0, 0, 0, 0
    for rel in rels:
        try:
            gated, gen = findings(rel, open(os.path.join(ROOT, rel), encoding="utf-8", newline="").read())
        except (OSError, UnicodeDecodeError, ValueError) as e:
            unknown += 1
            print(f"UNKNOWN: cannot read {rel} ({e})")
            continue
        files += bool(gated or gen)
        for f in gated:
            total += 1
            print(f"{where(rel, f)}: {f[0]}: {f[2]}")
        for f in gen:
            generated += 1
            print(f"{where(rel, f)}: {f[0]} (generated hub card): {f[2]}")
    print(f"audit: {len(rels)} page(s) and spec(s), {total + generated} finding(s) in {files} file(s), "
          f"{generated} of them in generated hub cards; report only, nothing fails")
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

    added, kept, cards, cards_kept, unknown = 0, 0, 0, 0, 0
    for status, base_rel, rel in entries:
        try:
            head, head_gen = findings(rel, open(os.path.join(ROOT, rel), encoding="utf-8", newline="").read())
        except (OSError, UnicodeDecodeError, ValueError) as e:
            unknown += 1
            print(f"UNKNOWN: cannot read {rel} ({e})")
            continue
        if status == "A" or kind(base_rel) != kind(rel):
            # a new file, or one renamed from a path where it was not this kind of file (a draft, a page turned
            # spec): nothing at the merge base to compare it with
            base, base_gen = [], []
        else:
            shown = git_bytes("show", f"{mb}:{base_rel}")
            if shown.returncode != 0:
                unknown += 1
                print(f"UNKNOWN: cannot read {base_rel} at the merge base {mb[:10]}")
                continue
            try:
                base, base_gen = findings(base_rel, shown.stdout.decode("utf-8"))
            except UnicodeDecodeError as e:
                unknown += 1
                print(f"UNKNOWN: {base_rel} at the merge base is not UTF-8 ({e})")
                continue
            except ValueError as e:
                unknown += 1
                print(f"UNKNOWN: {base_rel} at the merge base is not readable JSON ({e})")
                continue
        new = de.new_findings(base, head)
        kept += len(head) - len(new)
        for f in new:
            added += 1
            print(f"{where(rel, f)}: {f[0]}: {f[2]}")
        new_cards = de.new_findings(base_gen, head_gen)
        cards += len(new_cards)
        cards_kept += len(head_gen) - len(new_cards)
        for f in new_cards:
            print(f"{where(rel, f)}: {f[0]} (generated hub card; reported, not failed): {f[2]}")

    pages = sum(1 for e in entries if de.is_page(e[2]))
    print(f"checked {pages} page(s) and {len(entries) - pages} spec(s) changed since {mb[:10]}: "
          f"{added} new double-escaped reference(s); {kept} pre-existing (counted, not failed; --all lists them); "
          f"generated hub cards: {cards} new, {cards_kept} pre-existing (reported, not failed)")
    if added:
        print("\nFix: a spec stores the plain character (& not &amp;) in every field but `paragraphs` and `sources`;\n"
              "a JSON-LD headline, name or description holds the character, not a reference; a page carries one\n"
              "level of escaping (&amp; for &, &#39; for an apostrophe). If the page is generated, fix its generator\n"
              "or its source and regenerate; on a library hub that includes scripts/build-library-hub.js and its UI\n"
              "strings in data/library_hub_i18n.json. A page that is showing the reference itself sets it in <code>,\n"
              "or names HTML before it in the same sentence. Definitions: scripts/lib/double_escape.py")
    if cards:
        print("\nA library hub card is built from the page's own description by scripts/build-library-hub.js,\n"
              "whose decode() does not yet read every reference (&#x27; among them). Until it does, a card can show\n"
              "one; it is reported here and never fails. To keep the card clean meanwhile, write the apostrophe in\n"
              "the page's description as ’ (or, on a hand-written page, as &#39;, which decode() reads), or give the\n"
              "hub a card blurb of its own for the page.")
    if unknown:
        return 2
    return 1 if added else 0


if __name__ == "__main__":
    sys.exit(main())
