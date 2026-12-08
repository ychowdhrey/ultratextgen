#!/usr/bin/env python3
"""Zero-dependency tests for scripts/lib/double_escape.py and the gate that reads it.

  python3 scripts/test-double-escape.py
The clean page and the clean spec are asserted clean first; each test then breaks exactly ONE thing (a real
pair, so a finding cannot survive for the wrong reason), and each demonstration is asserted NOT to fire. The
gate tests build a throwaway git repository, so they exercise the real script: the merge base, the delta,
renames, and every path that must end in UNKNOWN rather than a pass.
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

    def test_json_ld_demonstrations_do_not_fire(self):
        for desc in ("HTML entities &amp; &lt; &gt; &nbsp; with what they produce.",
                     "In HTML the ampersand is written &amp; inside text."):
            self.assertEqual(de.check_page(with_ld(dict(CLEAN_LD, description=desc))), [], desc)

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
    """The script itself, in a throwaway repository: UNKNOWN is never 0, only what a change adds is red."""

    SCRIPT = os.path.join(HERE, "check-double-escape.py")
    PAGE = os.path.join("pt", "library", "x", "index.html")
    SPEC = os.path.join("data", "library_page_specs", "pt-x.json")

    def run_gate(self, *args, cwd=None):
        script = os.path.join(cwd, "scripts", "check-double-escape.py") if cwd else self.SCRIPT
        return subprocess.run([sys.executable, script, *args], capture_output=True, text=True, encoding="utf-8")

    def test_unresolvable_base_is_unknown(self):
        r = self.run_gate("--base", "refs/heads/no-such-base-ref-for-this-test")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("UNKNOWN", r.stdout)

    def test_main_is_called(self):  # a script whose main() is never reached exits 0 in silence
        r = self.run_gate("--base", "HEAD")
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

    def test_audit_reports_and_never_fails_on_findings(self):
        self.base_commit(page=CLEAN.replace("<h4>Stars &amp; sparkles</h4>", "<h4>Stars &amp;amp; sparkles</h4>"))
        r = self.run_gate("--all", cwd=self.tmp)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("pt/library/x/index.html:8: escaped-conjunction", r.stdout)
        self.assertIn("1 finding(s) in 1 file(s)", r.stdout)


if __name__ == "__main__":
    unittest.main()
