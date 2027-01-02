#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildFeed } = require('./build-rss-feed');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rss-'));
function page(url, title, desc) {
  fs.mkdirSync(path.join(root, url), { recursive: true });
  fs.writeFileSync(path.join(root, url, 'index.html'),
    `<title>${title}</title>\n<meta name="description" content="${desc}">`);
}
page('/ko/', 'Home', 'Channel');
page('/ko/old/', 'Old &amp; <b', 'd1');
page('/ko/new/', 'New &#8251;', 'd2');
page('/de/x/', 'X', 'd3');

const feed = { file: 'ko/rss.xml', prefix: '/ko/', language: 'ko' };
const cache = {
  '/ko/': { lastmod: '2026-01-01' },
  '/ko/old/': { lastmod: '2026-01-02' },
  '/ko/new/': { lastmod: '2026-03-04' },
  '/ko/gone/': { lastmod: '2026-05-05' },
  '/de/x/': { lastmod: '2026-06-06' },
};
const xml = buildFeed(root, feed, cache);
assert.strictEqual((xml.match(/<item>/g) || []).length, 3, 'only live /ko/ pages');
assert(!xml.includes('/de/x/') && !xml.includes('/ko/gone/'));
assert(xml.indexOf('/ko/new/') < xml.indexOf('/ko/old/'), 'newest first');
assert(xml.includes('<title>Old &amp; &lt;b</title>'), 'entities decoded once, then escaped');
assert(xml.includes('<title>New ※</title>'));
assert(xml.includes('<lastBuildDate>Wed, 04 Mar 2026 00:00:00 +0000</lastBuildDate>'));
assert.throws(() => buildFeed(root, feed, {}), /empty/);
page('/ko/bare/', 'T', '');
assert.throws(() => buildFeed(root, feed, { '/ko/bare/': { lastmod: '2026-01-01' } }), /no <title> or meta/);

fs.rmSync(root, { recursive: true, force: true });
console.log('build-rss-feed: all assertions passed');
