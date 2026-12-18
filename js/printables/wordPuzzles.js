/* UltraTextGen — crossword and word-scramble builders.
   ------------------------------------------------------------------
   Why this file exists: /printables/crossword-maker/ and
   /printables/word-scramble-maker/ take a teacher's own spelling list and turn
   it into a puzzle, the same job /printables/word-search-maker/ already does
   with a grid. The differentiator is the same one, and it is the only thing
   this lane has that a tracing sheet cannot offer: N DIFFERENT versions of one
   list, so neighbours cannot copy. A tracing sheet has no order to vary; a
   puzzle is nothing but order.

   So placement and scrambling are both driven by a SEEDED generator. Seed with
   a child's name and that child's sheet is reproducible for the rest of the
   term, while the child beside them gets a different arrangement of the same
   words.

   Both builders are pure — words in, puzzle out, no DOM — so they can be
   tested without a browser (see wordPuzzles.test.js).

   ONE FILE, TWO PUZZLES, ON PURPOSE. Crossword and scramble need the same
   seeded RNG, and the two pages must agree on what "one word list" means: a
   list that yields ten crossword entries must yield the same ten scrambles.
   The reading of the paste itself is js/printables/wordList.js, shared with
   the word search for the same reason, so it is one parser for all three.

   KNOWN DUPLICATION, RECORDED RATHER THAN HIDDEN. hashSeed/rng/shuffle/
   upperOne here are byte-equivalent to wordSearch.js's own copies. They were
   NOT extracted into a shared module in this change: wordSearch.js ships on a
   live page, is lazy-loaded as a single standalone script, and changing its
   load path to pull a dependency is a regression risk that this change does
   not need to take. The three copies must stay behaviourally identical — if
   you touch one, touch all three, and the honest fix when wordSearch.js is
   next opened for its own reasons is to extract them once.

   Four decisions worth keeping:

   * A WORD THE PUZZLE DOES NOT ACTUALLY CONTAIN IS THE FAILURE THAT MATTERS,
     and it is silent. A crossword clue numbered 7-Across whose grid run spells
     something else looks exactly like a working sheet, on screen and on paper,
     until thirty copies are on thirty desks. So the finished grid is re-scanned
     and every entry is read back out of it, rather than trusted from the
     placement log.

   * A RUN THE LIST NEVER ASKED FOR IS THE SAME BUG WEARING A DIFFERENT HAT.
     Two words placed side by side create a third, unlisted, unclued run. It is
     reported in `strays` and prevented during placement, because a solver
     cannot tell an accidental run from a missing clue.

   * UNPLACEABLE IS AN OUTCOME, NOT AN ERROR. A word that shares no letter with
     anything already placed, or a list too long for the sheet, comes back in
     `unplaced` with the puzzle still usable, so the page can name the word that
     did not fit instead of rendering nothing.

   * A CHARACTER WHOSE UPPERCASE IS LONGER THAN ITSELF STAYS AS IT IS. German ß
     uppercases to SS, and a crossword cell holds one character; splitting it
     would shift every square after it and silently break the word. */
(function () {
  "use strict";
  const root = typeof window !== "undefined" ? window : globalThis;
  const ns = root.UltraTextGen = root.UltraTextGen || {};

  const MAX_WORDS = 30;
  const CW_MAX = 24;          // widest/tallest finished grid, in cells
  const WORK = 41;            // odd, so the working canvas has a true centre
  const CROSS_WEIGHT = 12;    // one crossing outranks 12 cells of drift
  const SLACK = CROSS_WEIGHT - 1; // vary position freely, never trade a crossing
  const SCRAMBLE_TRIES = 200; // bounded, so a seed always terminates

  /* ---------------------------------------------------------------
     Shared primitives. See the header note on the wordSearch.js copies.
     --------------------------------------------------------------- */

  // FNV-1a over the seed text, so a seed can be a child's name and still land
  // on a well-spread 32-bit value.
  function hashSeed(text) {
    let h = 0x811c9dc5;
    const s = String(text == null ? "" : text);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  // mulberry32: small, fast, no dependency, and identical across engines —
  // which is what makes a reprint match the original sheet.
  function rng(seedText) {
    let a = hashSeed(seedText);
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, next) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    return list;
  }

  // Uppercase one character, unless doing so makes it more than one character
  // (ß → SS). See the header.
  function upperOne(ch) {
    const up = ch.toUpperCase();
    return Array.from(up).length === 1 ? up : ch;
  }

  const LETTER_RE = /[\p{L}\p{N}]/u;

  /* Unaccented grid letters for a page that asks for them (`fold`), the French
     convention: see foldMarks() in wordSearch.js, which this must match. The
     display form keeps the real spelling for the clue list and word bank.
     `fold: "es"` keeps Ñ, as there. */
  const LIGATURES = { "œ": "oe", "Œ": "OE", "æ": "ae", "Æ": "AE" };
  /* German (`fold: "de"`) follows the newspaper Kreuzworträtsel rule: Ä, Ö
     and Ü take two squares as AE, OE and UE, and ß is SS. Any other mark is
     dropped as in French. It is its own mode because the umlaut is a sound,
     not a decoration: folding Ä to plain A would print BAR for BÄR. */
  const DE_PAIRS = { "ä": "ae", "Ä": "AE", "ö": "oe", "Ö": "OE", "ü": "ue", "Ü": "UE", "ß": "ss", "ẞ": "SS" };
  function foldMarks(text, mode) {
    let s = String(text).replace(/[œŒæÆ]/g, (ch) => LIGATURES[ch]).normalize("NFC");
    if (mode === "de") s = s.replace(/[äÄöÖüÜßẞ]/g, (ch) => DE_PAIRS[ch]);
    if (mode !== "es") return s.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
    return Array.from(s)
      .map((ch) => (ch === "ñ" || ch === "Ñ") ? ch : ch.normalize("NFD").replace(/\p{M}/gu, ""))
      .join("");
  }

  /* One square per user-perceived character, as in gridLetters() in
     wordSearch.js, which this must match: Hindi कि and Thai กิ are one square
     each with their vowel sign or mark, not a bare consonant with the mark
     thrown away. Intl.Segmenter where it exists, else a base character plus
     the marks after it. */
  const SEGMENTER = (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function")
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;
  const CLUSTER_RE = /\P{M}\p{M}*|\p{M}+/gu;
  // U+0640 ARABIC TATWEEL is a letter by category (Lm) but only stretches the
  // joining stroke between two letters; typed into a word it would become a
  // grid cell of its own ("مـــدرسة" printed three bare strokes), so it goes.
  const NOT_CELL_RE = /[^\p{L}\p{M}\p{N}]|\u0640/gu;

  function clusters(text) {
    const s = String(text).normalize("NFC");
    if (SEGMENTER) return Array.from(SEGMENTER.segment(s), (x) => x.segment);
    return s.match(CLUSTER_RE) || [];
  }

  function puzzleLetters(text, fold) {
    const out = [];
    for (const g of clusters(fold ? foldMarks(text, fold) : String(text))) {
      const cell = g.replace(NOT_CELL_RE, "");
      if (LETTER_RE.test(cell)) out.push(upperOne(cell));
    }
    return out;
  }

  /* Reading the paste (numbering, bullets, tabs, commas, "word = clue") is
     js/printables/wordList.js, shared with the word search so all three tools
     read one list the same way. It must be loaded first; the engine loads it
     before this file and the tests load it before requiring this one. */
  function listParser() {
    const p = ns.wordList;
    if (!p) throw new Error("js/printables/wordList.js must load before wordPuzzles.js");
    return p;
  }

  /* Accepts a textarea's value or an array. Keeps the entry's own spelling for
     the answer list and derives a separate letters-only form for the grid, so
     "ICE CREAM" is one eight-letter run and still reads as two words under it.
     `clues` is the crossword's mode: a clue after "=", ":", a spaced dash or a
     tab, and commas split only a line that has no clue. */
  function normalizeWords(input, clues, fold) {
    const raw = listParser().parse(input, clues);
    const seen = Object.create(null);
    const out = [];
    for (const parsed of raw) {
      const display = parsed.display;
      if (!display) continue;
      const letters = puzzleLetters(display, fold);
      if (!letters.length) continue;
      const key = letters.join("");
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ display: display, letters: letters, key: key, clue: clues ? parsed.clue : "" });
      if (out.length >= MAX_WORDS) break;
    }
    return out;
  }

  /* ---------------------------------------------------------------
     Crossword
     --------------------------------------------------------------- */

  const ACROSS = "across";
  const DOWN = "down";

  function blank(size) {
    const g = new Array(size);
    for (let r = 0; r < size; r++) g[r] = new Array(size).fill("");
    return g;
  }

  /* Rectangle-safe on purpose. This is used on BOTH the square working canvas
     and the trimmed result, and the trimmed grid is almost never square. An
     earlier version bounded the column by grid.length -- the ROW count -- so
     on a 10x12 finished grid every column past 9 read as empty and readRun
     returned "BECAUSE" as "BECAU". The clue list said one thing and the
     squares said another, which is precisely the silent failure this module
     exists to prevent; it was caught by the verify-do-not-trust re-scan and
     not by anything looking at the placement log. */
  function cell(grid, r, c) {
    if (r < 0 || c < 0 || r >= grid.length) return null;
    const row = grid[r];
    if (c >= row.length) return null;
    return row[c];
  }

  /* Can `letters` sit at (r,c) running `dir`, on a grid that already holds
     `bbox`? Four rules, and the last two are what stop the grid inventing runs
     nobody clued:

       1. every cell is empty or already holds the letter we need;
       2. the finished grid stays inside CW_MAX in both dimensions;
       3. the cells immediately before and after the word are empty, so two
          words cannot run together into a longer one;
       4. for every cell we WRITE (as opposed to cross), both perpendicular
          neighbours are empty, so the new word cannot sit flush alongside an
          existing one and spell a second word down the join.

     A crossing cell is exempt from rule 4 by construction: its perpendicular
     neighbours belong to the word we are crossing, which was itself checked
     when it was placed. */
  function canPlace(grid, letters, r, c, dir, bbox) {
    const dr = dir === DOWN ? 1 : 0;
    const dc = dir === ACROSS ? 1 : 0;
    const len = letters.length;
    const endR = r + dr * (len - 1);
    const endC = c + dc * (len - 1);
    if (r < 0 || c < 0 || endR >= grid.length || endC >= grid.length) return null;

    const minR = Math.min(bbox.minR, r), maxR = Math.max(bbox.maxR, endR);
    const minC = Math.min(bbox.minC, c), maxC = Math.max(bbox.maxC, endC);
    if (maxR - minR + 1 > CW_MAX || maxC - minC + 1 > CW_MAX) return null;

    if (cell(grid, r - dr, c - dc)) return null;
    if (cell(grid, endR + dr, endC + dc)) return null;

    let crossings = 0;
    for (let i = 0; i < len; i++) {
      const rr = r + dr * i, cc = c + dc * i;
      const have = grid[rr][cc];
      if (have) {
        if (have !== letters[i]) return null;
        crossings++;
        continue;
      }
      // rule 4, on the axis perpendicular to this word
      if (dir === ACROSS) {
        if (cell(grid, rr - 1, cc) || cell(grid, rr + 1, cc)) return null;
      } else {
        if (cell(grid, rr, cc - 1) || cell(grid, rr, cc + 1)) return null;
      }
    }
    if (!crossings) return null;
    return { row: r, col: c, dir: dir, crossings: crossings };
  }

  function write(grid, letters, r, c, dir) {
    const dr = dir === DOWN ? 1 : 0;
    const dc = dir === ACROSS ? 1 : 0;
    for (let i = 0; i < letters.length; i++) grid[r + dr * i][c + dc * i] = letters[i];
  }

  function readRun(grid, r, c, dir, rtl) {
    const dr = dir === DOWN ? 1 : 0;
    const dc = dir === ACROSS ? (rtl ? -1 : 1) : 0;
    const out = [];
    let rr = r, cc = c;
    while (cell(grid, rr, cc)) { out.push(grid[rr][cc]); rr += dr; cc += dc; }
    return out.join("");
  }

  /* Number the finished grid the way a crossword is numbered: row-major, and a
     cell takes the next number if it STARTS a run of two or more in either
     direction. One number can head both an Across and a Down entry, which is
     why the number is assigned to the cell and then read twice. */
  function numberGrid(grid, height, width, rtl) {
    const numbers = [];
    for (let r = 0; r < height; r++) numbers.push(new Array(width).fill(0));
    const starts = [];
    let n = 0;
    // A right-to-left grid is numbered the way it is read: each row from the
    // right, and an Across entry starts where the square to its right is open.
    const step = rtl ? -1 : 1;
    for (let r = 0; r < height; r++) {
      for (let i = 0; i < width; i++) {
        const c = rtl ? width - 1 - i : i;
        if (!grid[r][c]) continue;
        const before = c - step;
        const after = c + step;
        const beforeOpen = before < 0 || before >= width || !grid[r][before];
        const afterRuns = after >= 0 && after < width && !!grid[r][after];
        const upOpen = r === 0 || !grid[r - 1][c];
        const downRuns = r + 1 < height && !!grid[r + 1][c];
        const a = beforeOpen && afterRuns;
        const d = upOpen && downRuns;
        if (!a && !d) continue;
        n++;
        numbers[r][c] = n;
        if (a) starts.push({ number: n, row: r, col: c, dir: ACROSS });
        if (d) starts.push({ number: n, row: r, col: c, dir: DOWN });
      }
    }
    return { numbers: numbers, starts: starts };
  }

  /* Build a crossword from a word list.

       build({ input | words, seed, maxWords })

     Returns the trimmed grid, the numbered entries split into across/down, the
     words that could not be placed, and any run the grid contains that the
     list never asked for. */
  function buildCrossword(opts) {
    const o = opts || {};
    const words = Array.isArray(o.words) && o.words.length && typeof o.words[0] === "object"
      ? o.words.slice(0, o.maxWords || MAX_WORDS)
      : normalizeWords(o.input != null ? o.input : o.words, true, o.fold || false).slice(0, o.maxWords || MAX_WORDS);

    const empty = {
      width: 0, height: 0, grid: [], numbers: [], across: [], down: [],
      entries: [], words: [], unplaced: [], strays: [],
      seed: o.seed == null ? "" : String(o.seed)
    };
    if (!words.length) return empty;

    const next = rng(o.seed == null ? "" : String(o.seed));
    const grid = blank(WORK);
    /* Shuffle BEFORE the length sort, so words of equal length enter in seed
       order. Without this, a list whose words are mostly the same length lays
       itself down in the order it was typed no matter what the seed says. */
    const sorted = shuffle(words.slice(), next).sort((a, b) => b.letters.length - a.letters.length);

    /* A word longer than the grid cap can never be placed. Set it aside and
       report it unplaced, and build the puzzle from the rest: refusing the
       whole list because one answer is too long ("Declaration of
       Independence" is 25 letters) left the teacher with no puzzle and a
       message about shared letters, which was the wrong problem. */
    const tooLong = sorted.filter((w) => w.letters.length > CW_MAX);
    const order = sorted.filter((w) => w.letters.length <= CW_MAX);
    if (!order.length) {
      return Object.assign({}, empty, { unplaced: words.slice(), words: words.slice() });
    }

    // The longest word that fits goes down the middle, horizontally.
    // Everything else hangs off it, which is why it is the longest: it offers
    // the most letters to cross.
    const first = order[0];
    const mid = Math.floor(WORK / 2);
    const startC = mid - Math.floor(first.letters.length / 2);
    write(grid, first.letters, mid, startC, ACROSS);
    const placed = [{ key: first.key, row: mid, col: startC, dir: ACROSS }];
    const bbox = {
      minR: mid, maxR: mid,
      minC: startC, maxC: startC + first.letters.length - 1
    };
    const unplaced = tooLong.slice();

    for (let w = 1; w < order.length; w++) {
      const word = order[w];
      const cands = [];
      for (let i = 0; i < word.letters.length; i++) {
        const need = word.letters[i];
        for (let r = bbox.minR - 1; r <= bbox.maxR + 1; r++) {
          for (let c = bbox.minC - 1; c <= bbox.maxC + 1; c++) {
            if (cell(grid, r, c) !== need) continue;
            const a = canPlace(grid, word.letters, r, c - i, ACROSS, bbox);
            if (a) cands.push(a);
            const d = canPlace(grid, word.letters, r - i, c, DOWN, bbox);
            if (d) cands.push(d);
          }
        }
      }
      if (!cands.length) { unplaced.push(word); continue; }

      /* Shuffle FIRST, then take the best score. Shuffling is what makes two
         seeds differ; scoring is what keeps the grid compact instead of a
         staircase. Ties therefore break on the seed, not on scan order. */
      shuffle(cands, next);
      let bestScore = -Infinity;
      for (const cand of cands) {
        const dr = cand.dir === DOWN ? 1 : 0;
        const dc = cand.dir === ACROSS ? 1 : 0;
        const cr = cand.row + dr * (word.letters.length - 1) / 2;
        const cc = cand.col + dc * (word.letters.length - 1) / 2;
        cand.score = cand.crossings * CROSS_WEIGHT - (Math.abs(cr - mid) + Math.abs(cc - mid));
        if (cand.score > bestScore) bestScore = cand.score;
      }
      /* Take any candidate within SLACK of the best, not the best itself.
         Scoring alone is deterministic, so a strict argmax hands every child
         the identical grid whenever one placement is even slightly better than
         the rest — which is most of the time, and which is the differentiator
         failing silently. SLACK is one point under CROSS_WEIGHT, so position
         varies freely but a crossing is never traded away for a prettier one.
         The list is already shuffled, so taking the first qualifier is a
         uniform seeded choice among them. */
      let best = cands[0];
      for (const cand of cands) {
        if (cand.score >= bestScore - SLACK) { best = cand; break; }
      }
      write(grid, word.letters, best.row, best.col, best.dir);
      placed.push({ key: word.key, row: best.row, col: best.col, dir: best.dir });
      bbox.minR = Math.min(bbox.minR, best.row);
      bbox.minC = Math.min(bbox.minC, best.col);
      bbox.maxR = Math.max(bbox.maxR, best.row + (best.dir === DOWN ? word.letters.length - 1 : 0));
      bbox.maxC = Math.max(bbox.maxC, best.col + (best.dir === ACROSS ? word.letters.length - 1 : 0));
    }

    // Trim the working canvas down to what was actually used.
    const height = bbox.maxR - bbox.minR + 1;
    const width = bbox.maxC - bbox.minC + 1;
    const out = [];
    for (let r = 0; r < height; r++) {
      const row = new Array(width);
      for (let c = 0; c < width; c++) row[c] = grid[bbox.minR + r][bbox.minC + c];
      out.push(row);
    }

    /* A list in a right-to-left script is laid out as usual and then mirrored
       left to right: an Across answer then reads from the right, as its
       reader reads, while Down answers and every crossing stay as they were.
       Only a list that is right to left throughout is mirrored; a mixed list
       keeps the left-to-right grid, since one grid cannot read both ways. */
    const rtl = words.length > 0 && words.every((w) => listParser().isRtl(w.letters));
    if (rtl) out.forEach((row) => row.reverse());
    const numbered = numberGrid(out, height, width, rtl);
    const byKey = Object.create(null);
    for (const p of placed) {
      const col = p.col - bbox.minC;
      byKey[p.key] = { row: p.row - bbox.minR, col: rtl ? width - 1 - col : col, dir: p.dir };
    }

    /* Verify, do not trust. Read every numbered run back out of the finished
       grid and match it to the list. A run the list never asked for is a
       stray; a listed word whose run does not read back is unplaced, however
       confidently the placement log records it. */
    const wantKeys = Object.create(null);
    for (const word of words) wantKeys[word.key] = word;
    const entries = [];
    const strays = [];
    const found = Object.create(null);
    for (const s of numbered.starts) {
      const run = readRun(out, s.row, s.col, s.dir, rtl);
      const word = wantKeys[run];
      if (!word) { strays.push({ number: s.number, dir: s.dir, letters: run }); continue; }
      found[run] = true;
      entries.push({
        number: s.number, dir: s.dir, row: s.row, col: s.col,
        // Squares, not string length: a Hindi square such as कि is two code units.
        length: word.letters.length, display: word.display, letters: run, clue: word.clue || ""
      });
    }
    entries.sort((a, b) => (a.dir === b.dir ? a.number - b.number : (a.dir === ACROSS ? -1 : 1)));

    const finalUnplaced = [];
    for (const word of words) {
      if (!found[word.key]) finalUnplaced.push({ display: word.display, letters: word.letters, key: word.key, clue: word.clue || "" });
    }

    return {
      width: width, height: height, grid: out, numbers: numbered.numbers,
      across: entries.filter((e) => e.dir === ACROSS),
      down: entries.filter((e) => e.dir === DOWN),
      entries: entries,
      words: words.map((w) => ({ display: w.display, letters: w.letters, key: w.key, clue: w.clue || "", placed: !!found[w.key] })),
      unplaced: finalUnplaced,
      strays: strays,
      placedAt: byKey,
      rtl: rtl,
      seed: o.seed == null ? "" : String(o.seed)
    };
  }

  /* ---------------------------------------------------------------
     Word scramble
     --------------------------------------------------------------- */

  /* Difficulty is a property of the PERMUTATION, not of the word list, so it
     can be stated exactly and tested:

       easy   — the first letter stays put. A child who knows the word can
                anchor on it, which is the whole point at early-primary level.
       medium — any permutation, as long as it is not the word itself.
       hard   — a derangement: no letter sits where it started. This is the
                strongest scramble a word admits, and it is what stops a
                six-letter word coming back with five letters in place.

     `hard` is not always reachable. "LULL" has no derangement that its
     repeated letters allow to look different, and rather than loop forever the
     builder falls back to the best permutation it found and says so in
     `deranged: false`. Bounded attempts, so a seed always terminates. */
  const LEVELS = { easy: "easy", medium: "medium", hard: "hard" };

  function sameLetters(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function isDerangement(original, candidate) {
    for (let i = 0; i < original.length; i++) if (original[i] === candidate[i]) return false;
    return true;
  }

  function scrambleOne(letters, next, level) {
    const n = letters.length;
    const distinct = new Set(letters).size;
    // A word of one letter, or one repeated letter, has no visible permutation.
    if (n < 2 || distinct < 2) return null;

    const fixFirst = level === LEVELS.easy && n > 2;
    let fallback = null;
    for (let t = 0; t < SCRAMBLE_TRIES; t++) {
      const work = fixFirst ? letters.slice(1) : letters.slice();
      shuffle(work, next);
      const cand = fixFirst ? [letters[0]].concat(work) : work;
      if (sameLetters(cand, letters)) continue;
      if (!fallback) fallback = cand;
      if (level !== LEVELS.hard) return { letters: cand, deranged: isDerangement(letters, cand) };
      if (isDerangement(letters, cand)) return { letters: cand, deranged: true };
    }
    if (fallback) return { letters: fallback, deranged: isDerangement(letters, fallback) };
    return null;
  }

  /* Build a scramble sheet from a word list.

       build({ input | words, seed, level, maxWords })

     Every entry keeps its own spelling for the answer key and carries the
     scrambled letters for the puzzle. A word that cannot be scrambled (one
     letter, or the same letter repeated) comes back in `unscrambled` rather
     than being printed unchanged next to a blank — which would read as a
     puzzle with the answer already filled in. */
  function buildScramble(opts) {
    const o = opts || {};
    const level = LEVELS[o.level] || LEVELS.medium;
    const words = Array.isArray(o.words) && o.words.length && typeof o.words[0] === "object"
      ? o.words.slice(0, o.maxWords || MAX_WORDS)
      : normalizeWords(o.input != null ? o.input : o.words, false, o.fold || false).slice(0, o.maxWords || MAX_WORDS);

    const next = rng(o.seed == null ? "" : String(o.seed));
    const out = [];
    const unscrambled = [];
    for (const w of words) {
      const got = scrambleOne(w.letters, next, level);
      if (!got) {
        unscrambled.push({ display: w.display, letters: w.letters, key: w.key });
        continue;
      }
      out.push({
        display: w.display,
        letters: w.letters,
        key: w.key,
        scrambled: got.letters,
        text: got.letters.join(""),
        first: w.letters[0],
        length: w.letters.length,
        deranged: got.deranged
      });
    }
    return {
      words: out,
      unscrambled: unscrambled,
      level: level,
      seed: o.seed == null ? "" : String(o.seed)
    };
  }

  /* A crossword's level is how much of the answer the sheet hands over, not
     how big the grid is (owner ruling 2026-11-10 on the per-child ladder).
     A child's crossword has to be built from the same words as the rest of
     the class so one answer key per child still makes sense, and a smaller
     grid would drop words; the help is what varies.

       1  word bank, and each answer's first letter already in its square
       2  word bank, even when the list has clues
       3  clues only: the sheet as it always printed

     Level 3 and "no level" are the same sheet on purpose, and so is any level
     on a list with no clues for the bank: a crossword with neither clues nor a
     bank cannot be solved, so the bank is never taken away. */
  const CW_LEVELS = 3;
  function crosswordHelp(level, hasClues) {
    const lv = (level >= 1 && level <= CW_LEVELS) ? level : null;
    return {
      bank: !hasClues || lv === 1 || lv === 2,
      firstLetters: lv === 1
    };
  }
  /* The squares a level-1 sheet pre-fills: the first square of every entry,
     read from the finished grid so a mirrored (right-to-left) grid gives the
     square its reader starts from. Two entries that start in one square give
     that square once. */
  function crosswordHintSquares(built) {
    const out = [];
    const seen = Object.create(null);
    if (!built || !built.entries) return out;
    for (const e of built.entries) {
      const k = e.row + ":" + e.col;
      if (seen[k]) continue;
      seen[k] = true;
      out.push({ row: e.row, col: e.col, letter: built.grid[e.row][e.col] });
    }
    return out;
  }

  ns.crossword = {
    build: buildCrossword,
    help: crosswordHelp,
    hintSquares: crosswordHintSquares,
    LEVELS: CW_LEVELS,
    // `fold` as build() takes it, so a caller naming a sheet reads the list
    // as the grid does: on the accent-folding pages "más" and "mas" are one
    // word there.
    normalizeWords: function (input, fold) { return normalizeWords(input, true, fold || false); },
    readRun: readRun,
    ACROSS: ACROSS,
    DOWN: DOWN,
    CW_MAX: CW_MAX,
    MAX_WORDS: MAX_WORDS
  };

  ns.wordScramble = {
    build: buildScramble,
    normalizeWords: function (input) { return normalizeWords(input, false); },
    scrambleOne: scrambleOne,
    isDerangement: isDerangement,
    LEVELS: LEVELS,
    MAX_WORDS: MAX_WORDS
  };
})();
