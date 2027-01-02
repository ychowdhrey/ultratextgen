/* ==========================================================================
   site-search.js — the header search box's suggestions list
   ==========================================================================

   header.js renders the search box on every page and loads this file the
   first time a visitor focuses or types in it, so a page that is never
   searched pays nothing. It then fetches /js/search/index/<locale>.json
   (written by scripts/build-search-index.js from each page's own <h1> and
   description) and shows up to eight matching pages under the box.

   On a generator page script.js still filters the style cards from the same
   box; that listener is independent of this one and keeps working.

   Keys: ArrowDown/ArrowUp move, Enter opens the highlighted page (the first
   one when nothing is highlighted), Escape closes. Each suggestion is a real
   <a href>, so middle-click and "open in new tab" behave like any link.

   When no page holds every word typed, a second pass shows the pages that
   hold the most of them (relaxedSearch, below). A query that finds a page
   with every word never reaches it, so its list is unchanged.

   The ranking (normalize/tokenize/prepare/search/relaxedSearch/suggest) is
   pure and exposed on window.UTGSiteSearch so siteSearch.test.js can run it
   under node.
   ========================================================================== */
(function () {
  "use strict";

  const MAX_RESULTS = 8;
  const MAX_PER_FOLDER = 2;
  const INDEX_BASE = "/js/search/index/";

  // Scripts written without spaces between words (Thai, Japanese, Chinese)
  // and Korean compounds cannot be matched at a word start, so a token in one
  // of them matches anywhere in the text instead.
  const SPACELESS = /[฀-๿぀-ヿ㐀-鿿가-힯ᄀ-ᇿ]/;

  const PLAIN_LETTERS = { "ł": "l", "ø": "o", "đ": "d", "ı": "i", "æ": "ae", "œ": "oe", "ß": "ss" };

  // Full-width romaji and half-width katakana, as some input methods type
  // them, to the usual width. Only that block: a whole-string NFKD would also
  // turn ½ into "1 2" and lone Hangul letters into other code points.
  function foldWidth(s) {
    return String(s || "").replace(/[\uff01-\uffee]+/g, function (run) { return run.normalize("NFKC"); });
  }

  function normalize(s) {
    // Strip Latin combining accents only ("é" finds "e"). Thai vowel signs and
    // other scripts' marks are letters there, so they are left alone.
    // Arabic harakat and Hebrew points are optional in writing, so they are
    // stripped too, and so are emoji variation selectors and the keycap.
    return foldWidth(s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u064b-\u065f\u0670\u20e3\ufe00-\ufe0f]/g, "")
      .toLowerCase()
      // Letters NFD does not decompose, so "yapistir" finds "yapıştır" and
      // "weiss" finds "weiß". Applied to the index and the query alike.
      .replace(/[łøđıæœß]/g, function (c) { return PLAIN_LETTERS[c]; })
      // Katakana to hiragana, so はーと finds a page that writes ハート. After
      // NFD a dakuten is a separate mark, so バ and ば fold together too.
      .replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  }

  // A combining mark is part of its word (Japanese dakuten, Devanagari and
  // Thai vowel signs): splitting on it cut バブル into ハ, フ, ル, which match
  // almost any page.
  function tokenize(s) {
    return normalize(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(function (t) { return /[\p{L}\p{N}]/u.test(t); });
  }

  // A visitor's spelling of a word the index spells another way. "kamoji" is
  // the common spelling of kaomoji (the kaomoji hub says so in its own text),
  // and the index has no page that contains it. 글꼴 is the standard Korean word
  // for "font", which the ko index writes as 폰트. The Japanese entries are the
  // kana readings of words the ja index writes in kanji. Both sides go through
  // normalize(), as query tokens do: NFD splits Hangul and dakuten, so a
  // literal key would never match.
  const QUERY_ALIASES = Object.create(null);
  [
    ["kamoji", "kaomoji"],
    ["글꼴", "폰트"],
    ["ほし", "星"],
    ["やじるし", "矢印"],
    ["きごう", "記号"],
    ["おんぷ", "音符"]
  ].forEach(function (pair) { QUERY_ALIASES[normalize(pair[0])] = normalize(pair[1]); });

  function unalias(token) {
    return QUERY_ALIASES[token] || QUERY_ALIASES[token.replace(/s$/, "")] || token;
  }

  const LOCALE_PREFIX = /^\/[a-z]{2}(?:-[a-z]{2})?\//;

  function slugWords(path) {
    return path.replace(LOCALE_PREFIX, "/").split(/[\/-]+/).filter(Boolean).join(" ");
  }

  // rows: [path, title, description, section]
  function prepare(rows, extra) {
    return rows.map(function (r) {
      const title = normalize(r[1]);
      return {
        path: r[0],
        title: r[1],
        desc: r[2],
        section: r[3],
        extra: !!extra,
        // Counted without the locale folder, so /ko/library/x/ ranks and is
        // capped like /library/x/.
        depth: r[0].replace(LOCALE_PREFIX, "/").split("/").filter(Boolean).length,
        pathDepth: r[0].split("/").filter(Boolean).length,
        localeHome: LOCALE_PREFIX.test(r[0]) && r[0].replace(LOCALE_PREFIX, "/") === "/",
        fields: [
          { text: title, words: tokenize(r[1]), weight: 3 },
          { text: normalize(slugWords(r[0])), words: tokenize(slugWords(r[0])), weight: 2 },
          { text: normalize(r[2]), words: tokenize(r[2]), weight: 1 }
        ],
        titleNorm: title
      };
    });
  }

  // Arabic writes the definite article, and the conjunction or preposition in
  // front of it, onto the noun: القلب "the heart", والقلب, بالقلب, للقلب. A
  // visitor types the bare noun (قلب), which never begins the indexed word, so
  // on /ar/ the everyday query for "heart" returned nothing while the page is
  // titled رمز القلب (2026-11-21 rendered UX audit). An Arabic token is also
  // tried against the word without that prefix; the word as written is still
  // tried first, so no match is lost. Broken plurals (قلب -> قلوب) are a
  // different word and are not guessed at.
  const ARABIC = /[؀-ۿ]/;
  const AR_ARTICLE = /^(?:[وفبك]?ال|لل)(?=[؀-ۿ]{2})/;

  // Best score one token earns in one field, 0 when it does not match there.
  function tokenScore(token, field) {
    if (SPACELESS.test(token)) return field.text.indexOf(token) !== -1 ? field.weight : 0;
    const arabic = ARABIC.test(token);
    let best = 0;
    for (let i = 0; i < field.words.length; i++) {
      const w = field.words[i];
      if (w === token) return field.weight * 1.5;
      if (w.indexOf(token) === 0) best = field.weight;
      if (arabic) {
        const bare = w.replace(AR_ARTICLE, "");
        if (bare !== w) {
          if (bare === token) return field.weight * 1.5;
          if (bare.indexOf(token) === 0) best = field.weight;
        }
      }
    }
    // A plural the index never writes ("kaomojis" for kaomoji). Only tried
    // when nothing else matched, so it can never outrank a real match.
    if (!best && token.length > 3 && token.charAt(token.length - 1) === "s") {
      const singular = token.slice(0, -1);
      for (let i = 0; i < field.words.length; i++) {
        if (field.words[i].indexOf(singular) === 0) return field.weight * 0.8;
      }
    }
    return best;
  }

  // Each folder below the first costs a page 0.4. A locale homepage keeps
  // that step over its own top-level pages, which the depth above would tie
  // with it.
  function depthPenalty(entry) {
    return entry.localeHome ? -0.4 : 0.4 * Math.max(0, entry.depth - 1);
  }

  function scoreEntry(entry, tokens, phrase) {
    let score = 0;
    for (let t = 0; t < tokens.length; t++) {
      let best = 0;
      for (let f = 0; f < entry.fields.length; f++) {
        const s = tokenScore(tokens[t], entry.fields[f]);
        if (s > best) best = s;
      }
      // Every word the visitor typed has to appear somewhere.
      if (!best) return null;
      score += best;
    }
    if (entry.titleNorm.indexOf(phrase) === 0) score += 3;
    else if (tokens.length > 1 && entry.titleNorm.indexOf(phrase) !== -1) score += 2;
    // Prefer a hub over the 26 per-letter pages under it, and a short, exact
    // title over a long one that merely mentions the word.
    score -= depthPenalty(entry);
    score -= entry.title.length / 120;
    if (entry.extra) score -= 2;
    return score;
  }

  // A pasted symbol or emoji (★, ©, ❤️) has no letter or digit, so tokenize()
  // drops it. It is then looked up as a character in the title and description
  // as written: normalize() would turn ≠ into =. Only the emoji variation
  // selectors are ignored. Plain ASCII punctuation is not a symbol here.
  const SYMBOL = /\p{S}|(?![\u0000-\u007f])\p{P}/u;

  function withoutSelectors(s) {
    return String(s || "").replace(/[\ufe0e\ufe0f]/g, "");
  }

  function symbolSearch(entries, query, limit) {
    const symbol = withoutSelectors(query).trim();
    if (!SYMBOL.test(symbol)) return [];
    const hits = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      let score = withoutSelectors(e.title).indexOf(symbol) !== -1 ? 4.5
        : (withoutSelectors(e.desc).indexOf(symbol) !== -1 ? 1.5 : 0);
      if (!score) continue;
      score -= depthPenalty(e);
      score -= e.title.length / 120;
      if (e.extra) score -= 2;
      hits.push({ entry: e, score: score });
    }
    return capped(hits, limit);
  }

  // asTyped skips the aliases; only keepHome() asks for that.
  function search(entries, query, limit, asTyped) {
    const tokens = asTyped ? tokenize(query) : tokenize(query).map(unalias);
    if (!tokens.length) return symbolSearch(entries, query, limit);
    const phrase = tokens.join(" ");
    const hits = [];
    for (let i = 0; i < entries.length; i++) {
      const s = scoreEntry(entries[i], tokens, phrase);
      if (s !== null) hits.push({ entry: entries[i], score: s });
    }
    return capped(hits, limit);
  }

  function capped(hits, limit) {
    hits.sort(function (a, b) {
      return b.score - a.score || (a.entry.path < b.entry.path ? -1 : 1);
    });
    const max = limit || MAX_RESULTS;
    const out = thinned(hits, max, "depth");
    // Showing every /xx/library/ page must not push the locale homepage down:
    // it keeps the place it has when those pages are capped by their full path.
    const before = thinned(hits, max, "pathDepth");
    return placeHome(out, before, max);
  }

  function thinned(hits, max, depthKey) {
    // A family of per-item pages (Bubble Letter A…Z, Cursive A…Z) would
    // otherwise fill the whole list and push its own hub off it, so at most
    // two pages are shown from any one folder two or more levels down.
    const perParent = {};
    const out = [];
    for (let i = 0; i < hits.length && out.length < max; i++) {
      const e = hits[i].entry;
      if (e[depthKey] >= 3) {
        const parent = e.path.replace(/[^\/]+\/$/, "");
        perParent[parent] = (perParent[parent] || 0) + 1;
        if (perParent[parent] > MAX_PER_FOLDER) continue;
      }
      out.push(e);
    }
    return out;
  }

  // list, with the locale homepage no lower than it stands in `before`.
  function placeHome(list, before, max) {
    let at = -1;
    for (let i = 0; i < before.length && at < 0; i++) if (before[i].localeHome) at = i;
    if (at < 0) return list;
    const home = before[at];
    const now = list.indexOf(home);
    if (now >= 0 && now <= at) return list;
    const out = list.filter(function (e) { return e !== home; });
    out.splice(at, 0, home);
    return out.slice(0, max);
  }

  /* ── When no page holds every word ─────────────────────────────────────────
     search() keeps a page only when it holds every word typed, and visitors
     rarely type a page's own words: "tanda love" for the page titled Simbol
     Love, "ganti nama tiktok" for the TikTok names page, "vertical font
     generator" for the vertical text generator. A Chinese or Thai query has
     no spaces, so it is one token that has to appear whole: "傳說對決特殊字體"
     found nothing although the Arena of Valor names page holds all four of
     its words. Run against the Google queries that brought visitors to the
     site from 2026-11-01 to 12-16, search() answered 63% of them, carrying
     30% of their clicks, with an empty list.

     relaxedSearch() is the second pass, and suggest() runs it only when the
     first found no page at all, so every query that finds a page today keeps
     exactly the list it shows today. It splits a spaceless query into words
     with the browser's own word segmenter, then keeps the pages that hold the
     most of the visitor's words, a rare word counting for more than one that
     half the index uses ("para", "nama"): a page is kept when the words it
     holds are worth at least half of what the best page holds. On the same
     queries the empty answers fell to 0.2% of clicks, and for the queries
     that used to get nothing, the page Google sends that query to is among
     the first three suggestions for 88% of their clicks. */
  const RELAXED_KEEP = 0.5;

  let wordSegmenter;
  function spacelessWords(chunk) {
    if (wordSegmenter === undefined) {
      wordSegmenter = null;
      try {
        if (typeof Intl !== "undefined" && Intl.Segmenter) {
          wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });
        }
      } catch (e) { wordSegmenter = null; }
    }
    // An older browser without the segmenter keeps the whole run, which is
    // what the first pass already does with it.
    if (!wordSegmenter) return [chunk];
    const words = [];
    for (const seg of wordSegmenter.segment(chunk)) if (seg.isWordLike) words.push(seg.segment);
    // A lone kana or ideograph matches inside hundreds of titles, so it only
    // counts when the run has nothing longer.
    const longer = words.filter(function (w) { return w.length > 1; });
    return longer.length ? longer : (words.length ? words : [chunk]);
  }

  // A spaceless run is segmented before it is normalized, so the segmenter
  // sees the word as written; every other word is the tokenize() word the
  // first pass uses, aliases included.
  function relaxedTokens(query, asTyped) {
    const alias = asTyped ? function (t) { return t; } : unalias;
    const out = [];
    foldWidth(query).normalize("NFC").split(/[^\p{L}\p{N}\p{M}]+/u).forEach(function (chunk) {
      if (!chunk) return;
      if (SPACELESS.test(chunk)) {
        spacelessWords(chunk).forEach(function (w) {
          const t = alias(normalize(w));
          if (tokenize(t).length) out.push(t);
        });
        return;
      }
      tokenize(chunk).forEach(function (t) { out.push(alias(t)); });
    });
    return out.filter(function (t, i) { return out.indexOf(t) === i; });
  }

  function relaxedSearch(entries, query, limit, asTyped) {
    const tokens = relaxedTokens(query, asTyped);
    if (!tokens.length || !entries.length) return [];
    const n = entries.length;
    const df = tokens.map(function () { return 0; });
    const rows = [];
    for (let i = 0; i < n; i++) {
      const scores = [];
      let any = false;
      for (let t = 0; t < tokens.length; t++) {
        let best = 0;
        for (let f = 0; f < entries[i].fields.length; f++) {
          const s = tokenScore(tokens[t], entries[i].fields[f]);
          if (s > best) best = s;
        }
        scores.push(best);
        if (best) { df[t]++; any = true; }
      }
      if (any) rows.push({ entry: entries[i], scores: scores });
    }
    if (!rows.length) return [];
    // A word's worth: high when few pages hold it, near zero when most do.
    const idf = df.map(function (d) { return d ? Math.log(1 + n / d) : 0; });
    let best = 0;
    rows.forEach(function (r) {
      r.cover = 0;
      for (let t = 0; t < tokens.length; t++) if (r.scores[t]) r.cover += idf[t];
      if (r.cover > best) best = r.cover;
    });
    const hits = [];
    rows.forEach(function (r) {
      if (r.cover < RELAXED_KEEP * best) return;
      const e = r.entry;
      let score = 0;
      for (let t = 0; t < tokens.length; t++) score += r.scores[t] * idf[t];
      score -= depthPenalty(e);
      score -= e.title.length / 120;
      if (e.extra) score -= 2;
      hits.push({ entry: e, score: score });
    });
    return capped(hits, limit);
  }

  // The list the box shows: the locale's own pages first and, on a locale page
  // whose own index runs short, English pages after them. The every-word pass
  // runs on both before the second pass runs on either. `match` says which
  // pass produced the list, and travels with the site_search row.
  function fill(pass, own, english, query, max) {
    const mine = pass(own || [], query, max);
    if (mine.length >= max || !english) return mine;
    return mine.concat(pass(english, query, max - mine.length));
  }

  function suggest(own, english, query, limit) {
    const max = limit || MAX_RESULTS;
    const strict = fill(search, own, english, query, max);
    if (strict.length) return { results: keepHome(own, english, query, strict, max), match: "all_words" };
    return { results: fill(relaxedSearch, own, english, query, max), match: "some_words" };
  }

  // An alias (글꼴 for 폰트) can fill the every-word pass for a query that has
  // no full match as typed. The locale homepage such a query lists through the
  // second pass stays listed.
  function keepHome(own, english, query, list, max) {
    const aliased = tokenize(query).some(function (t) { return unalias(t) !== t; });
    if (!aliased || search(own || [], query, max, true).length
      || search(english || [], query, max, true).length) return list;
    return placeHome(list, relaxedSearch(own || [], query, max, true), max);
  }

  /* ── Zero-result reporting ─────────────────────────────────────────────────
     site_search records a search that ended in a click. It cannot see the
     searches that found nothing, which are the ones that say what the site is
     missing. site_search_no_results records those: once per settled query (the
     visitor stopped typing for DELAY ms), never per keystroke, and never twice
     for the same term in a row. Same term policy as site_search: trimmed, at
     most 100 characters. Pure, with injected timers, so the test can drive it. */
  const NO_RESULTS_DELAY = 800;

  function noResultsPayload(term, locale) {
    return {
      event: "site_search_no_results",
      search_term: String(term || "").trim().slice(0, 100),
      locale: locale,
      search_surface: "header"
    };
  }

  function createNoResultsReporter(report, delay, timers) {
    // Wrapped, not stored bare: a window timer called as a method of another
    // object throws "Illegal invocation".
    const clock = timers || {
      set: function (fn, ms) { return setTimeout(fn, ms); },
      clear: function (id) { clearTimeout(id); }
    };
    let timer = null;
    let reported = "";
    function cancel() {
      if (timer !== null) { clock.clear(timer); timer = null; }
    }
    return {
      // The list rendered with nothing in it for this query.
      miss: function (term) {
        const settled = String(term || "").trim().slice(0, 100);
        cancel();
        if (!settled || settled === reported) return;
        timer = clock.set(function () {
          timer = null;
          reported = settled;
          report(settled);
        }, delay);
      },
      // The list rendered results, or the box was emptied: nothing is pending,
      // and the same term typed again later is a new search.
      hit: function () {
        cancel();
        reported = "";
      }
    };
  }

  /* ── Index loading ─────────────────────────────────────────────────────── */

  const cache = {};
  function loadIndex(locale) {
    if (!cache[locale]) {
      cache[locale] = fetch(INDEX_BASE + locale + ".json")
        .then(function (res) {
          if (!res.ok) throw new Error("search index " + locale + ": " + res.status);
          return res.json();
        })
        .then(function (data) {
          return prepare(data.pages || [], false);
        })
        .catch(function (err) {
          delete cache[locale];
          throw err;
        });
    }
    return cache[locale];
  }

  /* ── UI ────────────────────────────────────────────────────────────────── */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function attach(input, opts) {
    if (!input || input.dataset.siteSearch) return;
    input.dataset.siteSearch = "1";
    opts = opts || {};
    const locale = opts.locale || "en";
    const labels = opts.sectionLabels || {};
    const emptyText = opts.emptyText || "";

    const bar = input.parentNode;
    const list = document.createElement("ul");
    list.id = "siteSearchResults";
    list.className = "site-search-results";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    bar.appendChild(list);

    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("autocomplete", "off");

    let entries = null;
    let englishEntries = null;
    let results = [];
    let match = "all_words";
    let active = -1;
    let seq = 0;
    const noResults = createNoResultsReporter(function (term) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(noResultsPayload(term, locale));
    }, NO_RESULTS_DELAY);

    function close() {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    }

    function setActive(i) {
      const items = list.querySelectorAll(".site-search-item");
      if (!items.length) return;
      active = (i + items.length) % items.length;
      items.forEach(function (el, n) {
        el.setAttribute("aria-selected", n === active ? "true" : "false");
      });
      input.setAttribute("aria-activedescendant", items[active].id);
      items[active].scrollIntoView({ block: "nearest" });
    }

    function render(query) {
      const found = query ? suggest(entries, englishEntries, query) : { results: [], match: "all_words" };
      results = found.results;
      match = found.match;
      active = -1;
      input.removeAttribute("aria-activedescendant");
      if (!query.trim()) { noResults.hit(); close(); return; }
      if (!results.length) {
        noResults.miss(query);
        if (!emptyText) { close(); return; }
        list.innerHTML = '<li class="site-search-empty" role="presentation">' + escapeHtml(emptyText) + "</li>";
      } else {
        noResults.hit();
        list.innerHTML = results.map(function (r, i) {
          const label = labels[r.section] || "";
          return '<li class="site-search-item" role="option" id="siteSearchOpt' + i + '" aria-selected="false">' +
            '<a href="' + escapeHtml(r.path) + '" tabindex="-1" data-rank="' + (i + 1) + '">' +
              '<span class="site-search-title">' + escapeHtml(r.title) + "</span>" +
              (label ? '<span class="site-search-section">' + escapeHtml(label) + "</span>" : "") +
              (r.desc ? '<span class="site-search-desc">' + escapeHtml(r.desc) + "</span>" : "") +
            "</a></li>";
        }).join("");
      }
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }

    function update() {
      const query = input.value || "";
      const mine = ++seq;
      if (entries) { render(query); }
      ensureLoaded().then(function () {
        if (mine === seq) render(input.value || "");
      }, function () { /* offline or blocked: the box simply stays a filter */ });
    }

    let loading = null;
    function ensureLoaded() {
      if (!loading) {
        loading = loadIndex(locale).then(function (e) {
          entries = e;
          if (locale === "en") return;
          return loadIndex("en").then(function (en) {
            englishEntries = en.map(function (x) { return Object.assign({}, x, { extra: true }); });
          }, function () { /* the locale index alone is still useful */ });
        });
        loading.catch(function () { loading = null; });
      }
      return loading;
    }

    function go(i) {
      const r = results[i];
      if (!r) return;
      track(r, i + 1);
      window.location.href = r.path;
    }

    function track(r, rank) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "site_search",
        search_term: (input.value || "").trim().slice(0, 100),
        search_result_url: r.path,
        search_result_rank: rank,
        // "some_words": the list came from the second pass, because no page
        // held every word typed.
        search_match: match,
        locale: locale
      });
    }

    input.addEventListener("input", update);
    input.addEventListener("focus", function () { if (input.value.trim()) update(); });
    input.addEventListener("keydown", function (e) {
      // Enter and the arrows belong to the input method while it is composing
      // (Japanese, Chinese, Korean): the Enter that confirms a conversion
      // must not open a page.
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown") {
        if (list.hidden) update();
        else setActive(active + 1);
        e.preventDefault();
      } else if (e.key === "ArrowUp") {
        if (!list.hidden) { setActive(active < 0 ? -1 : active - 1); e.preventDefault(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        // A list closed with Escape is gone: Enter opens nothing from it.
        if (!list.hidden && results.length) go(active >= 0 ? active : 0);
      } else if (e.key === "Escape") {
        if (!list.hidden) { close(); e.preventDefault(); }
      }
    });
    // Keep focus in the box while a suggestion is clicked, so blur does not
    // close the list before the click lands.
    list.addEventListener("mousedown", function (e) { e.preventDefault(); });
    list.addEventListener("click", function (e) {
      const a = e.target.closest && e.target.closest("a[data-rank]");
      if (!a) return;
      const i = Number(a.getAttribute("data-rank")) - 1;
      if (results[i]) track(results[i], i + 1);
    });
    input.addEventListener("blur", function () { setTimeout(close, 150); });
    document.addEventListener("click", function (e) {
      if (!bar.contains(e.target)) close();
    });

    if (document.activeElement === input || input.value.trim()) update();
  }

  window.UTGSiteSearch = {
    attach: attach,
    normalize: normalize,
    tokenize: tokenize,
    prepare: prepare,
    search: search,
    relaxedSearch: relaxedSearch,
    suggest: suggest,
    noResultsPayload: noResultsPayload,
    createNoResultsReporter: createNoResultsReporter
  };
})();
