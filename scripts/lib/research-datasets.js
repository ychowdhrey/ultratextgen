'use strict';

/**
 * research-datasets.js — the one definition of "a research study whose data a
 * dataset search engine cannot list", used by scripts/check-research-datasets.js
 * and its test.
 *
 * Why this exists: every study under /research/ publishes its data files, and
 * Google Dataset Search lists a dataset only from schema.org `Dataset` markup
 * that carries the two properties Google's Dataset documentation marks as
 * required: `name`, and a `description` of 50 to 5,000 characters. Until
 * 2026-12-20 three studies declared a `Dataset` with no `description` and five
 * declared none, so none of the eight could be listed, with every gate green:
 * `check:jsonld-parse` only asks whether a block parses.
 *
 * A study page is `research/<slug>/index.html`. Its data files are the links it
 * shows a reader to `/research/<slug>/data/...` with a data extension (scripts,
 * notes and PDFs are not data, and nor is anything under `data/scripts/`, which
 * holds the code that produced the data and its package manifests). Defects:
 *   - a study page that shows data files and declares no Dataset;
 *   - a Dataset (on any page) with no `name`, or with a `description` outside
 *     50-5,000 characters, or with markup or a character reference in either
 *     (JSON-LD holds the characters a reader sees, never `&amp;`);
 *   - a Dataset `url` that is not the page's own address, or whose `#fragment`
 *     names no element on the page;
 *   - a `DataDownload` whose `contentUrl` is not a tracked file, or whose
 *     `encodingFormat` does not match the file's extension;
 *   - a data file the page shows that no `DataDownload` lists.
 * Where the Dataset sits (top level, `@graph`, or nested in the Article as
 * `isBasedOn`) is not a defect: Google's documentation does not say.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { jsonLdBlocks } = require('./jsonld-parse.js');

const ORIGIN = 'https://ultratextgen.com';
const STUDY_RE = /^research\/([^/]+)\/index\.html$/;

// Longest suffix first, so `x.csv.gz` is gzip, not csv.
const DATA_FORMATS = [
  ['.csv.gz', 'application/gzip'],
  ['.jsonl', 'application/jsonl'],
  ['.json', 'application/json'],
  ['.csv', 'text/csv'],
  ['.tsv', 'text/tab-separated-values'],
  ['.zip', 'application/zip'],
];

const DESCRIPTION_MIN = 50;
const DESCRIPTION_MAX = 5000;

function formatOf(p) {
  const lower = p.toLowerCase();
  for (const [ext, fmt] of DATA_FORMATS) if (lower.endsWith(ext)) return fmt;
  return null;
}

function typesOf(node) {
  const t = node && node['@type'];
  if (typeof t === 'string') return [t];
  if (Array.isArray(t)) return t.filter((x) => typeof x === 'string');
  return [];
}

function isType(node, name) {
  return typesOf(node).some((t) => t === name || t === `https://schema.org/${name}` || t === `schema:${name}`);
}

/** Every node of `@type` Dataset in a parsed JSON-LD value, at any depth. */
function datasetsIn(value) {
  const out = [];
  (function walk(x) {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== 'object') return;
    if (isType(x, 'Dataset')) out.push(x);
    for (const v of Object.values(x)) walk(v);
  })(value);
  return out;
}

/** Text a reader sees in links, without scripts or comments. */
function visibleHrefs(html) {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  const out = [];
  const re = /<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m;
  while ((m = re.exec(stripped))) out.push(m[1] ?? m[2]);
  return out;
}

function hasId(html, id) {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\sid\\s*=\\s*["']${esc}["']`).test(html);
}

function canonicalOf(html) {
  const m = /<link\b[^>]*rel=["']canonical["'][^>]*>/i.exec(html);
  if (!m) return null;
  const h = /href=["']([^"']+)["']/i.exec(m[0]);
  return h ? h[1] : null;
}

const MARKUP_RE = /<[a-z!/]|&(?:[a-z][a-z0-9]*|#\d+|#x[0-9a-f]+);/i;

/**
 * Check one page. `files` is the set of tracked paths (repo-relative).
 * Returns { study, dataFiles, datasets, defects, unknown } where `unknown`
 * lists blocks that could not be read (the page cannot be answered).
 */
function checkPage(rel, html, files) {
  const study = (STUDY_RE.exec(rel) || [])[1] || null;
  const defects = [];
  const unknown = [];
  const datasets = [];
  for (const b of jsonLdBlocks(html)) {
    let data;
    try {
      data = JSON.parse(b.raw);
    } catch (err) {
      unknown.push(`line ${b.line}: JSON-LD block does not parse (${err.message})`);
      continue;
    }
    for (const d of datasetsIn(data)) datasets.push({ line: b.line, node: d });
  }

  let dataFiles = [];
  if (study) {
    const prefix = `/research/${study}/data/`;
    const seen = new Set();
    for (const href of visibleHrefs(html)) {
      let u;
      try { u = new URL(href, `${ORIGIN}/research/${study}/`); } catch { continue; }
      if (u.origin !== ORIGIN || !u.pathname.startsWith(prefix)) continue;
      if (u.pathname.startsWith(`${prefix}scripts/`)) continue;
      if (!formatOf(u.pathname) || seen.has(u.pathname)) continue;
      seen.add(u.pathname);
      dataFiles.push(u.pathname);
    }
    if (dataFiles.length && !datasets.length) {
      defects.push(`shows ${dataFiles.length} data file(s) under ${prefix} and declares no schema.org Dataset`);
    }
  }

  const canonical = canonicalOf(html);
  const listed = new Set();
  for (const { line, node } of datasets) {
    const where = `Dataset at line ${line}`;
    const name = typeof node.name === 'string' ? node.name.trim() : '';
    if (!name) defects.push(`${where}: no name (required)`);
    const desc = typeof node.description === 'string' ? node.description.trim() : '';
    const len = [...desc].length;
    if (!desc) defects.push(`${where}: no description (required, ${DESCRIPTION_MIN}-${DESCRIPTION_MAX} characters)`);
    else if (len < DESCRIPTION_MIN || len > DESCRIPTION_MAX) {
      defects.push(`${where}: description is ${len} characters (required ${DESCRIPTION_MIN}-${DESCRIPTION_MAX})`);
    }
    for (const [field, text] of [['name', name], ['description', desc]]) {
      if (text && MARKUP_RE.test(text)) defects.push(`${where}: ${field} carries markup or a character reference`);
    }
    if (node.url !== undefined) {
      let u = null;
      try { u = new URL(String(node.url)); } catch { /* reported below */ }
      const base = u ? `${u.origin}${u.pathname}` : null;
      if (!u || (canonical && base !== canonical)) {
        defects.push(`${where}: url ${JSON.stringify(node.url)} is not this page (${canonical || 'no canonical'})`);
      } else if (u.hash && !hasId(html, decodeURIComponent(u.hash.slice(1)))) {
        defects.push(`${where}: url fragment ${u.hash} names no element on the page`);
      }
    }
    const dist = node.distribution === undefined ? [] : [].concat(node.distribution);
    for (const dl of dist) {
      if (!dl || typeof dl !== 'object' || !isType(dl, 'DataDownload')) {
        defects.push(`${where}: a distribution entry is not a DataDownload`);
        continue;
      }
      let u;
      try { u = new URL(String(dl.contentUrl)); } catch {
        defects.push(`${where}: DataDownload contentUrl ${JSON.stringify(dl.contentUrl)} is not a URL`);
        continue;
      }
      if (u.origin !== ORIGIN) continue; // another host's file is not ours to check
      const p = decodeURIComponent(u.pathname);
      listed.add(p);
      if (!files.has(p.slice(1))) defects.push(`${where}: contentUrl ${p} is not a tracked file`);
      const want = formatOf(p);
      if (want && dl.encodingFormat !== want) {
        defects.push(`${where}: ${p} has encodingFormat ${JSON.stringify(dl.encodingFormat)}, expected ${want}`);
      }
    }
  }
  if (datasets.length) {
    for (const p of dataFiles) {
      if (!listed.has(p)) defects.push(`shows ${p} and no DataDownload lists it`);
    }
  }
  return { study, dataFiles, datasets: datasets.length, defects, unknown };
}

function trackedFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
  const files = new Set(out.split('\0').filter(Boolean));
  if (!files.size) throw new Error('git ls-files returned no files');
  return files;
}

/**
 * Whole-tree scan: every study page, plus any other page that mentions a
 * Dataset. Throws when the tree cannot be listed or holds no study page, since
 * an empty scan would read as a pass.
 */
function scanTree(root) {
  const files = trackedFiles(root);
  const pages = [...files].filter((f) => f.endsWith('.html') && !f.endsWith('.test.html') &&
    !f.startsWith('scripts/') && !f.startsWith('node_modules/') && !f.startsWith('reports/')).sort();
  const results = [];
  let studies = 0;
  for (const rel of pages) {
    const isStudy = STUDY_RE.test(rel);
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    const html = fs.readFileSync(abs, 'utf8');
    if (!isStudy && !html.includes('Dataset')) continue;
    if (isStudy) studies++;
    results.push({ rel, ...checkPage(rel, html, files) });
  }
  if (!studies) throw new Error('no research/<slug>/index.html study page is tracked');
  return { studies, results };
}

module.exports = { DATA_FORMATS, DESCRIPTION_MIN, DESCRIPTION_MAX, formatOf, datasetsIn, visibleHrefs, checkPage, scanTree };
