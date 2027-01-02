#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generate_library_page_from_spec.py

Render a single Unicode library page from a JSON spec living in
data/library_page_specs/. The generated HTML follows the existing
/library/ page conventions exactly: GTM + ad snippets, canonical/OG/Twitter
meta, Article + BreadcrumbList JSON-LD, shared header/footer injectors,
the symbol-explorer runtime, and a #symbolToast region.

Three of the copy patterns are described here ("art" is a page of nothing but
multi-line pieces, see render_art_section):

  single      Symbols are rendered as individual `.symbol-tile` buttons
              carrying `data-symbol` + `aria-label`. Clicking copies one
              character. Used for browse-and-copy reference pages.

  collection  In addition to (optional) single sections, the page emits a
              container that is populated at runtime by
              `UltraTextGen.buildGrids(containerId, GROUPS)` so visitors can
              copy a whole set in a chosen format. Used for set-oriented
              pages (zodiac signs, chess sides, etc.).

  mixed       Each section is either `art` (finished multi-line pieces, one
              Copy button each) or `symbols` (single tiles). Used where a page
              offers ready pieces and the characters to draw your own. A
              collection page may carry `art` sections in the same way.

Usage
-----
  python3 scripts/generate_library_page_from_spec.py SPEC.json
  python3 scripts/generate_library_page_from_spec.py data/library_page_specs/star-symbols.json
  python3 scripts/generate_library_page_from_spec.py SPEC.json --dry-run

The script refuses to overwrite an existing page unless --force is given.
"""

import argparse
import html
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urlparse

SCRIPT_DIR = Path(__file__).resolve().parent
REPO = SCRIPT_DIR.parent
LIBRARY_DIR = REPO / "library"
SPECS_DIR = REPO / "data" / "library_page_specs"

# The refuse-to-overwrite guard. This generator is a FULL regenerator: whatever
# it does not emit is deleted from the page it rewrites. Measured 2026-08-26
# across a 40-spec sample, 40 of 40 regressed — static footer on all 40,
# hreflang alternates on 35, social image tags on 21. It had been read as
# "probably fine" because it emits the Funding Choices tag and calls the mesh
# sync; that hook only runs for `lang != "en"` and only AFTER the write, so an
# English page loses its alternates outright. See scripts/lib/generator_parity.py.
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))
from lib.generator_parity import assert_no_regression  # noqa: E402
from lib.cta_routing import DESTINATIONS as CTA_DESTINATIONS, route as cta_route  # noqa: E402
from lib import symbol_collection_link  # noqa: E402

# The strings a spec is allowed to carry that are NOT a real override: they are
# the shared default, copied in. `scripts/check-spec-sentence-reuse.py` measures
# how far that spread — the `cta` line alone is byte-identical across 55 specs.
SHARED_CTA_DEFAULTS = {
    "cta": (
        "Use UltraTextGen to convert plain text into bold, italic, cursive, "
        "and 100+ other Unicode font styles. Free and instant."
    ),
    "cta_h3": "Transform text with Unicode fonts",
    "cta_button_text": "Open UltraTextGen →",
    "cta_button_href": None,
}

SITE = "https://ultratextgen.com"

REQUIRED_TOP = [
    "slug",
    "title",
    "meta_description",
    "hero_h1",
    "hero_tagline",
    "intro",
    "copy_pattern",
    "sections",
    "related",
]


class SpecError(Exception):
    """Raised when a spec fails validation."""


def funding_choices_tag():
    """Google Funding Choices (ad-blocking recovery) tag.

    Read from scripts/data/funding-choices-tag.html — the single source of
    truth shared with scripts/inject-funding-choices-tag.js, so the generator
    and the injector can never emit different snippets. Every page on the site
    is required to carry it (scripts/check-funding-choices.js enforces this);
    omitting it here is what produced the 66-page locale-library backlog that
    the injector then had to sweep up after the fact.
    """
    snippet_path = SCRIPT_DIR / "data" / "funding-choices-tag.html"
    try:
        return snippet_path.read_text(encoding="utf-8").strip()
    except OSError as exc:
        raise SpecError(
            f"cannot read the Funding Choices tag at {snippet_path}: {exc}. "
            "Generated pages would fail scripts/check-funding-choices.js."
        ) from exc


def esc(text):
    """HTML-escape text content."""
    return html.escape(str(text), quote=False)


# Inline markup a spec's prose fields may carry: emphasis and an internal link.
# Escaping it turned "<strong>word</strong>" into literal tag text on 23 live
# pages (21 under ko/), and 12 internal links into dead text. Anything outside
# this whitelist, an external href included, is still escaped.
_PROSE_MARKUP = re.compile(
    r'&lt;(/?)(strong|em)&gt;|&lt;a href="(/[A-Za-z0-9_\-/]*)"&gt;|&lt;/a&gt;'
)


def esc_prose(text):
    """HTML-escape prose, then restore the whitelisted inline markup. A closing
    </a> is restored only for an opening tag that was itself restored, so a
    rejected link can never leave a stray end tag behind."""
    open_links = 0

    def restore(match):
        nonlocal open_links
        if match.group(2):
            return f"<{match.group(1)}{match.group(2)}>"
        if match.group(3):
            open_links += 1
            return f'<a href="{match.group(3)}">'
        if open_links:
            open_links -= 1
            return "</a>"
        return match.group(0)

    return _PROSE_MARKUP.sub(restore, esc(text))


def esc_attr(text):
    """HTML-escape for use inside a double-quoted attribute."""
    return html.escape(str(text), quote=True)


def ld_answer_text(text):
    """FAQ answer for JSON-LD: the characters the visible answer shows.

    The visible answer is esc(text), so a reference the spec stores ("&copy;")
    is read as that reference; decoding it here published a different sentence.
    A "<" that would open a tag stays escaped, or a reader that treats
    Answer.text as HTML drops everything inside it.
    """
    return re.sub(r"<(?=[A-Za-z/!?])", "&lt;", str(text))


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------
def _section_is_art(pattern, sec):
    """Whether this section renders as multi-line art cards rather than tiles."""
    if pattern == "art":
        return True
    return pattern in ("mixed", "collection") and "art" in sec


def validate_spec(spec):
    missing = [k for k in REQUIRED_TOP if k not in spec or spec[k] in (None, "")]
    if missing:
        raise SpecError(f"missing required field(s): {', '.join(missing)}")

    hero_symbol = spec.get("hero_symbol")
    if hero_symbol is not None:
        for key in ("char", "label", "caption"):
            if not hero_symbol.get(key):
                raise SpecError(f"hero_symbol missing '{key}'")

    pattern = spec["copy_pattern"]
    if pattern not in ("single", "collection", "art", "mixed"):
        raise SpecError(
            "copy_pattern must be 'single', 'collection', 'art' or 'mixed', "
            f"got {pattern!r}"
        )

    sections = spec["sections"]
    if not isinstance(sections, list) or len(sections) < 1:
        raise SpecError("sections must be a non-empty list")

    # "sources" is the Sources block's prose (docs/source-attribution.md).
    # Optional — a page that originates every fact it states needs none.
    src = spec.get("sources")
    if src is not None:
        if not isinstance(src, str) or not src.strip():
            raise SpecError("sources must be a non-empty string when present")
        if not _SOURCE_A_RE.search(src):
            raise SpecError(
                "sources must contain at least one <a href=\"https://…\">…</a> citation; "
                "prose with no link is not a source"
            )
        # It is the one field that carries raw markup, so bound what that markup
        # can be: anchors and nothing else. Without this the generator would
        # emit whatever a spec put in, including a <script>.
        stripped = _SOURCE_A_RE.sub("", src)
        if "<" in stripped:
            raise SpecError(
                "sources may contain <a> citation links and no other markup; "
                f"found stray '<' in: {stripped.strip()[:80]!r}"
            )
        lang_key = str(spec.get("lang", "en")).lower()
        if lang_key not in source_labels():
            raise SpecError(
                f"no Sources label registered for locale {lang_key!r} in "
                "data/source_block_labels.json — add one (a discussed decision, "
                "in that locale's own word) before generating a page with sources"
            )

    for i, sec in enumerate(sections):
        combos = sec.get("combos") if isinstance(sec, dict) else None
        if combos is not None:
            if pattern == "art" or not isinstance(combos, list) or not combos:
                raise SpecError(f"sections[{i}].combos must be a non-empty list on a "
                                "single or collection page")
            for j, c in enumerate(combos):
                if not isinstance(c, dict) or not c.get("char") or not c.get("label"):
                    raise SpecError(f"sections[{i}].combos[{j}] needs 'char' and 'label'")
            if str(spec.get("lang", "en")).lower() != "en" and sec.get("symbols") \
                    and not sec.get("mix_intro"):
                raise SpecError(
                    f"sections[{i}] has combos but no 'mix_intro': a non-English page "
                    "must carry its own line introducing the single emojis, or the "
                    "English default would ship on it")
        is_art = _section_is_art(pattern, sec)
        if pattern == "mixed" and "art" in sec and "symbols" in sec:
            raise SpecError(f"sections[{i}] has both 'art' and 'symbols'; "
                            "a mixed section is one or the other")
        items_key = "art" if is_art else "symbols"
        # A section may be combos only: a row of ready-made combos and no grid of
        # singles (the emoji-combos aesthetic sections). It renders no hand-off line.
        if items_key == "symbols" and "symbols" not in sec and sec.get("combos"):
            sec["symbols"] = []
        for key in ("id", "h2", items_key):
            if key not in sec:
                raise SpecError(f"sections[{i}] missing '{key}'")
        if not isinstance(sec[items_key], list) or not (sec[items_key] or sec.get("combos")):
            raise SpecError(f"sections[{i}].{items_key} must be a non-empty list")
        if is_art:
            for j, piece in enumerate(sec["art"]):
                for key in ("label", "art"):
                    if key not in piece or piece[key] in (None, ""):
                        raise SpecError(f"sections[{i}].art[{j}] missing '{key}'")
            continue
        for j, sym in enumerate(sec["symbols"]):
            if "char" not in sym or sym["char"] in (None, ""):
                raise SpecError(f"sections[{i}].symbols[{j}] missing 'char'")
            if "label" not in sym or sym["label"] in (None, ""):
                raise SpecError(f"sections[{i}].symbols[{j}] missing 'label'")

    # The validator downstream requires at least 3 H2s. Each section is one
    # H2; a collection section adds one more.
    # Every editorial section and a FAQ with a faq_h2 render their own H2 as well.
    # (Counting only tile sections refused 24 valid specs backfilled from live
    # pages that carry one tile section and several prose sections.)
    h2_count = (len(sections) + (1 if pattern == "collection" else 0)
                + len(spec.get("editorial_sections") or [])
                + (1 if spec.get("faq") and spec.get("faq_h2") else 0))
    if h2_count < 3:
        raise SpecError(
            f"need at least 3 H2 sections (have {h2_count}); add more sections"
        )

    if pattern == "collection":
        collections = spec.get("collections")
        if not isinstance(collections, list) or not collections:
            raise SpecError(
                "copy_pattern 'collection' requires a non-empty 'collections' list"
            )
        for i, col in enumerate(collections):
            if "name" not in col or not col["name"]:
                raise SpecError(f"collections[{i}] missing 'name'")
            flags = col.get("flags")
            if not isinstance(flags, list) or not flags:
                raise SpecError(f"collections[{i}].flags must be a non-empty list")

    related = spec["related"]
    if not isinstance(related, list) or not related:
        raise SpecError("related must be a non-empty list")
    for i, rel in enumerate(related):
        for key in ("href", "title", "desc"):
            if key not in rel or not rel[key]:
                raise SpecError(f"related[{i}] missing '{key}'")


# --------------------------------------------------------------------------
# Rendering
# --------------------------------------------------------------------------
# Per-locale UI-string defaults for pages built via this pipeline. Every
# field falls back to the existing English wording when a locale is absent,
# so English specs (and any locale not yet listed here) render exactly as
# before. Values were sourced from already-shipped, real pages in each
# locale (not invented) wherever a generator-built precedent existed, and
# a plain natural translation of the English default otherwise.
LOCALE_UI_STRINGS = {
    "pt": {"copy": "Copiar", "related": "Recursos Relacionados", "cta_h3": "Transforme texto com fontes Unicode", "cta_body": "Use o UltraTextGen para transformar texto comum em negrito, itálico, cursiva e mais de 100 estilos de fonte Unicode. Grátis e na hora.", "cta_btn": "Abrir o UltraTextGen →", "home": "Início", "symbols": "Símbolos", "library": "Biblioteca"},
    "de": {"copy": "Kopieren", "related": "Verwandte Ressourcen", "cta_h3": "Text mit Unicode-Schriftarten verwandeln", "cta_body": "Mit UltraTextGen verwandelst du normalen Text in fett, kursiv, Schreibschrift und über 100 weitere Unicode-Schriftstile. Kostenlos und sofort.", "cta_btn": "UltraTextGen öffnen →", "home": "Startseite", "symbols": "Symbole", "library": "Bibliothek"},
    "fr": {"copy": "Copier", "related": "Ressources liées", "cta_h3": "Transformez votre texte avec des polices Unicode", "cta_body": "Utilise UltraTextGen pour transformer du texte brut en gras, italique, cursive et plus de 100 autres styles de police Unicode. Gratuit et instantané.", "cta_btn": "Ouvrir UltraTextGen →", "home": "Accueil", "symbols": "Symboles", "library": "Bibliothèque"},
    "tr": {"copy": "Kopyala", "related": "İlgili Kaynaklar", "cta_h3": "Metni Unicode fontlarla dönüştür", "cta_body": "UltraTextGen ile düz metni kalın, italik, el yazısı ve 100’den fazla Unicode yazı stiline anında ve ücretsiz çevir.", "cta_btn": "UltraTextGen'i Aç →", "home": "Ana Sayfa", "symbols": "Semboller", "library": "Kütüphane"},
    "it": {"copy": "Copia", "related": "Risorse Correlate", "cta_h3": "Trasforma il testo con i font Unicode", "cta_body": "Con UltraTextGen trasformi il testo normale in grassetto, corsivo, scrittura corsiva e oltre 100 altri stili di font Unicode. Gratis e all'istante.", "cta_btn": "Apri UltraTextGen →", "home": "Home", "symbols": "Simboli", "library": "Libreria"},
    "es": {"copy": "Copiar", "related": "Recursos Relacionados", "cta_h3": "Transforma texto con fuentes Unicode", "cta_body": "Usa UltraTextGen para convertir texto normal en negrita, cursiva, caligrafía y más de 100 estilos de fuente Unicode. Gratis y al instante.", "cta_btn": "Abrir UltraTextGen →", "home": "Inicio", "symbols": "Símbolos", "library": "Biblioteca"},
    "pl": {"copy": "Kopiuj", "copyAria": "{copy}: {label}", "related": "Powiązane Zasoby", "cta_h3": "Zamień tekst na czcionki Unicode", "cta_body": "Skorzystaj z generatora UltraTextGen, aby zamienić zwykły tekst na pogrubiony, kursywą, gotycki i dziesiątki innych stylów Unicode. Za darmo i od razu.", "cta_btn": "Otwórz UltraTextGen →", "home": "Strona główna", "symbols": "Symbole", "library": "Biblioteka"},
    # nl cta_btn is deliberately NOT "Open UltraTextGen →": that string is
    # byte-identical to the English default, so check-locale-translation.js
    # counts it as untranslated English surviving on a Dutch page. Use a real
    # Dutch label instead (matches the hand-written labels already on /nl/).
    "nl": {"copy": "Kopiëren", "related": "Gerelateerde Bronnen", "cta_h3": "Zet tekst om met Unicode-lettertypes", "cta_body": "Gebruik UltraTextGen om platte tekst om te zetten in vet, cursief, sierlijk en meer dan 100 andere Unicode-lettertypes. Gratis en direct.", "cta_btn": "Open de tekstgenerator →", "home": "Home", "symbols": "Symbolen", "library": "Bibliotheek"},
    "vi": {"copy": "Sao chép", "related": "Tài Nguyên Liên Quan", "cta_h3": "Chuyển đổi văn bản bằng phông chữ Unicode", "cta_body": "Dùng UltraTextGen để biến văn bản thường thành chữ đậm, nghiêng, thư pháp và hơn 100 kiểu phông chữ Unicode khác. Miễn phí và tức thì.", "cta_btn": "Mở UltraTextGen →", "home": "Trang chủ", "symbols": "Ký hiệu", "library": "Thư viện"},
    "fi": {"copy": "Kopioi", "related": "Aiheeseen liittyvät sivut", "cta_h3": "Muunna teksti Unicode-fonteilla", "cta_body": "UltraTextGenillä muunnat tavallisen tekstin lihavoiduksi, kursivoiduksi, kaunokirjoitukseksi ja yli sadaksi muuksi Unicode-fonttityyliksi, ilmaiseksi ja heti.", "cta_btn": "Avaa UltraTextGen →", "home": "Etusivu", "symbols": "Symbolit", "library": "Kirjasto"},
    # Values below match the chrome already used by these locales' hand-authored
    # library pages (breadcrumbs, "related" label, copy aria-label, CTA button),
    # so generated and hand-authored pages read the same inside one locale.
    "ar": {"copy": "نسخ", "related": "صفحات ذات صلة", "cta_h3": "حوّل النص بخطوط يونيكود", "cta_body": "استخدم UltraTextGen لتحويل النص العادي إلى خط عريض ومائل وخط يد وأكثر من 100 نمط يونيكود آخر، مجاناً وفوراً.", "cta_btn": "افتح UltraTextGen →", "home": "الرئيسية", "symbols": "الرموز", "library": "المكتبة"},
    "ru": {"copy": "Копировать", "related": "Похожие страницы", "cta_h3": "Преобразите текст с помощью Unicode-шрифтов", "cta_body": "Используйте UltraTextGen, чтобы превратить обычный текст в жирный, курсивный, рукописный и 100+ других стилей Unicode. Бесплатно и мгновенно.", "cta_btn": "Открыть UltraTextGen →", "home": "Главная", "symbols": "Символы", "library": "Библиотека"},
    "ja": {"copy": "コピー", "related": "関連ページ", "cta_h3": "Unicodeフォントでテキストを変換", "cta_body": "UltraTextGen なら、普通のテキストを太字・斜体・筆記体など100種類以上のUnicodeフォントスタイルに変換できます。無料ですぐに使えます。", "cta_btn": "UltraTextGenを開く →", "home": "ホーム", "symbols": "記号", "library": "ライブラリ"},
    # zh-TW was missing entirely, so every Traditional-Chinese page fell back to
    # English chrome ("Copy", "Related Resources") while its 23 live siblings
    # carry proper Chinese. Caught 2026-08-10 on the iphone-emojis batch.
    "zh-TW": {"copy": "複製", "related": "相關頁面", "cta_h3": "用 Unicode 字體轉換文字", "cta_body": "用 UltraTextGen 把純文字轉換成粗體、斜體、花體等 100 多種 Unicode 字體，免費、即時。", "cta_btn": "開啟 UltraTextGen →", "home": "首頁", "symbols": "符號", "library": "符號庫"},
    "ko": {"copy": "복사", "related": "관련 페이지", "cta_h3": "유니코드 폰트로 텍스트를 변환해보세요", "cta_body": "UltraTextGen을 쓰면 평범한 텍스트가 볼드체, 필기체 등 100가지가 넘는 유니코드 스타일로 무료로 즉시 바뀝니다.", "cta_btn": "UltraTextGen 열기 →", "home": "홈", "symbols": "기호", "library": "라이브러리"},
    "th": {"copy": "คัดลอก", "related": "หน้าที่เกี่ยวข้อง", "cta_h3": "แปลงข้อความด้วยฟอนต์ Unicode", "cta_body": "ใช้ UltraTextGen เปลี่ยนข้อความธรรมดาให้เป็นฟอนต์ Unicode ตัวหนา ตัวเอียง ลายมือ และอีกกว่า 100 แบบ ฟรีและทันที", "cta_btn": "เปิด UltraTextGen →", "home": "หน้าแรก", "symbols": "สัญลักษณ์", "library": "คลังสัญลักษณ์"},
    # sv was absent entirely, so every generated Swedish page fell back to
    # English chrome ("Copy", "Related Resources") while its 22 live siblings
    # carry proper Swedish -- the same gap fi and ms hit. Every value below is
    # harvested from sv/'s own pages (npm run audit:locale-attestation reports
    # all nine as attested), never authored here. cta_body takes the spaced en
    # dash rather than the em dash its sv siblings use, because
    # data/em_dash_locale_policy.json bans a NEW em dash on sv and names the
    # tankstreck as the native replacement.
    "sv": {"copy": "Kopiera", "related": "Relaterade sidor", "cta_h3": "Omvandla text med Unicode-typsnitt", "cta_body": "Använd UltraTextGen för att omvandla vanlig text till fet, kursiv, skrivstil och 100+ andra Unicode-typsnitt – gratis och direkt.", "cta_btn": "Öppna UltraTextGen →", "home": "Startsida", "symbols": "Symboler", "library": "Bibliotek"},
    # kk (Kazakh, Cyrillic). copyAria takes a colon, as pl does, so the verb
    # never has to agree in case with a nominative tile label
    # ("Көшіру: Ақ жүрек"). cta_body names Latin letters on purpose: the
    # renderer's bold/script/gothic styles change only A-Z and 0-9, and
    # Kazakh Cyrillic letters pass through unchanged.
    "kk": {"copy": "Көшіру", "copyAria": "{copy}: {label}", "related": "Ұқсас беттер", "cta_h3": "Мәтінді Unicode қаріптерімен өзгертіңіз", "cta_body": "UltraTextGen латын әріптері мен цифрларды жуан, курсив, жазба және 100-ден астам басқа Unicode стиліне айналдырады. Тегін әрі лезде.", "cta_btn": "Қаріп генераторын ашу →", "home": "Басты бет", "symbols": "Белгілер", "library": "Кітапхана"},
    # Rule B exception cohort (2026-11-26): cs, sk, hu, ro, hr, uk, da, no, ms, hi, tl had no entry, so a generated
    # page there would fall back to English chrome. Every value is harvested from that locale's own live pages
    # (file:line kept with the batch record); none is authored here. sk cta_body and tl related are assembled from
    # attested fragments. copyAria takes a colon where the verb governs a case a nominative tile label cannot take
    # (cs, sk, hr, uk, as pl and kk); hi puts the object first; tl needs the 'ang' marker. no 'library' is
    # "Symboler" because every /no/library/ breadcrumb reads that.
    "cs": {"copy": "Kopírovat", "copyAria": "{copy}: {label}", "related": "Související stránky", "cta_h3": "Vytvoř ozdobné písmo", "cta_body": "Převeď obyčejný text do 100+ Unicode fontů. Zdarma a hned.", "cta_btn": "Otevřít generátor písma →", "home": "Domů", "symbols": "Symboly", "library": "Knihovna"},
    "sk": {"copy": "Kopírovať", "copyAria": "{copy}: {label}", "related": "Súvisiace stránky", "cta_h3": "Vytvor ozdobné písmo", "cta_body": "Preveď obyčajný text na tučné písmo, kurzívu, gotiku a ďalšie štýly Unicode. Celé je to zadarmo.", "cta_btn": "Otvoriť generátor písma →", "home": "Domov", "symbols": "Symboly", "library": "Knižnica"},
    "hu": {"copy": "Másolás", "related": "Kapcsolódó Oldalak", "cta_h3": "Készíts stílusos szöveget & betűket", "cta_body": "Alakítsd a hétköznapi szöveget 100+ menő Unicode betűstílussá, ingyen és azonnal.", "cta_btn": "Betűtípus Generátor megnyitása →", "home": "Kezdőlap", "symbols": "Szimbólumok", "library": "Könyvtár"},
    "ro": {"copy": "Copiază", "related": "Pagini Conexe", "cta_h3": "Fă litere & fonturi frumoase", "cta_body": "Transformă textul obișnuit în peste 100 de stiluri de font Unicode — gratis și instant.", "cta_btn": "Deschide Generatorul de Litere →", "home": "Acasă", "symbols": "Simboluri", "library": "Bibliotecă"},
    "hr": {"copy": "Kopiraj", "copyAria": "{copy}: {label}", "related": "Povezane stranice", "cta_h3": "Napravi estetska slova i fontove", "cta_body": "Pretvori obični tekst u 100+ kul Unicode stilova fonta, besplatno i u trenu.", "cta_btn": "Otvori Generator Slova →", "home": "Početna", "symbols": "Simboli", "library": "Biblioteka"},
    "uk": {"copy": "Копіювати", "copyAria": "{copy}: {label}", "related": "Схожі сторінки", "cta_h3": "Перетвори текст на шрифти Unicode", "cta_body": "Генератор шрифтів робить з латинських літер і цифр жирний, рукописний, готичний та ще понад 100 стилів Unicode, безкоштовно й одразу.", "cta_btn": "Відкрити генератор шрифтів →", "home": "Головна", "symbols": "Символи", "library": "Бібліотека"},
    "da": {"copy": "Kopiér", "related": "Relaterede sider", "cta_h3": "Omdan tekst med Unicode-skrifttyper", "cta_body": "Brug UltraTextGen til at omdanne almindelig tekst til fed, kursiv, script og 100+ andre Unicode-skrifttyper: gratis og med det samme.", "cta_btn": "Åbn UltraTextGen →", "home": "Hjem", "symbols": "Symboler", "library": "Bibliotek"},
    "no": {"copy": "Kopier", "related": "Relaterte sider", "cta_h3": "Gjør om tekst med Unicode-skrifttyper", "cta_body": "Bruk UltraTextGen til å gjøre om vanlig tekst til fet, kursiv og 100+ andre Unicode-skrifttyper: gratis og med en gang.", "cta_btn": "Åpne UltraTextGen →", "home": "Hjem", "symbols": "Symboler", "library": "Symboler"},
    "ms": {"copy": "Salin", "related": "Halaman Berkaitan", "cta_h3": "Tukar teks dengan font Unicode", "cta_body": "Guna UltraTextGen untuk menukar teks biasa kepada tebal, condong, kursif dan 100+ gaya fon Unicode lain — percuma dan serta-merta.", "cta_btn": "Buka UltraTextGen →", "home": "Laman Utama", "symbols": "Simbol", "library": "Pustaka"},
    "hi": {"copy": "कॉपी करें", "copyAria": "{label} {copy}", "related": "संबंधित पेज", "cta_h3": "और फॉन्ट स्टाइल चाहिए?", "cta_body": "UltraTextGen से किसी भी नाम को 100+ Unicode स्टाइल में बदलें — bold, कर्सिव, गॉथिक, बबल, small caps — फ्री और तुरंत।", "cta_btn": "UltraTextGen खोलें →", "home": "होम", "symbols": "सिंबल", "library": "लाइब्रेरी"},
    "tl": {"copy": "Kopyahin", "copyAria": "{copy} ang {label}", "related": "Mga Kaugnay na Pahina", "cta_h3": "Gawing stylish ang text mo gamit ang Unicode fonts", "cta_body": "Gamitin ang UltraTextGen para gawing bold, italic, cursive, at 100+ pang Unicode font style ang ordinaryong text. Libre at agad-agad.", "cta_btn": "Buksan ang Font Generator →", "home": "Home", "symbols": "Mga Simbolo", "library": "Aklatan"},
    "id": {"copy": "Salin", "related": "Sumber Terkait", "cta_h3": "Ubah teks dengan font Unicode", "cta_body": "Pakai UltraTextGen buat ubah teks biasa jadi huruf tebal, miring, sambung, dan 100+ gaya Unicode lain. Gratis dan instan.", "cta_btn": "Buka UltraTextGen →", "home": "Beranda", "symbols": "Simbol", "library": "Pustaka"},
}

# Section label for the optional FAQ block, per locale. Falls back to English.
LOCALE_FAQ_LABEL = {
    "zh-TW": "常見問題",
    "pt": "Perguntas Frequentes",
    "de": "Häufige Fragen",
    "fr": "Questions fréquentes",
    "tr": "Sıkça Sorulan Sorular",
    "it": "Domande Frequenti",
    "es": "Preguntas Frecuentes",
    "pl": "Często Zadawane Pytania",
    "nl": "Veelgestelde Vragen",
    "vi": "Câu Hỏi Thường Gặp",
    "fi": "Usein kysytyt kysymykset",
    "ar": "الأسئلة الشائعة",
    "ru": "Частые вопросы",
    "ja": "よくある質問",
    "ko": "자주 묻는 질문",
    "th": "คำถามที่พบบ่อย",
    "sv": "Vanliga frågor",
    "id": "Pertanyaan Umum",
    "kk": "Жиі қойылатын сұрақтар",
    "cs": "Časté dotazy",
    "sk": "Najčastejšie otázky",
    "hu": "GYIK",
    "ro": "Întrebări frecvente",
    "hr": "Najčešća pitanja",
    "uk": "Часті запитання",
    "da": "FAQ",
    "no": "FAQ",
    "ms": "Soalan Lazim",
    "hi": "अक्सर पूछे जाने वाले प्रश्न",
    "tl": "Mga Madalas Itanong",
}

# ---------------------------------------------------------------------------
# Locale key normalisation.
#
# A spec's `lang` is a BCP-47 tag and BCP-47 is case-insensitive, so both
# "zh-tw" and "zh-TW" are valid and BOTH occur in data/library_page_specs/
# (33 specs lowercase, 13 with the conventional region casing). The chrome
# tables above are keyed with the conventional casing only, so a plain
# `.get(lang)` silently missed every lowercase spec and fell back to English
# — verified 2026-08-31 by rendering data/library_page_specs/zh-tw/phi-symbol.json,
# which produced aria-label="Copy 小寫 phi" and "Related Resources" while the
# live page correctly carries 複製 / 相關頁面. Nothing failed; the page just
# came out half-English, which is exactly the class of defect
# check-locale-translation.js exists to catch.
#
# `chrome_key` resolves a tag to whatever key the tables actually use;
# `url_segment` gives the directory name, which is always lowercase because
# the site serves /zh-tw/ (see the URL_SEGMENT note further down).
_CHROME_KEYS = {k.lower(): k for k in LOCALE_UI_STRINGS}
_FAQ_KEYS = {k.lower(): k for k in LOCALE_FAQ_LABEL}


def chrome_key(lang, table_keys):
    """Canonical key for `lang` in a locale table, matched case-insensitively."""
    return table_keys.get(str(lang).lower(), lang)


def art_slug(lang, page_type, slug):
    """The key scripts/generate-site-art.py uses for a page: its path with
    "/" replaced by "-". symbol/phi-symbol -> "symbol-phi-symbol";
    zh-tw/library/x -> "zh-tw-library-x". Derived here rather than passed in
    so the meta tags and the art filename cannot disagree — they did before:
    og:image was hardcoded to /logo.png, which check-new-page-image-assets.py
    rejects by name, so every generated page failed that gate on arrival."""
    base = "symbol" if page_type == "symbol" else "library"
    parts = ([] if lang == "en" else [url_segment(lang)]) + [base, slug]
    return "-".join(parts)


def url_segment(lang):
    """Directory segment for a locale. Always lowercase: the site serves /zh-tw/."""
    return str(lang).lower()



# ---------------------------------------------------------------------------
# SOURCE ATTRIBUTION (docs/source-attribution.md)
#
# A generated page that states a fact it did not originate needs a Sources
# block, or scripts/check-source-attribution.js fails the PR. Before this
# existed the generator had no way to declare one, so the author had to
# hand-add it after generation — the right failure with the wrong workflow,
# against this repo's standing "generated, not audited" pattern.
#
# Both tables are read from data/ rather than restated here. The label table
# is shared with the Node checker (scripts/lib/source-attribution.js reads the
# same file); a second copy in this generator would drift from the checker,
# which is the failure that standard exists to prevent.
# ---------------------------------------------------------------------------

_SOURCE_LABELS = None
_SOURCE_AUTHORITY = None


def source_labels():
    global _SOURCE_LABELS
    if _SOURCE_LABELS is None:
        with open(REPO / "data" / "source_block_labels.json", encoding="utf-8") as fh:
            _SOURCE_LABELS = json.load(fh)["labels"]
    return _SOURCE_LABELS


def source_authority():
    global _SOURCE_AUTHORITY
    if _SOURCE_AUTHORITY is None:
        with open(REPO / "data" / "source_authority.json", encoding="utf-8") as fh:
            _SOURCE_AUTHORITY = json.load(fh)["domains"]
    return _SOURCE_AUTHORITY


def source_rel(url):
    """The rel a citation to `url` must carry, from the domain's tier.

    An unlisted domain is secondary — fail safe, so a source nobody has
    classified never silently earns a followed link.
    """
    m = re.match(r"^https?://([^/?#]+)", url, re.I)
    host = m.group(1).lower().removeprefix("www.") if m else ""
    entry = source_authority().get(host)
    return "noopener" if entry and entry.get("tier") == "primary" else "nofollow noopener"


_SOURCE_A_RE = re.compile(r"<a\s+[^>]*href=\"(https?://[^\"]+)\"[^>]*>(.*?)</a>", re.I | re.S)


def source_citations(prose):
    """[{@type, name, url}] for the JSON-LD, derived from the block's own
    anchors so the two can never disagree. Deduplicated by URL, first
    anchor wins."""
    out, seen = [], set()
    for url, anchor in _SOURCE_A_RE.findall(prose):
        if url in seen:
            continue
        seen.add(url)
        out.append({"@type": "WebPage", "name": html.unescape(re.sub(r"<[^>]+>", "", anchor)).strip(), "url": url})
    return out


def render_sources(prose, label):
    """The Sources block: one prose paragraph in a .source-note panel.

    Prose, not a list, is deliberate and user-directed — a list says a source
    exists, a sentence says which claim it backs. See docs/source-attribution.md §3.

    Anchors are rewritten so rel/target come from the authority tier rather
    than from whatever the spec author typed.
    """
    def _fix(m):
        url, inner = m.group(1), m.group(2)
        return f'<a href="{esc_attr(url)}" rel="{source_rel(url)}" target="_blank">{inner}</a>'

    body = _SOURCE_A_RE.sub(_fix, prose)
    return (
        "<!-- SOURCES -->\n"
        '<section class="editorial-section">\n'
        f'  <span class="article-section-label">{esc(label)}</span>\n'
        '  <div class="source-note">\n'
        f"    <p>{body}</p>\n"
        "  </div>\n"
        "</section>"
    )


def render_faq(faq, label, heading=None):
    """Render the optional FAQ block.

    Uses the JS-free <details> disclosure variant deliberately: library pages
    load /symbol-explorer.js, never /script.js, so there is nothing to bind the
    accordion buttons — and nothing that could double-bind them later.
    The FAQPage JSON-LD is built from this same list in render_page(), so the
    visible copy and the markup cannot drift apart.
    """
    items = []
    for entry in faq:
        items.append(
            '  <details class="faq-item">\n'
            f'    <summary class="faq-question">{esc(entry["q"])}</summary>\n'
            f'    <div class="faq-answer"><p>{esc(entry["a"])}</p></div>\n'
            "  </details>"
        )
    # The house form on hand-written library pages carries a real <h2> under the
    # kicker (spec key "faq_h2"). It is optional so older specs keep their
    # current output byte-for-byte, but a page whose sibling has one needs it —
    # <h2> count is part of the translation-parity fingerprint.
    heading_html = f"  <h2>{esc(heading)}</h2>\n" if heading else ""
    return (
        '<!-- FAQ -->\n'
        '<section class="editorial-section" id="faq">\n'
        f'  <span class="article-section-label">{esc(label)}</span>\n'
        f"{heading_html}"
        + "\n".join(items)
        + "\n</section>"
    )


def render_editorial_sections(sections):
    """Render free prose sections (spec key "editorial_sections").

    Symbol grids and FAQs cover most of a library page, but some pages need a
    plain editorial block — e.g. the "how this emoji looks on each device"
    section on star-emoji/crying-emoji/crown-emoji. Before this key existed
    those had to be hand-added to the HTML after generation, which meant a
    later `--force` regenerate silently deleted them (the same class of
    silent loss the art-wiring order already causes; see
    docs/library-locale-translation-workflow.md step 6).

    `paragraphs` entries are emitted as-is so they can carry inline markup
    (<em>, <strong>, <a href>) in house style. They are author-written spec
    content, never user input.
    """
    blocks = []
    for sec in sections:
        label_html = (
            f'  <span class="article-section-label">{esc(sec["label"])}</span>\n'
            if sec.get("label")
            else ""
        )
        # 235 specs wrote the prose under "body" (a plain string) and this
        # function read only "paragraphs", so 232 live blocks rendered an <h2>
        # over nothing. "body" is plain text, so it is escaped; "paragraphs"
        # entries stay as-is for inline markup.
        if sec.get("paragraphs"):
            para_html = [f"    <p>{p}</p>" for p in sec["paragraphs"]]
        elif sec.get("body"):
            para_html = [f"    <p>{esc_prose(sec['body'])}</p>"]
        else:
            # Never emit a heading over an empty block: that is a page that
            # looks complete in the diff and reads as broken in the browser.
            raise ValueError(
                f'editorial section "{sec.get("h2", "?")}" has neither '
                '"paragraphs" nor "body"'
            )
        paras = "\n".join(para_html)
        sid = f' id="{esc_attr(sec["id"])}"' if sec.get("id") else ""
        blocks.append(
            f'<section class="editorial-section"{sid}>\n'
            f"{label_html}"
            f'  <h2>{esc(sec["h2"])}</h2>\n'
            '  <div class="editorial-block">\n'
            f"{paras}\n"
            "  </div>\n"
            "</section>"
        )
    return '\n\n<div class="section-divider"></div>\n\n'.join(blocks)


# Locales written right-to-left. The site's own RTL content locale is Arabic;
# fa/ur/he are declared RTL in i18n.js but are not content locales today.
RTL_LANGS = {"ar", "fa", "ur", "he"}


def render_symbol_section(sec, copy_label="Copy", copy_aria=None, lang="en"):
    # copy_aria lets a locale whose labels are nominative avoid a verb + noun
    # case error: Polish "Kopiuj Petarda" needs the accusative, "Kopiuj: Petarda"
    # does not. Default keeps every other locale byte-identical.
    rows = []
    for sym in sec.get("symbols") or []:
        ch = sym["char"]
        label = sym["label"]
        aria = (copy_aria or "{copy} {label}").format(copy=copy_label, label=label)
        rows.append(
            '    <div class="flag-row">\n'
            f'      <button class="flag-emoji symbol-tile" '
            f'data-symbol="{esc_attr(ch)}" '
            f'aria-label="{esc_attr(aria)}">{esc(ch)}</button>\n'
            f'      <span class="flag-label">{esc(label)}</span>\n'
            '    </div>'
        )
    label_html = (
        f'  <span class="article-section-label">{esc(sec["label"])}</span>\n'
        if sec.get("label")
        else ""
    )
    intro_html = (
        f'  <p class="u-secondary-tight">{esc_prose(sec["intro"])}</p>\n'
        if sec.get("intro")
        else ""
    )
    # Optional "see the full set" link under the grid, e.g. an emoji page's
    # short kaomoji sample pointing at the subject's own kaomoji page.
    more = sec.get("more_link")
    more_html = (
        f'  <p class="u-secondary-tight"><a href="{esc_attr(more["href"])}">'
        f'{esc(more["text"])} →</a></p>\n'
        if more
        else ""
    )
    # Optional ready-made combos ("combos": [{char, label}]): a row of
    # multi-emoji sets ABOVE the single-emoji grid, then a one-line hand-off
    # ("mix your own") into the singles. Matches the live combo pages
    # (library/funny-, seasonal-, color-emoji-combos), whose specs carried the
    # key before this renderer read it. English wording and aria are the live
    # pages' own; any other language must supply "mix_intro" (validate_spec
    # enforces it) and gets the locale's plain copy aria.
    combos_html = ""
    if sec.get("combos"):
        combo_aria = (copy_aria or "{copy} {label}") + (" emoji combo" if lang == "en" else "")
        combo_rows = []
        for combo in sec["combos"]:
            aria = combo_aria.format(copy=copy_label, label=combo["label"])
            combo_rows.append(
                '    <div class="flag-row">\n'
                f'      <button class="flag-emoji symbol-tile" '
                f'data-symbol="{esc_attr(combo["char"])}" '
                f'aria-label="{esc_attr(aria)}">{esc(combo["char"])}</button>\n'
                f'      <span class="flag-label">{esc_attr(combo["label"])}</span>\n'
                '    </div>'
            )
        mix = sec.get("mix_intro") or (
            f'Or mix your own from the individual {sec.get("label", "").lower()} emojis:')
        combos_html = (
            '  <div class="flag-rows">\n'
            + "\n".join(combo_rows)
            + "\n  </div>\n"
            # a combos-only section has no singles to hand off to
            + (f'  <p class="u-secondary-tight">{esc_prose(mix)}</p>\n' if rows else "")
        )
    return (
        f'<section class="mood-explainers" id="{esc_attr(sec["id"])}">\n'
        f"{label_html}"
        f'  <h2>{esc(sec["h2"])}</h2>\n'
        f"{intro_html}"
        f"{combos_html}"
        + ('  <div class="flag-rows">\n' + "\n".join(rows) + "\n  </div>\n" if rows else "")
        + f"{more_html}"
        "</section>"
    )


def render_art_section(sec, copy_label="Copy", copy_aria=None):
    """An `art` section: multi-line ASCII pieces in <pre>, not a symbol grid.

    The pieces themselves are language-neutral — =^..^= is a cat in every
    locale — so only the section heading and each piece's label are translated.
    The copy button is handled by the same delegated listener in
    symbol-explorer.js that the hand-written English pages use, so nothing new
    is loaded.

    The <pre> opens at column 0 on purpose: everything between the tags is
    significant whitespace, and indenting it to match the surrounding markup
    would indent the artwork.
    """
    cards = []
    for piece in sec["art"]:
        label = piece["label"]
        aria = (copy_aria or "{copy} {label}").format(copy=copy_label, label=label)
        cards.append(
            '    <div class="art-piece-card">\n'
            '      <div class="art-piece-head">\n'
            f'        <span class="art-piece-label">{esc(label)}</span>\n'
            '        <button class="art-piece-copy" type="button" '
            f'data-label="{esc_attr(label)}" '
            f'aria-label="{esc_attr(aria)}">{esc(copy_label)}</button>\n'
            "      </div>\n"
            '      <div class="art-piece-body">\n'
            f'<pre class="art-piece-pre">{esc(piece["art"])}</pre>\n'
            "      </div>\n"
            "    </div>"
        )
    label_html = (
        f'  <span class="article-section-label">{esc(sec["label"])}</span>\n'
        if sec.get("label")
        else ""
    )
    intro_html = (
        f'  <p class="u-secondary-tight">{esc_prose(sec["intro"])}</p>\n'
        if sec.get("intro")
        else ""
    )
    return (
        f'<section class="mood-explainers" id="{esc_attr(sec["id"])}">\n'
        f"{label_html}"
        f'  <h2>{esc(sec["h2"])}</h2>\n'
        f"{intro_html}"
        '  <div class="art-piece-grid">\n'
        + "\n".join(cards)
        + "\n  </div>\n"
        "</section>"
    )


def render_collection_section(spec):
    sec = spec.get("collection_section") or {}
    cid = spec.get("collection_container_id", "collectionsContainer")
    label = sec.get("label", "Collections")
    h2 = sec.get("h2", "Symbol Sets")
    intro = sec.get(
        "intro", "Copy a full set at once in your preferred format."
    )
    return (
        f'<section class="mood-explainers" id="{esc_attr(sec.get("id", "collections"))}">\n'
        f'  <span class="article-section-label">{esc(label)}</span>\n'
        f"  <h2>{esc(h2)}</h2>\n"
        f'  <p class="u-secondary-block">{esc(intro)}</p>\n'
        f'  <div id="{esc_attr(cid)}"></div>\n'
        "</section>"
    )


def render_hero_symbol(hero_symbol):
    """The one-glyph copy tile directly under the hero (`.symbol-hero`).

    Optional spec key `hero_symbol`: {"char", "label" (the button's aria-label),
    "caption"}. For a page whose whole job is one character: the tile sits above
    the intro, so it is on the first screen of a phone. Absent key, no output.
    """
    if not hero_symbol:
        return ""
    char = esc_attr(hero_symbol["char"])
    return (
        '<!-- SYMBOL SHOWCASE -->\n'
        '<section class="symbol-hero">\n'
        f'  <button class="symbol-hero-tile symbol-tile" data-symbol="{char}" '
        f'aria-label="{esc_attr(hero_symbol["label"])}">{esc(hero_symbol["char"])}</button>\n'
        f'  <p class="symbol-hero-caption">{esc(hero_symbol["caption"])}</p>\n'
        '</section>\n\n'
    )


def render_job_path(job_path, canonical):
    """The job path: one link per job, each to the page that owns it, the
    current page marked. Static HTML, so crawlers that run no script see it.
    Optional spec key `job_path`: {"label": "<aria-label>", "items":
    [{"href": "/x/", "label": "..."}]}; a spec without it renders exactly as
    before."""
    if not job_path:
        return ""
    here = urlparse(canonical).path
    links = []
    for item in job_path["items"]:
        current = ' aria-current="page"' if item["href"] == here else ""
        links.append(
            f'  <a class="job-path-item" href="{esc_attr(item["href"])}"{current}>'
            f'{esc(item["label"])}</a>'
        )
    return (f'<nav class="job-path" aria-label="{esc_attr(job_path["label"])}">\n'
            + "\n".join(links) + "\n</nav>\n")


def render_related(related):
    cards = []
    for rel in related:
        cards.append(
            f'    <a href="{esc_attr(rel["href"])}" '
            'class="compare-card variant-muted u-no-underline">\n'
            f'      <h4>{esc(rel["title"])}</h4>\n'
            f'      <p>{esc(rel["desc"])}</p>\n'
            "    </a>"
        )
    return "\n".join(cards)



# Save/Share modules every copy-hosting page loads (scripts/lib/share-save-tags.js
# is the source of record; check:share-save-tags gates it). They must sit BEFORE
# the host script: all are deferred and run in document order, and a host that
# runs first calls into share-core before it is defined. This string is exactly
# what inject-share-save-tags.js writes, so re-running the injector is a no-op.
SHARE_SAVE_TAGS = (
    '<script src="/js/share/share-core.js" defer></script>\n'
    '<script src="/js/saved/saved-items.js" defer></script>\n'
)
EXPLORER_TAG = '<script src="/symbol-explorer.js"></script>'


def render_buildgrids_script(spec):
    cid = spec.get("collection_container_id", "collectionsContainer")
    groups = []
    for col in spec["collections"]:
        flags = json.dumps(col["flags"], ensure_ascii=False)
        fmt = col.get("defaultFormat", "inline")
        groups.append(
            "    {\n"
            f'      name: {json.dumps(col["name"], ensure_ascii=False)},\n'
            f"      flags: {flags},\n"
            f"      defaultFormat: {json.dumps(fmt)}\n"
            "    }"
        )
    groups_js = ",\n".join(groups)
    return (
        f"{SHARE_SAVE_TAGS}{EXPLORER_TAG}\n"
        "<script>\n"
        'document.addEventListener("DOMContentLoaded", function () {\n'
        '  "use strict";\n'
        "  var ns = window.UltraTextGen;\n"
        "  if (!ns || !ns.buildGrids) return;\n\n"
        "  var GROUPS = [\n"
        f"{groups_js}\n"
        "  ];\n\n"
        f'  ns.buildGrids("{cid}", GROUPS);\n'
        "  if (ns.parseTwemoji) ns.parseTwemoji(document.body);\n"
        "});\n"
        "</script>"
    )


def render_page(spec):
    slug = spec["slug"]
    title = spec["title"]
    meta = spec["meta_description"]
    canonical = spec.get("canonical") or f"{SITE}/library/{slug}/"
    breadcrumb = spec.get("breadcrumb") or spec["hero_h1"]
    # Locale support (all fields default to the English behaviour, so existing
    # English specs render byte-identically).
    lang = spec.get("lang", "en")
    dir_attr = ' dir="rtl"' if lang in RTL_LANGS else ""
    ui = LOCALE_UI_STRINGS.get(chrome_key(lang, _CHROME_KEYS), {})
    default_home_url = f"{SITE}/" if lang == "en" else f"{SITE}/{url_segment(lang)}/"
    home_url = spec.get("home_url", default_home_url)
    crumb_home = spec.get("crumb_home", ui.get("home", "Home"))
    # page_type "symbol" pages sit under /symbol/ instead of /library/ and
    # carry a "Symbols" breadcrumb crumb by default.
    page_type = spec.get("page_type", "library")
    # A page may deliberately share another page's art card — three locale
    # pages do (zh-tw/symbol/invisible-character and two ms/ pages reuse the
    # English cards, whose own art is language-neutral). Without this override
    # regenerating them would repoint og:image at a PNG that does not exist,
    # turning a working page into a broken reference. Explicit beats derived
    # wherever the two disagree.
    art_key = spec.get("art_slug") or art_slug(lang, page_type, slug)
    default_crumb_library = ui.get("symbols", "Symbols") if page_type == "symbol" else ui.get("library", "Library")
    default_library_url = (
        f"{default_home_url}symbol/" if page_type == "symbol" else f"{default_home_url}library/"
    )
    crumb_library = spec.get("crumb_library", default_crumb_library)
    library_url = spec.get("library_url", default_library_url)
    copy_label = spec.get("copy_label", ui.get("copy", "Copy"))
    related_label = spec.get("related_label", ui.get("related", "Related Resources"))
    # Where the reader's next job is one the generator cannot do, the card is
    # routed to the tool that can. One owner for that decision and its copy:
    # scripts/lib/cta_routing.py, which scripts/route-cta-cards.py also reads,
    # so a regenerated page and a live page cannot disagree about this card.
    # English only by construction (no locale build of any of these tools
    # exists, and linking an English tool from a locale page is what CLAUDE.md's
    # locale-native linking rule forbids) — cta_route() returns None for every
    # <lang>/ path, so locale pages fall through to the ui defaults untouched.
    _seg = "symbol" if page_type == "symbol" else "library"
    _routed = CTA_DESTINATIONS.get(cta_route(f'{_seg}/{spec["slug"]}/index.html')) if lang == "en" else None

    def _cta_field(key, routed_key, fallback):
        """Spec override > routing default > locale/global default.

        With one carve-out that matters: 55 specs "override" `cta` with the
        SHARED DEFAULT SENTENCE, byte for byte. Treating that as a real override
        leaves a routed card with a matched heading and button above a paragraph
        about something else — verified on `cat-kaomoji`, which is exactly that
        case. A copy of the default is not an override, so routing wins over it.
        """
        value = spec.get(key)
        if isinstance(value, str) and value.strip() and value.strip() != SHARED_CTA_DEFAULTS.get(key):
            return value
        if _routed and _routed.get(routed_key):
            return _routed[routed_key]
        return value if isinstance(value, str) and value.strip() else fallback

    cta_h3 = _cta_field("cta_h3", "h3", ui.get("cta_h3", "Transform text with Unicode fonts"))
    cta_button_text = _cta_field("cta_button_text", "button", ui.get("cta_btn", "Open UltraTextGen →"))
    cta_button_href = _cta_field("cta_button_href", "href", home_url)
    hreflang_html = "".join(
        f'\n<link rel="alternate" hreflang="{esc_attr(h["lang"])}" href="{esc_attr(h["href"])}">'
        # A spec may list one pair twice; check:hreflang fails on the repeat.
        for h in {(e["lang"], e["href"]): e for e in spec.get("hreflang", [])}.values()
    )
    def _iso_datetime(d):
        # Google's structured-data validator flags a bare "YYYY-MM-DD" as an
        # "Invalid datetime value" / "missing a timezone" non-critical issue
        # on datePublished/dateModified. Upgrade to a full ISO-8601 datetime
        # with an explicit UTC offset; leave anything already carrying a "T"
        # (a spec that already supplies a full datetime) untouched.
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
            return f"{d}T00:00:00+00:00"
        return d

    date_pub = _iso_datetime(spec.get("date_published", "2026-01-01"))
    date_mod = _iso_datetime(spec.get("date_modified", spec.get("date_published", "2026-01-01")))
    # The locale table's `cta_body` had never been read: cta_h3 and cta_btn
    # both fall back through `ui`, this one fell straight to the English
    # SHARED_CTA_DEFAULTS, so all 17 translated cta_body values were dead and a
    # locale spec that did not restate the sentence itself shipped a localised
    # heading and button around an English paragraph. The sentence belongs to the
    # generator rather than to each spec: restating it in ten sv specs is exactly
    # what scripts/check-spec-sentence-reuse.py exists to fail.
    cta = _cta_field("cta", "cta", ui.get("cta_body", SHARED_CTA_DEFAULTS["cta"]))

    # JSON-LD must use real (entity-decoded) strings; json.dumps handles escaping.
    sources_prose = spec.get("sources")
    if sources_prose:
        sources_html = (
            "\n\n<div class=\"section-divider\"></div>\n\n"
            + render_sources(sources_prose, source_labels()[str(lang).lower()][0])
        )
        source_ld = source_citations(sources_prose)
    else:
        sources_html = ""
        source_ld = []

    ld_article = json.dumps(
        {
            "@context": "https://schema.org",
            "@type": "Article",
            # Derived from the Sources block's own anchors, never authored
            # separately — two hand-kept copies of one list drift, and the
            # drifted one is the one nobody sees. Emitted immediately after
            # "@type" because that is where fix-source-attribution.js inserts
            # it; matching its position is what makes a fixer run over a
            # generated page a genuine no-op rather than a reformat.
            **({"citation": source_ld} if source_ld else {}),
            "headline": html.unescape(title),
            "description": html.unescape(meta),
            "author": {
                "@type": "Organization",
                "name": "UltraTextGen",
                "url": f"{SITE}/",
            },
            "publisher": {
                "@type": "Organization",
                "name": "UltraTextGen",
                "url": f"{SITE}/",
            },
            "mainEntityOfPage": canonical,
            "datePublished": date_pub,
            "dateModified": date_mod,
        },
        indent=2,
        ensure_ascii=False,
    )
    ld_breadcrumb = json.dumps(
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": 1,
                    "name": crumb_home,
                    "item": home_url,
                },
                {
                    "@type": "ListItem",
                    "position": 2,
                    "name": crumb_library,
                    "item": library_url,
                },
                {
                    "@type": "ListItem",
                    "position": 3,
                    "name": html.unescape(breadcrumb),
                    "item": canonical,
                },
            ],
        },
        indent=2,
        ensure_ascii=False,
    )

    # Optional free-prose sections, rendered between the symbol grids and the FAQ.
    editorial = spec.get("editorial_sections") or []
    editorial_html = (
        f"\n\n<div class=\"section-divider\"></div>\n\n{render_editorial_sections(editorial)}"
        if editorial
        else ""
    )

    # Optional FAQ — visible block and FAQPage JSON-LD are built from the same
    # spec list, so a page can never ship schema for Q&A it doesn't render.
    faq = spec.get("faq") or []
    faq_label = spec.get(
        "faq_label",
        LOCALE_FAQ_LABEL.get(chrome_key(lang, _FAQ_KEYS), "Frequently Asked Questions"),
    )
    faq_h2 = spec.get("faq_h2")
    faq_html = (
        f"\n\n<div class=\"section-divider\"></div>\n\n{render_faq(faq, faq_label, faq_h2)}"
        if faq
        else ""
    )
    ld_faq_html = ""
    if faq:
        ld_faq = json.dumps(
            {
                "@context": "https://schema.org",
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": html.unescape(entry["q"]),
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": ld_answer_text(entry["a"]),
                        },
                    }
                    for entry in faq
                ],
            },
            indent=2,
            ensure_ascii=False,
        )
        ld_faq_html = f'\n\n<script type="application/ld+json">\n{ld_faq}\n</script>'

    # Section bodies
    art_aria = spec.get("copy_aria_template") or ui.get("copyArt")
    symbol_aria = spec.get("copy_aria_template") or ui.get("copyAria")
    section_blocks = [
        render_art_section(s, copy_label, art_aria)
        if _section_is_art(spec["copy_pattern"], s)
        else render_symbol_section(s, copy_label, symbol_aria,
                                   str(spec.get("lang", "en")).lower())
        for s in spec["sections"]
    ]
    if spec["copy_pattern"] == "collection":
        section_blocks.append(render_collection_section(spec))
    body_sections = "\n\n<div class=\"section-divider\"></div>\n\n".join(section_blocks)

    related_html = render_related(spec["related"])

    if spec["copy_pattern"] == "collection":
        runtime_scripts = render_buildgrids_script(spec)
    else:
        runtime_scripts = f"{SHARE_SAVE_TAGS}{EXPLORER_TAG}"

    page = f"""<!DOCTYPE html>
<html lang="{lang}"{dir_attr}>
<head>
{funding_choices_tag()}
  <!-- Google Tag Manager -->
  <script>(function(w,d,s,l,i){{w[l]=w[l]||[];w[l].push({{'gtm.start':
  new Date().getTime(),event:'gtm.js'}});var f=d.getElementsByTagName(s)[0],
  j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
  'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
  }})(window,document,'script','dataLayer','GTM-P55HXK8Q');</script>
  <!-- End Google Tag Manager -->
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8242324164413945"
       crossorigin="anonymous"></script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">

<title>{esc(title)}</title>
<meta name="description" content="{esc_attr(meta)}">

<link rel="canonical" href="{esc_attr(canonical)}">{hreflang_html}
<meta property="og:image" content="{SITE}/assets/og/{art_key}.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc_attr(title)}">
<meta name="twitter:description" content="{esc_attr(meta)}">
<meta name="twitter:image" content="{SITE}/assets/og/{art_key}.png">
<meta property="og:title" content="{esc_attr(title)}">
<meta property="og:description" content="{esc_attr(meta)}">
<meta property="og:type" content="article">
<meta property="og:url" content="{esc_attr(canonical)}">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&family=Space+Mono&display=swap" rel="stylesheet">

<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/symbol-explorer.css">

<script type="application/ld+json">
{ld_article}
</script>

<script type="application/ld+json">
{ld_breadcrumb}
</script>{ld_faq_html}
</head>
<body>
  <!-- Google Tag Manager (noscript) -->
  <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-P55HXK8Q"
  height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
  <!-- End Google Tag Manager (noscript) -->
<script src="/header.js"></script>

<!-- HERO -->
<section class="hero">
  <div class="hero-inner">
    <h1 class="hero-headline">{esc(spec["hero_h1"])}</h1>
    <p class="hero-tagline">{esc(spec["hero_tagline"])}</p>
  </div>
</section>

{render_hero_symbol(spec.get("hero_symbol"))}<!-- INTRO -->
<section class="editorial-section">
  <div class="editorial-block">
    <p>{esc_prose(spec["intro"])}</p>
  </div>
</section>
{render_job_path(spec.get("job_path"), canonical)}
<div class="section-divider"></div>

{body_sections}{editorial_html}{sources_html}{faq_html}

<!-- CTA -->
<div class="cta-card">
  <h3>{esc(cta_h3)}</h3>
  <p>{esc(cta)}</p>
  <a href="{esc_attr(cta_button_href)}" class="cta-btn">{esc(cta_button_text)}</a>
</div>

<!-- RELATED -->
<section class="editorial-section">
  <span class="article-section-label">{esc(related_label)}</span>
  <div class="compare-grid">
{related_html}
  </div>
</section>

<!-- FOOTER -->
<footer class="footer">
  <div class="footer-inner">
  </div>
</footer>

<!-- TOAST -->
<div class="symbol-toast" id="symbolToast" aria-live="polite"></div>

{runtime_scripts}
<script src="/footer.js"></script>
</body>
</html>
"""
    return page


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------
def resolve_spec_path(arg):
    p = Path(arg)
    if p.exists():
        return p
    candidate = SPECS_DIR / arg
    if candidate.exists():
        return candidate
    candidate = SPECS_DIR / f"{arg}.json"
    if candidate.exists():
        return candidate
    raise SpecError(f"spec file not found: {arg}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", help="path to a JSON spec (or a slug under data/library_page_specs/)")
    parser.add_argument("--dry-run", action="store_true",
                        help="validate and print target path without writing")
    parser.add_argument("--force", action="store_true",
                        help="overwrite an existing page")
    parser.add_argument("--force-hand-built", action="store_true", dest="force_hand_built",
                        help="replace a page whose spec says hand_built_page with the generated layout")
    parser.add_argument("--force-stale", action="store_true", dest="force_stale",
                        help="write even if the live page carries content this "
                             "generator would delete (prints what it overrides)")
    args = parser.parse_args(argv)

    try:
        spec_path = resolve_spec_path(args.spec)
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
        validate_spec(spec)
    except SpecError as exc:
        sys.stderr.write(f"[error] {exc}\n")
        return 2
    except json.JSONDecodeError as exc:
        sys.stderr.write(f"[error] invalid JSON in spec: {exc}\n")
        return 2

    slug = spec["slug"]
    # Localized specs (lang != "en") render under <lang>/<base>/<slug>/.
    # page_type "symbol" routes to /symbol/ instead of /library/.
    lang = spec.get("lang", "en")
    base_folder = "symbol" if spec.get("page_type", "library") == "symbol" else "library"
    # The hreflang code is not always the directory name: zh-TW is the correct
    # hreflang code but every live Traditional-Chinese URL on this site is
    # /zh-tw/. Writing to REPO/zh-TW/ created a second, unlinked URL space —
    # caught 2026-08-10 on the iphone-emojis batch. `url_segment` lowercases
    # every tag, which covers zh-TW and any future region-subtagged locale;
    # it is the same helper render_page() uses for the home-crumb URL, so the
    # written path and the linked path cannot drift apart.
    seg = url_segment(lang)
    out_dir = (REPO / seg / base_folder / slug) if lang != "en" else (REPO / base_folder / slug)
    out_path = out_dir / "index.html"

    # A spec backfilled from a hand-built page (hand_built_page: true) is the source
    # its locales are translated from and the record of its copy tiles; it does not
    # describe the page's editorial layout, so rendering it over the page would delete
    # that layout. Edit such a page by hand, with its spec in the same change.
    if spec.get("hand_built_page") and out_path.exists() and not args.dry_run \
            and not args.force_hand_built:
        sys.stderr.write(
            f"[error] {out_path.relative_to(REPO)} is hand-built (the spec says hand_built_page): "
            "regenerating it would replace its layout. Edit the page and the spec together; "
            "pass --force-hand-built only to deliberately replace the page with the generated layout\n"
        )
        return 5

    if out_path.exists() and not args.force and not args.dry_run:
        sys.stderr.write(
            f"[error] {out_path.relative_to(REPO)} already exists; "
            "pass --force to overwrite\n"
        )
        return 3

    page = _mark_text_object_grids(render_page(spec))
    if base_folder == "symbol" and lang == "en":
        # The spoke -> collection line under the first copy section; one owner
        # in scripts/lib/symbol_collection_link.py, shared with
        # `npm run sync:symbol-collection-link`, so a regenerated spoke keeps it.
        page, _status = symbol_collection_link.apply(page)

    if args.dry_run:
        print(f"[dry-run] spec OK -> would write {out_path.relative_to(REPO)} "
              f"({len(page)} bytes, pattern={spec['copy_pattern']})")
        return 0

    # Refuse to overwrite a live page that carries something this run would
    # delete. Runs after --dry-run returns, so a dry run stays read-only, and
    # before mkdir so a refusal creates nothing.
    assert_no_regression([(out_path, page)], force=args.force_stale)

    out_dir.mkdir(parents=True, exist_ok=True)
    out_path.write_text(page, encoding="utf-8")
    print(f"Wrote {out_path.relative_to(REPO)} "
          f"(pattern={spec['copy_pattern']}, "
          f"sections={len(spec['sections'])})")

    if lang != "en" and not os.environ.get("SKIP_LOCALE_MESH_HOOK"):
        _sync_locale_mesh(out_path)

    if not os.environ.get("SKIP_LAST_MILE_HOOK"):
        return _last_mile(out_path, spec, art_key_for(spec))

    return 0


def _mark_text_object_grids(page):
    """Give each symbol grid holding composed expressions its text layout.

    A kaomoji or emoji combo in the single-glyph tile renders as a box as tall
    as it is wide and spills out of its cell, so such a grid carries
    `flag-rows--text` (see symbol-explorer.css). Which values count is defined
    once, in symbol-explorer.js; this pipes the page through the script that
    evaluates that definition rather than restating it. If node is missing the
    page is written unmarked and `check:text-object-grids` reports it.
    """
    try:
        r = subprocess.run(
            ["node", str(SCRIPT_DIR / "check-text-object-grids.js"), "--stdin"],
            input=page, cwd=REPO, capture_output=True, text=True, timeout=60)
    except (FileNotFoundError, subprocess.TimeoutExpired) as e:
        sys.stderr.write(f"[warn] text-object grids not marked ({e}); "
                         "run `npm run fix:text-object-grids`\n")
        return page
    if r.returncode != 0 or not r.stdout:
        sys.stderr.write("[warn] text-object grids not marked (node exited "
                         f"{r.returncode}); run `npm run fix:text-object-grids`\n")
        return page
    return r.stdout


def art_key_for(spec):
    """The art-registry key this spec's page will use."""
    return spec.get("art_slug") or art_slug(
        spec.get("lang", "en"), spec.get("page_type", "library"), spec["slug"])


# The card's subtitle is one unwrapped line beside the motif (og_png_svg in
# generate-site-art.py). Measured in width units: a wide (CJK) character
# counts 2, a combining mark 0, anything else 1. 46 is the Latin cap
# generate-locale-art.py uses for the same line (a wide script gets 23); past
# 55 that script found the line running under the motif, so 55 is tried only
# when no phrase fits within 46.
CARD_SUB_MAX = 46
CARD_SUB_HARD_MAX = 55
CARD_SUB_MIN_CLAUSE = 12
_SENTENCE_END = re.compile(r"[.!?](?=\s|$)|[।॥。！？]")
# An en dash only when spaced: unspaced it is a range ("33–126").
_STRONG_MARK = re.compile(r"\s*[:;]\s|\s*—+\s*|\s–\s|[：；]")
_WEAK_MARK = re.compile(r"[,、，]")
_TRAILING = " \t,;:.、，：；。।॥–—"


def _card_width(text):
    w = 0
    for ch in text:
        if unicodedata.category(ch).startswith("M"):
            continue
        w += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return w


def _without_dangling_word(phrase):
    """A cut at a space can end on "and", "of", "do", "का": drop trailing
    words of three code points or fewer while another word remains. Code
    points, not letters: an abugida syllable carries its vowel as a mark, so
    "सिंबल" has three letters and is not a function word."""
    words = phrase.split(" ")
    while len(words) > 1 and len(words[-1]) <= 3 \
            and all(unicodedata.category(c)[0] in "LM" for c in words[-1]):
        words.pop()
    return " ".join(words).rstrip(_TRAILING)


def card_sub(tagline, limit=CARD_SUB_MAX, hard_limit=CARD_SUB_HARD_MAX):
    """The OG card subtitle for a page: a whole phrase from its tagline.

    The registry used to store hero_tagline[:70], a code-point slice: 51 of
    128 generated entries were cut there, mid-word on most cards ("...adun",
    "...का एक रेफर"; measured 2026-12-20). Every cut here lands on a boundary
    the tagline itself supplies, best first: the whole first sentence; the
    clause before a colon, semicolon or dash; a run of the first clause's comma
    list; the last space, less any dangling short word. A tagline with none of
    those within the hard limit (a long CJK run with no punctuation) gives ""
    rather than a cut that could split a word.
    """
    text = " ".join((tagline or "").split())
    m = _SENTENCE_END.search(text)
    first = text[:m.start()] if m else text
    first = first.rstrip(_TRAILING)
    if _card_width(first) <= limit:
        return first

    strong_at = [s.start() for s in _STRONG_MARK.finditer(first)]
    first_strong = strong_at[0] if strong_at else len(first)
    weak_at = [w.start() for w in _WEAK_MARK.finditer(first) if w.start() < first_strong]
    space_at = [i for i, ch in enumerate(first) if ch.isspace()]

    for cap in (limit, hard_limit):
        for cuts, floor, tidy in ((strong_at, CARD_SUB_MIN_CLAUSE, None),
                                  (weak_at, CARD_SUB_MIN_CLAUSE, None),
                                  (space_at, 1, _without_dangling_word)):
            fits = [c for c in cuts
                    if floor <= _card_width(first[:c].rstrip(_TRAILING)) <= cap]
            if fits:
                phrase = first[:max(fits)].rstrip(_TRAILING)
                return tidy(phrase) if tidy else phrase
    return ""


def _register_art(spec, key):
    """Add this page to data/generated_page_art.json so generate-site-art.py
    will draw it. Without this the art script refuses the slug outright
    ("no registered page matches"), which is why every generated page used to
    ship with an og:image nobody had rendered.

    Never overwrites an existing entry — a page someone has art-directed by
    hand keeps its own card.
    """
    path = REPO / "data" / "generated_page_art.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        data = {"entries": {}}
    entries = data.setdefault("entries", {})
    if key in entries or spec.get("art_slug"):
        return False
    tiles = [sym.get("char") for sec in spec.get("sections", [])
             for sym in (sec.get("symbols") or []) if sym.get("char")]
    # A hero tile is the page's own glyph, so it leads the card's motif.
    if spec.get("hero_symbol"):
        tiles.insert(0, spec["hero_symbol"]["char"])
    entries[key] = {
        "title": spec.get("hero_h1") or spec["slug"],
        "sub": card_sub(spec.get("hero_tagline", "")),
        "glyphs": tiles[:5],
        "kicker": "SYM" if spec.get("page_type") == "symbol" else "LIB",
        "added": spec.get("date_published", ""),
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return True


def _run(cmd, label, timeout=300):
    """Run one last-mile step. Returns True on success; never raises."""
    try:
        r = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, timeout=timeout)
        if r.returncode != 0:
            sys.stderr.write(f"[last-mile] {label} FAILED (exit {r.returncode})\n")
            if r.stderr.strip():
                sys.stderr.write("    " + r.stderr.strip().splitlines()[-1] + "\n")
            return False
        return True
    except FileNotFoundError:
        sys.stderr.write(f"[last-mile] {label} SKIPPED — interpreter not on PATH\n")
        return False
    except subprocess.TimeoutExpired:
        sys.stderr.write(f"[last-mile] {label} TIMED OUT\n")
        return False


def _last_mile(out_path, spec, key):
    """Everything a generated page needs before it can pass CI.

    A page used to be written and then declared done, while failing three
    gating checks on arrival: og:image pointed at /logo.png (rejected by name),
    the footer was an empty shell, and no hub listed the page. Each fix lived
    in a separate script somebody had to remember, in order. The generator's
    own success message was therefore indistinguishable from a finished job —
    the same failure shape this repo has recorded three times in its CI.

    So: run the steps here, and if any of them fails, say so and exit non-zero.
    A half-generated page must never look like a successful one.
    """
    rel = out_path.relative_to(REPO).as_posix()
    steps = []

    steps.append(("art registry", _register_art(spec, key) or True))
    steps.append(("art render", _run(
        ["python3", "scripts/generate-site-art.py", "--only", key], f"art for {key}")))
    steps.append(("static footer", _run(
        ["node", "scripts/build-static-footer.js", "--write"], "static footer bake")))

    failed = [name for name, ok in steps if not ok]
    print(f"\nLast mile for {rel}:")
    for name, ok in steps:
        print(f"  {'ok  ' if ok else 'FAIL'} {name}")

    # Hub registration is deliberately NOT automated: which hub a page belongs
    # to, and where in it, is an editorial call the spec does not carry. It is
    # named here so it cannot be forgotten silently.
    print(f"  todo  hub registration — add {rel} to its locale's library/symbol hub,")
    print("        then: npm run check:library-hub-coverage")

    if failed:
        sys.stderr.write(
            f"\n[error] {len(failed)} last-mile step(s) failed: {', '.join(failed)}.\n"
            "        The page is written but NOT shippable — it will fail CI.\n"
            "        Fix the step above, or re-run with SKIP_LAST_MILE_HOOK=1 if\n"
            "        you are deliberately deferring it.\n")
        return 1
    return 0


def _sync_locale_mesh(out_path):
    """Phase-0 mesh-automation hook: best-effort, in-place hreflang +
    locale-native-link rewrite for the page just written, via
    scripts/sync-locale-mesh.js --fix --files <path> (see CLAUDE.md, "Locale
    Parent Governance" and docs/locale-parent-governance.md).

    This is the first generator wired to the mesh-automation hook — the
    flagship Core, script-independent pillar (library/symbol pages are
    literally the FR /symbol/ lane the gap-check tooling exists to catch).
    Other generators (answers, events, printables) should get the same hook
    the next time they're touched; this pass only wires this one.

    Deliberately best-effort: a missing `node` binary or a failing sync
    script must never break page generation itself, so any failure here is
    reported as a warning and swallowed rather than raised.
    """
    rel_path = out_path.relative_to(REPO).as_posix()
    try:
        result = subprocess.run(
            ["node", "scripts/sync-locale-mesh.js", "--fix", "--files", rel_path],
            cwd=REPO, capture_output=True, text=True, timeout=120,
        )
        if result.returncode != 0:
            sys.stderr.write(
                f"[warn] scripts/sync-locale-mesh.js --fix --files {rel_path} "
                f"exited {result.returncode}; continuing without mesh sync.\n"
            )
            if result.stderr:
                sys.stderr.write(result.stderr)
        else:
            print(f"Synced locale mesh for {rel_path} (scripts/sync-locale-mesh.js --fix).")
    except FileNotFoundError:
        sys.stderr.write(
            "[warn] `node` not found on PATH; skipped scripts/sync-locale-mesh.js "
            f"--fix --files {rel_path}. Run it by hand before opening the PR.\n"
        )
    except subprocess.TimeoutExpired:
        sys.stderr.write(
            f"[warn] scripts/sync-locale-mesh.js --fix --files {rel_path} timed out; "
            "continuing without mesh sync. Run it by hand before opening the PR.\n"
        )
    except Exception as exc:  # noqa: BLE001 - best-effort by design, never break generation
        sys.stderr.write(
            f"[warn] scripts/sync-locale-mesh.js hook failed ({exc}); "
            "continuing without mesh sync. Run it by hand before opening the PR.\n"
        )


if __name__ == "__main__":
    raise SystemExit(main())
