'use strict';

// Which files count as "a page that must carry the site-wide infra tags".
//
// Shared by scripts/check-gtm.js, scripts/check-ads.js and
// scripts/check-funding-choices.js. The three ask different questions (GTM
// container, AdSense loader, Funding Choices tag) but they must agree on
// WHICH files they are asking about — so that definition lives here, once.
//
// Why this file exists: until 2026-08-23 each script carried its own
// byte-identical copy of the rule. When PR #793 added Naver's site-ownership
// verification file to the repo root, all three went red at once, and the fix
// (`VERIFICATION_STUB_RE` plus its eight-line rationale) had to be pasted into
// three places to clear it. One rule, three copies, three chances to drift —
// the same hazard CLAUDE.md already names for the translation-parity
// audit/gate pair, which is why those two share
// scripts/lib/content-fingerprint.js rather than each defining "changed".

const path = require('path');

// Patterns in the file path that indicate files to skip
const SKIP_SEGMENTS = ['embed', 'widget', 'test', 'demo', '404', '_root'];

// Also skip files under build/helper directories (node_modules, etc.)
const SKIP_DIRS = ['node_modules', 'reports', 'data', 'functions', 'fonts'];

// Search-engine site-ownership verification files (e.g. Naver's HTML-upload
// method — see naverfc08aab480545cfd1d61489b3536a5e6.html) are plain-text
// stubs at the site root, not real pages: they must stay byte-exact to what
// the search engine issued, so page-infra tags like this one can never be
// injected into them. Detected by content signature rather than filename,
// so a future engine's verification file doesn't need a new entry here —
// every major search engine's file-upload method emits a single
// "<service>-site-verification: <filename>" line as the entire content.
const VERIFICATION_STUB_RE = /^[\w-]+-site-verification:\s/;

// Petal Search (Huawei) is the exception to that single-line shape: its
// HTML-file method issues `<token>.html` whose entire content is the bare hex
// token, with no prefix. Matched narrowly (the whole file is one 8-64 char hex
// word) so a real page, which always has markup, can never be mistaken for it.
const BARE_TOKEN_STUB_RE = /^[0-9a-f]{8,64}$/;

// Pages that must NOT carry the AdSense loader (added 2026-09-20). Two
// classes, both checked by scripts/check-ads.js as "loader absent":
//  - the 404 page. Google's placement policy disallows ads on screens without
//    publisher content, with error pages as its standard example — and this
//    site's /404 is its single most bot-hit URL (GA4 2026-09: Singapore
//    datacenter traffic landing on it at a 0.03 ad-impression rate), so the
//    loader there was ad requests from automation on a page that earns
//    nothing.
//  - the embed widget SOURCES — `<tool>/embed/index.html`, the documents the
//    /embed/ documentation pages tell other sites to iframe (verified against
//    those pages' own `<iframe src>` values, 2026-09-20). An ad request from
//    inside a cross-domain iframe carries the host page's URL, which is not in
//    this account's Sites list, so it can never fill — and ads inside iframes
//    on other people's sites are a placement-policy exposure with no revenue
//    on the other side. The /embed/… documentation pages themselves (leading
//    `embed` segment) are ordinary indexable, sitemapped pages read directly
//    by visitors and keep their loader; shouldSkipPath() merely stops the
//    "must carry it" rule from demanding it there.
// GTM and the Funding Choices tag are deliberately NOT removed from these
// pages: the Funding Choices message is also the consent signal GA4 runs
// under (consent mode for analytics is on), so it stays wherever GTM does.
function isAdFreePage(filePath, root) {
  const rel = path.relative(root, filePath).replace(/\\/g, '/');
  if (rel === '404.html') return true;
  const segs = rel.split('/');
  // A non-leading `embed` directory is an iframe source; a leading one is docs.
  return segs.slice(1, -1).some((seg) => seg.toLowerCase() === 'embed');
}

// Path-only test: does any segment of the file's path mark it as non-page
// (an embed/widget/test/demo/404/_root file, or a build/helper directory)?
function shouldSkipPath(filePath, root) {
  const rel = path.relative(root, filePath).replace(/\\/g, '/');
  const segments = rel.split('/');

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (SKIP_SEGMENTS.includes(lower)) return true;
    if (SKIP_DIRS.includes(lower)) return true;
    // skip test/demo filenames
    if (/\.(test|demo|widget|embed)\b/i.test(seg)) return true;
  }
  return false;
}

// Content test: is this a search-engine verification stub rather than a page?
// Separate from shouldSkipPath() because it needs the file body, which the
// callers only read once they know the path itself is not skippable.
function isVerificationStub(content) {
  return VERIFICATION_STUB_RE.test(content.trimStart()) ||
    BARE_TOKEN_STUB_RE.test(content.trim());
}

// The <script> elements a browser would run: comments, <noscript> and
// <template> are consumed first, and a data block (JSON-LD, text/plain) is not
// a script. The tag checks used to count a substring anywhere in the file, so a
// page with every loader removed passed on its <noscript> iframe or a comment.
const MARKUP_RE = /<!--[\s\S]*?(?:-->|$)|<(noscript|template)\b[\s\S]*?<\/\1\s*>|<script\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/script\s*>/gi;

function attr(attrs, name) {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

function liveScripts(content) {
  const out = [];
  for (const m of content.matchAll(MARKUP_RE)) {
    if (m[2] === undefined) continue;
    const type = (attr(m[2], 'type') || '').trim().toLowerCase();
    if (type && type !== 'module' && !/(java|ecma)script/.test(type)) continue;
    out.push({ src: attr(m[2], 'src'), body: m[3] });
  }
  return out;
}

// The inline GTM snippet for this container.
function hasGtmLoader(content, id) {
  return liveScripts(content).some((s) => s.src === null &&
    s.body.includes('gtm.start') &&
    s.body.includes('googletagmanager.com/gtm.js') &&
    new RegExp(`['"\`]${id}['"\`]`).test(s.body));
}

// A <script src> that is exactly this URL.
function hasScriptSrc(content, url) {
  return liveScripts(content).some((s) => s.src === url);
}

module.exports = {
  liveScripts,
  hasGtmLoader,
  hasScriptSrc,
  SKIP_SEGMENTS,
  SKIP_DIRS,
  VERIFICATION_STUB_RE,
  shouldSkipPath,
  isVerificationStub,
  isAdFreePage
};
