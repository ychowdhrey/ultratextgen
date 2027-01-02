#!/usr/bin/env node
'use strict';

/**
 * A report's Copy button on the name board (name-reports.js) answers a refused
 * or missing clipboard with a failed state, and never claims a copy.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(path.join(__dirname, 'name-reports.js'), 'utf8');

function node(tag) {
  const classes = new Set();
  const listeners = {};
  return {
    tag,
    children: [],
    textContent: '',
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: () => {}
    },
    set className(v) { String(v).split(' ').filter(Boolean).forEach((c) => classes.add(c)); },
    appendChild(child) { this.children.push(child); return child; },
    insertBefore(child) { this.children.unshift(child); return child; },
    setAttribute() {},
    addEventListener: (type, fn) => { listeners[type] = fn; },
    click: () => listeners.click()
  };
}

function find(root, cls) {
  if (root.classList && root.classList.contains(cls)) return root;
  for (const child of root.children) {
    const hit = find(child, cls);
    if (hit) return hit;
  }
  return null;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

async function board(lang, clipboard, text) {
  const mount = node('div');
  const timers = [];
  const window = {};
  vm.runInNewContext(SOURCE, {
    window,
    location: { hash: '' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: clipboard ? { clipboard } : {},
    document: { documentElement: { lang }, getElementById: () => mount, createElement: node },
    fetch: () => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ reports: [{ id: '1', name: 'Nick', outcome: 'accepted' }], tally: [] })
    }),
    setTimeout: (fn) => timers.push(fn),
    clearTimeout: () => {}
  });
  window.UltraTextGen.nameReports.mountBoard({ mount: 'm', text });
  await tick();
  await tick();
  const copy = find(mount, 'nr-copy');
  assert.ok(copy, 'the board rendered a Copy button');
  return { copy, timers };
}

(async () => {
  const refused = { writeText: () => Promise.reject(new Error('denied')) };
  const cases = [
    ['en', refused, undefined, '✗ Failed'],
    ['en', null, undefined, '✗ Failed'],
    ['kk', refused, { copy: 'Көшіру' }, '✗ Қате'],
    ['en', refused, { failed: 'Nope' }, 'Nope']
  ];
  for (const [lang, clipboard, text, word] of cases) {
    const { copy, timers } = await board(lang, clipboard, text);
    const label = copy.textContent;
    copy.click();
    await tick();
    assert.strictEqual(copy.textContent, word);
    assert.ok(copy.classList.contains('copy-error'));
    timers.pop()();
    assert.strictEqual(copy.textContent, label, 'the label comes back');
    assert.ok(!copy.classList.contains('copy-error'));
  }

  const written = [];
  const { copy } = await board('en', { writeText: (t) => { written.push(t); return Promise.resolve(); } });
  copy.click();
  await tick();
  assert.deepStrictEqual(written, ['Nick']);
  assert.strictEqual(copy.textContent, 'Copied');
  assert.ok(!copy.classList.contains('copy-error'));

  console.log('nameReports.test.js: PASS');
})().catch((err) => { console.error(err); process.exit(1); });
