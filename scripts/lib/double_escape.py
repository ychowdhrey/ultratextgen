"""Shared definition of a character reference that readers see as literal text because it was escaped twice.

One definition, used by `scripts/check-double-escape.py` (gate and audit) and `scripts/test-double-escape.py`.
Never restate it anywhere else.

The defect: text that was HTML-escaped twice. `Kaomoji &amp;amp; faces` renders the literal text
`Kaomoji &amp; faces`, and `d&amp;#x27;amour` renders `d&#x27;amour`. It has shipped from four sources:
a page spec that stored `&amp;` in a field its generator escapes again, a hub builder that decoded only
some references before re-escaping, a copy step that escaped text which already was HTML, and hand edits.

Two shapes are gated, because outside the exemptions below they are never a deliberate demonstration:

  escaped-conjunction   `&amp;amp;` used as "and": whitespace on both sides, or, on a side without whitespace,
                        a character of a script written without spaces between words (Han, kana, Hangul,
                        Thai, Lao, Khmer, Myanmar, CJK punctuation), as in `コピー&amp;amp;ペースト`.
  escaped-typographic   a double-escaped apostrophe or quotation mark (`&amp;#39;`, `&amp;#x27;`, `&amp;apos;`,
                        `&amp;quot;`, `&amp;#8216;` `&amp;#8217;` `&amp;#8220;` `&amp;#8221;` and their named forms).

They are read in three places:

  page text and attributes   one level of `&amp;` in front of the reference (the HTML above). Attribute values
                             in double or single quotes.
  JSON-LD plain-text fields  `headline`, `alternativeHeadline`, `name`, `description` and `caption` are not
                             HTML-decoded, so the reference itself is the defect there: `"headline": "X &amp; Y"`
                             reaches a structured-data reader as `X &amp; Y`.
  library page specs         (`data/library_page_specs/**.json`) the generator escapes every field except
                             `paragraphs` and `sources`, so a stored `&amp;` or `&#39;` in any other field reaches
                             the page double-escaped. `paragraphs` and `sources` are emitted as HTML and are not
                             read here: the page they produce is. Copy-tile entries (`symbols`) are skipped for the
                             same reason tile labels are.

A hit is a DEMONSTRATION, and is not reported, when the page is showing the reference itself:
  - it sits inside <code>, <kbd>, <pre>, <samp>, <script> or <style> (JSON-LD is read separately, above);
  - it is on a copy tile's label: a `symbol-tile` aria-label, or a `flag-label` that begins with the reference
    (`&amp;amp; — Ampersand`), the way an entity page names the code a tile copies;
  - it stands next to another reference escaped the same way, separated only by spaces or list punctuation
    (`&amp;quot; &amp;#x27;`);
  - its sentence lists references: it holds a run of at least three, of any escaping level
    (`&amp; &lt; &gt;`, `&amp;amp; &amp;lt; &amp;gt;`), the way a list of entities is written;
  - its own sentence names HTML or XML, or a word that starts with "entit" (entity, entité, entidad), BEFORE it,
    as in "In HTML, escape it as &amp;amp;".
Only visible text counts for the last two: not a tag, a class name, or a URL or slug inside an attribute (a URL
written out in the visible text does count), and not the sentences before or after the hit's own
(`ko/symbol/hwilcheeo-giho` once excused a defect because the NEXT sentence said "HTML"). A sentence ends at
. ! ? before a space, at a terminator such as 。, or at a tag that is not inline (a paragraph, a heading, a list
item, a table cell, the block inside a card), so text never runs from one block card into the next. Inline
elements (a link, a span, an image, ruby) do not end it: the links of one chip row or breadcrumb read as one
sentence. Thai marks a sentence end with a space, not a character, so a Thai block reads as one sentence, of
which the last 300 characters before the hit count.

Not gated (a review item, not a gate):
  - in page text, `&amp;lt;`, `&amp;gt;`, `&amp;nbsp;` and symbol references such as `&amp;copy;`. Reference
    pages demonstrate those in running prose in every locale, so a rule for them cannot tell a demonstration
    from a defect;
  - in JSON-LD plain-text fields, a single reference other than the two shapes (`&gt;`, `&lt;`, `&copy;`);
  - FAQ answer `text` in JSON-LD. The library generator writes it as plain text (the characters the reader
    sees), but schema.org lets it carry HTML and some pages write it that way, so a reference there is not a
    finding until the site settles on one convention;
  - an ampersand used as "and" between two Latin letters (`Q&amp;amp;A`), or right after a tag.

Generated hub cards: on a library hub (`library/index.html`, `<locale>/library/index.html`),
`scripts/build-library-hub.js` writes the text between its own markers (HUB_MARK_OPEN and HUB_MARK_CLOSE) from
each page's title and description. Its `decode()` (`scripts/lib/library-hub-data.js`) reads `&#39;` and `&quot;`
but leaves `&#x27;`, `&apos;`, `&#34;`, `&#x22;` and the curly-quote references as written, then escapes the
text, so a card can show one of those when the page it is built from is correct. That finding, and only that
one, is REPORTED, never failed (`split_generated`): the author of a change cannot fix generated output by hand,
and the page the card is built from is read on its own. Anything else inside the block fails as it does on any
page: an ampersand used as "and", `&amp;#39;`, `&amp;quot;`, the same markers on a page that is not a hub, or a
block opened by any other comment. Those come from the builder, its hand-written UI strings
(`data/library_hub_i18n.json`) or a hand edit, which a change can fix.

The gate counts only what a change ADDS (`new_findings`): the site carries findings this definition reports
on pages that are not repaired yet, and a page that keeps one must not turn an unrelated change red.
"""
import collections
import json
import re

_REF = r"(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,10});"
_TYPOGRAPHIC = r"(?:#39|#[xX]27|apos|quot|#34|#[xX]22|#8216|#8217|#8220|#8221|lsquo|rsquo|ldquo|rdquo);"

# Scripts written without spaces between words, and CJK punctuation: an ampersand used as "and" there can have a
# letter on both sides (コピー&ペースト).
_NO_SPACE = ("\u0E00-\u0EFF\u1000-\u109F\u1100-\u11FF\u1780-\u17FF\u3000-\u303F\u3040-\u30FF\u3130-\u318F"
             "\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFF66-\uFF9F")
_SIDE = r"[\s" + _NO_SPACE + r"]"

# On a page: one level of `&amp;` in front of the reference.
PAGE_CONJUNCTION = re.compile(r"(?<=" + _SIDE + r")&amp;amp;(?=" + _SIDE + r")")
PAGE_TYPOGRAPHIC = re.compile(r"&amp;" + _TYPOGRAPHIC)

# Where the text should hold the plain character (a spec field the generator escapes, a JSON-LD plain-text
# field): the reference itself.
SPEC_CONJUNCTION = re.compile(r"(?<=" + _SIDE + r")&amp;(?=" + _SIDE + r")")
SPEC_TYPOGRAPHIC = re.compile(r"&" + _TYPOGRAPHIC)

# What may stand between two references in a run. Never ";": it closes the reference before it.
_SEPARATORS = " \t,/|、，·"
_SEP = "[" + re.escape(_SEPARATORS) + "]*"
# A reference at any escaping level (`&lt;`, `&amp;lt;`, `&amp;amp;lt;`), and at exactly one or two levels.
_ANY_LEVEL_REF = re.compile(r"&(?:amp;)*" + _REF)
_PAGE_LEVEL = (re.compile("&amp;" + _REF + _SEP + "$"), re.compile(_SEP + "&amp;" + _REF))
_PLAIN_LEVEL = (re.compile("&" + _REF + _SEP + "$"), re.compile(_SEP + "&" + _REF))
# A sentence that holds this many references in a run is a list of entities.
RUN_MIN = 3

# "entit" only at the start of a word: entity, entité, entidad, Entität. Unanchored it also matched "identity"
# and "identité", which excused a real defect in a French meta description during the gate's own probes.
_NAMES_THE_MARKUP = re.compile(r"(?<![A-Za-z])(?:X?HTML|XML)|(?<![A-Za-z])entit", re.I)
# Where a sentence ends: . ! ? before whitespace or the end, or a terminator that needs no space after it.
_SENTENCE_END = re.compile(r"[.!?](?=\s|$)|[。！？．؟।]")
# How much of the sentence before a hit is read. Longer than any demonstration sentence on the site.
CONTEXT = 300

_BLANKED = re.compile(r"<(script|style|code|kbd|pre|samp)\b[^>]*>.*?</\1\s*>", re.S | re.I)
_JSONLD = re.compile(r"<script\b[^>]*\btype\s*=\s*[\"']application/ld\+json[\"'][^>]*>(.*?)</script\s*>", re.S | re.I)

# The block scripts/build-library-hub.js writes (its MARK_OPEN and MARK_CLOSE, verbatim), the pages it writes it
# on, and the double-escaped references a card in it can show because decode() in scripts/lib/library-hub-data.js
# leaves them as written (it reads `&#39;` and `&quot;`, so `&amp;#39;` and `&amp;quot;` are not among them).
HUB_MARK_OPEN = "<!-- library-hub:begin (generated by scripts/build-library-hub.js) -->"
HUB_MARK_CLOSE = "<!-- library-hub:end -->"
_GENERATED = re.compile(re.escape(HUB_MARK_OPEN) + ".*?" + re.escape(HUB_MARK_CLOSE), re.S)
_HUB_PAGE = re.compile(r"(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})*/)?library/index\.html")
_HUB_UNDECODED = re.compile(r"&amp;(?:#[xX]27|apos|#34|#[xX]22|#8216|#8217|#8220|#8221|lsquo|rsquo|ldquo|rdquo);")

# A comment, a tag, a `<` that opens no tag, or text. Inside a tag a quote opens a quoted run only where it starts
# an attribute value (after `=`), as in HTML: a `>` inside a quoted value does not end the tag
# (`content="&amp; < >"`), and a stray quote elsewhere is an ordinary character, so it cannot pair with a quote in
# a later tag and swallow the text between. Each alternative starts on a different character: no backtracking.
_TOKEN = re.compile(r"<!--.*?-->|<[A-Za-z/!?](?:[^>=]|=(?!\s*[\"'])|=\s*\"[^\"]*\"|=\s*'[^']*')*>|<|[^<]+", re.S)
_ATTR = re.compile(r"([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:\"([^\"]*)\"|'([^']*)')")
_TAG_NAME = re.compile(r"</?\s*([A-Za-z][A-Za-z0-9-]*)")
# Phrasing tags that do not end the text a sentence is read from. Any other tag does (p, li, td, h1-h6, div, a
# card's own block): a sentence never runs from one block card or cell into the next. An image (with the
# `<source>` of a `<picture>`) and ruby annotation sit inside a sentence, so they do not end it either.
_INLINE = frozenset("a abbr b bdi bdo br cite data del dfn em i img ins mark picture q rp rt ruby s small source "
                    "span strong sub sup time u var wbr".split())

# `paragraphs` and `sources` entries are emitted as HTML; a `symbols` entry is a copy tile, whose label names the
# code it copies.
SKIPPED_SPEC_FIELDS = {"paragraphs", "sources", "symbols"}
# JSON-LD fields read as plain text. FAQ `acceptedAnswer.text` is deliberately absent (see the module docstring).
JSONLD_PLAIN_TEXT_KEYS = {"headline", "alternativeHeadline", "name", "description", "caption"}


def _blank(match):
    """Replace a skipped element with the same number of newlines, so line numbers hold."""
    return "\n" * match.group(0).count("\n")


def _next_to_another(text, m, level):
    """True when a reference escaped like the hit touches it, with only separators between."""
    before, after = level
    return bool(before.search(text[max(0, m.start() - 60):m.start()]) or after.match(text, m.end()))


def _sentence_before(context):
    """The end of `context` that belongs to the sentence it closes on."""
    context = context[-CONTEXT:]
    start = 0
    for m in _SENTENCE_END.finditer(context):
        start = m.end()
    return context[start:]


def _longest_run(s):
    """The most references that stand in a row in s, any escaping level, separators between them."""
    best = n = 0
    last = None
    for m in _ANY_LEVEL_REF.finditer(s):
        n = n + 1 if last is not None and not s[last:m.start()].strip(_SEPARATORS) else 1
        best = max(best, n)
        last = m.end()
    return best


def _demonstration(text, m, context, level):
    """True when the hit is showing a reference rather than using one.

    `text` is the string the hit was found in (a text node, an attribute value, a JSON-LD or spec string);
    `context` is the visible text of the same block that precedes the hit; `level` the reference shape that
    counts as escaped the same way."""
    if _next_to_another(text, m, level):
        return True
    before = _sentence_before(context)
    if _NAMES_THE_MARKUP.search(before):
        return True
    after = text[m.end():m.end() + CONTEXT]
    end = _SENTENCE_END.search(after)
    return _longest_run(before + m.group(0) + (after[:end.start()] if end else after)) >= RUN_MIN


def _hits(text, conjunction, typographic):
    for shape, rx in (("escaped-conjunction", conjunction), ("escaped-typographic", typographic)):
        for m in rx.finditer(text):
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


def _detail(text, m):
    s = max(0, m.start() - 30)
    return text[s:m.end() + 30].strip()


def _plain_text_hits(text):
    """Hits in text that should hold the plain character: -> [(shape, detail, reference)]."""
    out = []
    for shape, m in _hits(text, SPEC_CONJUNCTION, SPEC_TYPOGRAPHIC):
        if _demonstration(text, m, text[:m.start()], _PLAIN_LEVEL):
            continue
        out.append((shape, _detail(text, m), m.group(0)))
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

    def report(shape, pos, text, m):
        out.append((shape, src.count("\n", 0, pos) + 1, _detail(text, m), m.group(0)))

    carry = ""            # visible text since the last tag that is not inline
    label = None          # visible text of the flag-label being read, or None outside one
    label_tag = ""
    for tok in _TOKEN.finditer(src):
        text = tok.group(0)
        if text.startswith("<!--"):
            continue
        if text.startswith("<"):
            name = _TAG_NAME.match(text)
            name = name.group(1).lower() if name else ""
            if name not in _INLINE:
                carry = ""
            closing = text.startswith("</")
            if "flag-label" in text and not closing:
                label, label_tag = "", name
            elif closing and name == label_tag:
                label, label_tag = None, ""
            tile = "symbol-tile" in text
            for a in _ATTR.finditer(text):
                if tile and a.group(1).lower() == "aria-label":
                    continue
                value = a.group(2) if a.group(2) is not None else a.group(3)
                start = a.start(2) if a.group(2) is not None else a.start(3)
                for shape, m in _hits(value, PAGE_CONJUNCTION, PAGE_TYPOGRAPHIC):
                    if not _demonstration(value, m, value[:m.start()], _PAGE_LEVEL):
                        report(shape, tok.start() + start + m.start(), value, m)
            continue
        for shape, m in _hits(text, PAGE_CONJUNCTION, PAGE_TYPOGRAPHIC):
            if label is not None and not (label + text[:m.start()]).strip():
                continue  # the flag-label begins with the reference: it names the code its tile copies
            if not _demonstration(text, m, carry + text[:m.start()], _PAGE_LEVEL):
                report(shape, tok.start() + m.start(), text, m)
        carry = (carry + text)[-CONTEXT:]
        if label is not None:
            label += text
    out.sort(key=lambda f: (f[1], f[0], f[2]))
    return out


def is_hub(rel):
    """True for a library hub, the only page scripts/build-library-hub.js writes a block on."""
    return bool(_HUB_PAGE.fullmatch(rel))


def generated_lines(src):
    """-> [(first, last)] line ranges (1-based, inclusive) of the blocks scripts/build-library-hub.js wrote."""
    return [(src.count("\n", 0, m.start()) + 1, src.count("\n", 0, m.end()) + 1) for m in _GENERATED.finditer(src)]


def split_generated(rel, src, found):
    """-> (gated, generated) for the page findings of `src`, the page at `rel`.

    `generated` holds only what a hub card can show while the page it is built from is correct: on a library
    hub, inside the builder's own block, an apostrophe or quotation mark whose reference decode() leaves as
    written. Everything else is gated, inside the block or not (see the module docstring)."""
    if not is_hub(rel):
        return list(found), []
    spans = generated_lines(src)
    gated, generated = [], []
    for f in found:
        card = (f[0] == "escaped-typographic" and _HUB_UNDECODED.fullmatch(f[3])
                and any(a <= f[1] <= b for a, b in spans))
        (generated if card else gated).append(f)
    return gated, generated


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
