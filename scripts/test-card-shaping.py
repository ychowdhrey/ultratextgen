#!/usr/bin/env python3
"""Pins rasterize_card() in generate-site-art.py: Indic text on an OG card is
shaped, and every other card is drawn exactly as cairosvg always drew it.

cairosvg cannot shape Devanagari, and every Hindi card shipped with its vowel
signs and conjuncts broken until 2026-12-20 (docs/architecture/page-art.md,
"Indic text is shaped by a second renderer"). This is a build-time test, like
the art generator itself: it needs cairosvg, Pillow and rsvg-convert, which CI
does not install, so it exits 2 (UNKNOWN) rather than 0 when one is missing.

Run:  FONTCONFIG_FILE=$PWD/scripts/fontconfig/art-fonts.conf npm run test:card-shaping
"""
import importlib.util
import io
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    try:
        import cairosvg  # noqa: F401
        from PIL import Image
    except ImportError as exc:
        print(f"UNKNOWN: {exc.name} is not installed; nothing was tested.")
        return 2
    if not shutil.which("rsvg-convert"):
        print("UNKNOWN: rsvg-convert is not installed (apt-get install -y librsvg2-bin); "
              "nothing was tested.")
        return 2
    sys.argv = sys.argv[:1]
    spec = importlib.util.spec_from_file_location("gsa", os.path.join(HERE, "generate-site-art.py"))
    gsa = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gsa)

    failures = []

    def check(ok, what):
        print(("ok   " if ok else "FAIL ") + what)
        if not ok:
            failures.append(what)

    # 1. Which text needs shaping: an Indic combining mark, nothing else.
    check(gsa.needs_shaping("हार्ट सिंबल"), "Devanagari with marks needs shaping")
    check(not gsa.needs_shaping("ॐ"), "a bare Devanagari letter does not")
    check(not gsa.needs_shaping("วันปล่อย Unicode 18.0"), "Thai does not")
    check(not gsa.needs_shaping("Heart Symbols ❤ ★"), "Latin and symbols do not")

    # 2. A card with no Indic text is byte-identical to a plain cairosvg render.
    for slug in ("library-heart-symbols", "ar-usecase-mutarjim-emoji"):
        title, sub, motif, kicker = gsa.PAGES[slug]
        svg = gsa.og_png_svg(slug, title, sub, motif, kicker, native=gsa._native_for_slug(slug))
        plain = cairosvg.svg2png(bytestring=svg.encode(), output_width=1200, output_height=630)
        check(gsa.rasterize_card(svg) == plain, f"{slug} is drawn byte-for-byte as before")

    # 3. A conjunct is one glyph once shaped. Unshaped, क्ष draws क and ष side
    #    by side with the virama hanging off क, measurably wider.
    def ink_width(png):
        box = Image.open(io.BytesIO(png)).convert("L").point(lambda v: 255 if v < 128 else 0).getbbox()
        return (box[2] - box[0]) if box else 0

    text_svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200">'
                '<rect width="600" height="200" fill="#fff"/>'
                '<text x="20" y="140" font-family="Noto Sans Devanagari" font-size="100">क्ष</text></svg>')
    shaped = ink_width(gsa.rasterize_card(text_svg, width=600, height=200))
    unshaped = ink_width(cairosvg.svg2png(bytestring=text_svg.encode(), output_width=600,
                                          output_height=200))
    check(0 < shaped < unshaped * 0.85,
          f"क्ष renders as one conjunct (ink {shaped}px shaped vs {unshaped}px unshaped)")

    # 4. The motif stays with cairosvg: shaping moves only the text layer.
    title, sub, motif, kicker = gsa.PAGES["hi-library-heart-symbols"]
    svg = gsa.og_png_svg("hi-library-heart-symbols", title, sub, motif, kicker,
                         native=gsa._native_for_slug("hi-library-heart-symbols"))
    base_svg, only_text = gsa._split_shaped_text(svg)
    check(not gsa.needs_shaping(base_svg), "the cairosvg layer holds no Indic text")
    check("<g transform" not in only_text and "<defs" in only_text,
          "the rsvg-convert layer holds only text and the card's <defs>")

    if failures:
        print(f"\n{len(failures)} check(s) failed.")
        return 1
    print("\nAll card-shaping checks pass.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
