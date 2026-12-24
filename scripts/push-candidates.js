#!/usr/bin/env node
// push-candidates.js: pages worth a push notification. It never sends one.
//
//   node scripts/push-candidates.js --since 2026-12-01 [--json]
//   npm run push:candidates -- --since 2026-12-01
//
// Lists the pages in lanes with recurring value (library/, symbol/, updates/,
// events/, printables/, and each locale's copy of them) that were added, or
// materially changed, on this branch's first-parent history since 00:00 UTC on
// the date. "Materially" is the sitemap's own rule
// (scripts/lib/content-significance.js), so a footer rebuild, a head-only edit
// or a punctuation pass is not a candidate.
//
// For each page: change (added|changed), URL path, locale, lane, a suggested
// general topic, the page's collection topic (c:<path>) and its <title>.
// Choosing one and sending it is a separate, owner-approved step:
// scripts/push-campaign.js create, estimate, test, approve, send.
//
// Exit codes: 0 answered (an empty list is a real answer), 2 usage,
// 3 UNKNOWN: the local history does not reach the date (a shallow clone), the
// locale registry could not be read, or git failed. A list this script could
// not compute is never printed as an empty one.
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');
const { pathToFileURL } = require('url');
const { significanceHash } = require('./lib/content-significance.js');

const ROOT = path.resolve(__dirname, '..');
const LANES = ['library', 'symbol', 'updates', 'events', 'printables'];
const LANE_TOPIC = {
  library: 'new-symbols',
  symbol: 'new-symbols',
  updates: 'platform-changes',
  events: 'seasonal',
  printables: 'printables',
};
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

const USAGE = [
  'usage: node scripts/push-candidates.js --since YYYY-MM-DD [--json]',
  '',
  'Pages in library/, symbol/, updates/, events/ and printables/ (and their locale',
  'copies) added or materially changed since 00:00 UTC on the date. Read-only.',
  'Exit 0 answered, 2 usage, 3 UNKNOWN (history does not reach the date, or git failed).',
].join('\n');

class Unknown extends Error {}

function usage(message) {
  if (message) process.stderr.write('push-candidates: ' + message + '\n\n');
  process.stderr.write(USAGE + '\n');
  process.exit(2);
}

function parseArgs(argv) {
  const out = { since: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--since') out.since = argv[++i];
    else if (a.startsWith('--since=')) out.since = a.slice('--since='.length);
    else if (a === '--help' || a === '-h') {
      process.stdout.write(USAGE + '\n');
      process.exit(0);
    } else usage('unknown argument: ' + a);
  }
  if (!out.since) usage('--since YYYY-MM-DD is required');
  const t = Date.parse(out.since + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.since) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== out.since) {
    usage('--since must be a real date, YYYY-MM-DD');
  }
  return out;
}

function git(args, input) {
  // Text in, text out; with an input, the raw bytes come back (blob contents).
  const opts = { cwd: ROOT, maxBuffer: 1 << 30 };
  if (input === undefined) opts.encoding = 'utf8';
  else opts.input = Buffer.from(input, 'utf8');
  const r = spawnSync('git', args, opts);
  if (r.error || r.status !== 0) {
    const why = r.error ? r.error.message : String(r.stderr || '').trim().split('\n')[0];
    throw new Unknown('git ' + args[0] + ' failed: ' + (why || 'exit ' + r.status));
  }
  return r.stdout;
}

function dateOf(rev) {
  return git(['log', '-1', '--format=%cI', rev]).trim();
}

// The last commit on HEAD's first-parent chain from before the date: the
// state the candidates are compared against. In a shallow clone whose
// first-parent chain starts after the date there is none, and the answer is
// UNKNOWN rather than "nothing changed".
function findBase(sinceUtc) {
  const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  const boundaries = git(['rev-list', '--max-parents=0', 'HEAD']).split('\n').filter(Boolean)
    .map((sha) => ({ sha: sha.slice(0, 10), date: dateOf(sha) }))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const base = git(['rev-list', '-1', '--first-parent', '--before=' + sinceUtc, 'HEAD']).trim();
  if (base) return { base, shallow, boundaries };
  const chain = git(['rev-list', '--first-parent', 'HEAD']).split('\n').filter(Boolean);
  const oldest = chain.length ? dateOf(chain[chain.length - 1]) : 'unknown';
  if (shallow) {
    throw new Unknown(
      'the history in this clone does not reach ' + sinceUtc + ': it is shallow, and the oldest commit on ' +
      'HEAD\'s first-parent chain is from ' + oldest + ' (root commits: ' +
      boundaries.map((b) => b.sha + ' ' + b.date).join(', ') + '). ' +
      'Deepen it (git fetch --deepen=<n>, until the oldest commit is from before ' + sinceUtc.slice(0, 10) + ') and run again.'
    );
  }
  // A complete history that starts after the date: every page is new.
  return { base: EMPTY_TREE, shallow, boundaries };
}

// A changed path, or null when it is not a candidate page.
function classify(file, localeSet) {
  if (!/^[a-z0-9][a-z0-9/._-]*\.html$/.test(file)) return null;
  const parts = file.split('/');
  let locale = 'en';
  let i = 0;
  if (localeSet.has(parts[0])) {
    locale = parts[0];
    i = 1;
  }
  const lane = parts[i];
  if (LANES.indexOf(lane) === -1) return null;
  const rest = parts.slice(i + 1);
  if (rest.length === 1 && rest[0] === 'index.html') return { skip: 'lane hub' };
  if (rest.indexOf('embed') !== -1) return { skip: 'embed frame' };
  const last = rest[rest.length - 1];
  const url = last === 'index.html'
    ? '/' + parts.slice(0, -1).join('/') + '/'
    : '/' + file.replace(/\.html$/, '');
  return { file, url, locale, lane };
}

// Many blobs in one git process: "rev:path" -> Buffer, or null when missing.
function readBlobs(specs) {
  const out = new Map();
  for (let i = 0; i < specs.length; i += 200) {
    const chunk = specs.slice(i, i + 200);
    const buf = git(['cat-file', '--batch'], chunk.join('\n') + '\n');
    let pos = 0;
    for (const spec of chunk) {
      const nl = buf.indexOf(10, pos);
      const header = buf.toString('utf8', pos, nl);
      pos = nl + 1;
      if (/ missing$/.test(header)) {
        out.set(spec, null);
        continue;
      }
      const m = /^[0-9a-f]+ ([a-z]+) (\d+)$/.exec(header);
      if (!m) throw new Unknown('unexpected git cat-file output');
      const size = Number(m[2]);
      out.set(spec, m[1] === 'blob' ? buf.subarray(pos, pos + size) : null);
      pos += size + 1;
    }
  }
  return out;
}

function decodeEntities(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] !== '#') return named[k];
    const cp = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

function titleOf(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : '';
}

// A page that tells crawlers to drop it, or only redirects, is not something
// to send a reader to.
function notForReaders(html) {
  const metas = html.match(/<meta\b[^>]*>/gi) || [];
  if (metas.some((m) => /http-equiv\s*=\s*["']?refresh/i.test(m))) return 'redirect stub';
  if (metas.some((m) => /\bname\s*=\s*["']?robots\b/i.test(m) && /\bcontent\s*=\s*["'][^"']*noindex/i.test(m))) return 'noindex';
  return null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sinceUtc = args.since + 'T00:00:00Z';

  let locales = [];
  try {
    locales = require('./lib/locale-parent-registry.js').LOCALES || [];
  } catch (e) {
    locales = [];
  }
  if (!locales.length) {
    throw new Unknown('the locale registry (data/locale_qualification_tiers.json) could not be read, so locale lanes cannot be listed');
  }
  const localeSet = new Set(locales);
  const rules = await import(pathToFileURL(path.join(ROOT, 'functions', 'api', '_push-rules.js')).href);

  const head = git(['rev-parse', 'HEAD']).trim();
  const { base, shallow, boundaries } = findBase(sinceUtc);

  const pathspecs = [];
  for (const lane of LANES) {
    pathspecs.push(lane + '/');
    for (const loc of locales) pathspecs.push(loc + '/' + lane + '/');
  }
  // Each first-parent commit diffed against its first parent: a pull request
  // merged after the date counts even when its own commits are older.
  const log = git([
    '-c', 'core.quotePath=false', 'log', '--first-parent', '--diff-merges=first-parent', '--diff-filter=AM',
    '--name-status', '--no-renames', '--format=', '--since=' + sinceUtc, 'HEAD', '--', ...pathspecs,
  ]);
  const touched = new Set();
  for (const line of log.split('\n')) {
    const m = /^[AM]\t(.+)$/.exec(line);
    if (m) touched.add(m[1]);
  }

  const skipped = {};
  const pages = [];
  for (const file of Array.from(touched).sort()) {
    const c = classify(file, localeSet);
    if (!c) continue;
    if (c.skip) {
      skipped[c.skip] = (skipped[c.skip] || 0) + 1;
      continue;
    }
    pages.push(c);
  }
  const blobs = readBlobs(pages.flatMap((p) => [head + ':' + p.file, base + ':' + p.file]));

  let notMaterial = 0;
  const candidates = [];
  for (const p of pages) {
    const now = blobs.get(head + ':' + p.file);
    if (!now) {
      skipped['removed since'] = (skipped['removed since'] || 0) + 1;
      continue;
    }
    const html = now.toString('utf8');
    const why = notForReaders(html);
    if (why) {
      skipped[why] = (skipped[why] || 0) + 1;
      continue;
    }
    const before = blobs.get(base + ':' + p.file);
    let change = 'added';
    if (before) {
      if (significanceHash(before.toString('utf8')) === significanceHash(html)) {
        notMaterial++;
        continue;
      }
      change = 'changed';
    }
    const collection = 'c:' + p.url.replace(/^\/|\/$/g, '');
    candidates.push({
      change,
      url: p.url,
      locale: p.locale,
      lane: p.lane,
      topic: LANE_TOPIC[p.lane],
      collection_topic: rules.isCollectionTopic(collection) ? collection : null,
      title: titleOf(html),
      file: p.file,
    });
  }
  const order = { added: 0, changed: 1 };
  candidates.sort((a, b) => order[a.change] - order[b.change] || a.lane.localeCompare(b.lane) ||
    a.locale.localeCompare(b.locale) || a.url.localeCompare(b.url));

  const summary = {
    status: 'ok',
    since: args.since,
    since_utc: sinceUtc,
    head: head.slice(0, 10),
    base: base === EMPTY_TREE ? null : base.slice(0, 10),
    base_date: base === EMPTY_TREE ? null : dateOf(base),
    shallow,
    root_commits: boundaries,
    touched: touched.size,
    not_material: notMaterial,
    skipped,
    candidates,
  };
  if (args.json) {
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
    return;
  }
  const skippedText = Object.keys(skipped).map((k) => skipped[k] + ' ' + k).join(', ') || 'none';
  process.stdout.write(
    '# push candidates since ' + sinceUtc + ': ' + candidates.length + ' page(s). Compared ' +
    summary.head + ' (HEAD) with ' + (summary.base || 'an empty tree') + (summary.base_date ? ' (' + summary.base_date + ')' : '') +
    '; ' + touched.size + ' lane file(s) touched, ' + notMaterial + ' not materially changed, skipped: ' + skippedText + '.\n'
  );
  if (!candidates.length) return;
  const rows = candidates.map((c) => [c.change, c.url, c.locale, c.lane, c.topic, c.collection_topic || '-', c.title]);
  const widths = [0, 1, 2, 3, 4, 5].map((i) => Math.max(...rows.map((r) => r[i].length)));
  process.stdout.write('# change  url  locale  lane  topic  collection-topic  title\n');
  for (const r of rows) {
    process.stdout.write(r.map((v, i) => (i < 6 ? v.padEnd(widths[i]) : v)).join('  ') + '\n');
  }
}

main().catch((e) => {
  if (!(e instanceof Unknown)) throw e;
  const json = process.argv.includes('--json');
  if (json) process.stdout.write(JSON.stringify({ status: 'UNKNOWN', reason: e.message }, null, 2) + '\n');
  process.stderr.write('UNKNOWN: ' + e.message + '\n');
  process.exit(3);
});
