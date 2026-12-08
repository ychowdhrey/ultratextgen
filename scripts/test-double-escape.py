#!/usr/bin/env python3
"""Zero-dependency tests for scripts/lib/double_escape.py and the gate that reads it.

  python3 scripts/test-double-escape.py
The clean page and the clean spec are asserted clean first; each test then breaks exactly ONE thing (a real
pair, so a finding cannot survive for the wrong reason). Each demonstration, in page text, in JSON-LD and in a
spec, is asserted NOT to fire, and its twin with the exemption taken away is asserted to fire, so an exemption
test fails when its exemption code is removed. The gate tests build a throwaway git repository, so they exercise
the real script, wherever this file is run from: the merge base, the delta, renames, generated hub cards, and
every path that must end in UNKNOWN rather than a pass.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "lib"))
import double_escape as de  # noqa: E402

CLEAN = '''<html><head>
<title>Kaomoji &amp; Japanese faces</title>
<meta property="og:title" content="Kaomoji &amp; Japanese faces">
<meta name="description" content="Copy kaomoji: faces for love, a hug or a friend&#39;s birthday.">
</head><body>
<h1>Kaomoji &amp; Japanese faces</h1>
<p>Faces for &#8216;hello&#8217; and for a friend&#39;s birthday.</p>
<a class="compare-card"><h4>Stars &amp; sparkles</h4><p>Stars, sparkles &amp; moons to copy.</p></a>
<button class="flag-emoji symbol-tile" data-symbol="&amp;" aria-label="Copy &amp;amp; : Ampersand">&amp;</button>
<span class="flag-label">&amp;amp; : Ampersand</span>
<table><tr><td>Reference</td><td><code>&amp;amp;</code> / <code>&amp;#39;</code></td></tr></table>
<p class="hero-tagline">&amp;amp; &amp;lt; &amp;gt; &amp;quot; &amp;#x27; : the five that matter.</p>
<p>In HTML, escape it as &amp;amp; since a raw ampersand can start a character reference.</p>
<p>In HTML, the apostrophe is written &amp;#39; or &amp;apos; inside an attribute.</p>
</body></html>'''

CLEAN_LD = {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": "Kaomoji & Japanese faces",
    "description": "Faces for a friend's birthday & more.",
}
CLEAN_FAQ_LD = {
    "@type": "FAQPage",
    "mainEntity": [{"@type": "Question", "name": "Can I copy them?",
                    "acceptedAnswer": {"@type": "Answer", "text": "Yes: copy &amp; paste any face."}}],
}

CLEAN_SPEC = {
    "slug": "kaomoji",
    "title": "Kaomoji & Japanese faces",
    "faq": [{"q": "How do I write it?", "a": "In HTML, escape it as &amp; since a raw ampersand can be misread."}],
    "sections": [
        {"symbols": [{"char": "\"", "label": "&quot; : Quotation mark"}]},
        {"paragraphs": ["Stars &amp; sparkles, and a friend&#39;s <strong>birthday</strong>."]},
    ],
    "related": [{"href": "/library/stars/", "title": "Stars & sparkles", "desc": "Stars, sparkles & moons."}],
    "sources": '<a href="https://example.invalid/">Procter &amp; Gamble&#39;s style guide</a>',
}


def with_ld(*blocks, page=CLEAN):
    tags = "".join('<script type="application/ld+json">\n%s\n</script>\n' % json.dumps(b, ensure_ascii=False, indent=1)
                   for b in blocks)
    return page.replace("</head>", tags + "</head>")


def shapes(src):
    return [s for s, _line, _detail in de.check_page(src)]


def spec_shapes(spec):
    return [s for s, _field, _detail in de.check_spec(json.dumps(spec, ensure_ascii=False))]


def broken_spec(mutate):
    spec = json.loads(json.dumps(CLEAN_SPEC))
    mutate(spec)
    return spec


class Pages(unittest.TestCase):
    def test_clean_is_clean(self):
        self.assertEqual(de.check_page(CLEAN), [])
        self.assertEqual(de.check_page(with_ld(CLEAN_LD, CLEAN_FAQ_LD)), [])

    def test_card_heading_conjunction(self):  # the regression: pt related cards, 2026-12-07
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.assertEqual(shapes(broken), ["escaped-conjunction"])
        self.assertEqual(de.check_page(broken)[0][1], 8)  # the line it names is the line that carries it

    def test_social_card_attribute_conjunction(self):  # og:title carried it on 17 de/nl pages
        broken = CLEAN.replace('og:title" content="Kaomoji &amp; Japanese', 'og:title" content="Kaomoji &amp;amp; Japanese')
        self.assertEqual(shapes(broken), ["escaped-conjunction"])

    def test_title_conjunction(self):
        broken = CLEAN.replace("<title>Kaomoji &amp; Japanese", "<title>Kaomoji &amp;amp; Japanese")
        self.assertEqual(shapes(broken), ["escaped-conjunction"])

    def test_apostrophe_in_text(self):  # hub cards built from a meta description: d&amp;#x27;amour
        broken = CLEAN.replace("a friend&#39;s birthday.</p>", "a friend&amp;#x27;s birthday.</p>")
        self.assertEqual(shapes(broken), ["escaped-typographic"])

    def test_apostrophe_in_meta_description(self):
        broken = CLEAN.replace('friend&#39;s birthday.">', 'friend&amp;#39;s birthday.">')
        self.assertEqual(shapes(broken), ["escaped-typographic"])

    def test_quotation_marks_in_text(self):  # &amp;#8216;word&amp;#8217; on four ko symbol pages
        broken = CLEAN.replace("&#8216;hello&#8217;", "&amp;#8216;hello&amp;#8217;")
        self.assertEqual(shapes(broken), ["escaped-typographic", "escaped-typographic"])

    # (demonstration, the same text with its exemption taken away). The twin must fire: otherwise the test passes
    # whether or not the exemption code exists. Each sits on its own line, inside a page wrapper on other lines.
    DEMONSTRATIONS = (
        ('<button class="symbol-tile" data-symbol="&amp;" aria-label="Copy &amp;amp; : Ampersand">&amp;</button>',
         '<button class="share-tile" data-symbol="&amp;" aria-label="Copy &amp;amp; : Ampersand">&amp;</button>'),
        # a reference right after a tag is a hit only for the typographic shape, so the label names one
        ('<span class="flag-label">&amp;quot; : Quotation mark</span>',
         '<span class="tile-label">&amp;quot; : Quotation mark</span>'),
        ("<p>Write <code>&amp;amp;</code> and <code>&amp;#39;</code> here.</p>",
         "<p>Write &amp;amp; and &amp;#39; here.</p>"),
        ("<p>Quotes in an attribute: &amp;quot; &amp;#x27; only.</p>",
         "<p>Quotes in an attribute: &amp;quot; or &amp;#x27; only.</p>"),
        ("<p>The five are &amp;amp; &amp;lt; &amp;gt; &amp;quot; &amp;#x27; in that order.</p>",
         "<p>The five are &amp;amp; and &amp;quot; in that order.</p>"),
        ("<p>In HTML, escape it as &amp;amp; since a raw ampersand is ambiguous.</p>",
         "<p>In short, escape it as &amp;amp; since a raw ampersand is ambiguous.</p>"),
        ('<meta name="description" content="HTML entities like &amp;amp; and &amp;quot; with what they produce.">',
         '<meta name="description" content="Entries like &amp;amp; and &amp;quot; with what they produce.">'),
        # de/library/html-entities: the sentence lists the reserved characters; "HTML" only comes in the next one
        ("<p>Wirklich nötig sind fünf: &amp; &lt; &gt; sowie &amp;quot; und &amp;#x27; innerhalb von "
         "Attributwerten. Diese Zeichen kollidieren mit der HTML-Syntax selbst.</p>",
         "<p>Wirklich nötig sind &amp;quot; und &amp;#x27; innerhalb von Attributwerten. Diese Zeichen "
         "kollidieren mit der HTML-Syntax selbst.</p>"),
        # a raw ">" inside a quoted attribute value does not end the tag (de/library/html-entities meta)
        ('<meta name="description" content="HTML-Entities als Liste: &amp; < > &amp;quot;, Striche.">',
         '<meta name="description" content="Als Liste: &amp; < > &amp;quot;, Striche.">'),
    )

    @staticmethod
    def page(fragment):
        return "<html>\n<head><title>T</title></head>\n<body>\n" + fragment + "\n</body>\n</html>"

    def test_demonstrations_do_not_fire_and_their_twins_do(self):
        for demo, twin in self.DEMONSTRATIONS:
            self.assertEqual(de.check_page(self.page(demo)), [], demo)
            self.assertNotEqual(de.check_page(self.page(twin)), [], twin)

    def test_a_demonstration_elsewhere_does_not_excuse_a_defect(self):
        # the page names HTML on another line; the card heading is still a defect
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.assertIn("In HTML, escape it", broken)
        self.assertEqual(shapes(broken), ["escaped-conjunction"])

    def test_html_in_a_later_sentence_does_not_excuse(self):
        # ko/symbol/hwilcheeo-giho before its repair: the NEXT sentence says HTML and 엔터티
        broken = ('<p class="faq-answer">Mac에서는 Cmd+Ctrl+Space로 문자 보기나 이모지 선택기를 열고 '
                  '&amp;#8220;wheelchair&amp;#8221;를 검색합니다. HTML에서는 명명된 엔터티가 없으므로 '
                  'U+267F의 숫자 문자 참조를 사용합니다.</p>')
        self.assertEqual(shapes(self.page(broken)), ["escaped-typographic", "escaped-typographic"])

    def test_markup_words_outside_the_visible_text_do_not_excuse(self):
        # a slug, a URL, a class name and the page's own <html> tag are not the sentence
        for broken in (
            '<a href="/fr/library/entites-html/" class="compare-card"><h4>Kaomoji &amp;amp; faces</h4></a>',
            '<a href="/library/html-entities/"><h4>Kaomoji &amp;amp; faces</h4></a>',
            '<p class="xmlish">Kaomoji &amp;amp; faces</p>',
            '<html><body><h4>Stars &amp;amp; sparkles</h4></body></html>',
        ):
            self.assertEqual(shapes(broken), ["escaped-conjunction"], broken)

    def test_html_in_the_card_before_does_not_excuse(self):
        # a library hub keeps its whole card grid on one line: a card never lends its words to the next one
        line = ('<a class="compare-card"><h4>HTML entities</h4><p>Codes for every entity</p></a>'
                '<a class="compare-card"><h4>Stars &amp;amp; sparkles</h4><p>Stars to copy</p></a>')
        self.assertEqual(shapes(self.page(line)), ["escaped-conjunction"])

    def test_html_inside_inline_markup_still_counts(self):
        self.assertEqual(de.check_page(self.page("<p>In <strong>HTML</strong>, write it as &amp;amp; here.</p>")), [])
        self.assertEqual(shapes(self.page("<p>In <strong>short</strong>, write it as &amp;amp; here.</p>")),
                         ["escaped-conjunction"])

    def test_an_image_or_ruby_does_not_end_the_sentence(self):
        for demo, twin in (
            ('<p>In HTML <img src="i.png" alt=""> write &amp;amp; for an ampersand.</p>',
             '<p>In short <img src="i.png" alt=""> write &amp;amp; for an ampersand.</p>'),
            ('<p>In HTML <picture><source srcset="i.webp" type="image/webp"><img src="i.png" alt=""></picture> '
             'write &amp;amp; for an ampersand.</p>',
             '<p>In short <picture><source srcset="i.webp" type="image/webp"><img src="i.png" alt=""></picture> '
             'write &amp;amp; for an ampersand.</p>'),
            ("<p>HTMLでは<ruby>実体<rp>(</rp><rt>じったい</rt><rp>)</rp></ruby>参照 &amp;amp; を使います。</p>",
             "<p>文章では<ruby>実体<rp>(</rp><rt>じったい</rt><rp>)</rp></ruby>参照 &amp;amp; を使います。</p>"),
        ):
            self.assertEqual(de.check_page(self.page(demo)), [], demo)
            self.assertEqual(shapes(self.page(twin)), ["escaped-conjunction"], twin)

    def test_html_in_an_earlier_sentence_of_the_same_block_does_not_excuse(self):
        # the sentence before the hit ends at ". " or at a terminator such as 。, and only the hit's own counts
        for broken in ("<p>HTML에서는 숫자 참조를 씁니다. Mac에서는 &amp;#8220;wheelchair&amp;#8221;를 검색합니다.</p>",
                       "<p>HTMLは不要です。&amp;#8220;車椅子&amp;#8221;で検索します。</p>"):
            self.assertEqual(shapes(self.page(broken)), ["escaped-typographic", "escaped-typographic"], broken)

    def test_a_stray_quote_in_an_attribute_does_not_swallow_the_text_after_it(self):
        # nl/symbol/aanhalingsteken: an ASCII quote inside a quoted value once paired with a quote in a later
        # tag, and the tags and text between were read as one tag
        page = self.page('<meta name="description" content="Aanhalingsteken („ ") kopiëren">\n'
                         '<p>Kaomoji &amp;amp; aanhalingstekens</p>\n'
                         '<meta property="og:title" content="Aanhalingsteken („ ") kopiëren">')
        self.assertEqual(shapes(page), ["escaped-conjunction"])

    def test_a_single_escaped_neighbour_does_not_make_a_run(self):
        # two references in a row at different levels are a quote and a defect, not a list of entities
        broken = "<h4>&#8220;Love&#8221; &amp;amp; hearts</h4>"
        self.assertEqual(shapes(self.page(broken)), ["escaped-conjunction"])

    def test_flag_label_naming_its_code_is_a_demonstration_but_prose_is_not(self):
        # the shape ko/symbol/won-giho carries: a flag-label that is prose, not the name of a code
        broken = '<span class="flag-label">한자 圓 — &amp;#8220;둥글다&amp;#8221;는 공통 어원</span>'
        self.assertEqual(shapes(self.page(broken)), ["escaped-typographic", "escaped-typographic"])
        named = '<span class="flag-label">&amp;rdquo; — Rechtes doppeltes Anführungszeichen</span>'
        self.assertEqual(de.check_page(self.page(named)), [])

    def test_conjunction_between_letters_of_scripts_without_spaces(self):
        # an ampersand between Han, kana, Hangul or Thai letters has no space on either side
        for broken in ('<meta name="description" content="通貨記号をコピー&amp;amp;ペースト。">',
                       "<p>복사&amp;amp;붙여넣기</p>",
                       "<p>ข้อความ&amp;amp;สัญลักษณ์</p>"):
            self.assertEqual(shapes(self.page(broken)), ["escaped-conjunction"], broken)
        self.assertEqual(de.check_page(self.page("<p>コピー&amp;ペースト</p>")), [])  # one level: correct

    def test_single_quoted_attribute(self):
        self.assertEqual(shapes("<meta name='description' content='Stars &amp;amp; moons'>"), ["escaped-conjunction"])

    def test_not_gated_on_purpose(self):
        # documented in the module: &amp;lt; / &amp;gt;, an ampersand between Latin letters or right after a tag
        for text in ("<p>Settings &amp;gt; General &amp;gt; Keyboard</p>", "<p>Hearts &amp;lt;3</p>",
                     "<p>Q&amp;amp;A</p>"):
            self.assertEqual(de.check_page(self.page(text)), [], text)

    def test_identity_is_not_an_entity_word(self):
        # "identité" and "identity" contain "entit"; an unanchored match excused this line in a probe
        for word in ("identité", "identity", "identidad"):
            broken = '<meta name="description" content="Une ' + word + ' et des drapeaux d&amp;#x27;organisations.">'
            self.assertEqual(shapes(broken), ["escaped-typographic"], word)
        named = '<p>The entity for an apostrophe is &amp;#39; and nothing else.</p>'
        self.assertEqual(de.check_page(named), [])

    @staticmethod
    def hub_split(rel, card, open_mark=de.HUB_MARK_OPEN):
        page = Pages.page(open_mark + '\n<div class="lib-entry"><p>' + card + '</p></div>\n' + de.HUB_MARK_CLOSE +
                          '\n<h4>Stars &amp;amp; sparkles</h4>')
        gated, generated = de.split_generated(rel, page, de.page_findings(page))
        return [f[0] for f in gated], [f[3] for f in generated]

    def test_a_hub_card_apostrophe_decode_leaves_as_written_is_split_out(self):
        for rel in ("fr/library/index.html", "zh-tw/library/index.html", "library/index.html"):
            self.assertEqual(self.hub_split(rel, "Drapeaux d&amp;#x27;organisations"),
                             (["escaped-conjunction"], ["&amp;#x27;"]), rel)
        self.assertEqual(self.hub_split("ko/library/index.html", "&amp;#8216;다이내믹&amp;#8217; 하트"),
                         (["escaped-conjunction"], ["&amp;#8216;", "&amp;#8217;"]))

    def test_anything_else_inside_a_hub_block_is_gated(self):
        # decode() reads &amp;, &#39; and &quot;: escaped twice in a card, they come from the builder, its UI
        # strings or a hand edit
        for card in ("Symbole &amp;amp; Emojis", "Ein Freund&amp;#39;s Herz", "Das &amp;quot;Herz&amp;quot;"):
            gated, generated = self.hub_split("de/library/index.html", card)
            self.assertEqual(generated, [], card)
            self.assertGreaterEqual(len(gated), 2, card)

    def test_only_the_builders_block_on_a_hub_is_split_out(self):
        # the same markers on a page that is not a hub, or another comment on a hub, exempt nothing
        self.assertEqual(self.hub_split("nl/library/kus-emoji/index.html", "Kus d&amp;#x27;amour"),
                         (["escaped-typographic", "escaped-conjunction"], []))
        self.assertEqual(self.hub_split("de/library/index.html", "Sterne d&amp;#x27;or",
                                        open_mark="<!-- library-hub:begin -->"),
                         (["escaped-typographic", "escaped-conjunction"], []))

    def test_single_escaping_is_never_reported(self):
        self.assertEqual(de.check_page("<p>Rock &amp; roll, a friend&#39;s &quot;hello&quot;.</p>"), [])

    def test_crlf_page_reports_the_same_line(self):
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>").replace("\n", "\r\n")
        self.assertEqual([(s, line) for s, line, _d in de.check_page(broken)], [("escaped-conjunction", 8)])


class JsonLd(unittest.TestCase):
    """A JSON-LD block is not HTML-decoded: in a plain-text field the reference itself is the defect."""

    def test_headline_conjunction(self):  # "headline": "... &amp; ..." on seven de/nl/sv pages, 2026-12-07
        ld = dict(CLEAN_LD, headline="Kaomoji &amp; Japanese faces")
        found = de.check_page(with_ld(ld))
        self.assertEqual([s for s, _l, _d in found], ["escaped-conjunction"])
        self.assertTrue(found[0][2].startswith("JSON-LD headline:"), found[0][2])

    def test_breadcrumb_name_conjunction(self):  # id and vi breadcrumb names
        crumbs = {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Library", "item": "https://example.invalid/library/"},
            {"@type": "ListItem", "position": 2, "name": "Bullets &amp; dashes", "item": "https://example.invalid/b/"}]}
        self.assertEqual(shapes(with_ld(crumbs)), ["escaped-conjunction"])

    def test_typographic_reference_in_a_name(self):  # citation names on four research studies
        ld = dict(CLEAN_LD, name="All That&rsquo;s Gold")
        self.assertEqual(shapes(with_ld(ld)), ["escaped-typographic"])

    def test_faq_answer_text_is_not_read(self):
        # the site writes FAQ answers both ways and a reference there is valid HTML: not this gate's call
        self.assertIn("&amp;", CLEAN_FAQ_LD["mainEntity"][0]["acceptedAnswer"]["text"])
        self.assertEqual(de.check_page(with_ld(CLEAN_FAQ_LD)), [])

    def test_json_ld_demonstrations_do_not_fire_and_their_twins_do(self):
        for demo, twin in (("HTML entities &amp; &lt; &gt; &nbsp; with what they produce.",
                            "Hearts &amp; stars with what they produce."),
                           ("In HTML the ampersand is written &amp; inside text.",
                            "In short the ampersand is written &amp; inside text."),
                           ("Its codes &lt; &gt; &nbsp; and &amp; are listed here.",
                            "Its codes &lt; and &amp; are listed here.")):
            self.assertEqual(de.check_page(with_ld(dict(CLEAN_LD, description=demo))), [], demo)
            self.assertEqual(shapes(with_ld(dict(CLEAN_LD, description=twin))), ["escaped-conjunction"], twin)

    def test_json_ld_conjunction_without_spaces(self):
        ld = dict(CLEAN_LD, description="Unicode文字をコピー&amp;ペースト。")
        self.assertEqual(shapes(with_ld(ld)), ["escaped-conjunction"])

    def test_unparsable_block_is_skipped_and_the_page_still_read(self):
        # an unparsable block is check:jsonld-parse's finding; the visible text is still checked
        page = CLEAN.replace("</head>", '<script type="application/ld+json">{"headline": "A &amp; B",</script></head>')
        self.assertEqual(de.check_page(page), [])
        broken = page.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.assertEqual(shapes(broken), ["escaped-conjunction"])


class Delta(unittest.TestCase):
    def broken(self, n=1):
        return CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>" * n)

    def test_unchanged_finding_is_not_new(self):
        f = de.page_findings(self.broken())
        self.assertEqual(len(f), 1)
        self.assertEqual(de.new_findings(f, f), [])

    def test_text_edited_around_an_old_finding_is_not_new(self):
        base = de.page_findings(self.broken())
        head = de.page_findings(self.broken().replace("<h4>Stars", "<h4>Shining stars"))
        self.assertNotEqual(base[0][2], head[0][2])  # its context moved
        self.assertEqual(de.new_findings(base, head), [])

    def test_a_second_copy_is_new(self):
        new = de.new_findings(de.page_findings(self.broken(1)), de.page_findings(self.broken(2)))
        self.assertEqual([f[0] for f in new], ["escaped-conjunction"])

    def test_a_new_file_has_no_baseline(self):
        self.assertEqual(len(de.new_findings([], de.page_findings(self.broken()))), 1)

    def test_a_repair_adds_nothing(self):
        self.assertEqual(de.new_findings(de.page_findings(self.broken(2)), de.page_findings(CLEAN)), [])


class Specs(unittest.TestCase):
    def test_clean_is_clean(self):
        self.assertEqual(spec_shapes(CLEAN_SPEC), [])

    def test_a_spec_demonstration_and_its_twin(self):
        self.assertTrue(CLEAN_SPEC["faq"][0]["a"].startswith("In HTML, escape it as &amp;"))  # clean above
        spec = broken_spec(lambda s: s["faq"][0].__setitem__("a", s["faq"][0]["a"].replace("In HTML,", "In short,")))
        self.assertEqual(spec_shapes(spec), ["escaped-conjunction"])

    def test_related_title_stores_the_entity(self):  # the regression: three pt specs stored "Kaomoji &amp; ..."
        spec = broken_spec(lambda s: s["related"][0].__setitem__("title", "Stars &amp; sparkles"))
        self.assertEqual(spec_shapes(spec), ["escaped-conjunction"])

    def test_page_title_stores_the_entity(self):
        spec = broken_spec(lambda s: s.__setitem__("title", "Kaomoji &amp; Japanese faces"))
        self.assertEqual(spec_shapes(spec), ["escaped-conjunction"])

    def test_desc_stores_an_apostrophe_reference(self):
        spec = broken_spec(lambda s: s["related"][0].__setitem__("desc", "A friend&#39;s stars."))
        self.assertEqual(spec_shapes(spec), ["escaped-typographic"])

    def test_raw_and_tile_fields_are_not_read(self):
        # `paragraphs` and `sources` are emitted as HTML and a `symbols` entry is a copy tile: all three carry
        # references in CLEAN_SPEC
        self.assertIn("&amp;", CLEAN_SPEC["sections"][1]["paragraphs"][0])
        self.assertIn("&amp;", CLEAN_SPEC["sources"])
        self.assertIn("&quot;", CLEAN_SPEC["sections"][0]["symbols"][0]["label"])
        self.assertEqual(spec_shapes(CLEAN_SPEC), [])

    def test_conjunction_without_spaces(self):  # data/library_page_specs/ja/currency-symbols.json writes コピー&ペースト
        spec = broken_spec(lambda s: s.__setitem__("meta_description", "Unicode文字をコピー&amp;ペースト。"))
        self.assertEqual(spec_shapes(spec), ["escaped-conjunction"])

    def test_unreadable_spec_raises(self):
        with self.assertRaises(ValueError):
            de.check_spec("{not json")

    def test_template_is_not_a_spec(self):
        self.assertFalse(de.is_spec("data/library_page_specs/_TEMPLATE.example.json"))
        self.assertTrue(de.is_spec("data/library_page_specs/pt/alfabeto-grego.json"))
        self.assertFalse(de.is_spec("data/event_page_specs/new-year.json"))


class Gate(unittest.TestCase):
    """The script itself, in a throwaway repository: UNKNOWN is never 0, only what a change adds is red."""

    SCRIPT = os.path.join(HERE, "check-double-escape.py")
    PAGE = os.path.join("pt", "library", "x", "index.html")
    SPEC = os.path.join("data", "library_page_specs", "pt-x.json")

    def run_gate(self, *args, cwd=None):
        script = os.path.join(cwd, "scripts", "check-double-escape.py") if cwd else self.SCRIPT
        return subprocess.run([sys.executable, script, *args], capture_output=True, text=True, encoding="utf-8")

    def test_unresolvable_base_is_unknown(self):
        self.base_commit()
        r = self.run_gate("--base", "refs/heads/no-such-base-ref-for-this-test", cwd=self.tmp)
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("UNKNOWN: cannot resolve base ref", r.stdout)

    def test_main_is_called(self):  # a script whose main() is never reached exits 0 in silence
        self.base_commit()
        r = self.gate()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("checked 0 page(s) and 0 spec(s)", r.stdout)

    # --- a throwaway repository -------------------------------------------------------------------------------

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = self._tmp.name
        os.makedirs(os.path.join(self.tmp, "scripts", "lib"))
        for rel in ("check-double-escape.py", os.path.join("lib", "double_escape.py")):
            with open(os.path.join(HERE, rel), encoding="utf-8") as src, \
                    open(os.path.join(self.tmp, "scripts", rel), "w", encoding="utf-8", newline="\n") as dst:
                dst.write(src.read())
        self.git("init", "-q")

    def tearDown(self):
        self._tmp.cleanup()

    def git(self, *args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.autocrlf=false",
                        "-c", "commit.gpgsign=false", *args], cwd=self.tmp, check=True, capture_output=True)

    def write(self, rel, text):
        path = os.path.join(self.tmp, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)

    def commit(self, msg):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)

    def gate(self, *args):
        return self.run_gate("--base", "base", *args, cwd=self.tmp)

    def base_commit(self, page=CLEAN, spec=CLEAN_SPEC):
        self.write(self.PAGE, page)
        self.write(self.SPEC, json.dumps(spec, ensure_ascii=False))
        self.commit("base")
        self.git("branch", "base")

    def test_red_on_a_broken_tree_green_on_the_repaired_one(self):
        self.base_commit()
        self.write(self.PAGE, CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>"))
        self.write(self.SPEC, json.dumps(broken_spec(lambda s: s["related"][0].__setitem__("title", "Stars &amp; sparkles")),
                                         ensure_ascii=False))
        self.commit("break")
        r = self.gate()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("pt/library/x/index.html:8: escaped-conjunction", r.stdout)
        self.assertIn("pt-x.json: related.0.title: escaped-conjunction", r.stdout)

        self.base_files_again()
        r = self.gate()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def base_files_again(self):
        self.write(self.PAGE, CLEAN)
        self.write(self.SPEC, json.dumps(CLEAN_SPEC, ensure_ascii=False))
        self.commit("repair")

    def test_a_json_ld_headline_added_is_red(self):
        self.base_commit(page=with_ld(CLEAN_LD))
        self.write(self.PAGE, with_ld(dict(CLEAN_LD, headline="Kaomoji &amp; Japanese faces")))
        self.commit("headline")
        r = self.gate()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("JSON-LD headline", r.stdout)

    def test_a_pre_existing_finding_on_a_touched_page_is_not_red(self):
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.base_commit(page=broken)
        self.write(self.PAGE, broken.replace("<h1>Kaomoji", "<h1>All kaomoji"))  # an unrelated edit
        self.commit("unrelated")
        r = self.gate()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("1 pre-existing", r.stdout)

    def test_a_second_copy_on_a_touched_page_is_red(self):
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.base_commit(page=broken)
        self.write(self.PAGE, broken.replace("<h1>Kaomoji &amp; Japanese", "<h1>Kaomoji &amp;amp; Japanese"))
        self.commit("second copy")
        r = self.gate()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("1 new double-escaped reference(s); 1 pre-existing", r.stdout)

    def test_a_renamed_page_keeps_its_baseline(self):
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.base_commit(page=broken)
        self.git("mv", "pt", "pt-moved")
        self.commit("rename")
        r = self.gate()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("checked 1 page(s)", r.stdout)

    def test_a_file_renamed_into_a_page_from_another_kind_has_no_baseline(self):
        # a draft that was not a page, renamed into one, was once read as a spec and ended UNKNOWN
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.write(os.path.join("drafts", "x.htm"), broken)
        self.base_commit()
        os.makedirs(os.path.join(self.tmp, "nl", "library", "x"))
        self.git("mv", os.path.join("drafts", "x.htm"), os.path.join("nl", "library", "x", "index.html"))
        self.commit("the draft becomes a page")
        r = self.gate()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertNotIn("UNKNOWN", r.stdout)
        self.assertIn("nl/library/x/index.html:8: escaped-conjunction", r.stdout)

    def test_an_unreadable_spec_is_unknown(self):
        self.base_commit()
        self.write(self.SPEC, "{not json")
        self.commit("unreadable spec")
        r = self.gate()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("UNKNOWN", r.stdout)

    def test_an_unreadable_base_version_is_unknown(self):
        # the baseline cannot be computed, so nothing may be called a pass
        self.write(self.PAGE, CLEAN)
        self.write(self.SPEC, "{not json")
        self.commit("base")
        self.git("branch", "base")
        self.write(self.SPEC, json.dumps(CLEAN_SPEC, ensure_ascii=False))
        self.commit("spec repaired")
        r = self.gate()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("UNKNOWN", r.stdout)

    def test_a_base_version_that_is_not_utf8_is_unknown(self):
        # git show of a non-UTF-8 blob once raised outside the try and exited 1 with a traceback
        path = os.path.join(self.tmp, self.PAGE)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(CLEAN.encode("utf-8").replace(b"Japanese", b"Japan\xff\xfe"))
        self.write(self.SPEC, json.dumps(CLEAN_SPEC, ensure_ascii=False))
        self.commit("base")
        self.git("branch", "base")
        self.write(self.PAGE, CLEAN)
        self.commit("page repaired")
        r = self.gate()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("UNKNOWN", r.stdout)
        self.assertNotIn("Traceback", r.stderr)

    HUB = os.path.join("tr", "library", "index.html")
    HUB_PAGE = ('<html><body>\n<h1>Kütüphane</h1>\n'
                '<!-- library-hub:begin (generated by scripts/build-library-hub.js) -->\n'
                '<div id="libDirectory"><article class="lib-entry"><h3>Taç emoji</h3><p>Taç emoji 👑</p></article>'
                '</div>\n<!-- library-hub:end -->\n</body></html>')

    def hub_change(self, card, hub=HUB_PAGE):
        """A base with the hub, then the hub with one more card, as a rebuild writes it."""
        self.base_commit()
        self.write(self.HUB, hub)
        self.commit("hub")
        self.git("branch", "-f", "base")
        self.write(self.HUB, hub.replace("</div>\n<!-- library-hub:end", card + "</div>\n<!-- library-hub:end"))
        self.commit("rebuilt hub")
        return self.gate()

    def test_a_card_a_hub_rebuild_adds_is_reported_not_red(self):
        # a new library page whose description holds &#x27;: the rebuilt hub card shows it, which the change's
        # author cannot fix by hand (the builder's own --check fails); the page itself is read on its own
        r = self.hub_change('<article class="lib-entry"><h3>Sonda</h3><p>Sonda d&amp;#x27;essai</p></article>')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("escaped-typographic (generated hub card; reported, not failed)", r.stdout)
        self.assertIn("generated hub cards: 1 new, 0 pre-existing", r.stdout)
        self.assertIn("whose decode() does not yet read every reference", r.stdout)

    def test_a_conjunction_in_a_hub_card_is_red(self):
        # decode() reads &amp;: a card escaped twice comes from the builder or its UI strings, which a change can fix
        r = self.hub_change('<article class="lib-entry"><h3>Semboller &amp;amp; emoji</h3></article>')
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("tr/library/index.html:4: escaped-conjunction: ", r.stdout)
        self.assertIn("generated hub cards: 0 new, 0 pre-existing", r.stdout)

    def test_cards_a_hub_already_had_are_counted_not_printed(self):
        old = '<article class="lib-entry"><h3>Sonda</h3><p>Sonda d&amp;#x27;essai</p></article>'
        r = self.hub_change('<article class="lib-entry"><h3>Yıldız</h3><p>Yıldız emoji</p></article>',
                            hub=self.HUB_PAGE.replace("</div>\n<!-- library-hub:end", old + "</div>\n<!-- library-hub:end"))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("reported, not failed):", r.stdout)
        self.assertIn("generated hub cards: 0 new, 1 pre-existing", r.stdout)
        self.assertNotIn("decode()", r.stdout)  # the advice is for a card the change adds

    def test_a_defect_outside_the_hub_block_is_still_red(self):
        self.base_commit()
        self.write(self.HUB, self.HUB_PAGE)
        self.commit("hub")
        self.git("branch", "-f", "base")
        self.write(self.HUB, self.HUB_PAGE.replace("<h1>Kütüphane</h1>", "<h1>Semboller &amp;amp; emoji</h1>"))
        self.commit("hub heading")
        r = self.gate()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("tr/library/index.html:2: escaped-conjunction", r.stdout)

    def test_audit_reports_and_never_fails_on_findings(self):
        self.base_commit(page=CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>"))
        r = self.run_gate("--all", cwd=self.tmp)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("pt/library/x/index.html:8: escaped-conjunction", r.stdout)
        self.assertIn("1 finding(s) in 1 file(s)", r.stdout)


if __name__ == "__main__":
    unittest.main()
