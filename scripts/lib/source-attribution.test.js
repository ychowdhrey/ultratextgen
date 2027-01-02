#!/usr/bin/env node
'use strict';

/**
 * source-attribution.test.js — how a Sources link becomes a JSON-LD citation.
 *
 * fix-source-attribution.js names each citation after its link's anchor text.
 * The decoder once knew six references and ran them as chained replaces, so
 * `&rsquo;` and `&ldquo;` reached the names as text and `&amp;lt;` became
 * `<`. These pin what replaced it: each reference decoded exactly once, the
 * way a browser reads it, a reference it cannot read left as written and
 * named by the fixer, and a `<` that cannot end the ld+json element early.
 * The last case runs the fixer itself, twice, on a throwaway page.
 *
 *   node scripts/lib/source-attribution.test.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const L = require('./source-attribution.js');

let pass = 0;
const fails = [];
function eq(label, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else fails.push(`${label} (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`);
}
const dec = L.decodeEntities;

// ── exactly once ───────────────────────────────────────────────────────────
eq('&amp;lt; is the text &lt;, not a "<"', dec('&amp;lt;'), '&lt;');
eq('&amp;amp; is the text &amp;', dec('&amp;amp;'), '&amp;');
eq('a numeric ampersand is read once too', dec('&#38;lt;'), '&lt;');
eq('apostrophe, decimal', dec('&#39;'), "'");
eq('apostrophe, hex', dec('&#x27;'), "'");
eq('apostrophe, upper-case X', dec('&#X27;'), "'");
eq('right quotation mark, decimal', dec('&#8217;'), '’');
eq('the names the site writes', dec('&ldquo;All That&rsquo;s Gold&rdquo;'), '“All That’s Gold”');

// ── as a browser reads it ──────────────────────────────────────────────────
eq('&#146; is a Windows-1252 apostrophe, not U+0092', dec('&#146;'), '’');
eq('&#150; is an en dash', dec('&#150;'), '–');
eq('&#151; is an em dash', dec('&#151;'), '—');
eq('&#128; is the euro sign', dec('&#128;'), '€');
eq('the same in hex', dec('&#x92;'), '’');
eq('&nbsp;, &#160; and &#xA0; agree', [dec('&nbsp;'), dec('&#160;'), dec('&#xA0;')], ['\u00A0', '\u00A0', '\u00A0']);

// ── left as written, never guessed ─────────────────────────────────────────
for (const ref of ['&#129;', '&#0;', '&#xD800;', '&#x110000;', '&unknown;', '&constructor;', '&eacute;', '&#39',
  '&copy 2020']) {
  eq(`${ref} is left as written`, dec(ref), ref);
}
eq('what is left is named', L.referencesIn(dec('Caf&eacute; &ldquo;notes&rdquo; &#0;')), ['&eacute;', '&#0;']);
eq('what is left twice is named once', L.referencesIn(dec('&eacute;t&eacute; &#0; &eacute;')), ['&eacute;', '&#0;']);
eq('a clean name names nothing', L.referencesIn(dec('&ldquo;All That&rsquo;s Gold&rdquo;')), []);

// ── the projection ─────────────────────────────────────────────────────────
const section = '<section class="editorial-section"><span class="article-section-label">Sources</span>'
  + '<p>From <a href="https://www.unicode.org/a" rel="noopener" target="_blank">&ldquo;All That&rsquo;s Gold&rdquo;</a>'
  + ' and again <a href="https://www.unicode.org/a" rel="noopener" target="_blank">the same page</a>.</p></section>';
eq('one citation per URL, named by its first anchor, decoded once', L.citationsFromSection(section),
  [{ '@type': 'WebPage', name: '“All That’s Gold”', url: 'https://www.unicode.org/a' }]);

const amp = '<a href="https://example.invalid/p?a=1&amp;b=2">One</a><a href="https://example.invalid/p?a=1&b=2">Two</a>';
eq('an href is decoded, so both spellings are one URL', L.citationsFromSection(amp),
  [{ '@type': 'WebPage', name: 'One', url: 'https://example.invalid/p?a=1&b=2' }]);

// ── the serialiser ─────────────────────────────────────────────────────────
const tagged = [{ '@type': 'WebPage', name: 'Why </script> and <b> matter', url: 'https://example.invalid/' }];
const rendered = L.renderCitationJson(tagged);
eq('no raw "<" reaches the page', rendered.includes('<'), false);
eq('JSON reads the name back as written', JSON.parse(`{${rendered.replace(/,$/, '')}}`).citation, tagged);

// ── a FAQPage-only host, projected twice ───────────────────────────────────
// The answers/ lane's pages carry one FAQPage node. Once projected, each
// citation is a nested "@type": "WebPage" node, and WebPage outranks FAQPage
// as a host. A host search that read nested nodes chose one the insert step
// cannot anchor on, so the second run returned null and the fixer reported
// "no JSON-LD CreativeWork node" on a page already carrying the array.
const faqPage = `<!DOCTYPE html>
<html lang="en"><head><title>T</title>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "Q?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "A."
      }
    }
  ]
}
</script>
</head><body></body></html>
`;
const faqList = [
  { '@type': 'WebPage', name: 'One', url: 'https://www.unicode.org/a' },
  { '@type': 'WebPage', name: 'Two', url: 'https://example.invalid/b' },
];
const faqOnce = L.withJsonLdCitations(faqPage, faqList);
eq('a FAQPage-only page takes the citation array', faqOnce !== null && /"@type": "FAQPage",\n {2}"citation": \[/.test(faqOnce), true);
eq('a second projection on it returns the same HTML, not null', L.withJsonLdCitations(faqOnce, faqList), faqOnce);
eq('an edited Sources block re-syncs on it',
  L.citationsInJsonLd(L.withJsonLdCitations(faqOnce, faqList.slice(0, 1)) || ''), faqList.slice(0, 1));
eq('and stripping the array reproduces the page', L.withJsonLdCitations(faqOnce, []), faqPage);

// ── the fixer, end to end, on a throwaway page ─────────────────────────────
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'source-attribution-'));
const page = path.join(dir, 'index.html');
fs.writeFileSync(page, `<!DOCTYPE html>
<html lang="en"><head><title>T</title>
<script type="application/ld+json">{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "T"
}</script>
</head><body>
<section class="editorial-section">
  <span class="article-section-label">Sources</span>
  <div class="source-note">
    <p>Dates come from <a href="https://www.unicode.org/a" rel="noopener" target="_blank">Why &#60;/script&#62; and &lt;b&gt; matter</a> and <a href="https://example.invalid/b" rel="nofollow noopener" target="_blank">Caf&eacute; &ldquo;notes&rdquo;</a>.</p>
  </div>
</section>
</body></html>
`);
const fixer = path.join(__dirname, '..', 'fix-source-attribution.js');
const run = (...args) => spawnSync(process.execPath, [fixer, ...args, page], { encoding: 'utf8' });
try {
  const first = run('--write');
  eq('the fixer writes the citations', first.status === 0 && /1 file\(s\) updated/.test(first.stdout), true);
  eq('and names the reference it could not read',
    first.stderr.includes('citation name "Caf&eacute; “notes”" keeps &eacute; as text'), true);
  const html = fs.readFileSync(page, 'utf8');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  eq('the page still has one ld+json block', blocks.length, 1);
  let names = null;
  try { names = JSON.parse(blocks[0][1]).citation.map((c) => c.name); } catch { names = 'unparsable'; }
  eq('which parses, with the names a reader sees', names, ['Why </script> and <b> matter', 'Caf&eacute; “notes”']);
  const second = run();
  eq('a second run changes nothing', /0 file\(s\) would change/.test(second.stdout), true);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`source-attribution: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
