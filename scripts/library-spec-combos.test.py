#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
library-spec-combos.test.py

Run: python3 scripts/library-spec-combos.test.py   (npm run test:spec-combos)

Zero dependencies, the same idiom as scripts/lib/generator_parity.test.py.

A section's "combos" list (ready-made multi-emoji sets above the single-emoji
grid) was carried by three English specs (funny-, seasonal-, color-emoji-combos)
for months while scripts/generate_library_page_from_spec.py ignored the key: the
live pages show the combos, the generator dropped them, and every translation
built from the spec shipped half the page (es/library/emojis-graciosos/ had 35
of the English page's 75 copy tiles). These cases pin the renderer to the live
English markup, and keep a non-English page from inheriting the English line.

The same generator registers each new page's OG card. It stored the subtitle as
hero_tagline[:70], a code-point slice, and 26 locale cards shipped cut mid-word
or running under the motif (measured 2026-12-20). The card-subtitle cases pin
card_sub() to whole phrases in every script, and the registry case keeps any
card from drawing a subtitle sliced out of its tagline.
"""

import json
import pathlib
import re
import subprocess
import sys
import tempfile
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location(
    "gen", ROOT / "scripts" / "generate_library_page_from_spec.py")
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)

PASS, FAIL, LINES = 0, 0, []


def t(name, fn):
    global PASS, FAIL
    try:
        fn()
        PASS += 1
        LINES.append(f"  ok   {name}")
    except Exception as exc:  # an unexpected error is a failure too, never a crash past the summary
        FAIL += 1
        LINES.append(f"  FAIL {name}\n         {type(exc).__name__}: {exc}")


def marked(html):
    """The generator's own last step: the text-object grid marker."""
    r = subprocess.run(["node", str(ROOT / "scripts" / "check-text-object-grids.js"), "--stdin"],
                       input=html, capture_output=True, text=True)
    return r.stdout or html


def section(html, sid):
    m = re.search(r'<section class="mood-explainers" id="%s">.*?</section>' % re.escape(sid), html, re.S)
    return m.group(0) if m else None


def live_sections_match(slug):
    def run():
        spec = json.loads((ROOT / "data" / "library_page_specs" / f"{slug}.json").read_text())
        out = marked(gen.render_page(spec))
        live = (ROOT / "library" / slug / "index.html").read_text()
        for sec in spec["sections"]:
            got, want = section(out, sec["id"]), section(live, sec["id"])
            assert want is not None, f"live page has no section {sec['id']}"
            assert got == want, f"{slug}#{sec['id']} differs from the live page"
    return run


BASE = {
    "slug": "x", "title": "X", "meta_description": "X.", "canonical": "https://ultratextgen.com/ko/library/x/",
    "breadcrumb": "X", "hero_h1": "X", "hero_tagline": "X.", "intro": "X.", "date_published": "2026-11-18",
    "date_modified": "2026-11-18", "copy_pattern": "single", "lang": "ko", "page_type": "library",
    "hreflang": [{"lang": "ko", "href": "https://ultratextgen.com/ko/library/x/"}],
    "related": [{"href": "/ko/library/", "title": "라이브러리", "desc": "전체 모음."}],
}


def spec_with(section_extra, lang="ko"):
    s = json.loads(json.dumps(BASE))
    s["lang"] = lang
    sec = {"id": "s1", "label": "웃음", "h2": "웃음 조합", "intro": "소개.",
           "symbols": [{"char": "😂", "label": "기쁨의 눈물"}]}
    sec.update(section_extra)
    s["sections"] = [sec]
    return s


def raises(fn, needle):
    try:
        fn()
    except gen.SpecError as exc:
        assert needle in str(exc), f"SpecError without {needle!r}: {exc}"
        return
    raise AssertionError("expected SpecError, got none")


def test_locale_needs_mix_intro():
    raises(lambda: gen.validate_spec(spec_with({"combos": [{"char": "😂🤣", "label": "빵 터짐"}]})),
           "mix_intro")


def test_combo_needs_label():
    raises(lambda: gen.validate_spec(spec_with({"combos": [{"char": "😂🤣"}], "mix_intro": "하나씩."})),
           "'char' and 'label'")


def test_locale_combo_rendering():
    spec = spec_with({"combos": [{"char": "😂🤣", "label": "빵 터짐"}], "mix_intro": "하나씩 골라 조합하세요:"})
    html = gen.render_page(spec)
    sec = section(html, "s1")
    assert 'data-symbol="😂🤣"' in sec, "combo tile missing"
    assert "emoji combo" not in sec, "English aria suffix leaked onto a non-English page"
    assert "Or mix your own" not in sec, "English hand-off line leaked onto a non-English page"
    assert "하나씩 골라 조합하세요:" in sec, "mix_intro not rendered"
    assert sec.index('data-symbol="😂🤣"') < sec.index('data-symbol="😂"'), "combos must precede the singles"


def test_no_combos_unchanged():
    html = gen.render_page(spec_with({}))
    sec = section(html, "s1")
    assert sec.count('<div class="flag-rows">') == 1, "a section without combos grew a second grid"
    assert "u-secondary-tight\">하나씩" not in sec


# ---- OG card subtitle --------------------------------------------------

RO_HEARTS = ("Emoji inimă, caractere Unicode cu inimă și simboluri de dragoste, adunate într-o "
             "singură colecție. Apeși pe orice simbol ca să-l copiezi pe loc.")
HI_HEARTS = ("हार्ट इमोजी, Unicode हार्ट कैरेक्टर और प्यार से जुड़े सिंबल का एक रेफरेंस कलेक्शन। "
             "किसी भी सिंबल पर क्लिक करें, तुरंत कॉपी हो जाएगा।")
TH_CHESS = ("คลังอ้างอิงอักขระ Unicode ของตัวหมากรุกสากล ช่องกระดาน และเครื่องหมายบันทึกหมาก "
            "คลิกสัญลักษณ์ใดก็ได้เพื่อคัดลอกทันที")
JA_CUTE = ("やわらかいハート、ちいさな顔、キラキラ記号、パステル系のかわいい装飾。"
           "記号をクリックすると、プロフィールや名前、メッセージ用にすぐコピーできます。")


def assert_whole_phrase(sub, tagline, limit=None):
    """sub is taken from the tagline, ends between words, and fits the card."""
    limit = gen.CARD_SUB_MAX if limit is None else limit
    text = " ".join(tagline.split())
    assert sub, "empty subtitle"
    assert text.startswith(sub), f"{sub!r} is not a phrase of the tagline"
    def wordy(ch):
        return ch.isalnum() or unicodedata.category(ch)[0] == "M"
    if len(sub) < len(text):
        assert not (wordy(sub[-1]) and wordy(text[len(sub)])), \
            f"cut inside a word: {sub!r} | {text[len(sub):len(sub) + 8]!r}"
    assert gen._card_width(sub) <= limit, f"{sub!r} is {gen._card_width(sub)} wide, over {limit}"


def test_registered_sub_is_whole():
    spec = {"slug": "simbol-inima", "lang": "ro", "page_type": "library", "hero_h1": "Simbol inimă",
            "hero_tagline": RO_HEARTS, "date_published": "2026-12-20",
            "sections": [{"symbols": [{"char": "❤"}]}]}
    saved = gen.REPO
    with tempfile.TemporaryDirectory() as tmp:
        (pathlib.Path(tmp) / "data").mkdir()
        gen.REPO = pathlib.Path(tmp)
        try:
            gen._register_art(spec, "ro-library-simbol-inima")
            reg = json.loads((pathlib.Path(tmp) / "data" / "generated_page_art.json").read_text())
        finally:
            gen.REPO = saved
    assert_whole_phrase(reg["entries"]["ro-library-simbol-inima"]["sub"], RO_HEARTS)


def test_devanagari_cut_between_words():
    sub = gen.card_sub(HI_HEARTS)
    assert_whole_phrase(sub, HI_HEARTS)
    assert sub.endswith("सिंबल"), f"dropped a content word or kept a dangling one: {sub!r}"


def test_thai_cut_at_space():
    assert_whole_phrase(gen.card_sub(TH_CHESS), TH_CHESS)


def test_cjk_cut_at_own_punctuation():
    assert gen.card_sub(JA_CUTE) == "やわらかいハート、ちいさな顔、キラキラ記号", gen.card_sub(JA_CUTE)


def test_cjk_without_break_gives_nothing():
    assert gen.card_sub("一" * 40) == "", "a CJK run was cut between characters"


def test_short_tagline_used_whole():
    assert gen.card_sub("Tort, balony, konfetti i toasty do życzeń.") == \
        "Tort, balony, konfetti i toasty do życzeń"


def test_space_cut_drops_dangling_word():
    tagline = "Szív emojik, Unicode szívkarakterek és szerelmes szimbólumok egy helyen. Kattints."
    assert gen.card_sub(tagline) == "Szív emojik, Unicode szívkarakterek", gen.card_sub(tagline)


def test_no_card_draws_a_sliced_sub():
    """A registry sub that is a strict prefix of its page's tagline was cut from
    it, so it must be a whole phrase that fits the card, unless a hand-written
    PAGES entry in generate-site-art.py draws that card instead."""
    reg = json.loads((ROOT / "data" / "generated_page_art.json").read_text(encoding="utf-8"))["entries"]
    hand = (ROOT / "scripts" / "generate-site-art.py").read_text(encoding="utf-8")
    taglines = {}
    for path in (ROOT / "data" / "library_page_specs").rglob("*.json"):
        try:
            spec = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if isinstance(spec, dict) and spec.get("slug") and spec.get("hero_tagline"):
            taglines[gen.art_key_for(spec)] = " ".join(spec["hero_tagline"].split())
    assert len(taglines) > 1000, f"read only {len(taglines)} specs"
    bad, checked = [], 0
    for key, entry in reg.items():
        sub, text = entry.get("sub", ""), taglines.get(key, "")
        if f'"{key}":' in hand or not sub or sub == text or not text.startswith(sub):
            continue
        checked += 1
        try:
            assert_whole_phrase(sub, text, limit=gen.CARD_SUB_HARD_MAX)
        except AssertionError as exc:
            bad.append(f"{key}: {exc}")
    assert checked, "no sliced subtitle found to check: the registry or specs moved"
    assert not bad, f"{len(bad)} card(s) draw a sliced subtitle:\n           " + "\n           ".join(bad)


def test_ld_answer_keeps_visible_text():
    assert gen.ld_answer_text("write &copy; or &#x41;") == "write &copy; or &#x41;"
    assert gen.ld_answer_text("a <meta> tag, < b, <(^)>") == "a &lt;meta> tag, < b, <(^)>"


t("a FAQ answer in JSON-LD keeps quoted references and tag-like text", test_ld_answer_keeps_visible_text)
t("funny-emoji-combos renders exactly as the live English page", live_sections_match("funny-emoji-combos"))
t("seasonal-emoji-combos renders exactly as the live English page", live_sections_match("seasonal-emoji-combos"))
t("color-emoji-combos renders exactly as the live English page", live_sections_match("color-emoji-combos"))
t("a non-English section with combos must carry mix_intro", test_locale_needs_mix_intro)
t("a combo without a label is refused", test_combo_needs_label)
t("a locale renders combos with its own line and no English aria", test_locale_combo_rendering)
t("a section without combos still renders one grid", test_no_combos_unchanged)
t("a registered card subtitle is a whole phrase (ro: [:70] ended '...adun')", test_registered_sub_is_whole)
t("a Devanagari tagline is cut between words, never inside a cluster", test_devanagari_cut_between_words)
t("a Thai tagline is cut at a space", test_thai_cut_at_space)
t("a CJK tagline is cut at its own punctuation", test_cjk_cut_at_own_punctuation)
t("a CJK run with no break in reach gives no subtitle, not a cut", test_cjk_without_break_gives_nothing)
t("a tagline that fits is used whole, less its full stop", test_short_tagline_used_whole)
t("a cut at a space drops a dangling short word", test_space_cut_drops_dangling_word)
t("no registered card draws a subtitle sliced from its tagline", test_no_card_draws_a_sliced_sub)

print("\n".join(LINES))
print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
