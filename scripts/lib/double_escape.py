"""Shared definition of a character reference that readers see as literal text because it was escaped twice.

One definition, used by `scripts/check-double-escape.py` (gate and audit) and `scripts/test-double-escape.py`.
Never restate it anywhere else.

The defect: text that was HTML-escaped twice. `Kaomoji &amp;amp; faces` renders the literal text
`Kaomoji &amp; faces`, and `d&amp;#x27;amour` renders `d&#x27;amour`. It has shipped from four sources:
a page spec that stored `&amp;` in a field its generator escapes again, a hub builder that decoded only
some references before re-escaping, a copy step that escaped text which already was HTML, and hand edits.

Two shapes are gated, because they are never a deliberate demonstration outside the exemptions below:

  escaped-conjunction   `&amp;amp;` with whitespace on both sides: an ampersand used as "and".
  escaped-typographic   a double-escaped apostrophe or quotation mark (`&amp;#39;`, `&amp;#x27;`, `&amp;apos;`,
                        `&amp;quot;`, `&amp;#8216;` `&amp;#8217;` `&amp;#8220;` `&amp;#8221;` and their named forms).

They are read in three places:

  page text and attributes   one level of `&amp;` in front of the reference (the HTML above).
  JSON-LD plain-text fields  `headline`, `alternativeHeadline`, `name`, `description` and `caption` are not
                             HTML-decoded, so the reference itself is the defect there: `"headline": "X &amp; Y"`
                             reaches a structured-data reader as `X &amp; Y`. FAQ answer `text` is not read: the
                             site writes it both ways, and a reference there is valid HTML.
  library page specs         (`data/library_page_specs/**.json`) the generator escapes every field except
                             `paragraphs`, so a stored `&amp;` or `&#39;` reaches the page double-escaped.
                             Copy-tile entries (`symbols`) are skipped for the same reason tile labels are.

A hit is a DEMONSTRATION, and is not reported, when the page is showing the reference itself:
  - it sits inside <code>, <kbd>, <pre>, <samp>, <script> or <style> (JSON-LD is read separately, above);
  - it is on a copy tile's label (`symbol-tile` aria-label, `flag-label` text), where an entity page names
    the code it copies;
  - it stands in a run of references (`&amp;amp; &amp;lt; &amp;gt;`), the way a list of entities is written;
  - the text around it (the same source line or string, at most WINDOW characters either side) names HTML or
    XML or a word that starts with "entit" (entity, entité, entidad), as in "In HTML, escape it as &amp;amp;".

Not covered, on purpose: `&amp;lt;`, `&amp;gt;`, `&amp;nbsp;` and symbol references such as `&amp;copy;`.
Reference pages demonstrate those in running prose in every locale, so a rule for them cannot tell a
demonstration from a defect; they stay a review item.

The gate counts only what a change ADDS (`new_findings`): the site carries findings this definition reports
on pages that are not repaired yet, and a page that keeps one must not turn an unrelated change red.
"""
import collections
import json
import re

WINDOW = 300

_REF = r"(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,10});"
_TYPOGRAPHIC = r"(?:#39|#[xX]27|apos|quot|#34|#[xX]22|#8216|#8217|#8220|#8221|lsquo|rsquo|ldquo|rdquo);"

# On a page: one level of `&amp;` in front of the reference.
PAGE_CONJUNCTION = re.compile(r"(?<=\s)&amp;amp;(?=\s)")
PAGE_TYPOGRAPHIC = re.compile(r"&amp;" + _TYPOGRAPHIC)
PAGE_ANY_DOUBLE = re.compile(r"&amp;" + _REF)

# Where the text should hold the plain character (a spec field the generator escapes, a JSON-LD plain-text
# field): the reference itself.
SPEC_CONJUNCTION = re.compile(r"(?<=\s)&amp;(?=\s)")
SPEC_TYPOGRAPHIC = re.compile(r"&" + _TYPOGRAPHIC)
SPEC_ANY_REF = re.compile(r"&" + _REF)

# "entit" only at the start of a word: entity, entité, entidad, Entität. Unanchored it also matched "identity"
# and "identité", which excused a real defect in a French meta description during the gate's own probes.
_NAMES_THE_MARKUP = re.compile(r"HTML|XML|(?<![A-Za-z])entit", re.I)
# What may stand between two references in a run. Never ";": it closes the reference before it.
_RUN_SEPARATORS = " \t,/|、，·"
_BLANKED = re.compile(r"<(script|style|code|kbd|pre|samp)\b[^>]*>.*?</\1\s*>", re.S | re.I)
_JSONLD = re.compile(r"<script\b[^>]*\btype\s*=\s*[\"']application/ld\+json[\"'][^>]*>(.*?)</script\s*>", re.S | re.I)
_TOKEN = re.compile(r"<[^>]*>|[^<]+")
_ATTR = re.compile(r"([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*\"([^\"]*)\"")

# `paragraphs` entries are emitted as-is; a `symbols` entry is a copy tile, whose label names the code it copies.
SKIPPED_SPEC_FIELDS = {"paragraphs", "symbols"}
# JSON-LD fields read as plain text. FAQ `acceptedAnswer.text` is deliberately absent (see the module docstring).
JSONLD_PLAIN_TEXT_KEYS = {"headline", "alternativeHeadline", "name", "description", "caption"}


def _blank(match):
    """Replace a skipped element with the same number of newlines, so line numbers hold."""
    return "\n" * match.group(0).count("\n")


def _in_run(text, start, end, any_ref):
    """True when another reference of the same escaping level touches this one."""
    before = text[:start].rstrip(_RUN_SEPARATORS)
    after = text[end:].lstrip(_RUN_SEPARATORS)
    for m in any_ref.finditer(before[-40:]):
        if m.end() == len(before[-40:]):
            return True
    return bool(any_ref.match(after))


def _names_the_markup(line, col_start, col_end):
    return bool(_NAMES_THE_MARKUP.search(line[max(0, col_start - WINDOW):col_end + WINDOW]))


def _hits(text, conjunction, typographic, any_ref):
    for shape, rx in (("escaped-conjunction", conjunction), ("escaped-typographic", typographic)):
        for m in rx.finditer(text):
            if _in_run(text, m.start(), m.end(), any_ref):
                continue
            yield shape, m


def _walk(node, path):
    if isinstance(node, dict):
        for k, v in node.items():
            yield from _walk(v, path + [str(k)])
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from _walk(v, path + [str(i)])
    elif isinstance(node, str):
        yield path, node


def _plain_text_hits(text):
    """Hits in text that should hold the plain character: -> [(shape, detail, reference)]."""
    out = []
    for shape, m in _hits(text, SPEC_CONJUNCTION, SPEC_TYPOGRAPHIC, SPEC_ANY_REF):
        if _names_the_markup(text, m.start(), m.end()):
            continue
        s = max(0, m.start() - 30)
        out.append((shape, text[s:m.end() + 30].strip(), m.group(0)))
    return out


def page_findings(src):
    """-> list of (shape, line, detail, reference) for one HTML page."""
    out = []
    for block in _JSONLD.finditer(src):
        try:
            data = json.loads(block.group(1))
        except ValueError:
            continue  # an unparsable block is check:jsonld-parse's finding, not this one's
        line = src.count("\n", 0, block.start(1)) + 1
        for path, text in _walk(data, []):
            if path and path[-1] in JSONLD_PLAIN_TEXT_KEYS:
                for shape, detail, ref in _plain_text_hits(text):
                    out.append((shape, line, "JSON-LD " + ".".join(path) + ": " + detail, ref))

    src = _BLANKED.sub(_blank, src)
    lines = src.split("\n")
    line_starts = [0]
    for ln in lines:
        line_starts.append(line_starts[-1] + len(ln) + 1)

    def locate(pos):
        lo, hi = 0, len(line_starts) - 1
        while lo < hi - 1:
            mid = (lo + hi) // 2
            if line_starts[mid] <= pos:
                lo = mid
            else:
                hi = mid
        return lo, pos - line_starts[lo]

    def report(shape, unit_start, m, unit):
        line_no, col = locate(unit_start + m.start())
        line = lines[line_no]
        if _names_the_markup(line, col, col + len(m.group(0))):
            return
        s = max(0, m.start() - 30)
        out.append((shape, line_no + 1, unit[s:m.end() + 30].strip(), m.group(0)))

    in_flag_label = False
    for tok in _TOKEN.finditer(src):
        text = tok.group(0)
        if text.startswith("<"):
            tile = "symbol-tile" in text
            in_flag_label = "flag-label" in text and not text.startswith("</")
            for a in _ATTR.finditer(text):
                if tile and a.group(1).lower() == "aria-label":
                    continue
                value = a.group(2)
                for shape, m in _hits(value, PAGE_CONJUNCTION, PAGE_TYPOGRAPHIC, PAGE_ANY_DOUBLE):
                    report(shape, tok.start() + a.start(2), m, value)
        else:
            if in_flag_label:
                continue
            for shape, m in _hits(text, PAGE_CONJUNCTION, PAGE_TYPOGRAPHIC, PAGE_ANY_DOUBLE):
                report(shape, tok.start(), m, text)
    out.sort(key=lambda f: (f[1], f[0], f[2]))
    return out


def spec_findings(src):
    """-> list of (shape, field, detail, reference) for one library page spec. Raises ValueError on unreadable JSON."""
    spec = json.loads(src)
    out = []
    for path, text in _walk(spec, []):
        if SKIPPED_SPEC_FIELDS.intersection(path):
            continue
        for shape, detail, ref in _plain_text_hits(text):
            out.append((shape, ".".join(path), detail, ref))
    return out


def check_page(src):
    """-> list of (shape, line, detail) for one HTML page."""
    return [f[:3] for f in page_findings(src)]


def check_spec(src):
    """-> list of (shape, field, detail) for one library page spec. Raises ValueError on unreadable JSON."""
    return [f[:3] for f in spec_findings(src)]


def new_findings(base, head):
    """The findings in head beyond those base already had ([] for a new file): what a change ADDS.

    A head finding whose shape, detail and reference also stand in base is old. The rest are matched by
    (shape, reference) count, so text edited around an old reference, or a regenerated page that moves it,
    does not make it new, and a second copy of it is. Same counting as scripts/lib/tile_unicode.new_defects."""
    by_detail = collections.Counter((f[0], f[2], f[3]) for f in base)
    by_ref = collections.Counter((f[0], f[3]) for f in base)
    rest = []
    for f in head:
        key = (f[0], f[2], f[3])
        if by_detail[key] > 0:
            by_detail[key] -= 1
            by_ref[(f[0], f[3])] -= 1
        else:
            rest.append(f)
    out = []
    for f in rest:
        if by_ref[(f[0], f[3])] > 0:
            by_ref[(f[0], f[3])] -= 1
        else:
            out.append(f)
    return out


def is_page(rel):
    return rel.endswith(".html")


def is_spec(rel):
    return rel.startswith("data/library_page_specs/") and rel.endswith(".json") and "/_" not in rel
