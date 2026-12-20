#!/usr/bin/env node

const fs   = require('fs');
const path = require('path');
const { execSync, execFileSync } = require('child_process');
const { significanceHash, pickSignificantDate } = require('./lib/content-significance');
const indexnow = require('./lib/indexnow');

const BASE_URL     = 'https://ultratextgen.com';
const SITEMAP_PATH = path.resolve(__dirname, '..', 'sitemap.xml');
const REPO_ROOT    = path.resolve(__dirname, '..');
const LASTMOD_CACHE = path.resolve(__dirname, '..', 'data', 'sitemap-lastmod-cache.json');
// Pages that changed but have not been announced yet: carried from a run that
// skipped or failed into the next one. See readPending() below.
const INDEXNOW_PENDING = path.resolve(__dirname, '..', 'data', 'indexnow-pending.json');

// IndexNow announcement is OPT-IN per run and off by default, so `npm run
// prebuild` on a laptop can never announce anything. Only update-sitemap.yml
// passes the flag. See scripts/lib/indexnow.js for why this replaced
// Cloudflare Crawler Hints.
const SUBMIT_INDEXNOW = process.argv.includes('--submit-indexnow');
const INDEXNOW_FORCE  = process.argv.includes('--indexnow-force');

const EXCLUDED_FOLDERS = [
  'assets', 'css', 'js', 'images', 'img',
  'fonts', 'data', 'scripts', 'node_modules',
  'dist', 'build', '.git'
];

// ─── Filesystem scan ──────────────────────────────────────────────────────────

function findIndexFiles(dir, relativePath = '') {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue; // skip hidden dirs/files
    const relPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      if (EXCLUDED_FOLDERS.includes(entry.name)) continue;
      results.push(...findIndexFiles(path.join(dir, entry.name), relPath));
    } else if (entry.name === 'index.html') {
      results.push(relPath);
    }
  }

  return results;
}

// ─── Image SEO ────────────────────────────────────────────────────────────────

// Matches both attribute-quote styles used across the repo's page templates
// (double-quoted, hand-authored pages vs single-quoted, generator-authored
// locale pages) — see docs/image-seo-fixes.md for the og:image convention.
const OG_IMAGE_RE = /<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/;
const LOGO_FALLBACK = `${BASE_URL}/logo.png`;

// Decorative figures are stripped before scanning for content images. The hero
// banner restates the page's own <h1>, so wire-site-art.py ships it as
// aria-hidden with a null alt — the WCAG-correct call for an image that adds
// nothing a screen reader user isn't already getting. An image sitemap should
// list images we want *indexed*, and a decorative one is by definition not that.
const DECORATIVE_FIGURE_RE = /<figure\b[^>]*\baria-hidden=["']true["'][^>]*>[\s\S]*?<\/figure>/gi;
const IMG_TAG_RE = /<img\b[^>]*>/gi;
const SRC_RE = /\bsrc=["']([^"']+)["']/i;
const ALT_RE = /\balt=["']([^"']*)["']/i;

// Content images: an <img> with a real (non-empty) alt, outside any decorative
// figure. That rule is the reason specimen charts (assets/specimen/*.png — a
// rendered grid of the page's own symbols, which carries information the prose
// does not) get declared, while the ~2,000 decorative hero SVGs never do. It is
// deliberately a property of the markup rather than a hardcoded path: any future
// content image described well enough to deserve indexing qualifies on its own,
// and nothing here needs updating when one is added.
//
// Each entry carries the image's `loc` and, as `title`, the alt text that
// qualified it. The alt is the one description of the image the page already
// commits to, so declaring it as <image:title> costs nothing to maintain and
// gives Bing (which still reads the tag; Google ignored it from 2022) the same
// words the page shows a screen reader. getContentImages() keeps returning bare
// URLs for callers that only want the list.
function getContentImageEntries(html) {
  const out = [];
  for (const tag of html.replace(DECORATIVE_FIGURE_RE, '').match(IMG_TAG_RE) || []) {
    if (/\baria-hidden=["']true["']/i.test(tag)) continue;
    const alt = tag.match(ALT_RE);
    if (!alt || !alt[1].trim()) continue;
    const src = tag.match(SRC_RE);
    if (!src) continue;
    const url = src[1].trim();
    const title = decodeEntities(alt[1].trim());
    // Same-origin only. A data: URI has no URL to index, and an image we do not
    // host is not ours to declare. `//host/path` is protocol-relative and points
    // at another origin despite its leading slash — prefixing it would produce
    // https://ultratextgen.com//cdn.example.com/... and declare an image that
    // 404s. Caught by update-sitemap.test.js rather than by review.
    if (url.startsWith('//')) continue;
    if (url.startsWith('/')) out.push({ loc: `${BASE_URL}${url}`, title });
    else if (url.startsWith(`${BASE_URL}/`)) out.push({ loc: url, title });
  }
  return out;
}

function getContentImages(html) {
  return getContentImageEntries(html).map(e => e.loc);
}

// The alt attribute is HTML; the sitemap is XML. Decode what HTML allows in an
// attribute value, then escapeXml() re-encodes the five XML specials on output,
// so `&amp;` in a page becomes `&` here and `&amp;` again in the sitemap
// rather than the double-encoded `&amp;amp;`.
function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function escapeXml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Every image this page wants indexed, de-duplicated by URL. A page may
// legitimately declare several — the sitemap spec allows up to 1,000 per URL.
// Entries are {loc, title?}; the og:image has no title because the page states
// none for it.
//
// Described content images come FIRST, the og:image last (changed 2026-09-13).
// The og card is a branded 1200x630 banner that restates the title; a content
// image is the thing the page is about, and it is the one carrying an
// <image:title>. Leading with the card told Google Images that the brand
// banner was each page's principal image — on the 297 printables pages, a
// purple card with the page title on it ranked ahead of a picture of the
// actual printable sheet, in a cluster whose SERP is 99% image pack. A page
// with no content image is unaffected: the card is then its only entry.
function getPageImages(filePath) {
  let html;
  try {
    html = fs.readFileSync(path.join(REPO_ROOT, filePath), 'utf8');
  } catch {
    return [];
  }
  const images = [];
  const seen = new Set();
  for (const entry of getContentImageEntries(html)) {
    if (seen.has(entry.loc)) continue;
    seen.add(entry.loc);
    images.push(entry);
  }
  const og = html.match(OG_IMAGE_RE);
  if (og && og[1] !== LOGO_FALLBACK && !seen.has(og[1])) {
    images.push({ loc: og[1] });
  }
  return images;
}

// A sitemap is a list of pages we WANT indexed — advertising a noindex page
// (the /usecase/*/embed/ widgets, etc.) sends crawlers a contradictory signal.
const NOINDEX_RE = /<meta\s+name=["']robots["']\s+content=["'][^"']*noindex[^"']*["']/i;

function isNoindex(filePath) {
  try {
    return NOINDEX_RE.test(fs.readFileSync(path.join(REPO_ROOT, filePath), 'utf8'));
  } catch {
    return false;
  }
}

// ─── URL helpers ──────────────────────────────────────────────────────────────

function pathToUrl(filePath) {
  if (filePath === 'index.html') return '/';
  // Use forward slashes explicitly — safe on all OSes
  const parts = filePath.split('/');
  // Drop trailing 'index.html'
  parts.pop();
  return '/' + parts.join('/') + '/';
}

function getUrlDefaults(url) {
  if (url === '/') {
    return { changefreq: 'daily', priority: '1.0' };
  }
  if (url === '/category/') {
    return { changefreq: 'weekly', priority: '0.9' };
  }
  // /category/foo/bar/ — category subpage
  if (/^\/category\/[^/]+\/[^/]+\/$/.test(url)) {
    return { changefreq: 'monthly', priority: '0.7' };
  }
  // /category/foo/ — category family index
  if (/^\/category\/[^/]+\/$/.test(url)) {
    return { changefreq: 'weekly', priority: '0.8' };
  }
  // /foo/ — platform page (one level deep)
  if (/^\/[^/]+\/$/.test(url)) {
    return { changefreq: 'weekly', priority: '0.8' };
  }
  return { changefreq: 'monthly', priority: '0.7' };
}

// ─── Git lastmod ──────────────────────────────────────────────────────────────

function getGitLastMod(filePath) {
  try {
    const isoDate = execSync(
      `git log -1 --first-parent --format=%cI -- "${filePath}"`,
      { cwd: REPO_ROOT, encoding: 'utf8' }
    ).trim();
    return isoDate ? isoDate.split('T')[0] : todayDate();
  } catch {
    return todayDate();
  }
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

// ─── Significant lastmod: date the change a reader can see ───────────────────
//
// getGitLastMod() returns the newest commit that TOUCHED the file. On this site
// that is usually the wrong date: a mesh pass, a static-footer rebuild or a
// template fix lands on thousands of pages after their real edit, so 2,000
// pages would all report the same day. So for a page whose hash moved, walk its
// recent commits newest-first, hash each blob, and take the newest commit whose
// hash differs from the one before it (scripts/lib/content-significance.js,
// pickSignificantDate). Only bumped pages pay for the walk; a held page costs
// nothing, as before.
//
// The walk follows the first-parent line, so a change dates by the commit that
// put it on main. Without it, git log follows a merge commit into its branch
// (the merged file matches the branch side) and dates the page by the branch
// commit, however long the PR stayed open. That shipped: the Xbox and Stumble
// Guys name pages merged on 2026-12-18 (#1288) were dated 2026-11-30, and the
// sitemap told crawlers that already held the old page that nothing had changed
// since; 25 of the 383 dates set between 2026-11-17 and 2026-12-19 trailed
// their arrival on main by 2 to 20 days. A squash merge has one parent, so it
// dates the same either way. On a branch, the first-parent line is the
// branch's own, which can only date a change later than main did, never
// earlier.

const SIGNIFICANT_WALK_LIMIT = 15;

function gitTouches(filePath, limit) {
  try {
    // execFileSync, not execSync: the format string carries a `|`, which a
    // shell would read as a pipe and silently return nothing — every page
    // would then date as today, which is the failure this walk exists to fix.
    const out = execFileSync('git', ['log', '--first-parent', '-n', String(limit), '--format=%H|%cI', '--', filePath],
      { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
    if (!out) return [];
    return out.split('\n').map((line) => {
      const [sha, iso] = line.split('|');
      return { sha, date: iso.split('T')[0] };
    });
  } catch {
    return [];
  }
}

function blobHash(sha, filePath) {
  try {
    return significanceHash(execFileSync('git', ['show', `${sha}:${filePath}`],
      { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
}

function getSignificantLastMod(filePath, currentHash) {
  const touches = gitTouches(filePath, SIGNIFICANT_WALK_LIMIT);
  if (!touches.length) return todayDate();
  const entries = touches.map((t) => ({ date: t.date, hash: blobHash(t.sha, filePath) }));
  // The edit is still only in the working tree (HEAD's blob hashes differently):
  // git cannot date it, so today is the honest answer — same rule as before.
  if (entries[0].hash !== null && entries[0].hash !== currentHash) return todayDate();
  return pickSignificantDate(entries) || touches[0].date;
}

// ─── lastmod significance cache ───────────────────────────────────────────────
//
// <lastmod> must mean "the content meaningfully changed", not "some byte in the
// file moved". getGitLastMod() alone cannot tell the difference: on 2026-08-15/16
// two cosmetic passes (breadcrumb aria-labels, three template strings) bumped
// 2,533 pages without altering a word a reader could see, and 69% of pages were
// advertising a lastmod newer than their real content change, median 11 days.
//
// So we keep {url: {hash, lastmod}} beside the sitemap. Each run hashes the page
// (scripts/lib/content-significance.js) and only advances lastmod when the hash
// moves. O(1) per page, no history walking.
//
// SEEDING: on the very first run the cache does not exist. Do NOT stamp today —
// that would bump every URL at once, which is precisely the failure being fixed.
// Seed from the lastmod values already in sitemap.xml instead, so the first run
// after this change writes an identical file.

function loadLastmodCache() {
  try {
    return JSON.parse(fs.readFileSync(LASTMOD_CACHE, 'utf8'));
  } catch {
    return null;
  }
}

function seedFromExistingSitemap() {
  const seed = {};
  try {
    const xml = fs.readFileSync(SITEMAP_PATH, 'utf8');
    const re = /<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g;
    let m;
    while ((m = re.exec(xml)) !== null) seed[m[1].replace(BASE_URL, '')] = m[2];
  } catch {
    /* no sitemap yet — every page is genuinely new */
  }
  return seed;
}

function saveLastmodCache(cache) {
  fs.mkdirSync(path.dirname(LASTMOD_CACHE), { recursive: true });
  const ordered = {};
  for (const k of Object.keys(cache).sort()) ordered[k] = cache[k];
  fs.writeFileSync(LASTMOD_CACHE, JSON.stringify(ordered, null, 1) + '\n', 'utf8');
}

// ─── XML builder ──────────────────────────────────────────────────────────────

function buildUrlBlock(url, lastmod, changefreq, priority, images) {
  const lines = [
    '  <url>',
    `    <loc>${BASE_URL}${url}</loc>`,
    `    <lastmod>${lastmod}</lastmod>`,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
  ];
  for (const image of images || []) {
    const entry = typeof image === 'string' ? { loc: image } : image;
    lines.push('    <image:image>', `      <image:loc>${entry.loc}</image:loc>`);
    if (entry.title) lines.push(`      <image:title>${escapeXml(entry.title)}</image:title>`);
    lines.push('    </image:image>');
  }
  lines.push('  </url>');
  return lines.join('\n');
}

function buildSitemap(urlEntries) {
  const blocks = urlEntries.map(e =>
    buildUrlBlock(e.url, e.lastmod, e.changefreq, e.priority, e.images)
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    '',
    blocks.join('\n\n'),
    '',
    '</urlset>',
    '', // trailing newline
  ].join('\n');
}

// ─── URL sort order ───────────────────────────────────────────────────────────

function urlSortKey(url) {
  // Root first, then alphabetically
  if (url === '/') return '\x00';
  return url;
}

let resolveLastMod; // assigned inside generateSitemap (closes over the cache)

// ─── Main ─────────────────────────────────────────────────────────────────────

function generateSitemap() {
  console.log('🔍 Scanning for index.html pages...');

  const priorCache = loadLastmodCache();
  const cache      = priorCache || {};
  const seed       = priorCache ? null : seedFromExistingSitemap();
  const nextCache  = {};
  const bumpedUrls = [];
  let bumped = 0;
  let held   = 0;

  resolveLastMod = function (filePath, url) {
    let html = '';
    try {
      html = fs.readFileSync(path.join(REPO_ROOT, filePath), 'utf8');
    } catch {
      return getGitLastMod(filePath);
    }
    const hash = significanceHash(html);
    const prev = cache[url];

    let lastmod;
    if (prev && prev.hash === hash) {
      lastmod = prev.lastmod;                 // unchanged content — hold the date
      held++;
    } else if (!prev && seed && seed[url]) {
      lastmod = seed[url];                    // first run — inherit, never mass-bump
      held++;
    } else {
      // Real change, or a genuinely new page. Date it by the newest commit that
      // changed what a reader sees, not the newest commit that touched the file
      // (see getSignificantLastMod). A date can never move backwards: if the walk
      // lands before the date already published, keep the published one.
      const sigDate = getSignificantLastMod(filePath, hash);
      lastmod = (prev && sigDate < prev.lastmod) ? prev.lastmod : sigDate;
      bumped++;
      bumpedUrls.push(`${BASE_URL}${url}`);
    }
    nextCache[url] = { hash, lastmod };
    return lastmod;
  };

  generateSitemap._report = () => ({ bumped, held, nextCache, bumpedUrls });

  const discovered = findIndexFiles(REPO_ROOT);
  const indexFiles = discovered.filter(f => !isNoindex(f));
  console.log(`   Pages discovered: ${discovered.length}`);
  if (discovered.length !== indexFiles.length) {
    console.log(`   Skipped noindex:  ${discovered.length - indexFiles.length}`);
  }

  // Build URL entries — fully derived from filesystem, no sitemap.xml read
  const urlEntries = indexFiles
    .map(filePath => {
      const url      = pathToUrl(filePath);
      const lastmod  = resolveLastMod(filePath, url);
      const defaults = getUrlDefaults(url);
      const images   = getPageImages(filePath);
      return { url, lastmod, images, ...defaults };
    })
    .sort((a, b) => urlSortKey(a.url).localeCompare(urlSortKey(b.url)));

  const xml = buildSitemap(urlEntries);

  fs.writeFileSync(SITEMAP_PATH, xml, 'utf8');

  const { bumped: b, held: h, nextCache: nc, bumpedUrls: changed } = generateSitemap._report();
  saveLastmodCache(nc);

  console.log(`   URLs written:     ${urlEntries.length}`);
  console.log(`   lastmod advanced: ${b}  (content actually changed)`);
  console.log(`   lastmod held:     ${h}  (no meaningful change)`);
  console.log(`   Output path:      ${SITEMAP_PATH}`);
  console.log('✅ sitemap.xml fully regenerated.');

  return { changed, total: urlEntries.length, live: urlEntries.map((e) => `${BASE_URL}${e.url}`), cache: nc };
}

// ─── IndexNow ────────────────────────────────────────────────────────────────
//
// Announce the pages whose <lastmod> just advanced, and only those. Runs AFTER
// the sitemap and cache are written, and can never prevent either: an engine
// being unreachable must not cost us the cache, because a lost cache makes the
// next run read all 4,679 URLs as changed — the mass bump this whole system
// exists to avoid.
// The queue. A run that cannot announce (no usable key, an engine error)
// carries its pages here and the next working run sends them, BACKLOG_PER_RUN
// at a time, so an outage delays announcements instead of losing them. Before
// this existed, 2026-10-05 to 2026-11-15 lost every change: the key-file
// discovery refused each run and the cache moved on regardless.
//
// `announcedCacheCommit` is the one-off seed for that outage: the commit whose
// lastmod cache was the last one actually announced (ea646c9fa, the 2026-10-04
// run that submitted 227 URLs). The first run expands it into URLs by
// comparing that cache with today's, then clears it. The workflow checks out
// full history, so `git show` can read it; if it cannot, the run says so and
// keeps the seed rather than guessing.
//
// `announcedCacheBlob` covers the pages no run ever saw change. A pull request
// that regenerates the sitemap on its branch (`npm run build` runs `prebuild`)
// commits its new pages' cache entries along with them. On main those pages
// then hash exactly as the cache says, so the next run holds their dates, they
// are never in its `changed` set, and nothing announces them. A branch that
// merged main first carries entries for other PRs' pages too. One merge on
// 2026-11-18 carried 63: its own 5 new Kazakh pages, 40 new Korean pages that
// other PRs had merged earlier that day, and 18 edited pages. 59 of the 63
// were never announced.
//
// So each run records the git blob of the cache it leaves behind, and the next
// run also announces every live page whose <lastmod> advanced, or which is new,
// since that cache: exactly the pages that reached main without a run seeing
// them change. A hash that moved without its <lastmod> (a re-baseline) is not
// announced. The marker advances only when the run's pages were announced,
// queued or deliberately refused; a misconfigured run keeps it, so the next
// run announces what this one could not. A run with no marker yet measures
// from the cache of the last nightly run before the switch-over
// (SWITCHOVER_FLOOR), so the switch-over loses nothing merged since that run
// whenever it lands, and records one.
function readPending() {
  try {
    const raw = JSON.parse(fs.readFileSync(INDEXNOW_PENDING, 'utf8'));
    return {
      announcedCacheCommit: raw.announcedCacheCommit || null,
      announcedCacheBlob: raw.announcedCacheBlob || null,
      urls: Array.isArray(raw.urls) ? raw.urls : [],
    };
  } catch {
    return { announcedCacheCommit: null, announcedCacheBlob: null, urls: [] };
  }
}

function writePending({ announcedCacheCommit = null, announcedCacheBlob = null, urls }) {
  const body = {
    _comment: 'Generated by scripts/update-sitemap.js --submit-indexnow. Pages that changed but are not yet announced to IndexNow, drained oldest first, and the git blob of the lastmod cache the last announcing run left behind. Do not hand-edit.',
    announcedCacheCommit,
    announcedCacheBlob,
    urls: [...new Set(urls)],
  };
  fs.writeFileSync(INDEXNOW_PENDING, JSON.stringify(body, null, 2) + '\n', 'utf8');
}

// The cache the last announcing run left behind, read back by its blob id.
// No marker yet means no baseline: the run announces only what it changed.
function readAnnouncedCache(blob) {
  if (!blob) return { cache: null };
  try {
    return { cache: JSON.parse(execFileSync('git', ['cat-file', 'blob', blob], {
      cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    })) };
  } catch (err) {
    return { cache: null, error: `cannot read the announced lastmod cache ${blob} (${err.message.split('\n')[0]}); is this a shallow clone?` };
  }
}

// update-sitemap.yml commits every run under this subject.
const NIGHTLY_SUBJECT = 'chore: regenerate sitemap.xml [skip ci]';

// With no marker yet, the baseline is the cache the last nightly run committed:
// the newest first-parent commit under the nightly subject that changed the
// cache. First-parent, so a branch commit that borrowed the subject and was
// merged with a merge commit is never taken for a nightly run. No such commit
// (a new repository) means no baseline.
function lastNightlyCache() {
  const rel = path.relative(REPO_ROOT, LASTMOD_CACHE).split(path.sep).join('/');
  const git = (args) => execFileSync('git', args, {
    cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  try {
    const hit = git(['log', '--first-parent', '--format=%H%x09%s', '--fixed-strings', `--grep=${NIGHTLY_SUBJECT}`, 'HEAD', '--', rel])
      .split('\n').map((line) => line.split('\t')).find(([, subject]) => subject === NIGHTLY_SUBJECT);
    if (!hit) return { blob: null };
    return { blob: git(['rev-parse', `${hit[0]}:${rel}`]), commit: hit[0] };
  } catch (err) {
    return { blob: null, error: `cannot find the cache the last nightly run committed (${err.message.split('\n')[0]})` };
  }
}

// The last nightly run before this generator measured arrivals: the
// 2026-12-19 00:19 UTC run, the newest one when the change was written. With
// no marker yet, the switch-over measures from it whenever it is in history,
// so a page that reached main between this change being written and its merge
// is announced, whichever night the merge lands. Every later nightly run of the
// previous generator announced its own changes; this run announces those pages
// once more, which IndexNow accepts. Once a run has recorded a marker this is
// never read again. A history without it (a fork, a test repository) measures
// from the newest nightly run instead.
const SWITCHOVER_FLOOR = 'd68f5ac476e6f74716e59e5ff839744e4eff22e6';

function switchoverBaseline() {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', SWITCHOVER_FLOOR, 'HEAD'], { cwd: REPO_ROOT, stdio: 'ignore' });
  } catch {
    return { ...lastNightlyCache(), from: 'the cache the last nightly run committed' };
  }
  const rel = path.relative(REPO_ROOT, LASTMOD_CACHE).split(path.sep).join('/');
  try {
    const blob = execFileSync('git', ['rev-parse', `${SWITCHOVER_FLOOR}:${rel}`], {
      cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return { blob, commit: SWITCHOVER_FLOOR, from: 'the cache of the last nightly run before the switch-over' };
  } catch (err) {
    return { blob: null, error: `cannot read the cache at the switch-over floor ${SWITCHOVER_FLOOR.slice(0, 10)} (${err.message.split('\n')[0]})` };
  }
}

// The blob id the cache this run wrote will have once the workflow commits it.
function writtenCacheBlob() {
  try {
    return execFileSync('git', ['hash-object', LASTMOD_CACHE], {
      cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || null;
  } catch {
    return null;
  }
}

function expandSeed(pending, cache, live) {
  if (!pending.announcedCacheCommit) return { urls: pending.urls, seed: null };
  const sha = pending.announcedCacheCommit;
  let announced;
  try {
    announced = JSON.parse(execFileSync('git', ['show', `${sha}:data/sitemap-lastmod-cache.json`], {
      cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    }));
  } catch (err) {
    return { urls: pending.urls, seed: null, seedError: `cannot read the announced cache at ${sha} (${err.message.split('\n')[0]}); is this a shallow clone?` };
  }
  const livePaths = live.map((u) => u.slice(BASE_URL.length));
  const backlog = indexnow.backlogSince(announced, cache, livePaths, BASE_URL);
  return { urls: [...pending.urls, ...backlog], seed: { sha, count: backlog.length } };
}

// For the workflow's last step, which turns a misconfigured or failing
// announcement into a red run AFTER the sitemap and cache are committed.
function writeStatus(status) {
  const file = process.env.INDEXNOW_STATUS_FILE;
  if (!file) return;
  try { fs.writeFileSync(file, JSON.stringify(status) + '\n', 'utf8'); } catch { /* reporting only */ }
}

async function announceToIndexNow({ changed, total, live = [], cache = {} }) {
  if (!SUBMIT_INDEXNOW) {
    console.log('   IndexNow:         not enabled (no --submit-indexnow flag)');
    return { status: 'disabled' };
  }

  const pending = readPending();
  const expanded = expandSeed(pending, cache, live);
  if (expanded.seed) console.log(`   IndexNow:         catch-up seeded from ${expanded.seed.sha.slice(0, 10)}: ${expanded.seed.count} page(s) changed since the last announcement`);
  const queue = expanded.urls;
  const seedKept = expanded.seedError ? pending.announcedCacheCommit : null;

  // Pages that reached main already dated: a merge carried their cache entries.
  // Measured from the cache the last announcing run left behind, or, before
  // any run has recorded one, from the switch-over floor or the cache the last
  // nightly run committed.
  const since = pending.announcedCacheBlob ? { blob: pending.announcedCacheBlob } : switchoverBaseline();
  const baseline = since.error ? { cache: null, error: since.error } : readAnnouncedCache(since.blob);
  const ranToday = new Set(indexnow.sanitizeUrls(changed, BASE_URL));
  const arrived = baseline.cache
    ? indexnow.backlogSince(baseline.cache, cache, live.map((u) => u.slice(BASE_URL.length)), BASE_URL).filter((u) => !ranToday.has(u))
    : [];
  if (!pending.announcedCacheBlob) {
    console.log(since.commit
      ? `   IndexNow:         no announced-cache marker yet; measuring from ${since.from} (${since.commit.slice(0, 10)}), and recording one`
      : '   IndexNow:         no announced-cache marker and no earlier nightly run; this run records one');
  }
  if (arrived.length) console.log(`   IndexNow:         ${arrived.length} page(s) reached main already dated since the last announcement (a merge carried their cache entries)`);
  const bumped = [...changed, ...arrived];
  // Where the next run starts from. Kept as it was when this run cannot vouch
  // for its pages, so they are found again rather than lost.
  let nextBlob = writtenCacheBlob();
  if (!nextBlob) {
    console.log('::warning::IndexNow: cannot hash the lastmod cache this run wrote; keeping the previous marker, so the next run repeats this one\'s arrivals.');
    nextBlob = pending.announcedCacheBlob;
  }

  const { key, file, reason } = indexnow.discoverKey(REPO_ROOT, fs);
  if (!key || expanded.seedError || baseline.error) {
    const why = expanded.seedError || baseline.error || reason;
    const carried = [...queue, ...indexnow.sanitizeUrls(bumped, BASE_URL)];
    writePending({ announcedCacheCommit: seedKept, announcedCacheBlob: pending.announcedCacheBlob, urls: carried });
    console.log(`::warning::IndexNow not announced (${why}). ${new Set(carried).size} page(s) queued for the next run.`);
    const status = { status: 'misconfigured', reason: why, queued: new Set(carried).size };
    writeStatus(status);
    return status;
  }

  const plan = indexnow.planRun({
    bumpedUrls: bumped,
    pending: queue,
    liveUrls: live,
    totalUrls: total,
    baseUrl: BASE_URL,
    key,
    enabled: true,
    force: INDEXNOW_FORCE,
  });

  if (plan.action !== 'submit') {
    writePending({ announcedCacheBlob: plan.action === 'error' ? pending.announcedCacheBlob : nextBlob, urls: plan.carry });
    // 'refuse' is a real finding, not a no-op — print it where a run's log is read.
    const mark = plan.action === 'refuse' || plan.action === 'error' ? '⚠️ ' : '   ';
    console.log(`${mark}IndexNow:         ${plan.action} — ${plan.reason}`);
    const status = { status: plan.action === 'error' ? 'misconfigured' : plan.action, reason: plan.reason, queued: plan.carry.length, arrived: arrived.length };
    writeStatus(status);
    return status;
  }

  if (plan.refusedToday) console.log(`⚠️  IndexNow:         refuse — ${plan.refusedToday}`);
  console.log(`   IndexNow:         ${plan.reason}`);
  const results = await indexnow.submit({
    urls: plan.urls,
    host: new URL(BASE_URL).host,
    key,
    keyLocation: `${BASE_URL}/${file}`,
  });
  for (const r of results) {
    console.log(`   IndexNow:         ${r.ok ? '✅' : '⚠️ '} ${r.count} URL(s) — ${r.note}`);
  }
  const ok = results.every((r) => r.ok);
  // A failed batch is not lost: everything this run tried goes back on the queue.
  const carry = ok ? plan.carry : [...plan.urls, ...plan.carry];
  writePending({ announcedCacheBlob: nextBlob, urls: carry });
  const status = ok
    ? { status: 'submitted', reason: plan.reason, submitted: plan.urls.length, arrived: arrived.length, queued: carry.length }
    : { status: 'failed', reason: results.filter((r) => !r.ok).map((r) => r.note).join('; '), queued: carry.length };
  if (!ok) console.log(`::warning::IndexNow announcement failed; ${carry.length} page(s) queued for the next run.`);
  writeStatus(status);
  return status;
}

// ─── Entry point ──────────────────────────────────────────────────────────────

if (require.main === module) {
  let report;
  try {
    report = generateSitemap();
  } catch (err) {
    console.error('❌ Sitemap generation failed:', err.message);
    process.exit(1);
  }
  // Deliberately outside the try above: the sitemap is already written and the
  // cache already saved, so an IndexNow failure is reported and never fatal.
  announceToIndexNow(report).catch((err) => {
    console.log(`::warning::IndexNow announcement failed (${err.message}) — sitemap is unaffected`);
    writeStatus({ status: 'failed', reason: err.message });
  });
}

// EXCLUDED_FOLDERS, NOINDEX_RE, pathToUrl and findIndexFiles are exported so
// the link-reachability gate (scripts/lib/link-graph.js) reads "which files
// are pages we want indexed" from this file instead of keeping a second copy.
module.exports = {
  generateSitemap, getContentImages, getContentImageEntries, getPageImages, buildUrlBlock, announceToIndexNow,
  EXCLUDED_FOLDERS, NOINDEX_RE, pathToUrl, findIndexFiles,
};
