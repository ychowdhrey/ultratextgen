#!/usr/bin/env node
/*
 * build-pwa-icons.js: render the installed-app icons from one SVG source.
 *
 *   node scripts/build-pwa-icons.js --write             # write every assets/pwa/ output
 *   node scripts/build-pwa-icons.js --only <file>[,...] # write only these outputs
 *   node scripts/build-pwa-icons.js                     # dry run: list what --write would write
 *   node scripts/build-pwa-icons.js --check             # 0 when every output is sound, 1 when one is not
 *   node scripts/build-pwa-icons.js --check --dir <dir> # the same check on another directory
 *
 * A bare run writes nothing. Two Chromium builds encode the same drawing
 * differently, so a render on another machine rewrites every PNG with
 * different bytes and no visible change: write only what you mean to change.
 *
 * The icons recreate logo.png (a white "U" on the --accent-purple -> --accent-blue
 * gradient) as vector art, so every size is drawn, not upscaled from the 180px
 * PNG. Rendering goes through headless Chromium (the playwright devDependency),
 * the same native SVG/Canvas path the site uses for visual output: no image
 * library is involved.
 *
 * Outputs (the icons and maskables are listed in the web app manifests, icon-192
 * and the badge are shown by sw.js, and apple-touch-icon.png is linked by the
 * return module on the pages where it runs; nothing else references it):
 *   icon-192.png, icon-512.png           purpose "any": rounded square, transparent corners
 *   maskable-192.png, maskable-512.png   purpose "maskable": full-bleed, glyph inside the 80% safe zone
 *   apple-touch-icon.png                 180x180, opaque and full-bleed, from the maskable source:
 *                                        iOS rounds the corners itself and fills transparent pixels
 *                                        with black. The root /apple-touch-icon.png is a separate file
 *                                        and is left as it is.
 *   badge-96.png                         monochrome white glyph for the Android notification badge
 *   icon.svg                             the "any" source, kept beside its renders
 *
 * --check needs no browser. It decodes every PNG (signature, chunk CRCs, the
 * zlib stream, scanline filters) and asserts what the platforms rely on: the
 * size, transparent corners on the "any" icons and the badge, every pixel
 * opaque on the maskable and Apple icons, the brand gradient running from
 * purple (top left) to blue (bottom right) behind a white glyph, and a badge
 * drawn in white only. A corrupted, truncated, resized or repainted file
 * fails. It does not compare bytes with a fresh render: two Chromium builds
 * encode the same drawing differently, so that comparison would fail on every
 * machine but the one that drew the icons.
 *
 * Exit codes: 0 sound, written, or a dry run; 1 a problem (missing, wrong
 * size, corrupt, wrong pixels); 2 nothing could be checked (--dir does not
 * exist) or bad usage, or playwright is missing for a build.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'pwa');

// Colours are the site's --accent-purple and --accent-blue (style.css :root).
const PURPLE = '#8b5cf6';
const BLUE = '#3b82f6';

// The "U", measured from logo.png (180px: glyph box x 57..122, y 51..127,
// stems 15px) and scaled to a 512 viewBox, drawn as one stroked path.
const U_PATH = 'M184 145 V268.5 A70.5 70.5 0 0 0 325 268.5 V145';
const U_STROKE = 44;

function gradient(id) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${PURPLE}"/><stop offset="1" stop-color="${BLUE}"/></linearGradient>`;
}

const SOURCES = {
  any: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>${gradient('g')}</defs>` +
    `<rect width="512" height="512" rx="116" fill="url(#g)"/>` +
    `<path d="${U_PATH}" fill="none" stroke="#fff" stroke-width="${U_STROKE}" stroke-linecap="butt"/></svg>`,
  // Full bleed: the platform applies its own mask. The glyph's farthest point is
  // 142/512 from the centre, inside the 40% (204.8/512) safe-zone radius.
  maskable: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>${gradient('g')}</defs>` +
    `<rect width="512" height="512" fill="url(#g)"/>` +
    `<path d="${U_PATH}" fill="none" stroke="#fff" stroke-width="${U_STROKE}" stroke-linecap="butt"/></svg>`,
  // Android draws the badge as an alpha mask, so only the shape matters.
  badge: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="120 110 272 272">` +
    `<path d="${U_PATH}" fill="none" stroke="#fff" stroke-width="${U_STROKE}" stroke-linecap="butt"/></svg>`,
};

// The viewBox origin and extent of each source, to map a point of the U into pixels.
const VIEW = { any: [0, 0, 512], maskable: [0, 0, 512], badge: [120, 110, 272] };

// opaque: rendered over the brand purple instead of a transparent page, so
// the file has no transparent pixel for iOS to fill with black.
const OUTPUTS = [
  { file: 'icon-192.png', src: 'any', size: 192 },
  { file: 'icon-512.png', src: 'any', size: 512 },
  { file: 'maskable-192.png', src: 'maskable', size: 192 },
  { file: 'maskable-512.png', src: 'maskable', size: 512 },
  { file: 'apple-touch-icon.png', src: 'maskable', size: 180, opaque: true },
  { file: 'badge-96.png', src: 'badge', size: 96 },
];
const SVG_FILE = 'icon.svg';

// ── PNG decoding: 8-bit RGB or RGBA, not interlaced (what Chromium writes) ──

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function decodePng(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG (bad signature)');
  let pos = 8;
  let header = null;
  let ended = false;
  const idat = [];
  while (pos < buf.length) {
    if (pos + 12 > buf.length) throw new Error('truncated chunk header');
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    if (pos + 12 + len > buf.length) throw new Error(`truncated ${type} chunk`);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (crc32(buf.subarray(pos + 4, pos + 8 + len)) !== buf.readUInt32BE(pos + 8 + len)) {
      throw new Error(`the ${type} chunk fails its CRC (corrupted bytes)`);
    }
    if (!header && type !== 'IHDR') throw new Error('the first chunk is not IHDR');
    if (type === 'IHDR') {
      if (len !== 13) throw new Error('IHDR has the wrong length');
      header = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colour: data[9],
        compression: data[10], filter: data[11], interlace: data[12],
      };
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      ended = true;
      pos += 12 + len;
      break;
    }
    pos += 12 + len;
  }
  if (!ended) throw new Error('no IEND chunk (truncated file)');
  if (pos !== buf.length) throw new Error(`${buf.length - pos} byte(s) after IEND`);
  const { width, height, depth, colour, compression, filter, interlace } = header;
  if (depth !== 8 || (colour !== 2 && colour !== 6) || compression !== 0 || filter !== 0 || interlace !== 0) {
    throw new Error(`unexpected format: bit depth ${depth}, colour type ${colour}, interlace ${interlace}`);
  }
  if (!idat.length) throw new Error('no IDAT chunk');
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat)); } catch (e) { throw new Error(`the image data does not inflate (${e.code || e.message})`); }
  const channels = colour === 6 ? 4 : 3;
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('the image data has the wrong length for its size');
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    const row = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? px[row + i - channels] : 0;
      const b = y ? px[row - stride + i] : 0;
      const c = y && i >= channels ? px[row - stride + i - channels] : 0;
      let v = raw[line + i];
      if (type === 1) v += a;
      else if (type === 2) v += b;
      else if (type === 3) v += (a + b) >> 1;
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (type !== 0) throw new Error(`unknown filter type ${type} on row ${y}`);
      px[row + i] = v & 0xff;
    }
  }
  return {
    width, height, channels,
    at(x, y) {
      const i = (y * width + x) * channels;
      return { r: px[i], g: px[i + 1], b: px[i + 2], a: channels === 4 ? px[i + 3] : 255 };
    },
  };
}

// ── what each icon must look like ───────────────────────────────────────────

const onBrand = (p) => p.a === 255 && p.b >= 225 && p.r <= 165 && p.g <= 165;
const isWhite = (p) => p.r >= 230 && p.g >= 230 && p.b >= 230;
const fmt = (p) => `rgba(${p.r},${p.g},${p.b},${p.a})`;

// A point of the 512-unit drawing, in this output's pixels.
function pixelOf(o, x, y) {
  const [vx, vy, span] = VIEW[o.src];
  return [Math.floor(((x - vx) / span) * o.size), Math.floor(((y - vy) / span) * o.size)];
}

function inspect(o, img) {
  const problems = [];
  if (img.width !== o.size || img.height !== o.size) {
    return [`is ${img.width}x${img.height}, expected ${o.size}x${o.size}`];
  }
  const last = o.size - 1;
  const glyph = img.at(...pixelOf(o, 184, 200)); // middle of the U's left stem
  if (o.src === 'any' || o.src === 'badge') {
    for (const [x, y] of [[0, 0], [last, 0], [0, last], [last, last]]) {
      if (img.at(x, y).a !== 0) problems.push(`corner (${x},${y}) is not transparent: ${fmt(img.at(x, y))}`);
    }
  }
  if (o.src === 'any' || o.src === 'maskable') {
    if (!(isWhite(glyph) && glyph.a === 255)) problems.push(`the glyph is not opaque white: ${fmt(glyph)}`);
    const inset = o.src === 'any' ? 40 : 8; // inside the rounded corner of the "any" square
    const start = img.at(...pixelOf(o, inset, inset));
    const end = img.at(...pixelOf(o, 512 - inset, 512 - inset));
    if (!onBrand(start) || !(start.r > start.g)) problems.push(`the top left is not the brand purple: ${fmt(start)}`);
    if (!onBrand(end) || !(end.g > end.r)) problems.push(`the bottom right is not the brand blue: ${fmt(end)}`);
  }
  if (o.src === 'maskable') {
    let transparent = 0;
    for (let y = 0; y < o.size; y++) for (let x = 0; x < o.size; x++) if (img.at(x, y).a !== 255) transparent++;
    if (transparent) problems.push(`${transparent} pixel(s) are not fully opaque (a full-bleed icon must have none)`);
  }
  if (o.src === 'badge') {
    if (!(glyph.a >= 200 && isWhite(glyph))) problems.push(`the glyph is not white: ${fmt(glyph)}`);
    let coloured = 0;
    for (let y = 0; y < o.size; y++) {
      for (let x = 0; x < o.size; x++) {
        const p = img.at(x, y);
        if (p.a >= 128 && Math.min(p.r, p.g, p.b) < 200) coloured++;
      }
    }
    if (coloured) problems.push(`${coloured} visible pixel(s) are not white (a badge is a white mask)`);
  }
  return problems;
}

// Every line of a check goes to stdout, failures included: the CI step keeps
// only stdout in its log (`| tee`), and the gate runner shows stdout when there
// is any, so a failure on stderr would show as a list of passing files.
function check(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.log(`build-pwa-icons: UNKNOWN, ${dir} is not a directory; nothing was checked.`);
    process.exit(2);
  }
  const shown = (f) => {
    const rel = path.relative(ROOT, f);
    return rel && !rel.startsWith('..') ? rel : f;
  };
  let bad = 0;
  let examined = 0;
  for (const o of OUTPUTS) {
    const f = path.join(dir, o.file);
    examined++;
    if (!fs.existsSync(f)) { console.log(`FAIL ${shown(f)} is missing`); bad++; continue; }
    let problems;
    try { problems = inspect(o, decodePng(fs.readFileSync(f))); } catch (e) { problems = [e.message]; }
    if (problems.length) {
      bad++;
      for (const p of problems) console.log(`FAIL ${shown(f)}: ${p}`);
    } else {
      console.log(`ok   ${shown(f)} (${o.size}x${o.size}, ${o.src})`);
    }
  }
  const svg = path.join(dir, SVG_FILE);
  examined++;
  if (!fs.existsSync(svg)) { console.log(`FAIL ${shown(svg)} is missing`); bad++; }
  else if (fs.readFileSync(svg, 'utf8') !== SOURCES.any + '\n') { console.log(`FAIL ${shown(svg)} differs from the "any" source in this script`); bad++; }
  else console.log(`ok   ${shown(svg)}`);
  if (!examined) { console.log('build-pwa-icons: UNKNOWN, nothing was checked.'); process.exit(2); }
  if (bad) { console.log(`build-pwa-icons: ${bad} problem(s). Run: node scripts/build-pwa-icons.js --write (or --only <file>[,...])`); process.exit(1); }
  console.log(`build-pwa-icons: ${OUTPUTS.length} icons and ${SVG_FILE} are sound.`);
}

async function build(only) {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch (e) {
    console.error('build-pwa-icons: the playwright package is not installed (npm install).');
    process.exit(2);
  }
  const launchOpts = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {};
  const browser = await chromium.launch(launchOpts);
  try {
    fs.mkdirSync(OUT, { recursive: true });
    for (const o of OUTPUTS) {
      if (only && !only.includes(o.file)) continue;
      const page = await browser.newPage({ viewport: { width: o.size, height: o.size }, deviceScaleFactor: 1 });
      const svg = SOURCES[o.src].replace('<svg ', `<svg width="${o.size}" height="${o.size}" `);
      const background = o.opaque ? PURPLE : 'transparent';
      await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;background:${background}}svg{display:block}</style></head><body>${svg}</body></html>`);
      const buf = await page.screenshot({ omitBackground: !o.opaque, clip: { x: 0, y: 0, width: o.size, height: o.size } });
      fs.writeFileSync(path.join(OUT, o.file), buf);
      await page.close();
      console.log(`wrote assets/pwa/${o.file} (${o.size}x${o.size})`);
    }
    if (!only || only.includes(SVG_FILE)) {
      fs.writeFileSync(path.join(OUT, SVG_FILE), SOURCES.any + '\n');
      console.log(`wrote assets/pwa/${SVG_FILE}`);
    }
  } finally {
    await browser.close();
  }
}

// What --write would write, and nothing else: no browser, no file.
function dryRun() {
  for (const o of OUTPUTS) console.log(`would write assets/pwa/${o.file} (${o.size}x${o.size})`);
  console.log(`would write assets/pwa/${SVG_FILE}`);
  console.log('build-pwa-icons: dry run, nothing written. Pass --write to render every output, ' +
    '--only <file>[,...] to render some, --check to verify.');
}

function usage(message) {
  console.error(`build-pwa-icons: ${message}\nUsage: node scripts/build-pwa-icons.js [--write | --only <file>[,...]] | --check [--dir <dir>]`);
  process.exit(2);
}

const args = process.argv.slice(2);
const valueOf = (flag) => {
  const i = args.indexOf(flag);
  if (i === -1) return null;
  if (i + 1 >= args.length || args[i + 1].startsWith('--')) usage(`${flag} needs a value`);
  return args[i + 1];
};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--only' || args[i] === '--dir') i++;
  else if (args[i] !== '--check' && args[i] !== '--write') usage(`unknown argument ${args[i]}`);
}

if (args.includes('--check')) {
  if (args.includes('--only') || args.includes('--write')) usage('--check only reads; it does not combine with --write or --only');
  const dir = valueOf('--dir');
  check(dir ? path.resolve(dir) : OUT);
} else {
  if (args.includes('--dir')) usage('--dir is for --check');
  const onlyArg = valueOf('--only');
  const only = onlyArg === null ? null : onlyArg.split(',').map((s) => s.trim()).filter(Boolean);
  const known = OUTPUTS.map((o) => o.file).concat(SVG_FILE);
  if (only && !only.length) usage('--only needs at least one file');
  if (only) for (const f of only) if (!known.includes(f)) usage(`--only ${f}: not an output (${known.join(', ')})`);
  if (only || args.includes('--write')) build(only).catch((e) => { console.error(e); process.exit(1); });
  else dryRun();
}
