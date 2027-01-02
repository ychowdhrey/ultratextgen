#!/usr/bin/env python3
"""Add a "how to type + codes" table to symbol pages that have none. Idempotent, deterministic.

  python3 scripts/fix-symbol-codes-table.py --check           # list pages that lack the table (exit 1 if any)
  python3 scripts/fix-symbol-codes-table.py --write [PATH...] # insert it (every symbol page, or only these)

A page qualifies when its primary tile (hero tile, else first tile) is ONE code point and the page carries no
codes table yet (no `content: "\\XXXX"` row and no HTML-entity row). Rows, each derived from the code point so
it cannot be wrong for the page it sits on:
  * Windows Alt code   only when the code decodes to this character in CP1252 (`Alt+0NNN`) or in BOTH CP437 and
                       CP850 (`Alt+NNN`); an OEM code that differs by code page is never printed.
  * Word (Windows)     hex code + Alt+X (BMP characters).
  * Windows / Mac      emoji pictographs only: the emoji picker (`Win+.`, `Control+Command+Space`).
  * HTML entity        named reference when HTML 4 defines one, plus the numeric reference.
  * CSS content        the escape.
Labels come from each locale's own existing typing sections (scripts/lib/symbol_code_labels.json), never
translated on the fly. Definition of "qualifies": scripts/lib/symbol_pages.py.
"""
import glob, html, html.entities, json, os, re, sys, unicodedata
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
import symbol_pages as sp

ROOT = sp.ROOT
LABELS = json.load(open(os.path.join(ROOT, "scripts", "lib", "symbol_code_labels.json"), encoding="utf-8"))
TILE_FIRST = re.compile(r'<button\b[^>]*\bclass="[^"]*symbol-(?:hero-)?tile[^"]*"[^>]*\bdata-symbol="([^"]*)"')


def primary_symbol(src):
    m = re.search(r'<button\b[^>]*symbol-hero-tile[^>]*\bdata-symbol="([^"]*)"', src) or TILE_FIRST.search(src)
    return html.unescape(m.group(1)) if m else None


def has_codes_table(src):
    return bool(re.search(r'content:\s*"\\[0-9A-Fa-f]{4,6}"', src) or re.search(r"<code>&amp;#?[A-Za-z0-9]+;</code>", src))


# Windows (ANSI, OEM) code pages for page languages that do not use 1252/437. Alt+0NNN types from the first and
# Alt+NNN from the second, so a Western code is only printed for these locales when it types the same character.
LOCALE_CODE_PAGES = {
    **{loc: ("cp1250", "cp852") for loc in ("pl", "cs", "sk", "hu", "hr", "sl", "bs", "ro")},
    **{loc: ("cp1251", "cp866") for loc in ("ru", "uk", "kk")},
    "bg": ("cp1251", "cp866"), "sr": ("cp1251", "cp855"), "el": ("cp1253", "cp737"), "tr": ("cp1254", "cp857"),
    "he": ("cp1255", "cp862"), "ar": ("cp1256", "cp720"), "th": ("cp874", "cp874"), "vi": ("cp1258", "cp1258"),
    **{loc: ("cp1257", "cp775") for loc in ("lt", "lv", "et")},
}


def types_in_locale(code, ch, loc):
    """True when the Alt code `code` (digits) still types `ch` under the page language's Windows code page."""
    pages = LOCALE_CODE_PAGES.get(loc)
    if not pages:
        return True
    try:
        return bytes([int(code)]).decode(pages[0] if code.startswith("0") else pages[1]) == ch
    except (UnicodeDecodeError, ValueError):
        return False


def alt_code(ch, loc="en"):
    cp = ord(ch)
    try:
        b = ch.encode("cp1252")
        if len(b) == 1 and b[0] >= 0x80 and types_in_locale("%04d" % b[0], ch, loc):
            return "Alt+%04d" % b[0]
    except UnicodeEncodeError:
        pass
    try:
        b437, b850 = ch.encode("cp437"), ch.encode("cp850")
        if len(b437) == 1 and b437 == b850 and 0x20 <= b437[0] < 0x7F and types_in_locale(str(b437[0]), ch, loc):
            return "Alt+%d" % b437[0]
    except UnicodeEncodeError:
        pass
    return None


def named_entity(ch):
    for name, cp in html.entities.name2codepoint.items():
        if cp == ord(ch):
            return "&" + name + ";"
    return None


def rows_for(ch, labels, loc="en"):
    cp = ord(ch)
    emoji = "emoji" in unicodedata.name(ch, "").lower() or cp >= 0x1F000 or sp.is_default_emoji(ch)
    esc = lambda s: s.replace("&", "&amp;")
    # the first row names the character the table is about (language-neutral, so the heading stays a fixed template string)
    shown = "U+%04X" % cp if cp == 0x2014 else ch   # a literal em dash would read as a banned dash in copy
    rows = [("Unicode", ("<code>U+%04X</code> %s" % (cp, html.escape(shown, quote=False))) if cp != 0x2014 else "<code>U+2014</code>")]
    if emoji:
        rows.append(("Windows", "<code>Win+.</code>"))
        rows.append((labels["mac"], "<code>Control+Command+Space</code>"))
    else:
        a = alt_code(ch, loc)
        if a:
            rows.append((labels["alt"], "<code>%s</code>" % a))
        if cp <= 0xFFFF:
            rows.append(("Word (Windows)", "<code>%04X</code> \u2192 <code>Alt+X</code>" % cp))
    ent = named_entity(ch)
    num = "&#%d;" % cp
    rows.append((labels["html"], ("<code>%s</code> / <code>%s</code>" % (esc(ent), esc(num))) if ent else "<code>%s</code>" % esc(num)))
    rows.append((labels["css"], '<code>content: "\\%s"</code>' % ("%04X" % cp if cp <= 0xFFFF else "%06X" % cp)))
    return rows


def block(rows, labels, ch=""):
    t = '<!-- TYPING -->\n<section class="editorial-section">\n  <span class="article-section-label">%s</span>\n  <h2>%s</h2>\n' % (html.escape(labels["label"], quote=False), html.escape(labels["h2"], quote=False))
    t += '  <div class="data-table-wrap">\n    <table class="data-table">\n      <thead>\n        <tr><th>%s</th><th>%s</th></tr>\n      </thead>\n      <tbody>\n' % (labels["th_method"], labels["th_input"])
    for a, b in rows:
        t += "        <tr><td>%s</td><td>%s</td></tr>\n" % (a, b)
    return t + "      </tbody>\n    </table>\n  </div>\n</section>\n\n<div class=\"section-divider\"></div>\n\n"


def insert(src, blk):
    m = re.search(r"<!-- (?:SOURCES|FAQ|CTA)[^>]*-->", src) or re.search(r"<!-- (?:RELATED|FOOTER)[^>]*-->", src) or re.search(r"<footer\b", src)
    if not m:
        return None
    head = src[: m.start()]
    if not head.rstrip().endswith('<div class="section-divider"></div>'):
        blk = '<div class="section-divider"></div>\n\n' + blk
    return head + blk + src[m.start():]


def qualifies(rel, src):
    if not sp.is_symbol_page(rel) or has_codes_table(src):
        return None
    ch = primary_symbol(src)
    if not ch:
        return None
    ch = sp.strip_vs(ch)
    if len(ch) != 1 or ord(ch) < 0x80 and not ch.isprintable() or not sp.assigned(ord(ch), sp.load_assigned()[1]):
        return None
    if unicodedata.category(ch) in ("Cf", "Zs", "Cc", "Mn") or ord(ch) in (0x2800, 0x3164):
        return None
    return ch


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    rels = args or sorted(os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "**/symbol/*/index.html"), recursive=True))
    n = w = skipped = 0
    for rel in rels:
        loc = rel.split("/")[0] if not rel.startswith("symbol/") else "en"
        src = open(os.path.join(ROOT, rel), encoding="utf-8").read()
        ch = qualifies(rel, src)
        if ch is None:
            continue
        emoji = "emoji" in unicodedata.name(ch, "").lower() or ord(ch) >= 0x1F000 or sp.is_default_emoji(ch)
        if emoji and "--emoji" not in sys.argv and not args:
            continue   # emoji are typed from the picker; the table is added to them only on request (--emoji or explicit paths)
        labels = LABELS.get(loc)
        if not labels:
            skipped += 1
            continue
        n += 1
        if "--write" in sys.argv:
            new = insert(src, block(rows_for(ch, labels, loc), labels, ch))
            if new is None:
                print("no insertion point:", rel)
                continue
            open(os.path.join(ROOT, rel), "w", encoding="utf-8").write(new)
            w += 1
        elif "--check" in sys.argv:
            print("no codes table:", rel)
    print(f"{n} page(s) lack the table; {w} written; {skipped} skipped (no labels for the locale)")
    sys.exit(1 if ("--check" in sys.argv and n) else 0)
