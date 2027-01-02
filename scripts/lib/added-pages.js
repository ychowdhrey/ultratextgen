'use strict';

// Which paths in a `git diff --name-status -z -M --diff-filter=AR` are new pages.
//
// `--diff-filter=A` alone lets a page arrive by `git mv`: git reports R, and an
// add-only gate sees nothing. A rename is still not a new page when it is a
// retirement that stays in its own language: same locale prefix, and
// `_redirects` sends the old URL to the new one. Git pairs any deleted page with
// a similar added one, and templated pages are very similar, so the redirect is
// what separates a slug change from an unrelated delete plus add.

const { parseRedirects } = require('./redirects-parse');

const urlKey = (p) => `/${p.replace(/^\//, '').replace(/index\.html$/, '')}`.replace(/\/?$/, '/');

function newPagePaths(nameStatusZ, locales, redirectsText) {
  const localeOf = (rel) => (locales.includes(rel.split('/')[0]) ? rel.split('/')[0] : '');
  const retired = new Set(parseRedirects(redirectsText || '').rules.map((r) => `${urlKey(r.from)} ${urlKey(r.to)}`));
  const parts = nameStatusZ.split('\0');
  const out = [];
  let i = 0;
  while (i < parts.length && parts[i]) {
    if (parts[i][0] !== 'R') {
      out.push(parts[i + 1]);
      i += 2;
      continue;
    }
    const from = parts[i + 1];
    const to = parts[i + 2];
    i += 3;
    if (localeOf(from) !== localeOf(to) || !retired.has(`${urlKey(from)} ${urlKey(to)}`)) out.push(to);
  }
  return out;
}

module.exports = { newPagePaths };
