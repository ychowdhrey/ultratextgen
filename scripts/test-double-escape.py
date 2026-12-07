#!/usr/bin/env python3
"""Zero-dependency tests for scripts/lib/double_escape.py and the gate that reads it.

  python3 scripts/test-double-escape.py
The clean page and the clean spec are asserted clean first; each test then breaks exactly ONE thing (a real
pair, so a finding cannot survive for the wrong reason), and each demonstration is asserted NOT to fire.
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
<p>The apostrophe is written &amp;#39; or &amp;apos; in HTML.</p>
</body></html>'''

CLEAN_SPEC = {
    "slug": "kaomoji",
    "title": "Kaomoji & Japanese faces",
    "faq": [{"q": "How do I write it?", "a": "In HTML, escape it as &amp; since a raw ampersand can be misread."}],
    "sections": [
        {"symbols": [{"char": "\"", "label": "&quot; : Quotation mark"}]},
        {"paragraphs": ["Stars &amp; sparkles, and a friend&#39;s <strong>birthday</strong>."]},
    ],
    "related": [{"href": "/library/stars/", "title": "Stars & sparkles", "desc": "Stars, sparkles & moons."}],
}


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

    def test_demonstrations_do_not_fire(self):
        # each demonstration alone on an otherwise clean page: tile label, code, a run of entities, prose naming HTML
        for demo in (
            '<button class="symbol-tile" data-symbol="&amp;" aria-label="Copy &amp;amp; : Ampersand">&amp;</button>',
            '<span class="flag-label">&amp;amp; : Ampersand</span>',
            "<p>Write <code>&amp;amp;</code> and <code>&amp;#39;</code> here.</p>",
            "<p>&amp;amp; &amp;lt; &amp;gt; &amp;quot; &amp;#x27; are the five.</p>",
            "<p>In HTML, escape it as &amp;amp; since a raw ampersand is ambiguous.</p>",
            '<meta name="description" content="HTML entities like &amp;amp; and &amp;quot; with what they produce.">',
        ):
            self.assertEqual(de.check_page("<html><body>" + demo + "</body></html>"), [], demo)

    def test_a_demonstration_elsewhere_does_not_excuse_a_defect(self):
        # the page names HTML on another line; the card heading is still a defect
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>")
        self.assertIn("In HTML, escape it", broken)
        self.assertEqual(shapes(broken), ["escaped-conjunction"])

    def test_identity_is_not_an_entity_word(self):
        # "identité" and "identity" contain "entit"; an unanchored match excused this line in a probe
        for word in ("identité", "identity", "identidad"):
            broken = '<meta name="description" content="Drapeaux d&amp;#x27;' + word + ' et de pays.">'
            self.assertEqual(shapes(broken), ["escaped-typographic"], word)
        named = '<p>The entity for an apostrophe is &amp;#39; and nothing else.</p>'
        self.assertEqual(de.check_page(named), [])

    def test_single_escaping_is_never_reported(self):
        self.assertEqual(de.check_page("<p>Rock &amp; roll, a friend&#39;s &quot;hello&quot;.</p>"), [])

    def test_crlf_page_reports_the_same_line(self):
        broken = CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>").replace("\n", "\r\n")
        self.assertEqual([(s, line) for s, line, _d in de.check_page(broken)], [("escaped-conjunction", 8)])


class Specs(unittest.TestCase):
    def test_clean_is_clean(self):
        self.assertEqual(spec_shapes(CLEAN_SPEC), [])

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
        # `paragraphs` is emitted as-is and a `symbols` entry is a copy tile: both carry references in CLEAN_SPEC
        self.assertIn("&amp;", CLEAN_SPEC["sections"][1]["paragraphs"][0])
        self.assertIn("&quot;", CLEAN_SPEC["sections"][0]["symbols"][0]["label"])
        self.assertEqual(spec_shapes(CLEAN_SPEC), [])

    def test_unreadable_spec_raises(self):
        with self.assertRaises(ValueError):
            de.check_spec("{not json")

    def test_template_is_not_a_spec(self):
        self.assertFalse(de.is_spec("data/library_page_specs/_TEMPLATE.example.json"))
        self.assertTrue(de.is_spec("data/library_page_specs/pt/alfabeto-grego.json"))
        self.assertFalse(de.is_spec("data/event_page_specs/new-year.json"))


class Gate(unittest.TestCase):
    """The script itself: UNKNOWN is never 0, and a broken committed page turns it red."""

    SCRIPT = os.path.join(HERE, "check-double-escape.py")

    def run_gate(self, *args):
        return subprocess.run([sys.executable, self.SCRIPT, *args], capture_output=True, text=True, encoding="utf-8")

    def test_unresolvable_base_is_unknown(self):
        r = self.run_gate("--base", "refs/heads/no-such-base-ref-for-this-test")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("UNKNOWN", r.stdout)

    def test_main_is_called(self):  # a script whose main() is never reached exits 0 in silence
        r = self.run_gate("--base", "HEAD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("checked 0 page(s) and 0 spec(s)", r.stdout)

    def test_red_on_a_broken_tree_green_on_the_repaired_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            def git(*args):
                subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c",
                                "core.autocrlf=false", "-c", "commit.gpgsign=false", *args],
                               cwd=tmp, check=True, capture_output=True)
            os.makedirs(os.path.join(tmp, "scripts", "lib"))
            os.makedirs(os.path.join(tmp, "pt", "library", "x"))
            os.makedirs(os.path.join(tmp, "data", "library_page_specs"))
            for rel in ("check-double-escape.py", os.path.join("lib", "double_escape.py")):
                with open(os.path.join(HERE, rel), encoding="utf-8") as src, \
                        open(os.path.join(tmp, "scripts", rel), "w", encoding="utf-8", newline="\n") as dst:
                    dst.write(src.read())
            page = os.path.join(tmp, "pt", "library", "x", "index.html")
            spec = os.path.join(tmp, "data", "library_page_specs", "pt-x.json")

            def write(page_src, spec_obj):
                with open(page, "w", encoding="utf-8", newline="\n") as f:
                    f.write(page_src)
                with open(spec, "w", encoding="utf-8", newline="\n") as f:
                    json.dump(spec_obj, f, ensure_ascii=False)

            def gate():
                return subprocess.run([sys.executable, os.path.join(tmp, "scripts", "check-double-escape.py"),
                                       "--base", "base"], capture_output=True, text=True, encoding="utf-8")

            git("init", "-q")
            write(CLEAN, CLEAN_SPEC)
            git("add", "-A")
            git("commit", "-q", "-m", "base")
            git("branch", "base")

            write(CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>"),
                  broken_spec(lambda s: s["related"][0].__setitem__("title", "Stars &amp; sparkles")))
            git("commit", "-q", "-am", "break")
            r = gate()
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn("pt/library/x/index.html:8: escaped-conjunction", r.stdout)
            self.assertIn("pt-x.json: related.0.title: escaped-conjunction", r.stdout)

            write(CLEAN, CLEAN_SPEC)
            git("commit", "-q", "-am", "repair")
            r = gate()
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

            with open(spec, "w", encoding="utf-8", newline="\n") as f:
                f.write("{not json")
            git("commit", "-q", "-am", "unreadable spec")
            r = gate()
            self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
            self.assertIn("UNKNOWN", r.stdout)


if __name__ == "__main__":
    unittest.main()
