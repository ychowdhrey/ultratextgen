/* ══════════════════════════════════════════════════════════════════
   Zalgo Text Generator — zalgo-text.js
   Pure vanilla JS. No dependencies.
   ══════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── i18n — read translated strings from window.zalgoI18n if provided,
  //           otherwise fall back to English defaults.
  const i18n = Object.assign({
    controlCharacters:       'Characters',
    controlPosition:         'Position',
    controlShape:            'Shape',
    controlFrequency:        'Frequency',
    controlAmplitude:        'Amplitude',
    tooltipCharacters:       'Choose which type of combining marks to use',
    tooltipPosition:         'Where marks appear relative to each character. Mid (overlay) marks can show as □ boxes on some devices and are filtered by Roblox.',
    tooltipShape:            'How mark density varies across the text length',
    tooltipFrequency:        'Probability each character gets marks (0 = none, 100% = all)',
    tooltipAmplitude:        'Number of marks stacked per character (1 = subtle, 20 = chaos)',
    pillAll:                 'All',
    pillBars:                'Bars',
    pillLetters:             'Letters',
    pillSymbols:             'Symbols',
    pillNoise:               'Noise',
    pillUpDown:              'Up & Down',
    pillUp:                  'Up',
    pillMid:                 'Mid',
    pillDown:                'Down',
    shapeUniform:            'Uniform',
    shapeSlopeUp:            'Slope Up',
    shapeSlopeDown:          'Slope Down',
    shapeWave:               'Wave',
    shapePyramid:            'Pyramid',
    shapeValley:             'Valley',
    shapeStaircase:          'Steps',
    shapeRandom:             'Random',
    outputBadge:             'Live Output',
    outputChars:             'chars',
    btnRegenerate:           '↻ Regenerate',
    btnCopy:                 'Copy',
    btnCopied:               '✓ Copied',
    outputPlaceholder:       'Start typing to generate zalgo text…',
    decodeTitle:             'Decode Zalgo',
    decodeTooltip:           'Paste any zalgo text to strip combining marks and reveal the original',
    decodePlaceholder:       'Paste zalgo text here to decode…',
    decodeOutputPlaceholder: 'Clean text appears here',
    controlPresets:          'Quick Presets',
    tooltipPresets:          'One-click starting points — pick one, then fine-tune any control below',
    presetSubtle:            'Subtle',
    presetClassic:           'Classic',
    presetCursed:            'Cursed',
    presetChaos:             'HE COMES',
    presetTinyStack:         'Tiny Stack',
    presetCustom:            'Custom',
    fitTitle:                'Will it fit?',
    fitTooltip:              'Zalgo marks count toward platform character limits. Green = your output fits.',
    fitDiscordMsg:           'Discord message',
    fitXPost:                'X / Tweet',
    fitInstaBio:             'Instagram bio',
    fitDiscordNick:          'Discord nickname',
    decodeCopy:              'Copy',
    decodeCopied:            '✓ Copied',
    decodeRemoved:           'marks removed',
    variantsTitle:           'More styles',
    variantsTooltip:         'Your text in other zalgo flavours — copy any of them without touching the controls',
    variantUpDown:           'Up & Down',
    variantSpires:           'Spires',
    variantRoots:            'Roots',
    variantStrike:           'Strikethrough',
    variantTinyStack:        'Tiny Stack',
    // Cascade (Thai stack) mode. Its controls render only on pages that opt in
    // with data-cascade on #zalgoControlPanel, so a locale page never shows
    // these strings in English by accident (issue #864, criterion 12).
    presetCascade:           'Thai Cascade',
    controlCascade:          'Thai Cascade',
    tooltipCascade:          'One Thai tone mark repeated many times on one carrier letter. Depending on the app and font it renders as a tall column, a diagonal, or gets clipped.',
    cascadeDepth:            'Stack depth',
    tooltipCascadeDepth:     'How many times the mark repeats (10 = short, 250 = taller than a phone screen, 1000 = the maximum)',
    cascadePlacement:        'Placement',
    cascadePrefix:           'Before text',
    cascadeSuffix:           'After text',
    cascadeEach:             'Every character',
    cascadeMark:             'Mark',
    cascadeMarkMaiEk:        'Mai Ek',
    cascadeMarkMaiTho:       'Mai Tho',
    cascadeMarkMaiTri:       'Mai Tri',
    cascadeMarkMaiChattawa:  'Mai Chattawa',
    cascadeAnchor:           'Carrier',
    cascadeAnchorThai:       'Thai letter',
    cascadeAnchorText:       'Your text',
    cascadeNote:             'Direction and height vary by app and font. Every repeat counts as one character, screen readers announce each one, and some platforms truncate or reject the stack.',
    cascadeCopyLabel:        'Copy Thai cascade output',
    cascadeOutputLabel:      'Thai cascade output for: {text}',
    // Extreme mode: classic marks with a far larger budget. Gated by
    // data-extreme on #zalgoControlPanel for the same reason as the cascade.
    presetExtreme:           'Extreme',
    tooltipAmplitudeExtreme: 'Extreme mode: the amplitude slider goes up to 300 (about 272 marks per letter with every position on). Long text gets heavy; most apps clip it.',
    // Per-zone amounts (advanced): replaces Position + Amplitude with three sliders.
    controlZones:            'Amount per zone',
    tooltipZones:            'Set how many marks go above, through and below each letter, separately. Replaces Position and Amplitude while on.',
    zonesToggle:             'Set each zone separately',
    zoneUp:                  'Above',
    zoneMid:                 'Through',
    zoneDown:                'Below',
    // Fit to a platform: a red badge becomes a button that trims the output.
    fitAction:               'Tap a red badge to shrink the effect until it fits.',
    fitDone:                 'Fitted to {platform}',
    fitImpossible:           'Too long for {platform} even at the lightest setting',
    // Animated GIF export (rendered and encoded in the browser).
    btnGif:                  'Animated GIF',
    gifLabel:                'Download an animated GIF of this text',
    gifWorking:              'Making GIF…',
    gifFailed:               'GIF failed',
    gifNew:                  'New',
    // The line under the output: when to reach for the GIF, and what it does.
    gifHint:                 'Posting it as an image?',
    gifHintAction:           'Make an animated GIF',
    gifHintNote:             'It flickers. Copy keeps the text still.',
    gifSaved:                'GIF saved.',
    gifShared:               'GIF shared.',
    // Suggested alt text for the GIF, built from the plain input text.
    gifAltText:              'Glitch text that says {text}',
    btnCopyAlt:              'Copy alt text',
    // Thai Cascade additions: marks that stack downward, the kaomoji carrier
    // from the "invade the post above" trend, and its one-click preset.
    cascadeMarkSaraU:        'Sara U (down)',
    cascadeMarkSaraUu:       'Sara Uu (down)',
    cascadeAnchorKaomoji:    'Kaomoji (つ ค c )',
    presetInvader:           'Post Invader'
  }, window.zalgoI18n || {});


  /* @zalgo-engine:begin */
  // Everything between the engine markers is pure: no DOM, no i18n, no
  // state. scripts/lib/zalgo-engine.js slices this block out of the shipped
  // file for the Node tests and the check-zalgo-decodes gate, so the pools,
  // the cascade and the decoder exist in exactly one copy, the one users run.

  // ── Unicode Combining Mark Pools ────────────────────────────────
  // Only true combining diacritical marks (Mn category) that stack
  // vertically without adding visible width or box glyphs.

  // ABOVE marks (U+0300 block — accents, dots, rings, hooks that render above)
  const MARKS_UP = [
    '\u0300','\u0301','\u0302','\u0303','\u0304','\u0305','\u0306','\u0307',
    '\u0308','\u0309','\u030A','\u030B','\u030C','\u030D','\u030E','\u030F',
    '\u0310','\u0311','\u0312','\u0313','\u0314','\u0315','\u031A','\u033D',
    '\u033E','\u033F','\u0340','\u0341','\u0342','\u0343','\u0344','\u0346',
    '\u034A','\u034B','\u034C','\u0350','\u0351','\u0352','\u0357','\u0358',
    '\u035B','\u035D','\u035E','\u0360','\u0361'
  ];

  // MID marks (strikethroughs and overlays — only the 5 that truly overlay)
  const MARKS_MID = [
    '\u0334',  // combining tilde overlay
    '\u0335',  // combining short stroke overlay
    '\u0336',  // combining long stroke overlay (strikethrough)
    '\u0337',  // combining short solidus overlay
    '\u0338'   // combining long solidus overlay
  ];

  // BELOW marks (cedillas, underlines, hooks below)
  const MARKS_DOWN = [
    '\u0316','\u0317','\u0318','\u0319','\u031C','\u031D','\u031E','\u031F',
    '\u0320','\u0321','\u0322','\u0323','\u0324','\u0325','\u0326','\u0327',
    '\u0328','\u0329','\u032A','\u032B','\u032C','\u032D','\u032E','\u032F',
    '\u0330','\u0331','\u0332','\u0333','\u0339','\u033A','\u033B','\u033C',
    '\u0345','\u0347','\u0348','\u0349','\u034D','\u034E','\u0353','\u0354',
    '\u0355','\u0356','\u0359','\u035A','\u035C','\u035F','\u0362'
  ];

  // ── Character Type Sub-Pools ────────────────────────────────────
  // These filter WITHIN each position pool to change the visual flavour.
  // "all" = full pool, others select subsets that produce a distinct look.

  // "bars" — strikethrough/line marks only (clean horizontal lines)
  const CHAR_TYPE_UP_bars   = ['\u0305','\u030D','\u030E','\u033F','\u0310'];
  const CHAR_TYPE_MID_bars  = ['\u0334','\u0335','\u0336','\u0337','\u0338'];
  const CHAR_TYPE_DOWN_bars = ['\u0331','\u0332','\u0333','\u0320'];

  // "letters" — superscript combining letter marks (small letters above)
  const CHAR_TYPE_UP_letters   = [
    '\u0363','\u0364','\u0365','\u0366','\u0367','\u0368','\u0369','\u036A',
    '\u036B','\u036C','\u036D','\u036E','\u036F'
  ];
  const CHAR_TYPE_MID_letters  = MARKS_MID; // no letter mid marks exist, use full mid
  const CHAR_TYPE_DOWN_letters = MARKS_DOWN; // no letter below marks exist, use full below

  // "symbols" — dots, rings, hooks, exotic diacritics
  const CHAR_TYPE_UP_symbols   = [
    '\u0307','\u0308','\u030A','\u030B','\u0312','\u0313','\u0314',
    '\u0344','\u0346','\u034A','\u034B','\u034C'
  ];
  const CHAR_TYPE_MID_symbols  = ['\u0334','\u0337','\u0338'];
  const CHAR_TYPE_DOWN_symbols = [
    '\u0323','\u0324','\u0325','\u0326','\u0328','\u0329','\u032A',
    '\u0339','\u033A','\u033B','\u033C'
  ];

  // "noise" — dense accent/tonal marks (graves, acutes, breves, tildes)
  const CHAR_TYPE_UP_noise   = [
    '\u0300','\u0301','\u0302','\u0303','\u0304','\u0306','\u0309',
    '\u030C','\u030F','\u0311','\u0340','\u0341','\u0342','\u0343',
    '\u0350','\u0351','\u0352','\u0357','\u0358','\u035B'
  ];
  const CHAR_TYPE_MID_noise  = ['\u0335','\u0336'];
  const CHAR_TYPE_DOWN_noise = [
    '\u0316','\u0317','\u0318','\u0319','\u031C','\u031D','\u031E','\u031F',
    '\u0321','\u0322','\u0327','\u032B','\u032C','\u032D','\u032E','\u032F',
    '\u0330','\u0345','\u0347','\u0348','\u0349','\u034D','\u034E',
    '\u0353','\u0354','\u0355','\u0356','\u0359','\u035A','\u035C','\u035F'
  ];

  // Map charType name → {up, mid, down} arrays
  const CHAR_TYPE_MAP = {
    bars:    { up: CHAR_TYPE_UP_bars,    mid: CHAR_TYPE_MID_bars,    down: CHAR_TYPE_DOWN_bars },
    letters: { up: CHAR_TYPE_UP_letters, mid: CHAR_TYPE_MID_letters, down: CHAR_TYPE_DOWN_letters },
    symbols: { up: CHAR_TYPE_UP_symbols, mid: CHAR_TYPE_MID_symbols, down: CHAR_TYPE_DOWN_symbols },
    noise:   { up: CHAR_TYPE_UP_noise,   mid: CHAR_TYPE_MID_noise,   down: CHAR_TYPE_DOWN_noise }
  };

  // ── Seeded randomness ──────────────────────────────────────────
  // Every random choice goes through one generator, seeded per output, so a
  // seed in the share link reproduces the exact marks (not just the
  // settings). mulberry32: tiny, fast, and good enough for picking marks.
  // Without a seed the engine falls back to Math.random, which is what the
  // Node tests that only check shape and decode behaviour rely on.
  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function newSeed() {
    return (Math.floor(Math.random() * 4294967296) >>> 0) || 1;
  }
  function rngFor(opts) {
    return opts && opts.seed != null ? makeRng(opts.seed) : Math.random;
  }

  // ── Shape Functions ─────────────────────────────────────────────
  const SHAPES = {
    uniform:      (i, len) => 1.0,
    'slope-up':   (i, len) => len <= 1 ? 1 : i / (len - 1),
    'slope-down': (i, len) => len <= 1 ? 1 : 1 - i / (len - 1),
    wave:         (i, len) => 0.3 + 0.7 * Math.abs(Math.sin((i / Math.max(len - 1, 1)) * Math.PI * 2)),
    pyramid: (i, len) => {
      if (len <= 1) return 1;
      const mid = (len - 1) / 2;
      return 1 - Math.abs(i - mid) / mid;
    },
    valley: (i, len) => {
      if (len <= 1) return 1;
      const mid = (len - 1) / 2;
      return 0.15 + 0.85 * (Math.abs(i - mid) / mid);
    },
    staircase: (i, len) => {
      if (len <= 1) return 1;
      const steps = 4;
      return Math.floor((i / (len - 1)) * steps) / steps + 0.25;
    },
    random: (i, len, rnd) => 0.2 + (rnd || Math.random)() * 0.8
  };

  // Shape bar heights for visual selector
  const SHAPE_VISUALS = {
    uniform:      [14,14,14,14,14,14,14],
    'slope-up':   [3,5,7,9,12,15,19],
    'slope-down': [19,15,12,9,7,5,3],
    wave:         [14,20,8,3,8,20,14],
    pyramid:      [3,8,14,20,14,8,3],
    valley:       [20,12,5,3,5,12,20],
    staircase:    [5,5,10,10,15,15,20],
    random:       [8,18,5,15,10,20,6]
  };

  // ── Helpers ────────────────────────────────────────────────────
  // Fisher-Yates shuffle (returns a new array)
  function shuffle(arr, rnd) {
    const r = rnd || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  // Pick `count` unique marks from a pool. If count > pool size, cycle
  // through the pool again (re-shuffled) so duplicates only appear after
  // every unique mark has been used once.
  function pickUnique(pool, count, rnd) {
    if (!pool.length || count <= 0) return '';
    const out = new Array(count);
    let deck = [];
    for (let m = 0; m < count; m++) {
      if (deck.length === 0) deck = shuffle(pool, rnd);
      out[m] = deck.pop();
    }
    return out.join('');
  }

  // User-perceived characters. Marks go after a whole grapheme so a flag,
  // a skin-tone emoji or a family (ZWJ) emoji is never split in half; the
  // code-point fallback only runs where Intl.Segmenter is missing.
  function graphemes(text) {
    const s = text == null ? '' : String(text);
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(seg.segment(s), x => x.segment);
    }
    return [...s];
  }

  // ── Core Generator ──────────────────────────────────────────────
  // opts.zones = { up, mid, down } switches to per-zone amounts: each zone
  // gets its own count (scaled by the shape) instead of a split of one
  // amplitude, and the position option is ignored.
  function generateZalgo(text, opts) {
    const charType  = opts.charType  || 'all';
    const position  = opts.position  || 'all';
    const shape     = opts.shape     || 'uniform';
    const frequency = opts.frequency != null ? opts.frequency : 0.7;
    const amplitude = opts.amplitude != null ? opts.amplitude : 5;
    const zones     = opts.zones || null;
    const rnd       = rngFor(opts);

    // Resolve mark pools based on character type
    let upPool, midPool, downPool;
    if (charType !== 'all' && CHAR_TYPE_MAP[charType]) {
      const ct = CHAR_TYPE_MAP[charType];
      upPool   = ct.up;
      midPool  = ct.mid;
      downPool = ct.down;
    } else {
      upPool   = MARKS_UP;
      midPool  = MARKS_MID;
      downPool = MARKS_DOWN;
    }

    // Position flags
    const useUp   = position === 'all' || position === 'up' || position === 'up-down';
    const useMid  = position === 'all' || position === 'mid';
    const useDown = position === 'all' || position === 'down' || position === 'up-down';

    // Count active positions for even budget distribution
    const activePositions = (useUp ? 1 : 0) + (useMid ? 1 : 0) + (useDown ? 1 : 0);

    const shapeFn = SHAPES[shape] || SHAPES.uniform;
    const chars = graphemes(text);
    const len = chars.length;

    return chars.map((ch, i) => {
      if (/^\s+$/.test(ch)) return ch;

      // Frequency: probability this char gets marks at all
      if (rnd() > frequency) return ch;

      const shapeMultiplier = shapeFn(i, len, rnd);

      if (zones) {
        const up   = Math.round((zones.up   || 0) * shapeMultiplier);
        const mid  = Math.round((zones.mid  || 0) * shapeMultiplier);
        const down = Math.round((zones.down || 0) * shapeMultiplier);
        return ch + pickUnique(upPool, up, rnd) + pickUnique(midPool, mid, rnd) + pickUnique(downPool, down, rnd);
      }

      // Allow 0 marks when shape multiplier is very low (preserves shape contrast)
      const markCount = Math.round(amplitude * shapeMultiplier);
      if (markCount <= 0) return ch;

      // Distribute full amplitude budget to active positions.
      // Up/down get the lion's share; mid gets fewer (strikethroughs stack flat).
      let marks = '';

      if (activePositions === 1) {
        // Single position gets the entire budget
        if (useUp)   marks += pickUnique(upPool, markCount, rnd);
        if (useMid)  marks += pickUnique(midPool, markCount, rnd);
        if (useDown) marks += pickUnique(downPool, markCount, rnd);
      } else {
        // Multiple positions: split budget proportionally
        if (useUp && upPool.length) {
          const count = useMid
            ? Math.max(1, Math.round(markCount * 0.55))
            : Math.max(1, Math.round(markCount * 0.60));
          marks += pickUnique(upPool, count, rnd);
        }

        if (useMid && midPool.length) {
          // Mid marks are visually dense — cap at 2 to avoid illegibility
          const count = Math.min(2, Math.max(1, Math.round(markCount * 0.10)));
          marks += pickUnique(midPool, count, rnd);
        }

        if (useDown && downPool.length) {
          const count = Math.max(1, Math.round(markCount * 0.35));
          marks += pickUnique(downPool, count, rnd);
        }
      }

      return ch + marks;
    }).join('');
  }

  // ── Cascade: the "side spike" (one script-specific mark, repeated) ──
  // The viral effect is NOT classic zalgo at a higher amplitude. Classic
  // zalgo scatters many DIFFERENT general combining marks (U+0300 block)
  // around every letter. The cascade repeats ONE Thai mark dozens to
  // hundreds of times on ONE carrier glyph; the renderer's attempt to place
  // every repeat relative to the same base is what produces the tall, often
  // diagonal, trail. It is its own engine so the classic pools, presets and
  // amplitude stay exactly as they were, and so these marks never reach
  // pickUnique(): they are real Thai orthography, not noise.
  //
  // The four tone marks stack upward; Sara U and Sara Uu (vowels written
  // below the consonant) stack downward. Direction and height are still
  // renderer-dependent (font, shaping engine, line clipping). The UI says
  // so; nothing here promises a diagonal.
  const CASCADE_MARKS = [
    { id: 'mai-ek',       char: '่', dir: 'up',   labelKey: 'cascadeMarkMaiEk' },       // THAI CHARACTER MAI EK
    { id: 'mai-tho',      char: '้', dir: 'up',   labelKey: 'cascadeMarkMaiTho' },      // THAI CHARACTER MAI THO
    { id: 'mai-tri',      char: '๊', dir: 'up',   labelKey: 'cascadeMarkMaiTri' },      // THAI CHARACTER MAI TRI
    { id: 'mai-chattawa', char: '๋', dir: 'up',   labelKey: 'cascadeMarkMaiChattawa' }, // THAI CHARACTER MAI CHATTAWA
    { id: 'sara-u',       char: 'ุ', dir: 'down', labelKey: 'cascadeMarkSaraU' },       // THAI CHARACTER SARA U
    { id: 'sara-uu',      char: 'ู', dir: 'down', labelKey: 'cascadeMarkSaraUu' }       // THAI CHARACTER SARA UU
  ];
  const CASCADE_DEFAULT_MARK = 'mai-tho';   // U+0E49, the mark in the known example
  const CASCADE_ANCHOR      = 'ก';     // THAI CHARACTER KO KAI, the carrier
  // The kaomoji from the "invade the post above" trend: the stack rides on
  // the Thai letter KHO KHWAI inside "(つ ค c )".
  const CASCADE_KAOMOJI_OPEN  = '(つ ค';
  const CASCADE_KAOMOJI_CLOSE = ' c )';
  const CASCADE_DEPTH       = { min: 10, max: 1000, step: 1, default: 80 };
  const CASCADE_PLACEMENTS  = ['prefix', 'suffix', 'each'];
  const CASCADE_ANCHORS     = ['thai', 'text', 'kaomoji'];

  // ── Extreme: the classic engine with a larger budget ─────────────
  // Not a new algorithm: generateZalgo() with the same pools and the same
  // pickUnique() cycling. It is a MODE rather than a wider default slider so
  // classic presets and amplitude 1..20 stay exactly as they were, and the
  // URL/slider clamp knows which range is in force.
  const AMPLITUDE_CLASSIC = { min: 1, max: 20 };
  const AMPLITUDE_EXTREME = { min: 1, max: 300, default: 50 };
  // Per-zone amounts share the mode's ceiling; 0 switches a zone off.
  const ZONE_DEFAULT = { up: 4, mid: 1, down: 3 };

  function clampAmplitude(n, extreme) {
    const range = extreme ? AMPLITUDE_EXTREME : AMPLITUDE_CLASSIC;
    const a = parseInt(n, 10);
    if (!Number.isFinite(a)) return extreme ? AMPLITUDE_EXTREME.default : 5;
    return Math.min(range.max, Math.max(range.min, a));
  }

  function clampZone(n, extreme) {
    const max = extreme ? AMPLITUDE_EXTREME.max : AMPLITUDE_CLASSIC.max;
    const z = parseInt(n, 10);
    if (!Number.isFinite(z)) return 0;
    return Math.min(max, Math.max(0, z));
  }

  function cascadeMark(id) {
    return CASCADE_MARKS.find(m => m.id === id) ||
           CASCADE_MARKS.find(m => m.id === CASCADE_DEFAULT_MARK);
  }

  function clampDepth(n) {
    const d = parseInt(n, 10);
    if (!Number.isFinite(d)) return CASCADE_DEPTH.default;
    return Math.min(CASCADE_DEPTH.max, Math.max(CASCADE_DEPTH.min, d));
  }

  // Deterministic: the same options always give the same string, which is
  // what makes it a shareable URL and a decodable example card.
  //   prefix / suffix + 'thai' carrier:    "ก้้้…้ text"  /  "text ก้้้…้"
  //   prefix / suffix + 'text' carrier:    "J้้้…้ust Ken" / "Just Ke้้้…้n"
  //   prefix / suffix + 'kaomoji' carrier: "(つ ค้้…้ c )\ntext" / "text\n(つ ค้้…้ c )"
  //   each:                                every non-whitespace character
  function generateCascade(text, opts) {
    const o = opts || {};
    const stack     = cascadeMark(o.mark).char.repeat(clampDepth(o.depth));
    const placement = CASCADE_PLACEMENTS.indexOf(o.placement) !== -1 ? o.placement : 'prefix';
    const anchor    = CASCADE_ANCHORS.indexOf(o.anchor) !== -1 ? o.anchor : 'thai';
    const src       = text == null ? '' : String(text);

    if (placement === 'each') {
      return graphemes(src).map(ch => (/^\s+$/.test(ch) ? ch : ch + stack)).join('');
    }

    if (anchor === 'kaomoji') {
      const face = CASCADE_KAOMOJI_OPEN + stack + CASCADE_KAOMOJI_CLOSE;
      if (!src) return face;
      return placement === 'suffix' ? src + '\n' + face : face + '\n' + src;
    }

    if (anchor === 'text' && src) {
      // Ride on the text's own first (prefix) or last (suffix) visible
      // character. Support for Thai marks on a Latin base varies more than
      // on the Thai carrier, which is why 'thai' is the default.
      const chars = graphemes(src);
      const step  = placement === 'suffix' ? -1 : 1;
      let i = placement === 'suffix' ? chars.length - 1 : 0;
      while (i >= 0 && i < chars.length && /^\s+$/.test(chars[i])) i += step;
      if (i >= 0 && i < chars.length) {
        chars[i] += stack;
        return chars.join('');
      }
    }

    const spike = CASCADE_ANCHOR + stack;
    if (!src) return spike;
    return placement === 'suffix' ? src + ' ' + spike : spike + ' ' + src;
  }

  // ── Platform length ─────────────────────────────────────────────
  // X counts a post the way the open-source twitter-text library does:
  // NFC-normalised, code points from U+0000 to U+10FF (Latin, Greek,
  // Cyrillic, combining marks, Thai…) and a few punctuation ranges weigh 1,
  // everything else weighs 2, and an emoji sequence weighs 2 however many
  // code points it has. Other platforms get the JavaScript length.
  // Marks typed after an emoji are not part of its sequence, so they are
  // weighed one by one like any other code point.
  const X_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
  const X_EMOJI_SEQ = /^[0-9#*]?(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u20E3]|[\u{E0020}-\u{E007F}])+/u;
  function xCodePointWeight(text) {
    let n = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      const light = cp <= 0x10FF || (cp >= 0x2000 && cp <= 0x200D) ||
                    (cp >= 0x2010 && cp <= 0x201F) || (cp >= 0x2032 && cp <= 0x2037);
      n += light ? 1 : 2;
    }
    return n;
  }
  function xGraphemeWeight(g) {
    if (!X_EMOJI.test(g)) return xCodePointWeight(g);
    const seq = g.match(X_EMOJI_SEQ);
    return seq ? 2 + xCodePointWeight(g.slice(seq[0].length)) : xCodePointWeight(g);
  }
  // With `cap`, counting stops as soon as the total passes it and the partial
  // (already larger) total is returned. Normalising a stack of 360,000 marks
  // takes half a second; knowing it is over 280 takes one letter.
  function xWeightedLength(s, cap) {
    const raw = String(s == null ? '' : s);
    let n = 0;
    if (cap == null) {
      for (const g of graphemes(raw.normalize('NFC'))) n += xGraphemeWeight(g);
      return n;
    }
    for (const g of graphemes(raw)) {
      n += xGraphemeWeight(g.normalize('NFC'));
      if (n > cap) return n;
    }
    return n;
  }

  // The largest value in [lo, hi] for which make(value) fits `limit`
  // under `measure`, or null if even lo does not fit. Output length only
  // grows with amplitude/depth, so a binary search is enough.
  function fitValue(lo, hi, limit, make, measure) {
    if (measure(make(lo)) > limit) return null;
    let best = lo;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (measure(make(mid)) <= limit) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return best;
  }

  // ── Decoder (unzalgo) ───────────────────────────────────────────
  // Strips by codepoint RANGE, never by decomposition, which is why every
  // example card on the site must stay base + combining mark (see
  // scripts/check-zalgo-decodes.js). Two stages:
  //   1. the classic combining-mark blocks, every occurrence;
  //   2. cascade runs: the SAME Thai tone mark (U+0E48..U+0E4B) or the same
  //      below vowel (U+0E38..U+0E3A) two or more times in a row. Thai writes
  //      at most one of each per consonant, so a repeat is never language; it
  //      is a stack. A single mark is left alone, so "น้ำ" or "กุ" pasted into
  //      the box comes back unchanged.
  // The tool's own carrier (ก + run, standing apart from the text) goes with
  // the separator space the tool inserted, so prefix and suffix output decode
  // to exactly the text that went in. No lookbehind: older mobile Safari
  // would refuse to parse the whole file.
  const DECODE_CLASSIC      = /[̀-ͯ҈҉᪰-᫿᷀-᷿\u20D0-\u20E2\u20E4-\u20FF︠-︯]/g;
  // U+20E3 after a digit, # or * is a keycap emoji; anywhere else it is a mark.
  const DECODE_KEYCAP       = /([0-9#*]\uFE0F?)?\u20E3/g;
  const DECODE_CASCADE_RUN  = /([ุ-ฺ่-๋])\1+/g;
  const DECODE_SPIKE_PREFIX = /^(?:ก([ุ-ฺ่-๋])\1+[ \t]?)+/;
  const DECODE_SPIKE_SUFFIX = /(?:[ \t]?ก([ุ-ฺ่-๋])\1+)+$/;
  const DECODE_SPIKE_INLINE = /[ \t]ก([ุ-ฺ่-๋])\1+(?=[ \t])/g;

  function decodeZalgo(raw) {
    const s = raw == null ? '' : String(raw);
    return s
      .replace(DECODE_CLASSIC, '')
      .replace(DECODE_KEYCAP, (mark, keycap) => (keycap ? mark : ''))
      .replace(DECODE_SPIKE_PREFIX, '')
      .replace(DECODE_SPIKE_SUFFIX, '')
      .replace(DECODE_SPIKE_INLINE, '')
      .replace(DECODE_CASCADE_RUN, '');
  }
  /* @zalgo-engine:end */

  // The embeddable widget (/usecase/zalgo-text/embed/) loads this file for
  // the engine alone, so both surfaces run one engine instead of two copies.
  // It has no control panel, so init() below leaves its page alone.
  window.UTGZalgoEngine = {
    generateZalgo, generateCascade, decodeZalgo, graphemes, makeRng, newSeed
  };

  // ── Presets ─────────────────────────────────────────────────────
  // One-click starting points. Previews are pre-rendered (deterministic)
  // so the buttons read as a visual intensity scale at a glance.
  const PRESETS = [
    { id: 'subtle',    labelKey: 'presetSubtle',    preview: 'he̾͢ll͚͘o̡͡',
      settings: { charType: 'all', position: 'up-down', shape: 'uniform', frequency: 0.5, amplitude: 2 } },
    { id: 'classic',   labelKey: 'presetClassic',   preview: 'h̩̺̑̈́e̫̖͒l̨̰͂́l̪̈͋ͅō̫͇̌',
      settings: { charType: 'all', position: 'all', shape: 'uniform', frequency: 0.8, amplitude: 5 } },
    { id: 'cursed',    labelKey: 'presetCursed',    preview: 'ḩ̸͈̗́͊͋͗͑e̸̡̲̭̓̑̍͐̎l̷̳̪̲̒̍͒́̏l̶̡̙͍̃̀̽̔̍o̵̢̺̼͗́̋̕͝',
      settings: { charType: 'all', position: 'all', shape: 'uniform', frequency: 0.95, amplitude: 9 } },
    { id: 'chaos',     labelKey: 'presetChaos',     preview: 'h̵̶̘͖̭̠͓͚́̀̌͌̓̐̋̍͒ͅe̶̸̢͇̤̯̪̔͌̐̀̒̄̌̿͟͢͡',
      settings: { charType: 'all', position: 'all', shape: 'uniform', frequency: 1.0, amplitude: 18 } },
    { id: 'tinystack', labelKey: 'presetTinyStack', preview: 'hͪeͦlͪlͯoͫ',
      settings: { charType: 'letters', position: 'up', shape: 'uniform', frequency: 1.0, amplitude: 1 } }
  ];

  // The cascade is a mode, not a setting bundle: it switches the generator to
  // generateCascade() and leaves the classic controls untouched underneath.
  // Listed only when the page opts in (data-cascade on #zalgoControlPanel).
  const CASCADE_PRESET = {
    id: 'cascade', labelKey: 'presetCascade', cascade: true,
    preview: CASCADE_ANCHOR + cascadeMark(CASCADE_DEFAULT_MARK).char.repeat(8)
  };
  // The "invade the post above" trend: a kaomoji under your text whose Thai
  // letter carries a stack tall enough to climb over the posts above it.
  // 230 repeats plus a caption of up to about 40 characters fits a
  // 280-weight X post (the kaomoji itself weighs 9).
  const INVADER_PRESET = {
    id: 'invader', labelKey: 'presetInvader', cascade: true,
    cascadeSettings: { anchor: 'kaomoji', placement: 'suffix', depth: 230, mark: 'mai-tho' },
    preview: '(\u3064 \u0E04' + cascadeMark(CASCADE_DEFAULT_MARK).char.repeat(6) + ' c )'
  };
  // Extreme rides the classic engine. The preview is a real generateZalgo()
  // render of "he" at amplitude 40 (generated, never hand-typed: see the
  // zalgo-decodes rule in CLAUDE.md), stored so the button is stable.
  const EXTREME_PRESET = {
    id: 'extreme', labelKey: 'presetExtreme', extreme: true,
    preview: 'h̷̶̜̗̯̺̝͈̳̼̰̖͍̏͌̈́͗̋̌̃́̅̓̂̑̈͊̓̄́̆͐͘͟͜͞͝ͅẹ̴̶̡̧̰̦͙̺͓͇̱̫̹͚̄̓̔͆̾̒̃̎͋̍͗̇̀͊͐͌́̈͘͠͝͡ͅ',
    settings: { charType: 'all', position: 'all', shape: 'uniform', frequency: 1.0, amplitude: AMPLITUDE_EXTREME.default }
  };
  let cascadeAvailable = false;
  let extremeAvailable = false;
  function presetList() {
    let list = PRESETS;
    if (extremeAvailable) list = list.concat([EXTREME_PRESET]);
    if (cascadeAvailable) list = list.concat([CASCADE_PRESET, INVADER_PRESET]);
    return list;
  }

  // ── Output Variants ─────────────────────────────────────────────
  // Fixed-flavour renders of the same input shown under the main
  // output, so users can grab an alternate look without learning the
  // controls (the one thing list-style generators did better).
  const VARIANTS = [
    { id: 'updown', labelKey: 'variantUpDown',
      opts: { charType: 'all', position: 'up-down', shape: 'uniform', frequency: 0.9, amplitude: 5 } },
    { id: 'spires', labelKey: 'variantSpires',
      opts: { charType: 'all', position: 'up', shape: 'uniform', frequency: 1, amplitude: 6 } },
    { id: 'roots', labelKey: 'variantRoots',
      opts: { charType: 'all', position: 'down', shape: 'uniform', frequency: 1, amplitude: 6 } },
    { id: 'strike', labelKey: 'variantStrike',
      opts: { charType: 'all', position: 'mid', shape: 'uniform', frequency: 1, amplitude: 2 } },
    { id: 'tiny', labelKey: 'variantTinyStack',
      opts: { charType: 'letters', position: 'up', shape: 'uniform', frequency: 1, amplitude: 1 } }
  ];

  // ── Platform Character Limits ───────────────────────────────────
  // Combining marks each count toward these limits, so heavy zalgo
  // "eats" a platform budget far faster than plain text.
  const PLATFORM_LIMITS = [
    { id: 'discord-msg',  labelKey: 'fitDiscordMsg',  limit: 2000 },
    { id: 'x-post',       labelKey: 'fitXPost',       limit: 280 },
    { id: 'insta-bio',    labelKey: 'fitInstaBio',    limit: 150 },
    { id: 'discord-nick', labelKey: 'fitDiscordNick', limit: 32 }
  ];

  // ── State ───────────────────────────────────────────────────────
  const state = {
    charType:  'all',
    position:  'all',
    shape:     'uniform',
    frequency: 0.8,
    amplitude: 5,
    output:    '',
    preset:    'classic',
    extreme:   false,
    seed:      newSeed(),
    zonesOn:   false,
    zones:     { up: ZONE_DEFAULT.up, mid: ZONE_DEFAULT.mid, down: ZONE_DEFAULT.down },
    cascade: {
      enabled:   false,
      depth:     CASCADE_DEPTH.default,
      placement: 'prefix',
      mark:      CASCADE_DEFAULT_MARK,
      anchor:    'thai'
    }
  };

  // ── DOM References ──────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  // ── Helpers ─────────────────────────────────────────────────────
  // Tooltip trigger is a real button so it works by tap and keyboard,
  // not just mouse hover (mobile is the majority of traffic).
  function tooltip(text) {
    return `<button type="button" class="tooltip-trigger" aria-label="${text}">?<span class="tooltip-text" role="tooltip">${text}</span></button>`;
  }

  function pillGroup(items, groupAttr) {
    return `<div class="pill-group">${items.map(item =>
      `<button class="pill${item.id === state[groupAttr] ? ' active' : ''}" data-group="${groupAttr}" data-value="${item.id}">${item.label}</button>`
    ).join('')}</div>`;
  }

  function shapeBars(shapeId) {
    return SHAPE_VISUALS[shapeId].map(h =>
      `<div class="bar" style="height:${h}px"></div>`
    ).join('');
  }

  // ── Cascade controls ───────────────────────────────────────────
  // Rendered only when the page opts in; hidden until the Thai Cascade
  // preset is picked. The Thai glyphs inside the mark pills are decorative
  // (aria-hidden); the accessible name is the mark's own name.
  function cascadeGroupHtml() {
    const c = state.cascade;
    const pills = (group, items) => `<div class="pill-group">${items.map(it =>
      `<button type="button" class="pill${it.id === c[group] ? ' active' : ''}" data-cascade="${group}" data-value="${it.id}">${it.label}</button>`
    ).join('')}</div>`;
    return `
      <div class="control-group cascade-group" id="cascadeGroup"${c.enabled ? '' : ' hidden'}>
        <div class="control-label">
          <span class="icon">⇈</span> ${i18n.controlCascade}
          ${tooltip(i18n.tooltipCascade)}
        </div>
        <div class="cascade-grid">
          <div class="cascade-field">
            <div class="cascade-field-label">${i18n.cascadeDepth} ${tooltip(i18n.tooltipCascadeDepth)}</div>
            <div class="slider-row">
              <input type="range" class="slider-track" id="cascadeDepthSlider"
                min="${CASCADE_DEPTH.min}" max="${CASCADE_DEPTH.max}" step="${CASCADE_DEPTH.step}"
                value="${c.depth}" aria-label="${i18n.cascadeDepth}">
              <span class="slider-value" id="cascadeDepthValue">${c.depth}</span>
            </div>
          </div>
          <div class="cascade-field">
            <div class="cascade-field-label">${i18n.cascadePlacement}</div>
            ${pills('placement', [
              { id: 'prefix', label: i18n.cascadePrefix },
              { id: 'suffix', label: i18n.cascadeSuffix },
              { id: 'each',   label: i18n.cascadeEach }
            ])}
          </div>
          <div class="cascade-field">
            <div class="cascade-field-label">${i18n.cascadeMark}</div>
            ${pills('mark', CASCADE_MARKS.map(m => ({
              id: m.id,
              label: `<span class="cascade-glyph" aria-hidden="true">${CASCADE_ANCHOR}${m.char}</span>${i18n[m.labelKey]}`
            })))}
          </div>
          <div class="cascade-field">
            <div class="cascade-field-label">${i18n.cascadeAnchor}</div>
            ${pills('anchor', [
              { id: 'thai',    label: i18n.cascadeAnchorThai },
              { id: 'text',    label: i18n.cascadeAnchorText },
              { id: 'kaomoji', label: i18n.cascadeAnchorKaomoji }
            ])}
          </div>
        </div>
        <p class="cascade-note">${i18n.cascadeNote}</p>
      </div>`;
  }

  // In cascade mode the classic controls do nothing, so they are disabled
  // rather than left live and silent. The presets row stays active: that is
  // the way back to classic zalgo.
  function setClassicControlsMuted(muted) {
    const panel = $('#zalgoControlPanel');
    const controls = panel && panel.querySelector('.controls');
    if (!controls) return;
    controls.classList.toggle('is-muted', muted);
    controls.querySelectorAll('.pill, .shape-option, .slider-track').forEach(el => {
      el.disabled = muted;
    });
  }

  // ── Build Controls ──────────────────────────────────────────────
  function buildControls() {
    const panel = $('#zalgoControlPanel');
    if (!panel) return;

    const charTypes = [
      { id: 'all',     label: i18n.pillAll },
      { id: 'bars',    label: i18n.pillBars },
      { id: 'letters', label: i18n.pillLetters },
      { id: 'symbols', label: i18n.pillSymbols },
      { id: 'noise',   label: i18n.pillNoise }
    ];

    const positions = [
      { id: 'all',     label: i18n.pillAll },
      { id: 'up-down', label: i18n.pillUpDown },
      { id: 'up',      label: i18n.pillUp },
      { id: 'mid',     label: i18n.pillMid },
      { id: 'down',    label: i18n.pillDown }
    ];

    const shapeList = [
      { id: 'uniform',    label: i18n.shapeUniform },
      { id: 'slope-up',   label: i18n.shapeSlopeUp },
      { id: 'slope-down', label: i18n.shapeSlopeDown },
      { id: 'wave',       label: i18n.shapeWave },
      { id: 'pyramid',    label: i18n.shapePyramid },
      { id: 'valley',     label: i18n.shapeValley },
      { id: 'staircase',  label: i18n.shapeStaircase },
      { id: 'random',     label: i18n.shapeRandom }
    ];

    panel.innerHTML = `
      <div class="control-group preset-group">
        <div class="control-label">
          <span class="icon">✦</span> ${i18n.controlPresets}
          ${tooltip(i18n.tooltipPresets)}
        </div>
        <div class="preset-row">
          ${presetList().map(p => `
            <button class="preset-option${state.preset === p.id ? ' active' : ''}" data-preset="${p.id}">
              <span class="preset-preview">${p.preview}</span>
              <span class="preset-name">${i18n[p.labelKey]}</span>
            </button>
          `).join('')}
        </div>
      </div>
      ${cascadeAvailable ? cascadeGroupHtml() : ''}
      <div class="controls">
        <!-- Characters -->
        <div class="control-group">
          <div class="control-label">
            <span class="icon">◆</span> ${i18n.controlCharacters}
            ${tooltip(i18n.tooltipCharacters)}
          </div>
          ${pillGroup(charTypes, 'charType')}
        </div>

        <!-- Position -->
        <div class="control-group">
          <div class="control-label">
            <span class="icon">↕</span> ${i18n.controlPosition}
            ${tooltip(i18n.tooltipPosition)}
          </div>
          ${pillGroup(positions, 'position')}
        </div>

        <!-- Shape -->
        <div class="control-group full-width">
          <div class="control-label">
            <span class="icon">〰</span> ${i18n.controlShape}
            ${tooltip(i18n.tooltipShape)}
          </div>
          <div class="shape-grid">
            ${shapeList.map(s => `
              <button class="shape-option${state.shape === s.id ? ' active' : ''}" data-shape="${s.id}">
                <div class="shape-bars">${shapeBars(s.id)}</div>
                <span>${s.label}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <!-- Frequency -->
        <div class="control-group">
          <div class="control-label">
            <span class="icon" aria-hidden="true">⚡</span> <span id="frequencyLabel">${i18n.controlFrequency}</span>
            ${tooltip(i18n.tooltipFrequency)}
          </div>
          <div class="slider-row">
            <input type="range" class="slider-track" id="frequencySlider" aria-labelledby="frequencyLabel"
              min="0" max="1" step="0.05" value="${state.frequency}">
            <span class="slider-value" id="frequencyValue">${Math.round(state.frequency * 100)}%</span>
          </div>
        </div>

        <!-- Amplitude -->
        <div class="control-group">
          <div class="control-label">
            <span class="icon" aria-hidden="true">◉</span> <span id="amplitudeLabel">${i18n.controlAmplitude}</span>
            ${tooltip(extremeAvailable ? i18n.tooltipAmplitude + ' ' + i18n.tooltipAmplitudeExtreme : i18n.tooltipAmplitude)}
          </div>
          <div class="slider-row">
            <input type="range" class="slider-track" id="amplitudeSlider" aria-labelledby="amplitudeLabel"
              min="${AMPLITUDE_CLASSIC.min}" max="${state.extreme ? AMPLITUDE_EXTREME.max : AMPLITUDE_CLASSIC.max}" step="1" value="${state.amplitude}">
            <span class="slider-value" id="amplitudeValue">${state.amplitude}</span>
          </div>
        </div>

        <!-- Amount per zone (advanced) -->
        <div class="control-group full-width zones-group">
          <div class="control-label">
            <span class="icon">☰</span> ${i18n.controlZones}
            ${tooltip(i18n.tooltipZones)}
          </div>
          <label class="zones-toggle">
            <input type="checkbox" id="zonesToggle"${state.zonesOn ? ' checked' : ''}>
            <span>${i18n.zonesToggle}</span>
          </label>
          <div class="zones-sliders" id="zonesSliders"${state.zonesOn ? '' : ' hidden'}>
            ${['up', 'mid', 'down'].map(z => `
              <div class="zone-field">
                <label class="zone-label" for="zone-${z}">${i18n['zone' + z.charAt(0).toUpperCase() + z.slice(1)]}</label>
                <div class="slider-row">
                  <input type="range" class="slider-track zone-slider" id="zone-${z}" data-zone="${z}"
                    min="0" max="${state.extreme ? AMPLITUDE_EXTREME.max : AMPLITUDE_CLASSIC.max}" step="1" value="${state.zones[z]}">
                  <span class="slider-value" id="zone-${z}-value">${state.zones[z]}</span>
                </div>
              </div>`).join('')}
          </div>
        </div>
      </div>
    `;
  }

  // Zones on: Position and Amplitude no longer apply, so they are disabled
  // (visibly) instead of left live and silent.
  function syncZonesUi() {
    const sliders = $('#zonesSliders');
    const toggle  = $('#zonesToggle');
    if (toggle)  toggle.checked = state.zonesOn;
    if (sliders) sliders.hidden = !state.zonesOn;
    const max = state.extreme ? AMPLITUDE_EXTREME.max : AMPLITUDE_CLASSIC.max;
    ['up', 'mid', 'down'].forEach(z => {
      state.zones[z] = clampZone(state.zones[z], state.extreme);
      const s = $('#zone-' + z);
      const v = $('#zone-' + z + '-value');
      if (s) { s.max = max; s.value = state.zones[z]; }
      if (v) v.textContent = state.zones[z];
    });
    if (state.cascade.enabled) return;
    const panel = $('#zalgoControlPanel');
    if (!panel) return;
    panel.querySelectorAll('.pill[data-group="position"]').forEach(p => { p.disabled = state.zonesOn; });
    const amp = $('#amplitudeSlider');
    if (amp) amp.disabled = state.zonesOn;
    panel.querySelectorAll('.pill[data-group="position"], #amplitudeSlider').forEach(el => {
      const g = el.closest('.control-group');
      if (g) g.classList.toggle('is-muted', state.zonesOn);
    });
  }

  // ── Build Output Section ────────────────────────────────────────
  function buildOutput() {
    const container = $('#zalgoOutputSection');
    if (!container) return;

    container.innerHTML = `
      <div class="output-section">
        <div class="output-header">
          <div class="output-header-left">
            <span class="output-badge">${i18n.outputBadge}</span>
            <span class="output-chars" id="outputCharCount">0 ${i18n.outputChars}</span>
          </div>
          <div class="output-actions">
            <button class="btn btn-copy" id="copyBtn" disabled>${i18n.btnCopy}</button>
            <button class="btn btn-regen" id="regenBtn">${i18n.btnRegenerate}</button>
            <button class="btn btn-gif" id="gifBtn" type="button" aria-label="${i18n.gifLabel}" title="${i18n.gifLabel}" disabled>
              <svg class="gif-icon" aria-hidden="true" focusable="false" viewBox="0 0 16 16" width="14" height="14"><path d="M8 2v8m0 0L4.5 6.5M8 10l3.5-3.5M3 13h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span class="gif-glitch" id="gifGlitch" aria-hidden="true">${i18n.btnGif}</span>
              ${gifIsNew() ? `<span class="gif-new" aria-hidden="true">${i18n.gifNew}</span>` : ''}
            </button>
          </div>
        </div>
        <div class="output-body" id="outputBody">
          <span class="output-placeholder">${i18n.outputPlaceholder}</span>
        </div>
        <div class="platform-fit" id="platformFit" hidden>
          <span class="fit-title">${i18n.fitTitle}
            ${tooltip(i18n.fitTooltip)}
          </span>
          <span class="fit-badges" id="fitBadges"></span>
          <span class="fit-status" id="fitStatus" role="status" aria-live="polite"></span>
        </div>
        <div class="gif-hint" id="gifHint" hidden>
          <p class="gif-hint-line">
            ${i18n.gifHint}
            <button class="gif-hint-action" id="gifHintBtn" type="button">${i18n.gifHintAction}</button>.
            <span class="gif-hint-note">${i18n.gifHintNote}</span>
          </p>
          <p class="gif-result" id="gifResult" hidden>
            <span class="gif-result-status" id="gifStatus" role="status" aria-live="polite"></span>
            <span class="gif-alt" id="gifAlt"></span>
            <button class="btn gif-alt-copy" id="gifAltCopy" type="button">${i18n.btnCopyAlt}</button>
          </p>
        </div>
      </div>
      <div class="variant-strip" id="variantStrip" hidden>
        <div class="control-label variant-strip-label">
          <span class="icon">⌁</span> ${i18n.variantsTitle}
          ${tooltip(i18n.variantsTooltip)}
        </div>
        <div id="variantRows">
          ${VARIANTS.map(v => `
            <div class="variant-row" data-variant="${v.id}">
              <span class="variant-label">${i18n[v.labelKey]}</span>
              <span class="variant-text" data-variant-text="${v.id}"></span>
              <button class="btn variant-copy" type="button" data-variant-copy="${v.id}">${i18n.btnCopy}</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Re-render each fixed-flavour variant from the current input text.
  // Full strings are kept here so Copy always copies the whole text
  // even when the visible row is ellipsis-truncated.
  const variantOutputs = {};
  let variantsKey = '';
  function updateVariants() {
    const strip = $('#variantStrip');
    if (!strip) return;

    const input = $('#mainInput');
    const text = input ? input.value.trim() : '';
    if (!text) {
      strip.hidden = true;
      return;
    }

    strip.hidden = false;
    // The variants depend only on the text and the seed, so a slider move
    // (which changes neither) does not pay for them again.
    const key = state.seed + '\u0000' + text;
    if (key === variantsKey) return;
    variantsKey = key;
    VARIANTS.forEach((v, i) => {
      variantOutputs[v.id] = generateZalgo(text, Object.assign({ seed: (state.seed + i + 1) >>> 0 }, v.opts));
      const el = strip.querySelector(`[data-variant-text="${v.id}"]`);
      if (el) el.textContent = variantOutputs[v.id];
    });
  }

  // ── Platform Fit Badges ─────────────────────────────────────────
  // Combining marks count toward character limits everywhere, so a
  // 10-char name can become 200+ chars of zalgo. Show at a glance
  // which platform budgets the current output still fits.
  function updatePlatformFit() {
    const wrap   = $('#platformFit');
    const badges = $('#fitBadges');
    if (!wrap || !badges) return;

    if (!state.output) {
      wrap.hidden = true;
      return;
    }

    wrap.hidden = false;
    let anyFail = false;
    badges.innerHTML = PLATFORM_LIMITS.map(p => {
      const len = platformLength(p, state.output, p.limit);
      const fits = len <= p.limit;
      if (!fits) anyFail = true;
      // A red badge is a button: it shrinks the effect until the output fits.
      return fits
        ? `<span class="fit-badge fit-yes" title="${len} / ${p.limit}">✓ ${i18n[p.labelKey]}</span>`
        : `<button type="button" class="fit-badge fit-no" data-fit="${p.id}" title="${p.id === 'x-post' ? '&gt; ' + p.limit : len + ' / ' + p.limit}">✕ ${i18n[p.labelKey]}</button>`;
    }).join('');
    const status = $('#fitStatus');
    if (status && !status.dataset.sticky) status.textContent = anyFail ? i18n.fitAction : '';
    if (status) delete status.dataset.sticky;
  }

  // X counts with its own weights (see xWeightedLength); the others count
  // the JavaScript string length, which is what their text boxes enforce.
  function platformLength(p, s, cap) {
    return p.id === 'x-post' ? xWeightedLength(s, cap) : s.length;
  }

  // Shrink the current effect to the largest setting that fits the limit:
  // cascade depth, per-zone amounts, or amplitude, then frequency as a last
  // resort. The seed is kept, so the result is the same look, only lighter.
  function fitTo(platformId) {
    const p = PLATFORM_LIMITS.find(x => x.id === platformId);
    const input = $('#mainInput');
    const text = input ? input.value.trim() : '';
    if (!p || !text) return;
    const measure = s => platformLength(p, s, p.limit);
    const label = i18n[p.labelKey];
    let ok = true;
    const saved = { amplitude: state.amplitude, frequency: state.frequency, zones: Object.assign({}, state.zones), depth: state.cascade.depth };

    if (state.cascade.enabled) {
      const d = fitValue(CASCADE_DEPTH.min, state.cascade.depth, p.limit,
        v => generateCascade(text, Object.assign({}, state.cascade, { depth: v })), measure);
      if (d == null) ok = false; else state.cascade.depth = d;
    } else if (state.zonesOn) {
      const base = Object.assign({}, state.zones);
      const top = Math.max(base.up, base.mid, base.down, 1);
      const scale = v => ({ up: Math.round(base.up * v / top), mid: Math.round(base.mid * v / top), down: Math.round(base.down * v / top) });
      const v = fitValue(0, top, p.limit, v => generateZalgo(text, classicOpts({ zones: scale(v) })), measure);
      if (v == null) ok = false; else state.zones = scale(v);
    } else {
      const a = fitValue(1, state.amplitude, p.limit, v => generateZalgo(text, classicOpts({ amplitude: v })), measure);
      if (a != null) {
        state.amplitude = a;
      } else {
        state.amplitude = 1;
        const f = fitValue(0, Math.round(state.frequency * 100), p.limit,
          v => generateZalgo(text, classicOpts({ amplitude: 1, frequency: v / 100 })), measure);
        if (f == null) ok = false; else state.frequency = f / 100;
      }
    }
    if (!ok) {
      // Nothing fits: leave the user's settings exactly as they were.
      state.amplitude = saved.amplitude;
      state.frequency = saved.frequency;
      state.zones = saved.zones;
      state.cascade.depth = saved.depth;
    } else {
      clearActivePreset();
    }
    syncControlsToState();
    runGenerate();
    const status = $('#fitStatus');
    if (status) {
      status.textContent = (ok ? i18n.fitDone : i18n.fitImpossible).replace('{platform}', label);
      status.dataset.sticky = '1';
      // The badge that was pressed is re-rendered, so keep keyboard focus
      // nearby instead of dropping it to the page.
      status.setAttribute('tabindex', '-1');
      try { status.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  // ── Build Decode Section ────────────────────────────────────────
  function buildDecode() {
    const container = $('#zalgoDecodeSection');
    if (!container) return;

    container.innerHTML = `
      <div class="decode-section" id="unzalgo">
        <div class="decode-header">
          <div class="control-label">
            <span class="icon">🔓</span> ${i18n.decodeTitle}
            ${tooltip(i18n.decodeTooltip)}
          </div>
          <div class="decode-meta">
            <span class="decode-removed" id="decodeRemoved" hidden></span>
            <button class="btn btn-copy" id="decodeCopyBtn" disabled>${i18n.decodeCopy}</button>
          </div>
        </div>
        <div class="decode-row">
          <textarea class="decode-input" id="decodeInput"
            placeholder="${i18n.decodePlaceholder}" rows="2"></textarea>
          <div class="decode-arrow">→</div>
          <div class="decode-output" id="decodeOutput">
            <span class="placeholder">${i18n.decodeOutputPlaceholder}</span>
          </div>
        </div>
      </div>
    `;
  }

  // ── Render / Update ─────────────────────────────────────────────
  function runGenerate() {
    const input = $('#mainInput');
    if (!input) return;

    const text = input.value.trim();
    if (!text) {
      state.output = '';
      updateOutput();
      return;
    }

    state.output = state.cascade.enabled
      ? generateCascade(text, state.cascade)
      : generateZalgo(text, classicOpts());
    updateOutput();
  }

  // The classic engine's options from state, with optional overrides. The
  // seed is always passed, so the same link gives the same marks.
  function classicOpts(over) {
    return Object.assign({
      charType:  state.charType,
      position:  state.position,
      shape:     state.shape,
      frequency: state.frequency,
      amplitude: state.amplitude,
      zones:     state.zonesOn ? state.zones : null,
      seed:      state.seed
    }, over || {});
  }

  // Sliders fire faster than a very long output can be rebuilt; coalesce
  // them so each frame renders the latest value once instead of queueing.
  let generateFrame = 0;
  function scheduleGenerate() {
    if (generateFrame) return;
    generateFrame = requestAnimationFrame(() => {
      generateFrame = 0;
      runGenerate();
    });
  }

  function updateOutput() {
    const body  = $('#outputBody');
    const chars = $('#outputCharCount');
    const btn   = $('#copyBtn');

    if (!body) return;

    if (state.output) {
      body.textContent = state.output;
      body.classList.remove('output-placeholder');
    } else {
      body.innerHTML = `<span class="output-placeholder">${i18n.outputPlaceholder}</span>`;
    }

    if (chars) chars.textContent = state.output.length + ' ' + i18n.outputChars;
    if (btn)   btn.disabled = !state.output;
    const gif = $('#gifBtn');
    if (gif && !gif.classList.contains('is-working')) gif.disabled = !state.output;
    const hint = $('#gifHint');
    if (hint) hint.hidden = !state.output;
    // A new output makes the last GIF's status and alt text stale.
    const gifResult = $('#gifResult');
    if (gifResult && gif && !gif.classList.contains('is-working')) gifResult.hidden = true;
    // The first output of the visit plays the label's glitch once, so the
    // button shows what it makes; after that it stays still until hovered.
    if (state.output && !gifIntroPlayed) {
      gifIntroPlayed = true;
      animateGifLabel(GIF_INTRO_MS);
    }

    // Cascade mode: clip the PREVIEW (never the copied string), keep the raw
    // stack out of accessible names, and hide Regenerate, which would do
    // nothing on a deterministic output.
    const cascadeLive = !!(state.cascade.enabled && state.output);
    body.classList.toggle('is-cascade', cascadeLive);
    body.classList.toggle('is-extreme', !!(state.extreme && !state.cascade.enabled && state.output));
    const regen = $('#regenBtn');
    if (regen) regen.hidden = state.cascade.enabled;
    if (cascadeLive) {
      const input = $('#mainInput');
      const plain = input ? input.value.trim() : '';
      body.setAttribute('role', 'img');
      body.setAttribute('aria-label', i18n.cascadeOutputLabel.replace('{text}', plain));
      if (btn) btn.setAttribute('aria-label', i18n.cascadeCopyLabel);
    } else {
      body.removeAttribute('role');
      body.removeAttribute('aria-label');
      if (btn) btn.removeAttribute('aria-label');
    }

    updatePlatformFit();
    updateVariants();
  }

  // ── Preset Handling ─────────────────────────────────────────────
  // Applying a preset updates state AND the visible controls in place
  // (no innerHTML rebuild, so slider/input listeners stay attached).
  function syncControlsToState() {
    const panel = $('#zalgoControlPanel');
    if (!panel) return;
    panel.querySelectorAll('.pill[data-group="charType"]').forEach(p =>
      p.classList.toggle('active', p.dataset.value === state.charType));
    panel.querySelectorAll('.pill[data-group="position"]').forEach(p =>
      p.classList.toggle('active', p.dataset.value === state.position));
    panel.querySelectorAll('.shape-option').forEach(s =>
      s.classList.toggle('active', s.dataset.shape === state.shape));
    const freqSlider = $('#frequencySlider');
    const freqValue  = $('#frequencyValue');
    if (freqSlider) freqSlider.value = state.frequency;
    if (freqValue)  freqValue.textContent = Math.round(state.frequency * 100) + '%';
    const ampSlider = $('#amplitudeSlider');
    const ampValue  = $('#amplitudeValue');
    if (ampSlider) {
      ampSlider.max = state.extreme ? AMPLITUDE_EXTREME.max : AMPLITUDE_CLASSIC.max;
      ampSlider.value = state.amplitude;
      ampSlider.setAttribute('aria-valuemax', ampSlider.max);
    }
    if (ampValue)  ampValue.textContent = state.amplitude;

    const group = $('#cascadeGroup');
    if (group) {
      group.hidden = !state.cascade.enabled;
      group.querySelectorAll('.pill[data-cascade]').forEach(p =>
        p.classList.toggle('active', p.dataset.value === String(state.cascade[p.dataset.cascade])));
      const depthSlider = $('#cascadeDepthSlider');
      const depthValue  = $('#cascadeDepthValue');
      if (depthSlider) depthSlider.value = state.cascade.depth;
      if (depthValue)  depthValue.textContent = state.cascade.depth;
    }
    setClassicControlsMuted(state.cascade.enabled);
    syncZonesUi();
  }

  function setActivePreset(id) {
    state.preset = id;
    const panel = $('#zalgoControlPanel');
    if (!panel) return;
    panel.querySelectorAll('.preset-option').forEach(b =>
      b.classList.toggle('active', b.dataset.preset === id));
  }

  // Any manual tweak means the user has left the preset
  function clearActivePreset() {
    if (state.preset) setActivePreset(null);
  }

  // ── Event Binding ───────────────────────────────────────────────
  function bindEvents() {
    const panel = $('#zalgoControlPanel');

    // Pill buttons (characters + position)
    panel.addEventListener('click', (e) => {
      // Preset buttons
      const presetBtn = e.target.closest('.preset-option[data-preset]');
      if (presetBtn) {
        const preset = presetList().find(p => p.id === presetBtn.dataset.preset);
        if (preset) {
          if (preset.cascade) {
            state.cascade.enabled = true;
            // The plain Thai Cascade preset returns to the classic spike;
            // Post Invader sets its own carrier, placement and depth.
            Object.assign(state.cascade, preset.cascadeSettings ||
              { anchor: 'thai', placement: 'prefix', depth: CASCADE_DEPTH.default, mark: CASCADE_DEFAULT_MARK });
          } else {
            state.cascade.enabled = false;
            state.zonesOn = false;
            state.extreme = !!preset.extreme;
            Object.assign(state, preset.settings);
            state.amplitude = clampAmplitude(state.amplitude, state.extreme);
          }
          setActivePreset(preset.id);
          syncControlsToState();
          runGenerate();
          trackPreset(preset);
        }
        return;
      }

      // Cascade pills (placement / mark / carrier). The cascade preset stays
      // active: it is the mode, and these are its settings.
      const cascadePill = e.target.closest('.pill[data-cascade]');
      if (cascadePill) {
        const group = cascadePill.dataset.cascade;
        state.cascade[group] = cascadePill.dataset.value;
        panel.querySelectorAll(`.pill[data-cascade="${group}"]`).forEach(p =>
          p.classList.toggle('active', p === cascadePill));
        runGenerate();
        return;
      }

      const pill = e.target.closest('.pill[data-group]');
      if (pill) {
        const group = pill.dataset.group;
        const value = pill.dataset.value;
        state[group] = value;

        // Update active class
        panel.querySelectorAll(`.pill[data-group="${group}"]`).forEach(p => p.classList.remove('active'));
        pill.classList.add('active');

        clearActivePreset();
        runGenerate();
        return;
      }

      // Shape buttons
      const shapeBtn = e.target.closest('.shape-option[data-shape]');
      if (shapeBtn) {
        state.shape = shapeBtn.dataset.shape;
        panel.querySelectorAll('.shape-option').forEach(s => s.classList.remove('active'));
        shapeBtn.classList.add('active');
        clearActivePreset();
        runGenerate();
      }
    });

    // Tooltips: tap/click to toggle (hover still works via CSS).
    // One listener on document handles all tooltip triggers, including
    // ones injected later, and closes any open tooltip on outside tap.
    document.addEventListener('click', (e) => {
      const trigger = e.target.closest('.tooltip-trigger');
      document.querySelectorAll('.tooltip-trigger.open').forEach(t => {
        if (t !== trigger) t.classList.remove('open');
      });
      if (trigger) trigger.classList.toggle('open');
    });

    // Frequency slider
    const freqSlider = $('#frequencySlider');
    const freqValue  = $('#frequencyValue');
    if (freqSlider) {
      freqSlider.addEventListener('input', () => {
        state.frequency = parseFloat(freqSlider.value);
        freqValue.textContent = Math.round(state.frequency * 100) + '%';
        scheduleGenerate();
      });
    }

    // Amplitude slider
    const ampSlider = $('#amplitudeSlider');
    const ampValue  = $('#amplitudeValue');
    if (ampSlider) {
      ampSlider.addEventListener('input', () => {
        state.amplitude = clampAmplitude(ampSlider.value, state.extreme);
        ampValue.textContent = state.amplitude;
        scheduleGenerate();
      });
    }

    // Amount per zone: toggle and the three sliders
    const zonesToggle = $('#zonesToggle');
    if (zonesToggle) {
      zonesToggle.addEventListener('change', () => {
        state.zonesOn = zonesToggle.checked;
        clearActivePreset();
        syncZonesUi();
        runGenerate();
      });
    }
    panel.querySelectorAll('.zone-slider').forEach(s => {
      s.addEventListener('input', () => {
        state.zones[s.dataset.zone] = clampZone(s.value, state.extreme);
        const v = $('#zone-' + s.dataset.zone + '-value');
        if (v) v.textContent = state.zones[s.dataset.zone];
        clearActivePreset();
        scheduleGenerate();
      });
    });

    // Fit badges: a red one shrinks the effect to that platform's limit
    const fitBadges = $('#fitBadges');
    if (fitBadges) {
      fitBadges.addEventListener('click', (e) => {
        const b = e.target.closest('[data-fit]');
        if (b) fitTo(b.dataset.fit);
      });
    }

    // Animated GIF: the encoder loads on first use, so the page pays nothing
    // for it until someone asks for a GIF.
    const gifBtn = $('#gifBtn');
    if (gifBtn) {
      gifBtn.addEventListener('click', () => makeGif('button'));
      const replay = () => {
        if (gifRefocusing) { gifRefocusing = false; return; }
        if (!gifBtn.disabled) animateGifLabel(GIF_INTRO_MS);
      };
      gifBtn.addEventListener('mouseenter', replay);
      gifBtn.addEventListener('focus', replay);
      gifBtn.addEventListener('mouseleave', () => { if (gifLabelTimer) stillGifLabel(); });
      gifBtn.addEventListener('blur', () => { if (gifLabelTimer) stillGifLabel(); });
    }
    const gifHintBtn = $('#gifHintBtn');
    if (gifHintBtn) gifHintBtn.addEventListener('click', () => makeGif('hint'));
    const gifAltCopy = $('#gifAltCopy');
    if (gifAltCopy) {
      gifAltCopy.addEventListener('click', () => {
        const alt = $('#gifAlt');
        const text = alt ? alt.textContent : '';
        if (!text) return;
        // Same contract as every other copy here; the alt text is not counted
        // (it never was). A refused copy now says so instead of doing nothing.
        writeClipboard(text).then(() => {
          gifAltCopy.textContent = i18n.btnCopied;
          if (window.UltraTextGen && window.UltraTextGen.announce) window.UltraTextGen.announce(i18n.btnCopied);
          setTimeout(() => { gifAltCopy.textContent = i18n.btnCopyAlt; }, 1500);
        }, () => {
          gifAltCopy.textContent = COPY_STR.failed;
          if (window.UltraTextGen && window.UltraTextGen.announce) window.UltraTextGen.announce(COPY_STR.failed);
          setTimeout(() => { gifAltCopy.textContent = i18n.btnCopyAlt; }, 1500);
        });
      });
    }

    // Cascade depth slider
    const depthSlider = $('#cascadeDepthSlider');
    const depthValue  = $('#cascadeDepthValue');
    if (depthSlider) {
      depthSlider.addEventListener('input', () => {
        state.cascade.depth = clampDepth(depthSlider.value);
        if (depthValue) depthValue.textContent = state.cascade.depth;
        scheduleGenerate();
      });
    }

    // Text input
    const mainInput  = $('#mainInput');
    const charCount  = $('#charCount');
    if (mainInput) {
      // The page opens with a sample already converted; the first tap selects
      // it, so typing replaces it in one step instead of clear-then-type.
      // A tap can move the caret after focus and undo the selection, so the
      // first edit also replaces the untouched sample outright.
      const sample = mainInput.defaultValue;
      let sampleUntouched = !!sample && mainInput.value === sample;
      mainInput.addEventListener('focus', () => {
        if (sampleUntouched && mainInput.value === sample) {
          // Re-checked when the timer fires: a keystroke that lands first
          // (a slow phone, a fast typist) must not be selected and then
          // overwritten by the next one.
          setTimeout(() => {
            if (!sampleUntouched || mainInput.value !== sample) return;
            try { mainInput.select(); } catch (e) { /* ignore */ }
          }, 0);
        }
      }, { once: true });
      // The first edit replaces the untouched sample. It used to clear the
      // box inside beforeinput and let the browser insert the keystroke, which
      // lost that keystroke in WebKit (always) and in Chromium (after the
      // focus handler selected the sample): both had planned the insertion
      // against the old text, so "zalgo" arrived as "algo" (2026-11-08 audit).
      // Now the browser inserts as it normally would, and the sample is taken
      // out of the result afterwards: if the edit was a pure insertion into
      // the untouched sample (typing, paste, drop, an IME commit), only the
      // inserted text stays. Any other first edit (deleting a letter of the
      // sample, replacing a selection) is left exactly as the browser made it.
      function takeOverSample() {
        if (!sampleUntouched) return;
        const v = mainInput.value;
        if (v === sample) return;
        sampleUntouched = false;
        let head = 0;
        while (head < sample.length && head < v.length && v[head] === sample[head]) head++;
        let tail = 0;
        while (tail < sample.length - head && tail < v.length - head &&
               v[v.length - 1 - tail] === sample[sample.length - 1 - tail]) tail++;
        if (head + tail === sample.length) mainInput.value = v.slice(head, v.length - tail);
      }
      function onEdit() {
        if (mainInput.value.length > 500) {
          mainInput.value = mainInput.value.slice(0, 500);
        }
        if (charCount) charCount.textContent = mainInput.value.length;
        runGenerate();
      }
      mainInput.addEventListener('input', (e) => {
        // Never rewrite the box mid-composition: the IME owns it until it commits.
        if (!e.isComposing) takeOverSample();
        onEdit();
      });
      mainInput.addEventListener('compositionend', () => {
        if (!sampleUntouched) return;
        takeOverSample();
        onEdit();
      });
    }

    // Copy button
    const copyBtn = $('#copyBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        if (state.output) copyToClipboard(state.output, copyBtn, i18n.btnCopy);
      });
    }

    // Regenerate button
    const regenBtn = $('#regenBtn');
    if (regenBtn) {
      regenBtn.addEventListener('click', () => {
        state.seed = newSeed();
        runGenerate();
      });
    }

    // Variant strip copy buttons (delegated — strip is rebuilt per input)
    const variantStrip = $('#variantStrip');
    if (variantStrip) {
      variantStrip.addEventListener('click', (e) => {
        const copyBtnEl = e.target.closest('[data-variant-copy]');
        if (!copyBtnEl) return;
        const text = variantOutputs[copyBtnEl.dataset.variantCopy];
        if (text) copyToClipboard(text, copyBtnEl, i18n.btnCopy);
      });
    }

    // Decode input
    const decodeInput   = $('#decodeInput');
    const decodeOutput  = $('#decodeOutput');
    const decodeCopyBtn = $('#decodeCopyBtn');
    const decodeRemoved = $('#decodeRemoved');
    let decodedText = '';
    if (decodeInput && decodeOutput) {
      decodeInput.addEventListener('input', () => {
        const raw = decodeInput.value;
        const clean = decodeZalgo(raw);
        decodedText = clean;
        if (clean) {
          decodeOutput.textContent = clean;
          decodeOutput.classList.remove('placeholder');
        } else {
          decodeOutput.innerHTML = `<span class="placeholder">${i18n.decodeOutputPlaceholder}</span>`;
        }
        if (decodeCopyBtn) decodeCopyBtn.disabled = !clean;
        if (decodeRemoved) {
          const removed = raw.length - clean.length;
          decodeRemoved.hidden = removed <= 0;
          decodeRemoved.textContent = removed + ' ' + i18n.decodeRemoved;
        }
      });
    }
    if (decodeCopyBtn) {
      decodeCopyBtn.addEventListener('click', () => {
        if (decodedText) copyToClipboard(decodedText, decodeCopyBtn, i18n.decodeCopy);
      });
    }

    // One-click copy for the static "copy & paste examples" gallery.
    // Cards live in page HTML (indexable), the behaviour lives here.
    document.querySelectorAll('.zx-example').forEach(card => {
      const copyCard = () => {
        const textEl = card.querySelector('.zx-text');
        const btnEl  = card.querySelector('.zx-copy');
        if (textEl) copyToClipboard(textEl.textContent, btnEl, i18n.btnCopy);
      };
      card.addEventListener('click', copyCard);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          copyCard();
        }
      });
    });
  }

  // ── Animated GIF ────────────────────────────────────────────────
  // Frames are real outputs: classic zalgo re-rolls its marks each frame (a
  // flicker), a cascade grows from short to its full depth. Rendering and
  // encoding happen in the browser (zalgo-gif.js); nothing is uploaded.
  let gifLoader = null;
  function loadGifModule() {
    if (window.UTGZalgoGif) return Promise.resolve(window.UTGZalgoGif);
    if (!gifLoader) {
      gifLoader = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/usecase/zalgo-text/zalgo-gif.js';
        s.onload = () => (window.UTGZalgoGif ? resolve(window.UTGZalgoGif) : reject(new Error('gif module missing')));
        s.onerror = () => { gifLoader = null; reject(new Error('gif module failed to load')); };
        document.head.appendChild(s);
      });
    }
    return gifLoader;
  }

  function gifFrames() {
    const input = $('#mainInput');
    const text = input ? input.value.trim() : '';
    if (!text) return [];
    if (state.cascade.enabled) {
      const full = state.cascade.depth;
      const steps = 10;
      const frames = [];
      for (let k = 1; k <= steps; k++) {
        const d = Math.max(CASCADE_DEPTH.min, Math.round(full * k / steps));
        frames.push(generateCascade(text, Object.assign({}, state.cascade, { depth: d })));
      }
      return frames;
    }
    const frames = [];
    for (let k = 0; k < 8; k++) frames.push(generateZalgo(text, classicOpts({ seed: (state.seed + k * 7919) >>> 0 })));
    return frames;
  }

  // ── The GIF button's label glitches like the file it makes ──────
  // A short loop on the first output of the visit, and again while the
  // button is hovered or focused, capped at GIF_INTRO_MS so nothing moves
  // on its own for more than five seconds (WCAG 2.2.2). Reduced-motion
  // visitors only ever see one still, glitched frame. The glitched text is
  // aria-hidden; the button's name stays gifLabel.
  const GIF_INTRO_MS = 4000;
  const GIF_FRAME_MS = 140;
  // The "New" tag comes off on its own on this date. It is part of the
  // design register #128 measures, so the date is fixed, not open-ended.
  const GIF_NEW_UNTIL = Date.UTC(2026, 10, 15); // 2026-11-15
  let gifIntroPlayed = false;
  let gifLabelTimer = null;
  let gifLabelSeed = 1;
  let gifLabelDrawn = false;
  let gifRefocusing = false;  // focus we restore after a GIF is not a hover

  function gifIsNew() { return Date.now() < GIF_NEW_UNTIL; }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function glitchLabelFrame() {
    const el = $('#gifGlitch');
    if (!el) return;
    gifLabelSeed = (gifLabelSeed + 7919) >>> 0;
    gifLabelDrawn = true;
    el.textContent = generateZalgo(i18n.btnGif, {
      charType: 'all', position: 'up-down', shape: 'uniform',
      frequency: 0.6, amplitude: 1, seed: gifLabelSeed
    });
  }

  function stillGifLabel() {
    if (gifLabelTimer) { clearInterval(gifLabelTimer); gifLabelTimer = null; }
    glitchLabelFrame();
  }

  function animateGifLabel(ms) {
    const btn = $('#gifBtn');
    if (!btn || btn.classList.contains('is-working')) return;
    // Reduced motion: draw the still frame once and never swap it, not even
    // on hover; a new frame per hover would be motion by another name.
    if (reducedMotion()) { if (!gifLabelDrawn) stillGifLabel(); return; }
    if (gifLabelTimer) clearInterval(gifLabelTimer);
    const stopAt = Date.now() + ms;
    glitchLabelFrame();
    gifLabelTimer = setInterval(() => {
      if (Date.now() >= stopAt || document.hidden) stillGifLabel();
      else glitchLabelFrame();
    }, GIF_FRAME_MS);
  }

  function gifMode() {
    return state.cascade.enabled ? 'cascade' : (state.extreme ? 'extreme' : 'classic');
  }

  // Both entry points (the header button and the line under the output)
  // run this. `entry` says which one was pressed, so #128 can tell them apart.
  function makeGif(entry) {
    const frames = gifFrames();
    if (!frames.length) return;
    const btns = [$('#gifBtn'), $('#gifHintBtn')].filter(Boolean);
    if (btns.some(b => b.classList.contains('is-working'))) return;
    const pressed = entry === 'hint' ? $('#gifHintBtn') : $('#gifBtn');
    const label = $('#gifGlitch');
    stillGifLabel();
    btns.forEach(b => { b.disabled = true; b.classList.add('is-working'); });
    if (label) label.textContent = i18n.gifWorking;

    const result = $('#gifResult');
    const status = $('#gifStatus');
    const alt = $('#gifAlt');
    const altCopy = $('#gifAltCopy');
    if (result) result.hidden = false;
    if (status) status.textContent = i18n.gifWorking;
    if (alt) alt.textContent = '';
    if (altCopy) altCopy.hidden = true;

    const mode = gifMode();
    const t0 = Date.now();
    // The alt text describes the frames captured now, not whatever is typed
    // by the time the file is ready.
    const input0 = $('#mainInput');
    const plain = input0 ? input0.value.trim() : '';
    trackGif({ stage: 'attempt', mode, frames: frames.length, entry });

    const done = (text) => {
      btns.forEach(b => { b.classList.remove('is-working'); b.disabled = !state.output; });
      if (label) label.textContent = i18n.btnGif;
      stillGifLabel();
      if (status) status.textContent = text;
      if (result && !text) result.hidden = true;
      // Disabling the pressed button dropped focus to <body>; put it back.
      if (pressed && !pressed.disabled && document.activeElement === document.body) {
        gifRefocusing = pressed.id === 'gifBtn';
        pressed.focus();
      }
    };

    let ms = 0;
    let completed = false;
    loadGifModule()
      .then(G => G.make(frames, { delay: state.cascade.enabled ? 12 : 14, holdLast: state.cascade.enabled ? 120 : 0 }))
      .then(blob => gifSize(blob).then(size => {
        ms = Date.now() - t0;
        trackGif({ stage: 'complete', mode, frames: frames.length, entry, ms, bytes: blob.size, w: size.w, h: size.h });
        completed = true;
        return deliverGif(blob);
      }))
      .then(outcome => {
        if (alt) alt.textContent = i18n.gifAltText.replace('{text}', plain);
        if (altCopy) altCopy.hidden = !plain;
        done(outcome === 'native' ? i18n.gifShared : (outcome === 'aborted' ? '' : i18n.gifSaved));
      })
      .catch(() => {
        // A delivery error after the file was made is not an encode failure.
        if (!completed) trackGif({ stage: 'fail', mode, frames: frames.length, entry, ms: Date.now() - t0 });
        done(i18n.gifFailed);
      });
  }

  // Width and height from the GIF's own logical screen descriptor.
  function gifSize(blob) {
    if (!blob || !blob.slice || !blob.slice(0, 10).arrayBuffer) return Promise.resolve({ w: null, h: null });
    return blob.slice(0, 10).arrayBuffer().then(buf => {
      const v = new DataView(buf);
      return { w: v.getUint16(6, true), h: v.getUint16(8, true) };
    }).catch(() => ({ w: null, h: null }));
  }

  // Hand the file to the OS share sheet where the browser can share files
  // (phones, mostly) and download it everywhere else. The share core writes
  // the share event; the page link rides along as text.
  function deliverGif(blob) {
    const UTG = window.UltraTextGen;
    if (UTG && UTG.shareImageBlob) {
      return UTG.shareImageBlob(blob, {
        filename: 'zalgo-text.gif',
        title: document.title,
        text: shareLink(),
        surface: 'zalgo',
        itemType: 'gif',
        format: 'gif'
      });
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'zalgo-text.gif';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return Promise.resolve('downloaded');
  }

  // zalgo_gif carries every parameter on every stage (null where it does not
  // apply), because GTM's data layer keeps the last value of a key: a
  // `gif_ms` left over from one GIF would otherwise ride on the next attempt.
  // Never the typed text.
  function trackGif(d) {
    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: 'zalgo_gif',
        gif_stage: d.stage,
        gif_entry: d.entry || null,
        zalgo_mode: d.mode,
        zalgo_frames: d.frames,
        gif_ms: d.ms != null ? d.ms : null,
        gif_bytes: d.bytes != null ? d.bytes : null,
        gif_w: d.w != null ? d.w : null,
        gif_h: d.h != null ? d.h : null,
        zalgo_source_path: window.location.pathname
      });
    } catch (e) { /* analytics must never break the generator */ }
  }

  // Preset selection telemetry: dataLayer -> GTM -> GA4, same shape as
  // header.js's cta_click. Exists so the cascade and extreme modes have a
  // measurable adoption number for their readout (the one thing the
  // game-name checker retro found genuinely missing was instrumentation).
  function trackPreset(preset) {
    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: 'zalgo_preset',
        zalgo_preset: preset.id,
        zalgo_mode: preset.cascade ? 'cascade' : (preset.extreme ? 'extreme' : 'classic'),
        zalgo_source_path: window.location.pathname
      });
    } catch (e) { /* analytics must never break the generator */ }
  }

  // The word a Copy button shows when nothing reached the clipboard. English
  // lives here; every other language is copied from locales/<lang>.json
  // (ui.copyButtons.failed) by `npm run sync:explorer-strings`, and
  // `check:explorer-strings` fails when they drift. One entry per language
  // with a zalgo page. Never hand-author an entry.
  const UI_STRINGS = {
    en: {
      failed: "✗ Failed"
    },
    de: {
      failed: "✗ Fehlgeschlagen"
    },
    es: {
      failed: "✗ Falló"
    },
    fr: {
      failed: "✗ Échec"
    },
    id: {
      failed: "✗ Gagal"
    },
    it: {
      failed: "✗ Errore"
    },
    ko: {
      failed: "✗ 실패"
    },
    nl: {
      failed: "✗ Mislukt"
    },
    pl: {
      failed: "✗ Błąd"
    },
    pt: {
      failed: "✗ Falhou"
    },
    ru: {
      failed: "✗ Ошибка"
    },
    tr: {
      failed: "✗ Başarısız"
    },
    vi: {
      failed: "✗ Thất bại"
    }
  };
  const COPY_STR = UI_STRINGS[(document.documentElement.lang || 'en').slice(0, 2).toLowerCase()] || UI_STRINGS.en;

  // Resolves only when the text reached the clipboard; rejects when nothing
  // did. The zalgo pages load script.js, whose UltraTextGen.writeClipboard has
  // that contract and marks its fallback's native "copy" event so script.js's
  // manual-copy listener cannot count it a second time. The local copy is the
  // same contract for a page that loads this file without script.js.
  function writeClipboard(text) {
    const ns = window.UltraTextGen;
    if (ns && typeof ns.writeClipboard === 'function') return ns.writeClipboard(text);
    const legacy = () => {
      const focused = document.activeElement;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'absolute';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = !!document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (focused && typeof focused.focus === 'function') focused.focus();
      return ok ? Promise.resolve() : Promise.reject(new Error('copy refused'));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(legacy);
    return legacy();
  }

  // Shared clipboard helper with button feedback. "Copied" and the copy_text
  // row only once the clipboard has the text; the failed word otherwise, and
  // no row (2026-11-24: a refused copy said "Copied" and was counted).
  function copyToClipboard(text, btn, idleLabel) {
    const show = (label, ok) => {
      if (!btn) return;
      btn.textContent = label;
      if (window.UltraTextGen && window.UltraTextGen.announce) window.UltraTextGen.announce(label);
      btn.classList.toggle('copied', ok);
      btn.classList.toggle('copy-failed', !ok);
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => {
        btn.textContent = idleLabel;
        btn.classList.remove('copied', 'copy-failed');
      }, 1500);
    };
    writeClipboard(text).then(() => {
      // Every copy on this page funnels through here, so this is the one
      // place it is counted. "button" carries no copy_item: the text is
      // generated from what the visitor typed.
      if (window.UltraTextGen && window.UltraTextGen.trackCopy) {
        window.UltraTextGen.trackCopy('button', text);
      } else {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'copy_text', copy_method: 'button' });
      }
      show(i18n.btnCopied, true);
    }, () => show(COPY_STR.failed, false));
  }

  // ── URL State Sync ──────────────────────────────────────────────
  // Typed text stays on the device (2026-11-08, the rule script.js adopted on
  // 2026-11-07). The address bar keeps the settings and the seed; the text
  // enters a URL only in a link the visitor shares (shareLink). A draft
  // survives reload and Back in this tab through sessionStorage and dies with
  // the tab, as the URL copy did. An inbound ?text= link still opens filled,
  // and its ?text= stays in the bar only while the box still shows that text.
  const DRAFT_KEY = 'utg_draft:' + window.location.pathname;
  let inboundText = null;

  function loadFromURL() {
    const params = new URLSearchParams(window.location.search);
    const input = $('#mainInput');
    let text = null;
    if (params.has('text')) {
      text = params.get('text').slice(0, 500);
      inboundText = text;
    } else {
      try { text = sessionStorage.getItem(DRAFT_KEY); } catch (err) { text = null; }
    }
    if (text !== null && input) {
      input.value = text.slice(0, 500);
      const charCount = $('#charCount');
      if (charCount) charCount.textContent = input.value.length;
    }
    if (params.has('chars'))     state.charType  = params.get('chars');
    if (params.has('pos'))       state.position  = params.get('pos');
    if (params.has('shape'))     state.shape     = params.get('shape');
    if (params.has('freq'))      state.frequency = parseFloat(params.get('freq'));
    if (extremeAvailable && params.get('extreme') === '1') {
      state.extreme = true;
      state.preset = 'extreme';
    }
    // The amplitude clamp follows the mode: an old link with amp=500 used to
    // generate 500 marks per letter; now it is 20, or 100 in extreme mode.
    if (params.has('amp'))       state.amplitude = clampAmplitude(params.get('amp'), state.extreme);
    // Cascade settings round-trip only where the mode exists; a locale page
    // that has not opted in ignores them rather than half-rendering the mode.
    if (cascadeAvailable && params.get('cascade') === '1') {
      state.cascade.enabled = true;
      state.preset = 'cascade';
      if (params.has('depth')) state.cascade.depth = clampDepth(params.get('depth'));
      if (CASCADE_PLACEMENTS.indexOf(params.get('place')) !== -1)        state.cascade.placement = params.get('place');
      if (CASCADE_MARKS.some(m => m.id === params.get('mark')))          state.cascade.mark      = params.get('mark');
      if (CASCADE_ANCHORS.indexOf(params.get('anchor')) !== -1)          state.cascade.anchor    = params.get('anchor');
      // A kaomoji carrier is the Post Invader preset's signature.
      if (state.cascade.anchor === 'kaomoji') state.preset = 'invader';
    }
    // The seed makes a shared link reproduce the exact marks, not just the
    // settings. Base 36 keeps the link short.
    if (params.has('seed')) {
      const s = parseInt(params.get('seed'), 36);
      if (Number.isFinite(s) && s > 0) state.seed = s >>> 0;
    }
    if (params.get('zones') === '1') {
      state.zonesOn = true;
      state.preset = null;
      ['up', 'mid', 'down'].forEach(z => {
        const k = 'z' + z.charAt(0);
        if (params.has(k)) state.zones[z] = clampZone(params.get(k), state.extreme);
      });
    }
    if (params.has('variant') && VARIANTS.some(v => v.id === params.get('variant'))) {
      sharedVariant = params.get('variant');
    }
  }

  // The page's state as query params, one definition for the address bar
  // and for share links. withText is true only for a share link.
  function stateParams(withText) {
    const input = $('#mainInput');
    const value = input ? input.value : '';
    const params = new URLSearchParams();
    if (value && (withText || value === inboundText)) params.set('text', value);
    if (state.charType  !== 'all')         params.set('chars', state.charType);
    if (state.position  !== 'all')         params.set('pos',   state.position);
    if (state.shape     !== 'uniform')     params.set('shape', state.shape);
    if (state.frequency !== 0.8)           params.set('freq',  state.frequency);
    if (state.amplitude !== 5)             params.set('amp',   state.amplitude);
    if (state.extreme && !state.cascade.enabled) params.set('extreme', '1');
    if (state.zonesOn && !state.cascade.enabled) {
      params.set('zones', '1');
      params.set('zu', state.zones.up);
      params.set('zm', state.zones.mid);
      params.set('zd', state.zones.down);
    }
    if (!state.cascade.enabled) params.set('seed', state.seed.toString(36));
    if (state.cascade.enabled) {
      params.set('cascade', '1');
      if (state.cascade.depth !== CASCADE_DEPTH.default)  params.set('depth',  state.cascade.depth);
      if (state.cascade.placement !== 'prefix')           params.set('place',  state.cascade.placement);
      if (state.cascade.mark !== CASCADE_DEFAULT_MARK)    params.set('mark',   state.cascade.mark);
      if (state.cascade.anchor !== 'thai')                params.set('anchor', state.cascade.anchor);
    }

    return params;
  }

  // The exact-state link a share carries: text, settings and seed.
  function shareLink() {
    const qs = stateParams(true).toString();
    return window.location.origin + window.location.pathname + (qs ? '?' + qs : '');
  }

  function persistDraft() {
    const input = $('#mainInput');
    if (!input) return;
    try {
      if (input.value) sessionStorage.setItem(DRAFT_KEY, input.value);
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch (err) { /* storage blocked: the draft does not survive a reload */ }
    if (input.value !== inboundText) inboundText = null;
  }

  function syncToURL() {
    if (!$('#mainInput')) return;
    persistDraft();
    const qs = stateParams(false).toString();
    const url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash;
    window.history.replaceState(null, '', url);
  }

  // Debounced URL sync
  let syncTimer = null;
  const origRunGenerate = runGenerate;
  // Monkey-patch to add URL sync after every generate
  const wrappedRunGenerate = function () {
    origRunGenerate();
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncToURL, 300);
  };

  // ── Init ────────────────────────────────────────────────────────
  // ── Result sharing ──────────────────────────────────────────────
  // The shared UltraTextGen core (script.js, loaded headless on this page)
  // owns the act of sharing; this block only builds the buttons and keeps
  // their creation-state datasets current. The share link is the page's exact
  // state (shareLink above: text, settings, seed), stamped via
  // data-share-url, which the delegated handlers prefer over composing
  // ?q=&style=. The address bar no longer carries the text (2026-11-08).
  let sharedVariant = null;

  function syncShareState() {
    const UTG = window.UltraTextGen;
    if (!UTG || !UTG.buildShareActions) return;
    const input = $('#mainInput');
    const q = input ? input.value.trim() : '';

    const stamp = (row, text, url) => {
      if (!row) return;
      row.querySelectorAll('.share-result-btn, .share-image-btn').forEach(btn => {
        btn.dataset.shareText = text || '';
        btn.dataset.shareQ = q;
        btn.dataset.shareUrl = url;
        btn.disabled = !text;
      });
    };

    // The exact-state link. stateParams never carries an incoming variant
    // marker, so a recipient re-sharing a variant does not stack params.
    const base = shareLink();
    stamp($('#zalgoShareRow'), state.output, base);
    VARIANTS.forEach(v => {
      const row = document.querySelector('[data-variant-share="' + v.id + '"]');
      const url = base + (base.indexOf('?') === -1 ? '?' : '&') + 'variant=' + v.id;
      stamp(row, variantOutputs[v.id] || '', url);
    });
  }

  function wireShare() {
    const UTG = window.UltraTextGen;
    if (!UTG || !UTG.buildShareActions) return;

    // Main output: the pair rides under the output panel.
    const outputSection = document.querySelector('#zalgoOutputSection .output-section');
    if (outputSection && !$('#zalgoShareRow')) {
      const row = UTG.buildShareActions({ styleId: 'zalgo', name: 'Zalgo', disabled: !state.output, surface: 'zalgo' });
      row.id = 'zalgoShareRow';
      row.classList.add('zalgo-share-row');
      outputSection.appendChild(row);
    }


    // One compact pair per fixed-flavour variant row.
    VARIANTS.forEach(v => {
      const varRow = document.querySelector('.variant-row[data-variant="' + v.id + '"]');
      if (!varRow || varRow.querySelector('.result-share-row')) return;
      const pair = UTG.buildShareActions({ styleId: 'zalgo-' + v.id, name: i18n[v.labelKey] || v.id, disabled: true, surface: 'zalgo' });
      pair.setAttribute('data-variant-share', v.id);
      varRow.appendChild(pair);
    });
    // Every button on this page names it as its surface (passed to
    // buildShareActions above). Until 2026-11-01 only the image button did,
    // and the link share read "generator" to keep #112's series continuous;
    // share_surface changed definition for every lane that day (register
    // #112), so the link share says zalgo too. #128's comparator is unchanged:
    // it reads the PNG card by share_method image / image_download and
    // share_item_type style, which the link rows (native / link_copy) are not.

    syncShareState();

    // A shared variant link scrolls to and pulses its row once.
    if (sharedVariant) {
      const target = document.querySelector('.variant-row[data-variant="' + sharedVariant + '"]');
      sharedVariant = null; // wireShare can run twice (DOMContentLoaded + load)
      if (target) {
        target.classList.add('variant-shared');
        setTimeout(() => {
          if (target.scrollIntoView) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 300);
      }
    }
  }

  function init() {
    const panel = $('#zalgoControlPanel');
    if (!panel) return;
    cascadeAvailable = !!(panel && panel.hasAttribute('data-cascade'));
    extremeAvailable = !!(panel && panel.hasAttribute('data-extreme'));
    loadFromURL();
    buildControls();
    buildOutput();
    buildDecode();
    bindEvents();
    // A cascade restored from the URL needs the classic controls muted and
    // the cascade group shown; buildControls only knows the pill states.
    syncControlsToState();

    // Override runGenerate calls to also sync URL
    // Re-bind slider & input events to use URL-syncing version
    const freqSlider = $('#frequencySlider');
    const ampSlider  = $('#amplitudeSlider');
    const mainInput  = $('#mainInput');
    const regenBtn   = $('#regenBtn');

    // We need to re-wrap because bindEvents already attached listeners.
    // Instead, we hook into the state update to sync URL separately.
    // Use a MutationObserver-style approach: just observe output changes.
    const observer = new MutationObserver(() => {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => { syncToURL(); syncShareState(); }, 300);
    });
    const outputBody = $('#outputBody');
    if (outputBody) {
      observer.observe(outputBody, { childList: true, characterData: true, subtree: true });
    }

    // Initial generate
    runGenerate();

    // The share core arrives with the deferred script.js; this file runs at
    // parse time, so wire the buttons once the deferred scripts have run.
    if (document.readyState === 'loading' || document.readyState === 'interactive') {
      window.addEventListener('load', wireShare);
      document.addEventListener('DOMContentLoaded', wireShare);
    } else {
      wireShare();
    }
  }

  // ── Boot ────────────────────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
