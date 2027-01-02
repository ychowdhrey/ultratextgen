#!/usr/bin/env node
'use strict';
/**
 * build-rss-feed.js — RSS 2.0 feeds for the engines that collect from one
 * (Naver Search Advisor takes an RSS URL alongside the sitemap).
 *
 * The list is data/sitemap-lastmod-cache.json, so a feed holds exactly the
 * indexable pages the sitemap holds and dates each by the same <lastmod>. Item
 * text is the page's own <title> and meta description: nothing is written here.
 *
 *   node scripts/build-rss-feed.js --write    # regenerate
 *   node scripts/build-rss-feed.js            # exit 1 if a feed is stale
 *
 * Fails (exit 1) rather than writing an empty feed or a partial item.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASE_URL = 'https://ultratextgen.com';
const MAX_ITEMS = 1000;
// One entry per feed: `prefix` is the URL tree it lists, its own page names the channel.
const FEEDS = [{ file: 'ko/rss.xml', prefix: '/ko/', language: 'ko' }];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    return String.fromCodePoint(parseInt(e.slice(e[1] === 'x' || e[1] === 'X' ? 2 : 1), e[1] === 'x' || e[1] === 'X' ? 16 : 10));
  });
}
const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function pageText(root, url) {
  const html = fs.readFileSync(path.join(root, url, 'index.html'), 'utf8');
  const title = html.match(/<title>([\s\S]*?)<\/title>/i);
  const desc = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
  if (!title || !title[1].trim() || !desc || !desc[1].trim()) {
    throw new Error(`${url} has no <title> or meta description`);
  }
  return { title: decode(title[1].trim()), description: decode(desc[1].trim()) };
}

const rfc822 = (day) => new Date(`${day}T00:00:00Z`).toUTCString().replace('GMT', '+0000');

function buildFeed(root, { file, prefix, language }, cache) {
  const entries = Object.entries(cache)
    // A page removed since the last sitemap run is still in the cache.
    .filter(([url]) => url.startsWith(prefix) && fs.existsSync(path.join(root, url, 'index.html')))
    .sort(([ua, a], [ub, b]) => b.lastmod.localeCompare(a.lastmod) || ua.localeCompare(ub))
    .slice(0, MAX_ITEMS);
  if (!entries.length) throw new Error(`no pages under ${prefix}: refusing to write an empty ${file}`);
  const channel = pageText(root, prefix);
  const items = entries.map(([url, { lastmod }]) => {
    const { title, description } = pageText(root, url);
    const link = escapeXml(`${BASE_URL}${url}`);
    return [
      '    <item>',
      `      <title>${escapeXml(title)}</title>`,
      `      <link>${link}</link>`,
      `      <guid isPermaLink="true">${link}</guid>`,
      `      <description>${escapeXml(description)}</description>`,
      `      <pubDate>${rfc822(lastmod)}</pubDate>`,
      '    </item>',
    ].join('\n');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeXml(channel.title)}</title>`,
    `    <link>${BASE_URL}${prefix}</link>`,
    `    <description>${escapeXml(channel.description)}</description>`,
    `    <language>${language}</language>`,
    `    <lastBuildDate>${rfc822(entries[0][1].lastmod)}</lastBuildDate>`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

function main(argv) {
  const write = argv.includes('--write');
  const cache = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sitemap-lastmod-cache.json'), 'utf8'));
  let stale = 0;
  for (const feed of FEEDS) {
    const xml = buildFeed(ROOT, feed, cache);
    const out = path.join(ROOT, feed.file);
    const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
    if (write) fs.writeFileSync(out, xml);
    else if (current !== xml) stale++;
    console.log(`${feed.file}: ${(xml.match(/<item>/g) || []).length} items${write ? ' written' : current === xml ? ' up to date' : ' STALE (run with --write)'}`);
  }
  return stale ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { buildFeed, FEEDS };
