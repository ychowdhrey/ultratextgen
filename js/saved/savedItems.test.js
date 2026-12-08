/**
 * savedItems.test.js — node js/saved/savedItems.test.js
 *
 * Assertions for the typed saved-items store: record validation, identity,
 * ordering, the cap, the analytics payload, and the migration off the old
 * flat "utg_saved_styles" array.
 *
 * Same idiom as js/counter/counterRules.test.js — no framework, no
 * dependencies, no DOM beyond the two stubs below. It exists for the same
 * stated reason that one does: this module asserts something a visual check
 * cannot verify. A saved symbol that silently fails to persist, or a
 * migration that drops a returning user's saved fonts, looks identical to a
 * working one until someone comes back a week later.
 */

'use strict';

let pass = 0;
const failures = [];

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { pass++; return; }
  failures.push(`${label}\n      expected ${e}\n      actual   ${a}`);
}

function ok(cond, label) { eq(!!cond, true, label); }

/* ---- stubs ------------------------------------------------------------- */

function makeStorage(seed) {
  const map = Object.assign({}, seed);
  return {
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    _dump: () => map
  };
}

/** Load a fresh copy of the module against a given localStorage seed. The
 *  module is an IIFE that reads storage once at load, so each scenario needs
 *  its own evaluation rather than a shared require(). */
function load(seed) {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, 'saved-items.js'), 'utf8');

  const events = [];
  const dataLayer = [];
  const storage = makeStorage(seed || {});
  const listeners = {};
  const win = {
    localStorage: storage, dataLayer,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  };
  const sandbox = {
    window: win,
    localStorage: storage,
    document: {
      addEventListener() {},
      dispatchEvent(e) { events.push(e); return true; }
    },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    Date
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  const fire = (type, ev) => (listeners[type] || []).forEach((fn) => fn(ev));
  return { api: win.UltraTextGen.saved, dataLayer, events, storage, fire };
}

/** Two tabs over one localStorage: the same module evaluated twice. */
function loadTwoTabs(seed) {
  const a = load(seed);
  const b = load();
  // Point tab B at tab A's storage, then reload B's view of it.
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, 'saved-items.js'), 'utf8');
  const listeners = {};
  const win = {
    localStorage: a.storage, dataLayer: [],
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  };
  const events = [];
  const sandbox = {
    window: win, localStorage: a.storage,
    document: { addEventListener() {}, dispatchEvent(e) { events.push(e); return true; } },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    Date
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  void b;
  return {
    a,
    b: { api: win.UltraTextGen.saved, events, fire: (type, ev) => (listeners[type] || []).forEach((fn) => fn(ev)) }
  };
}

/* ---- a fresh store ----------------------------------------------------- */

{
  const { api } = load();
  eq(api.all(), [], 'empty store returns no records');
  eq(api.count(), 0, 'empty store counts zero');
  eq(api.has('symbol', '★'), false, 'empty store has nothing');
}

/* ---- toggling ---------------------------------------------------------- */

{
  const { api, dataLayer } = load();
  eq(api.toggle({ type: 'symbol', value: '★', label: 'Black Star' }), true, 'first toggle saves');
  eq(api.has('symbol', '★'), true, 'saved symbol is present');
  eq(api.count('symbol'), 1, 'one symbol saved');
  eq(api.toggle({ type: 'symbol', value: '★', label: 'Black Star' }), false, 'second toggle removes');
  eq(api.has('symbol', '★'), false, 'removed symbol is gone');

  eq(dataLayer.map((e) => e.event), ['save_style', 'unsave_style'], 'both events fired');
  eq(dataLayer[0].item_type, 'symbol', 'save event carries the item type');
  eq(dataLayer[0].item_label, 'Black Star', 'save event carries the label');
  eq(dataLayer[0].style_name, undefined, 'style_name is omitted for a non-style');
}

{
  // style_name is retained for styles so the existing GA4 reports keep working.
  const { api, dataLayer } = load();
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' });
  eq(dataLayer[0].style_name, 'Bold', 'style_name still set for a saved style');
  eq(dataLayer[0].item_type, 'style', 'item_type distinguishes it');
}

/* ---- identity is (type, value), not label ------------------------------ */

{
  const { api } = load();
  api.toggle({ type: 'symbol', value: '★', label: 'Black Star' });
  eq(api.toggle({ type: 'symbol', value: '★', label: 'Estrella negra' }), false,
    'the same glyph under a different locale label is the same record');
  eq(api.count('symbol'), 0, 'so toggling it again removes rather than duplicates');
}

{
  const { api } = load();
  api.toggle({ type: 'symbol', value: 'Bold', label: 'Bold' });
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' });
  eq(api.count(), 2, 'the same value under two types are two records');
  eq(api.count('style'), 1, 'counted separately by type');
}

/* ---- validation -------------------------------------------------------- */

{
  const { api, dataLayer } = load();
  eq(api.toggle(null), null, 'null is rejected');
  eq(api.toggle({ type: 'symbol' }), null, 'a record with no value is rejected');
  eq(api.toggle({ type: 'symbol', value: '' }), null, 'an empty value is rejected');
  eq(api.toggle({ type: 'font', value: 'x' }), null, 'an unknown type is rejected');
  eq(api.toggle({ type: 'symbol', value: 5 }), null, 'a non-string value is rejected');
  eq(dataLayer.length, 0, 'a rejected record fires no analytics event');
  eq(api.count(), 0, 'and stores nothing');
}

/* ---- ordering and the cap ---------------------------------------------- */

{
  const { api } = load();
  api.toggle({ type: 'symbol', value: 'a', label: 'a' });
  api.toggle({ type: 'symbol', value: 'b', label: 'b' });
  eq(api.all('symbol').map((r) => r.value), ['b', 'a'], 'newest first');
}

{
  const { api } = load();
  for (let i = 0; i < 210; i++) api.toggle({ type: 'symbol', value: 's' + i, label: 's' + i });
  eq(api.count(), 200, 'the store caps at 200 records');
  eq(api.all()[0].value, 's209', 'and keeps the newest');
}

/* ---- the cap evicts by type -------------------------------------------- */

/** A full store as the module writes it: newest first, the style saved
 *  before every symbol, so it sits at the END of the list. */
function fullStore(symbols, withStyle) {
  const list = [];
  for (let i = symbols - 1; i >= 0; i--) list.push({ type: 'symbol', value: 's' + i, label: 's' + i, href: '', t: 10 + i });
  if (withStyle) list.push({ type: 'style', value: 'Bold', label: 'Bold', href: '', t: 1 });
  return list;
}

{
  // One shared list, one cap. Trimming the tail evicted the oldest record of
  // ANY type, so a symbol filling the store deleted a font style saved earlier.
  const { api, events } = load({ utg_saved_items: JSON.stringify(fullStore(199, true)) });
  eq(api.count(), 200, 'the store starts full: 1 style + 199 symbols');
  api.toggle({ type: 'symbol', value: 'one-more', label: 'one-more' });
  eq(api.count(), 200, 'one more symbol takes the store over the cap and back to 200');
  eq(api.has('style', 'Bold'), true, 'the style saved earlier survives a symbol filling the store');
  eq(api.has('symbol', 's0'), false, 'the oldest symbol goes instead');
  eq(api.lastEvicted(), [{ type: 'symbol', value: 's0', label: 's0' }], 'lastEvicted() names what was pushed out');
  eq(events[events.length - 1].detail.evicted, [{ type: 'symbol', value: 's0', label: 's0' }],
    'and utg:savedchange carries it, so a host could say so');
}

{
  // 200 symbols and one style saved earlier, then a 201st symbol.
  const { api, storage } = load({ utg_saved_items: JSON.stringify(fullStore(200, true)) });
  api.set({ type: 'symbol', value: 's200', label: 's200' }, true);
  ok(api.has('style', 'Bold'), 'a 201st symbol never evicts the saved style');
  eq(api.has('symbol', 's0'), false, 'the oldest symbol is evicted');
  ok(api.has('symbol', 's200') && api.has('symbol', 's2'), 'the new symbol and the newer ones stay');
  eq(api.count(), 200, 'and the store is back at the cap');
  const stored = JSON.parse(storage.getItem('utg_saved_items'));
  ok(stored.some((r) => r.type === 'style' && r.value === 'Bold'), 'the stored list still holds the style');
  eq(JSON.parse(storage.getItem('utg_saved_styles')), ['Bold'], 'and the legacy style key keeps it too');
}

{
  // Fallback: a type with nothing else to give evicts the oldest record overall.
  const { api } = load({ utg_saved_items: JSON.stringify(fullStore(200, false)) });
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' });
  eq(api.count(), 200, 'the first style into a full store keeps it at the cap');
  ok(api.has('style', 'Bold'), 'the new style is saved');
  eq(api.lastEvicted(), [{ type: 'symbol', value: 's0', label: 's0' }],
    'with no older style to give, the oldest record overall goes');
}

{
  const { api, events } = load();
  api.toggle({ type: 'symbol', value: '★', label: '★' });
  eq(api.lastEvicted(), [], 'a save under the cap evicts nothing');
  eq(events[events.length - 1].detail.evicted, [], 'and the event says so');
}

/* ---- the store cannot be mutated through what it hands out ------------- */

{
  const { api } = load();
  api.toggle({ type: 'symbol', value: '★', label: 'Black Star' });
  const list = api.all('symbol');
  list.length = 0;
  eq(api.count('symbol'), 1, 'emptying the returned array does not empty the store');
}

/* ---- clear ------------------------------------------------------------- */

{
  const { api } = load();
  api.toggle({ type: 'symbol', value: '★', label: '★' });
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' });
  api.clear('symbol');
  eq(api.count('symbol'), 0, 'clear(type) empties that type');
  eq(api.count('style'), 1, 'and leaves the others alone');
  api.clear();
  eq(api.count(), 0, 'clear() empties everything');
}

/* ---- migration off the old flat style array ---------------------------- */

{
  const { api } = load({ utg_saved_styles: JSON.stringify(['Bold', 'Cursive']) });
  eq(api.count('style'), 2, 'pre-typed saved styles are read in');
  ok(api.has('style', 'Bold'), 'and are addressable by the new API');
  eq(api.count('symbol'), 0, 'without inventing records of other types');
}

{
  // Migration must not duplicate a style the typed store already holds.
  const { api } = load({
    utg_saved_items: JSON.stringify([{ type: 'style', value: 'Bold', label: 'Bold', t: 5 }]),
    utg_saved_styles: JSON.stringify(['Bold', 'Cursive'])
  });
  eq(api.count('style'), 2, 'an already-migrated style is not folded in twice');
  eq(api.all('style').map((r) => r.value).sort(), ['Bold', 'Cursive'], 'and both survive');
}

{
  const { api, storage } = load({ utg_saved_styles: JSON.stringify(['Bold', 'Cursive']) });
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' }); // remove it
  eq(JSON.parse(storage.getItem('utg_saved_styles')), ['Cursive'],
    'the legacy key is kept in step, so an older cached script.js cannot resurrect it');
  ok(storage.getItem('utg_saved_items'), 'and the typed key is written');
}

{
  const { api } = load({ utg_saved_items: '{ not json' });
  eq(api.count(), 0, 'corrupt storage reads as empty rather than throwing');
}

{
  const { api } = load({ utg_saved_items: JSON.stringify([{ type: 'nope', value: 'x' }, { junk: 1 }]) });
  eq(api.count(), 0, 'malformed stored records are dropped on read');
}

/* ---- storage being unavailable is survivable --------------------------- */

{
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, 'saved-items.js'), 'utf8');
  const throwing = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); }
  };
  const win = { localStorage: throwing, dataLayer: [] };
  const sandbox = {
    window: win, localStorage: throwing,
    document: { addEventListener() {}, dispatchEvent() {} },
    CustomEvent: function () {}, Date
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  const api = win.UltraTextGen.saved;
  eq(api.count(), 0, 'a throwing localStorage loads as empty');
  eq(api.toggle({ type: 'symbol', value: '★', label: '★' }), true,
    'and saving still works in memory for the life of the page');
  eq(api.has('symbol', '★'), true, 'the in-memory record is readable');
  api.toggle({ type: 'symbol', value: '♥', label: '♥' });
  eq(api.count(), 2, 'a second save keeps the first when storage cannot be read');
}

/* ---- storage readable but refusing writes (quota) ---------------------- */

{
  // getItem works and setItem throws QuotaExceededError. Each toggle re-reads
  // the stored list first; with writes refused that re-read returned the OLD
  // list and replaced the in-memory one, so the second save erased the first.
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, 'saved-items.js'), 'utf8');
  const map = {};
  let refuse = true;
  const quota = {
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { if (refuse) throw new Error('QuotaExceededError'); map[k] = String(v); }
  };
  const win = { localStorage: quota, dataLayer: [], addEventListener() {} };
  const sandbox = {
    window: win, localStorage: quota,
    document: { addEventListener() {}, dispatchEvent() {} },
    CustomEvent: function () {}, Date
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  const api = win.UltraTextGen.saved;
  api.toggle({ type: 'symbol', value: '★', label: 'Star' });
  api.toggle({ type: 'symbol', value: '♥', label: 'Heart' });
  eq(api.count(), 2, 'a refused write does not make the next save erase the first');
  ok(api.has('symbol', '★') && api.has('symbol', '♥'), 'both saves stay readable for the life of the page');
  api.toggle({ type: 'symbol', value: '★', label: 'Star' });
  eq(api.has('symbol', '★'), false, 'unsaving still works while storage refuses writes');
  refuse = false;
  api.toggle({ type: 'symbol', value: '☆', label: 'Outline' });
  const stored = JSON.parse(map['utg_saved_items']).map((r) => r.value).sort();
  eq(stored, ['☆', '♥'], 'once storage accepts writes again, memory (not the stale store) is what is saved');
}

/* ---- two tabs: no save is lost ---------------------------------------- */

{
  // Both tabs open first, so each loaded an empty list. Tab A saves, then
  // tab B (still holding the list it loaded) saves something else. Before
  // the re-read, B's write replaced the whole store and A's save was gone.
  const { a, b } = loadTwoTabs();
  a.api.toggle({ type: 'symbol', value: '★', label: 'Star' });
  b.api.toggle({ type: 'style', value: 'Ultra Bold', label: 'Ultra Bold' });
  const stored = JSON.parse(a.storage.getItem('utg_saved_items')).map((r) => r.type + ':' + r.value).sort();
  eq(stored, ['style:Ultra Bold', 'symbol:★'], 'a save in a stale tab keeps the other tab\'s save');

  // Removing in the stale tab removes only that record.
  b.api.toggle({ type: 'style', value: 'Ultra Bold' });
  eq(JSON.parse(a.storage.getItem('utg_saved_items')).map((r) => r.value), ['★'],
    'an unsave in one tab does not resurrect or drop the other tab\'s records');

  // Tab B learns about A's change from the storage event, without reloading.
  a.api.toggle({ type: 'symbol', value: '♥', label: 'Heart' });
  eq(b.api.has('symbol', '♥'), false, 'before the storage event, tab B still shows its old list');
  const before = b.events.length;
  b.fire('storage', { key: 'utg_saved_items' });
  eq(b.api.has('symbol', '♥'), true, 'a storage event refreshes the other tab');
  eq(b.events.length, before + 1, 'and announces the change so stars and the strip re-render');
  b.fire('storage', { key: 'some_other_key' });
  eq(b.events.length, before + 1, 'unrelated storage keys are ignored');
}

/* ---- set(): a press carries its intent, not a flip --------------------- */

{
  const { api, dataLayer, events } = load();
  eq(api.set({ type: 'style', value: 'Bold', label: 'Bold' }, true), true, 'set(rec, true) saves an absent record');
  eq(api.has('style', 'Bold'), true, 'and it is stored');
  const rows = dataLayer.length;
  const evs = events.length;
  eq(api.set({ type: 'style', value: 'Bold', label: 'Bold' }, true), true, 'set(rec, true) on a saved record keeps it saved');
  eq(api.has('style', 'Bold'), true, 'rather than removing it the way toggle() would');
  eq(dataLayer.length, rows, 'a no-op set records no save_style row');
  eq(events.length, evs, 'and announces no change');
  eq(api.set({ type: 'style', value: 'Bold' }, false), false, 'set(rec, false) removes a saved record');
  eq(api.has('style', 'Bold'), false, 'and it is gone');
  eq(api.set({ type: 'style', value: 'Bold' }, false), false, 'set(rec, false) on an absent record is a no-op');
  eq(dataLayer.map((e) => e.event), ['save_style', 'unsave_style'], 'only the two real changes fired events');
  eq(api.set({ type: 'font', value: 'x' }, true), null, 'set() rejects a malformed record like toggle()');
}

{
  // The defect set() exists for. Tab B painted its star while the store was
  // empty; tab A then saved the style. B's visitor sees "Save" and presses it.
  // toggle() re-read the store, found the style, and REMOVED it. set(…, true)
  // re-reads the same store and leaves it saved.
  const { a, b } = loadTwoTabs();
  a.api.toggle({ type: 'style', value: 'Ultra Bold', label: 'Ultra Bold' });
  eq(b.api.has('style', 'Ultra Bold'), false, 'the stale tab still believes the style is unsaved');
  eq(b.api.set({ type: 'style', value: 'Ultra Bold', label: 'Ultra Bold' }, true), true,
    'pressing a stale "Save" in the other tab keeps the item saved');
  eq(JSON.parse(a.storage.getItem('utg_saved_items')).map((r) => r.value), ['Ultra Bold'],
    'the stored list still holds it, once');
  eq(b.api.has('style', 'Ultra Bold'), true, 'and the stale tab now knows it is saved');
}

/* ---- the store says when a write was refused --------------------------- */

{
  // A refused write leaves the record in memory only, so a star reading
  // "Saved" would be a promise the next page load breaks. unsaved() is how a
  // host finds out: true while the last write was refused, false once one
  // lands, and never true merely because storage was never written.
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, 'saved-items.js'), 'utf8');
  function withStorage(storage) {
    const win = { localStorage: storage, dataLayer: [], addEventListener() {} };
    const sandbox = {
      window: win, localStorage: storage,
      document: { addEventListener() {}, dispatchEvent() {} },
      CustomEvent: function () {}, Date
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);
    return win.UltraTextGen.saved;
  }
  const unsaved = (api) => typeof api.unsaved === 'function' ? api.unsaved() : 'no accessor';

  const allowed = load().api;
  eq(unsaved(allowed), false, 'unsaved() is false before any write');
  allowed.set({ type: 'symbol', value: '★', label: 'Star' }, true);
  eq(unsaved(allowed), false, 'unsaved() stays false when the write lands');

  const blocked = withStorage({
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('SecurityError'); }
  });
  eq(unsaved(blocked), false, 'blocked storage alone is not a refused write');
  blocked.set({ type: 'symbol', value: '★', label: 'Star' }, true);
  eq(unsaved(blocked), true, 'a save with storage blocked reports unsaved');

  const map = {};
  let refuse = true;
  const quota = withStorage({
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { if (refuse) throw new Error('QuotaExceededError'); map[k] = String(v); }
  });
  quota.set({ type: 'style', value: 'Ultra Bold', label: 'Ultra Bold' }, true);
  eq(unsaved(quota), true, 'a save refused by quota reports unsaved');
  refuse = false;
  quota.set({ type: 'symbol', value: '♥', label: 'Heart' }, true);
  eq(unsaved(quota), false, 'the next write that lands clears it');
}

/* ---- utg:savedchange says what changed (2026-12-08) -------------------- */
/* detail gains op ("save" | "unsave" | "clear" | "sync") and itemType (the
   record's type for a save or an unsave, undefined otherwise) and keeps count
   and evicted. Still one event per change, so the last event is still the
   change's own (the cap tests above read events[events.length - 1]). */

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// No event at all reads as an empty one, so a missing dispatch is a FAIL line
// rather than a TypeError that stops every assertion after it.
const last = (events) => events[events.length - 1] || { type: undefined, detail: {} };

{
  const { api, events } = load();
  api.toggle({ type: 'symbol', value: '★', label: 'Black Star' });
  eq(events.length, 1, 'op: a save dispatches one event');
  eq(last(events).type, 'utg:savedchange', 'op: and it is utg:savedchange');
  eq(Object.keys(last(events).detail), ['count', 'evicted', 'op', 'itemType'], 'op: the detail is { count, evicted, op, itemType }');
  eq(last(events).detail, { count: 1, evicted: [], op: 'save', itemType: 'symbol' }, 'op: a save says save and its type');
  api.toggle({ type: 'symbol', value: '★', label: 'Black Star' });
  eq(last(events).detail, { count: 0, evicted: [], op: 'unsave', itemType: 'symbol' }, 'op: an unsave says unsave and its type');
  api.set({ type: 'style', value: 'Bold', label: 'Bold' }, true);
  eq([last(events).detail.op, last(events).detail.itemType], ['save', 'style'], 'op: set(rec, true) is a save of a style');
  api.set({ type: 'style', value: 'Bold' }, false);
  eq([last(events).detail.op, last(events).detail.itemType], ['unsave', 'style'], 'op: set(rec, false) is an unsave');
  api.set({ type: 'printable', value: '/printables/x/', label: 'x' }, true);
  eq([last(events).detail.op, last(events).detail.itemType], ['save', 'printable'], 'op: a printable save names its type');
  const before = events.length;
  api.clear('printable');
  eq(events.length, before + 1, 'op: a clear dispatches one event');
  eq(last(events).detail.op, 'clear', 'op: and says clear');
  ok(has(last(events).detail, 'itemType') && last(events).detail.itemType === undefined, 'op: with itemType present and undefined');
  api.clear();
  eq(last(events).detail.op, 'clear', 'op: clear() with no type says clear too');
}

{
  const { a, b } = loadTwoTabs();
  a.api.toggle({ type: 'symbol', value: '♥', label: 'Heart' });
  b.fire('storage', { key: 'utg_saved_items' });
  const d = last(b.events).detail;
  eq([d.op, d.count], ['sync', 1], 'op: another tab\'s change arrives as sync, with the count it read');
  ok(has(d, 'itemType') && d.itemType === undefined, 'op: a sync names no item type');
}

{
  // A save at the cap evicts one record and count does not move: op is what
  // tells it apart from nothing happening.
  const { api, events } = load({ utg_saved_items: JSON.stringify(fullStore(199, true)) });
  api.toggle({ type: 'symbol', value: 'one-more', label: 'one-more' });
  eq(last(events).detail, { count: 200, evicted: [{ type: 'symbol', value: 's0', label: 's0' }], op: 'save', itemType: 'symbol' },
    'op: a save at the cap is still a save, with the eviction it caused');
}

{
  // The rows are byte for byte what they were.
  const { api, dataLayer } = load();
  api.toggle({ type: 'symbol', value: '★', label: 'Black Star' });
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' });
  api.toggle({ type: 'style', value: 'Bold', label: 'Bold' });
  const rows = dataLayer.map((r) => JSON.stringify(r, (k, v) => (v === undefined ? '<undefined>' : v)));
  eq(rows, [
    '{"event":"save_style","item_type":"symbol","item_label":"Black Star","style_name":"<undefined>"}',
    '{"event":"save_style","item_type":"style","item_label":"Bold","style_name":"Bold"}',
    '{"event":"unsave_style","item_type":"style","item_label":"Bold","style_name":"Bold"}'
  ], 'save and unsave rows are unchanged');
}

/* ---- follow: a followed collection, kept apart from saved items -------- */
/* { type: "follow", value: "c:<collection path>", label, href, t }. Stored
   like the others, but a follow pushes no dataLayer row, has a cap of its own
   (it never counts toward or evicts a saved item, and a saved item never
   evicts it), and all(), count() and clear() with no type leave it out, so no
   surface that renders saved items can list one. */

const HEART = { type: 'follow', value: 'c:library/heart-symbols', label: 'Heart Symbols', href: '/library/heart-symbols/' };
function follows(n, t0) {
  const list = [];
  for (let i = n - 1; i >= 0; i--) list.push({ type: 'follow', value: 'c:library/f' + i, label: 'F' + i, href: '/library/f' + i + '/', t: (t0 || 0) + i });
  return list;
}

{
  const { api, dataLayer, events, storage } = load();
  eq(api.set(HEART, true), true, 'follow: set(rec, true) follows');
  eq(api.has('follow', 'c:library/heart-symbols'), true, 'follow: has() sees it');
  eq(dataLayer.length, 0, 'follow: and pushes NO dataLayer row');
  eq(events.length, 1, 'follow: one utg:savedchange');
  eq(last(events).detail, { count: 0, evicted: [], op: 'save', itemType: 'follow' }, 'follow: op save, itemType follow, count of saved items only');
  const stored = JSON.parse(storage.getItem('utg_saved_items')) || [];
  const s0 = stored[0] || {};
  eq(stored.length, 1, 'follow: it is stored with the other records');
  eq([s0.type, s0.value, s0.label, s0.href, typeof s0.t],
    ['follow', 'c:library/heart-symbols', 'Heart Symbols', '/library/heart-symbols/', 'number'], 'follow: as { type, value, label, href, t }');
  eq(JSON.parse(storage.getItem('utg_saved_styles')), [], 'follow: and never in the legacy style list');
  eq(api.set(HEART, true), true, 'follow: following again is a no-op');
  eq(events.length, 1, 'follow: with no event');
  eq(api.set(HEART, false), false, 'follow: set(rec, false) unfollows');
  eq(dataLayer.length, 0, 'follow: still no dataLayer row');
  eq(events.length, 2, 'follow: one more event');
  eq(last(events).detail, { count: 0, evicted: [], op: 'unsave', itemType: 'follow' }, 'follow: op unsave, itemType follow');
  api.toggle(HEART);
  api.toggle(HEART);
  eq(dataLayer.length, 0, 'follow: toggle() pushes no row either');
}

{
  const { api, dataLayer } = load();
  eq(api.set({ type: 'follow', value: '★', label: 'x' }, true), null, 'follow: a value that is not a topic id is rejected');
  eq(api.set({ type: 'follow', value: 'c:', label: 'x' }, true), null, 'follow: an empty topic id is rejected');
  eq(api.set({ type: 'follow', value: '' }, true), null, 'follow: an empty value is rejected');
  eq(api.count('follow') + dataLayer.length, 0, 'follow: nothing stored, nothing pushed');
  const seeded = load({ utg_saved_items: JSON.stringify([{ type: 'follow', value: 'heart', label: 'x', t: 1 }, Object.assign({ t: 2 }, HEART)]) });
  eq(seeded.api.all('follow').map((r) => r.value), ['c:library/heart-symbols'], 'follow: a malformed stored follow is dropped on read');
}

{
  const { api } = load();
  // The newest record of a type, or an empty label when none was stored.
  const newest = (type) => api.all(type)[0] || { label: '' };
  api.set(Object.assign({}, HEART, { label: 'H'.repeat(100) }), true);
  eq(newest('follow').label.length, 80, 'follow: the label is capped at 80 characters');
  api.set({ type: 'follow', value: 'c:library/emoji', label: '😀'.repeat(90) }, true);
  const lbl = newest('follow').label;
  eq([Array.from(lbl).length, lbl.length], [80, 160], 'follow: capped by code point, never splitting a pair');
  api.set({ type: 'symbol', value: '★', label: 'S'.repeat(100) }, true);
  eq(newest('symbol').label.length, 100, 'follow: other types keep their label as given');
}

{
  const { api, events } = load({ utg_saved_items: JSON.stringify(fullStore(3, true)) });
  api.set(HEART, true);
  eq(api.count(), 4, 'follow: count() counts saved items only');
  eq(api.count('symbol'), 3, 'follow: count("symbol") is unaffected by follows');
  eq(api.count('follow'), 1, 'follow: count("follow") counts follows');
  eq(api.all().some((r) => r.type === 'follow'), false, 'follow: all() never lists a follow');
  eq(api.all().length, 4, 'follow: all() lists every saved item');
  eq(api.all('follow').map((r) => r.value), ['c:library/heart-symbols'], 'follow: all("follow") lists follows');
  eq(last(events).detail.count, 4, 'follow: the event count is count(), not counting the follow');
  api.clear();
  eq([api.count(), api.count('follow')], [0, 1], 'follow: clear() empties saved items and keeps follows');
  eq(last(events).detail.op, 'clear', 'follow: (a clear event)');
  api.set({ type: 'symbol', value: '★', label: '★' }, true);
  api.clear('follow');
  eq([api.count(), api.count('follow')], [1, 0], 'follow: clear("follow") removes follows only');
}

{
  // The cap: a full saved list never loses an item to a follow.
  const { api, events } = load({ utg_saved_items: JSON.stringify(fullStore(200, false)) });
  api.set(HEART, true);
  eq([api.count(), api.count('follow')], [200, 1], 'follow: a follow into a full store evicts no saved item');
  eq(api.lastEvicted(), [], 'follow: lastEvicted() is empty');
  eq(last(events).detail.evicted, [], 'follow: and so is the event');
}

{
  // Follows saved long ago are the oldest records overall. A saved item that
  // needs room must still never take one.
  const seed = fullStore(200, false).concat(follows(3, -100));
  const { api } = load({ utg_saved_items: JSON.stringify(seed) });
  eq([api.count(), api.count('follow')], [200, 3], 'follow: start with 200 saved items and 3 old follows');
  api.set({ type: 'style', value: 'Bold', label: 'Bold' }, true);
  eq(api.lastEvicted(), [{ type: 'symbol', value: 's0', label: 's0' }], 'follow: a style with no older style to give evicts the oldest SAVED item, not a follow');
  eq(api.count('follow'), 3, 'follow: every follow survives');
  api.set({ type: 'symbol', value: 'new', label: 'new' }, true);
  eq(api.count('follow'), 3, 'follow: and survives a symbol save at the cap');
  eq(api.count(), 200, 'follow: the saved items stay at the cap');
}

{
  // Follows never count toward the saved items' cap.
  const seed = fullStore(199, true).concat(follows(50, 1000));
  const { api } = load({ utg_saved_items: JSON.stringify(seed) });
  api.set({ type: 'symbol', value: 'one-more', label: 'one-more' }, true);
  eq(api.lastEvicted(), [{ type: 'symbol', value: 's0', label: 's0' }], 'follow: 50 follows do not push a saved item out early');
  eq([api.count(), api.count('follow')], [200, 50], 'follow: 200 saved items and 50 follows side by side');
}

{
  // Follows have a cap of their own, and make room among themselves.
  const seed = follows(200, 100).concat(fullStore(2, true));
  const { api, events } = load({ utg_saved_items: JSON.stringify(seed) });
  api.set(HEART, true);
  eq(api.count('follow'), 200, 'follow: the follows stay at their own cap');
  eq(api.lastEvicted(), [{ type: 'follow', value: 'c:library/f0', label: 'F0' }], 'follow: the oldest follow makes room');
  eq(last(events).detail.evicted, [{ type: 'follow', value: 'c:library/f0', label: 'F0' }], 'follow: and the event says so');
  eq(api.count(), 3, 'follow: no saved item is touched');
}

/* ---- a type this version does not know: kept, never read (2026-12-08) -- */
/* The version before follows dropped every stored record of a type it did
   not know, then wrote the whole list back on its next write, so a tab still
   running it (or a rollback to it) deleted every follow. This version keeps a
   well-formed record of an unknown type (a non-empty string type and a
   non-empty string value) in memory and in every write, untouched, and never
   lists, counts, evicts or clears it; set() and toggle() still refuse the
   type. "future" stands for a type a later version adds. */

const FUTURE = { type: 'future', value: 'f:1', label: 'Later', href: '/later/', t: 3, extra: { kept: true } };
// The stored records of one type, exactly as stored.
const storedOf = (storage, type) => (JSON.parse(storage.getItem('utg_saved_items')) || []).filter((r) => r && r.type === type);
function futures(n, t0) {
  const list = [];
  for (let i = n - 1; i >= 0; i--) list.push({ type: 'future', value: 'f:' + i, label: 'F' + i, href: '', t: t0 + i });
  return list;
}

{
  const seed = [FUTURE, { type: 'symbol', value: '★', label: '★', href: '', t: 5 }, Object.assign({ t: 4 }, HEART)];
  const { api } = load({ utg_saved_items: JSON.stringify(seed) });
  eq([api.count(), api.count('symbol'), api.count('follow')], [1, 1, 1], 'unknown type: count() and count(type) leave it out');
  eq(api.count('future'), 0, 'unknown type: count() by its own name is zero');
  eq(api.all().map((r) => r.type), ['symbol'], 'unknown type: all() never lists it');
  eq(api.all('future'), [], 'unknown type: nor does all() by its own name');
  eq(api.has('future', 'f:1'), false, 'unknown type: has() never sees it');
}

{
  const { api, storage } = load({ utg_saved_items: JSON.stringify([FUTURE]), utg_saved_styles: JSON.stringify(['Bold']) });
  eq(api.count('style'), 1, 'unknown type: the legacy fold still reads the old style list beside it');
  api.set({ type: 'symbol', value: '★', label: '★' }, true);
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: a save writes it back untouched');
  eq(JSON.parse(storage.getItem('utg_saved_styles')), ['Bold'], 'unknown type: and never into the legacy style list');
  api.set({ type: 'symbol', value: '★' }, false);
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: an unsave keeps it');
  api.toggle({ type: 'symbol', value: '♥', label: '♥' });
  api.toggle({ type: 'symbol', value: '♥', label: '♥' });
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: so do toggle() saves and unsaves');
}

{
  const seed = [FUTURE, { type: 'symbol', value: '★', label: '★', href: '', t: 5 }, Object.assign({ t: 4 }, HEART)];
  const { api, storage, events } = load({ utg_saved_items: JSON.stringify(seed) });
  api.clear('symbol');
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: clear(type) keeps it');
  api.clear();
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: clear() keeps it, as it keeps follows');
  eq(last(events).detail.count, 0, 'unknown type: and the clear event counts nothing it cannot read');
  api.clear('follow');
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: clear("follow") keeps it');
  api.clear('future');
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: clear() by its own name keeps it too: clear(type) removes only what all(type) lists');
  eq(storedOf(storage, 'follow'), [], 'unknown type: (while clear("follow") did remove the follow)');
}

{
  // 200 saved items, then 50 unknown records older than every one of them.
  const { api, storage } = load({ utg_saved_items: JSON.stringify(fullStore(199, true).concat(futures(50, -1000))) });
  api.set({ type: 'symbol', value: 'one-more', label: 'one-more' }, true);
  eq(api.lastEvicted(), [{ type: 'symbol', value: 's0', label: 's0' }], 'unknown type: 50 unknown records push no saved item out early');
  eq(api.count(), 200, 'unknown type: the saved items stay at their cap');
  eq(storedOf(storage, 'future').length, 50, 'unknown type: and every unknown record is kept');
}

{
  // The oldest record overall is an unknown one, and a style has no older
  // style to give: the oldest SAVED item goes.
  const seed = fullStore(200, false).concat([Object.assign({}, FUTURE, { t: -100 })]);
  const { api, storage } = load({ utg_saved_items: JSON.stringify(seed) });
  api.set({ type: 'style', value: 'Bold', label: 'Bold' }, true);
  eq(api.lastEvicted(), [{ type: 'symbol', value: 's0', label: 's0' }], 'unknown type: never evicted, even as the oldest record overall');
  eq(storedOf(storage, 'future').map((r) => r.value), ['f:1'], 'unknown type: it is still stored');
}

{
  // Two tabs over one storage: this version, and a later version that knows
  // one more type. A later release that adds a type is this file with a
  // longer TYPES list, so that is the stand-in for it.
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, 'saved-items.js'), 'utf8');
  const MARK = 'const TYPES = [';
  eq(src.split(MARK).length - 1, 1, 'unknown type: the later-version stand-in finds exactly one TYPES list to extend');
  const laterSrc = src.replace(MARK, MARK + '"future", ');
  const storage = makeStorage({});
  function tab(code) {
    const listeners = {};
    const events = [];
    const win = {
      localStorage: storage, dataLayer: [],
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
    };
    const sandbox = {
      window: win, localStorage: storage,
      document: { addEventListener() {}, dispatchEvent(e) { events.push(e); return true; } },
      CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
      Date
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    return { api: win.UltraTextGen.saved, events, fire: (type, ev) => (listeners[type] || []).forEach((fn) => fn(ev)) };
  }
  const now = tab(src);
  const later = tab(laterSrc);
  eq(later.api.set({ type: 'future', value: 'f:1', label: 'Later' }, true), true, 'unknown type: the later version saves a record of its new type');
  now.fire('storage', { key: 'utg_saved_items' });
  eq(last(now.events).detail, { count: 0, evicted: [], op: 'sync', itemType: undefined }, 'unknown type: this version syncs, counting nothing it cannot read');
  now.api.set({ type: 'symbol', value: '★', label: '★' }, true);
  later.fire('storage', { key: 'utg_saved_items' });
  eq(later.api.has('future', 'f:1'), true, 'unknown type: a save in this version keeps the later version\'s record');
  eq(later.api.has('symbol', '★'), true, 'unknown type: beside the save itself');
  now.api.clear();
  later.fire('storage', { key: 'utg_saved_items' });
  eq([later.api.has('future', 'f:1'), later.api.has('symbol', '★')], [true, false], 'unknown type: a clear() in this version keeps it, and clears the saved item');
}

{
  // Only a well-formed record is kept. Anything else is still dropped on
  // read, and so is gone after the next write.
  const junk = [
    { type: 'future' },                 // no value
    { type: 'future', value: '' },      // an empty value
    { type: 'future', value: 7 },       // a value that is not a string
    { type: '', value: 'x' },           // an empty type
    { type: 7, value: 'x' },            // a type that is not a string
    { value: 'x' },                     // no type
    { type: 'follow', value: 'heart' }, // a known type that fails its own rule
    { type: 'symbol', value: 5 },       // likewise
    null, 'future', 7, ['future', 'x']
  ];
  const { api, storage } = load({ utg_saved_items: JSON.stringify(junk.concat([FUTURE])) });
  api.set({ type: 'symbol', value: '★', label: '★' }, true);
  eq(JSON.parse(storage.getItem('utg_saved_items')).map((r) => r && r.type), ['symbol', 'future'],
    'unknown type: only a well-formed record is kept; a malformed one is still dropped');
}

{
  const { api, storage, dataLayer, events } = load({ utg_saved_items: JSON.stringify([FUTURE]) });
  eq(api.set({ type: 'future', value: 'f:2', label: 'x' }, true), null, 'unknown type: a caller still cannot save one');
  eq(api.set({ type: 'future', value: 'f:1' }, false), null, 'unknown type: nor remove the stored one');
  eq(api.toggle({ type: 'future', value: 'f:1' }), null, 'unknown type: toggle() refuses it as well');
  eq([dataLayer.length, events.length], [0, 0], 'unknown type: a refused call pushes no row and fires no event');
  eq(storedOf(storage, 'future'), [FUTURE], 'unknown type: and writes nothing');
}

{
  // The legacy fold keys a record "<type> <value>", and an unknown type is any
  // string: "style Ultra" valued "Bold" spells the key of the legacy style
  // "Ultra Bold". Counted as present, it hid that style from the fold, and the
  // next write rewrote the legacy key without it, so the style was lost.
  const SPELLER = { type: 'style Ultra', value: 'Bold', label: 'x', href: '', t: 1 };
  const { api, storage } = load({
    utg_saved_items: JSON.stringify([SPELLER]),
    utg_saved_styles: JSON.stringify(['Ultra Bold'])
  });
  eq(api.all('style').map((r) => r.value), ['Ultra Bold'], 'unknown type: never hides a legacy style from the fold');
  api.set({ type: 'symbol', value: '★', label: '★' }, true);
  eq(JSON.parse(storage.getItem('utg_saved_styles')), ['Ultra Bold'], 'unknown type: and the legacy key keeps it after a write');
  eq(storedOf(storage, 'style Ultra'), [SPELLER], 'unknown type: while the record that spelled its key is still kept untouched');
}

/* ---- report ------------------------------------------------------------ */

console.log(`saved-items: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.error(`  FAIL  ${f}`));
  process.exit(1);
}
// A run that asserted nothing proves nothing: it is a failure, never a pass.
if (!pass) {
  console.error('  FAIL  no assertion ran: the harness is broken, not the module');
  process.exit(1);
}
