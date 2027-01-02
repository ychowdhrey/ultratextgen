#!/usr/bin/env python3
"""Fail when a page's document structure would hide its own <head> metadata.

Why this exists
---------------
On 2026-08-13 two pages — es/decorador-de-texto and es/simbolos-para-free-fire —
were found with an `<link rel="alternate" hreflang=...>` sitting ABOVE
`<!DOCTYPE html>`. Two separate failures from one line:

  1. Anything before the doctype puts the browser in quirks mode.
  2. The link is outside <head>, so no crawler counts it — while every audit in
     this repo *did* count it, because they grep the file as text. The page was
     the only declared `tr` (resp. `vi`) sibling in its cluster, so the mesh
     looked complete and was not.

Root cause was in scripts/audit-hreflang.js, now fixed: its anchor regexes
matched only double-quoted `rel="alternate"`. These two pages are the only two
on the site written with single-quoted attributes, so no anchor was found,
`lastAltIdx` stayed -1, and `lastAltIdx + 1` spliced the new link in at line 0 —
sailing straight past the `if (insertAt < 0) continue` guard that existed to
prevent exactly this.

The lesson generalises past hreflang: a text-level audit cannot tell where in
the document a tag lives, so "the string is in the file" is not the same claim
as "a crawler will see it." This check asks the structural question the others
cannot.

Checks (all currently at zero site-wide, which is why this gates):
  * no content before <!DOCTYPE
  * a </head> exists
  * no rel=alternate / rel=canonical after </head>
  * at most one canonical per page
  * a <meta name=viewport> inside <head> (added 2026-10-03, see below)
  * a page that defers header.js has a #shared-header placeholder
    (added 2026-12-19, see below)
  * every <meta> attribute is name="value": an unescaped " inside a value ends
    it early and truncates the description, social title or image alt text

Usage:  python3 scripts/check-document-head.py [paths...]
Exit 0 when clean, 1 otherwise.
"""
import glob
import re
import sys

DOCTYPE_RE = re.compile(r'<!DOCTYPE', re.I)
HEAD_END_RE = re.compile(r'</head>', re.I)
ALT_OR_CANON_RE = re.compile(r'<link[^>]*rel=[\'"](?:alternate|canonical)[\'"][^>]*>', re.I)
CANON_RE = re.compile(r'<link[^>]*rel=[\'"]canonical[\'"][^>]*>', re.I)

# Without a viewport meta a phone lays the page out at the 980px desktop width
# and scales it down: text and tap targets shrink to a third. On 2026-10-03 a
# production audit found 44 hand-built pages (31 th/symbol, 13 zh-tw) rendering
# that way. Matched in either quote style on purpose: seven es pages write
# name='viewport', and a first count that looked for double quotes only
# reported them as missing (the same quote blind spot this file's header
# describes for hreflang).
VIEWPORT_RE = re.compile(r'<meta[^>]*name=[\'"]viewport[\'"][^>]*>', re.I)

# A tile button's aria-label is the last attribute on the tag, so a well-formed
# one always closes as  aria-label="...">  — the quote is immediately followed
# by the tag's own '>'. If anything else follows, the value contained a raw '"'
# that ended the attribute early and left the rest of the label as garbage
# attributes.
#
# This shipped: on 2026-08-13 a pass copied visible labels into aria-label
# without escaping, and 26 labels containing a quoted word — 'often used
# decoratively as a "rewind"/arrow substitute' — silently broke their own
# button. symbol/left-arrow lost its only tile as a result. Nothing caught it
# until a downstream parser reported the section as empty.
TILE_ARIA_RE = re.compile(
    r'<button class="flag-emoji symbol-tile" data-symbol="[^"]*" aria-label="[^"]*"(?!>)')

# header.js replaces #shared-header with the site header, and the placeholder's
# min-height bands in style.css hold that space until it runs. A deferred (or
# async) header.js runs after the page has painted, so a page that defers it
# with no placeholder shows its content first and then pushes all of it down by
# the header's full height (65-229px) when the header arrives. Six hand-built
# pages did that; on a 390px phone four of them measured a layout shift of
# 0.23-0.27 in a lab test (2026-12-19), around Google's 0.25 "poor" line from
# one element. A classic header.js tag in the body inserts the header before
# the content after it is parsed, so it needs no placeholder.
HEADER_JS_RE = re.compile(r'<script\b[^>]*\bsrc=[\'"]/header\.js(?:\?[^\'"]*)?[\'"][^>]*>', re.I)
ATTR_NAME_RE = re.compile(r'\s([^\s"\'>/=]+)(?:\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s"\'=<>`]+))?')
PLACEHOLDER_RE = re.compile(r'<[a-z][a-z0-9-]*\b[^>]*\sid=[\'"]shared-header[\'"]', re.I)
COMMENT_RE = re.compile(r'<!--.*?-->', re.S)

# A raw '"' inside content="..." ends the value there; what follows parses as
# extra attributes. <meta> has no boolean attributes, so anything left after the
# name="value" pairs are removed is that garbage.
META_OK_RE = re.compile(
    r'<meta(?:\s+[a-zA-Z_:][\w:.-]*\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s"\'=<>`]+?(?=\s|/?>)))*\s*/?>', re.I)
META_START_RE = re.compile(r'<meta\b', re.I)
SCRIPT_RE = re.compile(r'<(script|style)\b[^>]*>.*?</\1\s*>', re.I | re.S)


def broken_meta_tags(src):
    """Return the start of each <meta> tag that is not name="value" pairs only.

    Tested from every "<meta" rather than on extracted tags: with one stray quote
    the quotes no longer pair, so no tag can be cut out to inspect.
    """
    visible = SCRIPT_RE.sub('', COMMENT_RE.sub('', src))
    return [visible[m.start():m.start() + 200] for m in META_START_RE.finditer(visible)
            if not META_OK_RE.match(visible, m.start())]


def runs_late(tag):
    """True when a script tag carries a defer or async attribute (by name, not text)."""
    names = {m.group(1).lower() for m in ATTR_NAME_RE.finditer(tag[len('<script'):])}
    return bool(names & {'defer', 'async'})


def check(path):
    """Return a list of problem strings for one file."""
    try:
        src = open(path, encoding='utf-8').read()
    except (OSError, UnicodeDecodeError) as exc:
        return [f'unreadable: {exc}']

    problems = []

    m = DOCTYPE_RE.search(src)
    if not m:
        problems.append('no <!DOCTYPE> at all')
    elif m.start() > 0 and src[:m.start()].strip():
        stray = src[:m.start()].strip().replace('\n', ' ')[:100]
        problems.append(f'content before <!DOCTYPE> (quirks mode): {stray}')

    hm = HEAD_END_RE.search(src)
    if not hm:
        problems.append('no </head>')
        return problems

    head, body = src[:hm.start()], src[hm.end():]

    for stray in ALT_OR_CANON_RE.findall(body):
        problems.append(f'rel=alternate/canonical after </head> (crawlers ignore it): {stray[:90]}')

    if not VIEWPORT_RE.search(head):
        problems.append('no <meta name="viewport"> in <head>: phones render the 980px desktop layout')

    canons = CANON_RE.findall(head)
    if len(canons) > 1:
        problems.append(f'{len(canons)} canonical tags in <head>')

    for tag in broken_meta_tags(src):
        problems.append(
            'meta attribute contains an unescaped double quote, which truncates it '
            f'(write &quot;): {tag[:110]}')

    for m in TILE_ARIA_RE.finditer(src):
        problems.append(
            'tile aria-label contains an unescaped double quote, which ends the '
            f'attribute early and breaks the button: …{m.group(0)[-70:]}')

    late = [t for t in HEADER_JS_RE.findall(src) if runs_late(t)]
    if late and not PLACEHOLDER_RE.search(COMMENT_RE.sub('', body)):
        problems.append(
            f'{late[0]} runs after the page paints, and there is no #shared-header '
            'placeholder to hold its place: the content jumps down when the header lands')

    return problems


def main():
    paths = sys.argv[1:] or sorted(
        p for p in glob.glob('**/index.html', recursive=True) if 'node_modules' not in p)

    if not paths:
        print('UNKNOWN: no page found, so nothing was checked; this is not a pass')
        return 2

    bad = []
    for path in paths:
        for problem in check(path):
            bad.append((path, problem))

    print(f'Scanned {len(paths)} page(s).')
    print(f'  document-structure problems: {len(bad)}')

    if not bad:
        print('\nEvery page declares its head metadata where a crawler will see it,')
        print('and every page that defers header.js holds the header\'s place. ✓')
        return 0

    print()
    for path, problem in bad[:60]:
        print(f'✗ {path}\n    {problem}')
    if len(bad) > 60:
        print(f'  ... and {len(bad) - 60} more')
    print()
    if any('aria-label' in p for _, p in bad):
        print('  Fix (aria-label): HTML-escape the value — a literal " must be &quot;.')
        print('  Anything that copies a visible label into an attribute has to escape it.')
    if any('meta attribute' in p for _, p in bad):
        print('  Fix (meta): write a literal " inside a content attribute as &quot;.')
    if any('viewport' in p for _, p in bad):
        print('  Fix (viewport): add <meta name="viewport" content="width=device-width, initial-scale=1.0">')
        print('  inside <head>, after <meta charset>.')
    if any('shared-header' in p for _, p in bad):
        print('  Fix (header): put <div id="shared-header"></div> directly before the header.js')
        print('  tag; header.js replaces it, and style.css reserves the header\'s height in it.')
    if any('</head>' in p or 'DOCTYPE' in p or 'canonical tags' in p for _, p in bad):
        print('  Fix (placement): move the tag inside <head>, after the canonical.')
        print('  If a generator put it there, fix the generator too — see this file\'s')
        print('  header for the audit-hreflang.js insertion bug that caused the first two.')
    return 1


if __name__ == '__main__':
    sys.exit(main())
