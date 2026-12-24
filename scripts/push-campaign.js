#!/usr/bin/env node
// push-campaign.js: the owner's command line for /api/push (functions/api/push.js).
//
//   node scripts/push-campaign.js <command> [arguments]
//
//   keys                         print a new VAPID key pair (store the private half only as a Pages secret)
//   create --title T --url /path/ --topics a,b [--body B] [--locales ko,id] [--ttl 86400] [--urgency normal]
//   get <id> | list [--limit 20] | estimate <id>
//   test <id>                    send to the devices marked with mark-test only (works while sending is off)
//   approve <id> | cancel <id>
//   send <id> [--batch 25] [--all] [--max-minutes 10]
//                                one batch, or with --all batches until done, honouring retry_after
//   pause | resume               stop or allow every real send, whatever PUSH_SENDING says
//   stats | cleanup [--max-rows N] | vapid-public
//   mark-test <id or id prefix of 12+ hex> [--off]
//   retire <id or id prefix of 12+ hex>
//   retire --host H --status 403 [--min-refused 5] [--dry-run]
//                                retire one subscription, or every one a push service keeps refusing
//
// Environment: PUSH_API_BASE (default https://ultratextgen.com/api/push) and
// PUSH_ADMIN_TOKEN (every command except keys). The token is sent only in the
// X-Admin-Token header, only over https (or http to localhost), and never
// after a redirect. Output is JSON (send --all: one JSON line per batch and a
// final summary line). stats adds `unverified`: followed collections with
// no page in this checkout and locales the site does not publish, which
// only a script or a typo produces.
//
// Exit codes: 0 ok, 1 the API answered non-2xx or could not be reached,
// 2 usage or configuration, 3 send --all stopped before the campaign was done
// (time limit, the day's delivery budget, or no progress); run it again to continue.
// cleanup --max-rows: the most rows that call deletes (default: the daily
// run's budget); `more: true` in its answer means run it again.
'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULT_BASE = 'https://ultratextgen.com/api/push';
const REQUEST_TIMEOUT_MS = 120000;

const COMMANDS = {
  keys: { admin: false },
  create: { flags: ['title', 'body', 'url', 'topics', 'locales', 'ttl', 'urgency'] },
  get: { arg: 'id' },
  list: { flags: ['limit'] },
  estimate: { arg: 'id' },
  test: { arg: 'id' },
  approve: { arg: 'id' },
  send: { arg: 'id', flags: ['batch', 'max-minutes'], bools: ['all'] },
  cancel: { arg: 'id' },
  pause: {},
  resume: {},
  stats: {},
  'mark-test': { arg: 'id or id prefix', bools: ['off'] },
  retire: { arg: 'id or id prefix', optionalArg: true, flags: ['host', 'status', 'min-refused'], bools: ['dry-run'] },
  cleanup: { flags: ['max-rows'] },
  'vapid-public': {},
};

function usage(message) {
  if (message) process.stderr.write('push-campaign: ' + message + '\n\n');
  const lines = require('fs').readFileSync(__filename, 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, ''));
  process.stderr.write(lines.join('\n') + '\n');
  process.exit(2);
}

function parseArgs(argv) {
  const command = argv[0];
  if (!command || command === '--help' || command === '-h' || command === 'help') usage();
  const spec = COMMANDS[command];
  if (!spec) usage('unknown command: ' + command);
  const out = { command, spec, arg: null, flags: {}, bools: {} };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq === -1 ? a.slice(2) : a.slice(2, eq);
      if ((spec.bools || []).indexOf(name) !== -1 && eq === -1) {
        out.bools[name] = true;
      } else if ((spec.flags || []).indexOf(name) !== -1) {
        const value = eq === -1 ? argv[++i] : a.slice(eq + 1);
        if (value === undefined) usage('--' + name + ' needs a value');
        out.flags[name] = value;
      } else {
        usage('unknown option for ' + command + ': ' + a);
      }
    } else if (spec.arg && out.arg === null) {
      out.arg = a;
    } else {
      usage('unexpected argument: ' + a);
    }
  }
  if (spec.arg && !spec.optionalArg && out.arg === null) usage(command + ' needs <' + spec.arg + '>');
  return out;
}

function apiBase() {
  const raw = process.env.PUSH_API_BASE || DEFAULT_BASE;
  let url;
  try {
    url = new URL(raw);
  } catch (e) {
    usage('PUSH_API_BASE is not a URL');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    usage('PUSH_API_BASE must be https (http only for localhost), so the admin token never travels in clear');
  }
  if (url.username || url.password || url.hash) usage('PUSH_API_BASE must not carry credentials or a fragment');
  return url.href;
}

function list(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function integer(value, name, min, max) {
  if (!/^\d+$/.test(String(value))) usage('--' + name + ' must be a whole number');
  const n = Number(value);
  if (n < min || n > max) usage('--' + name + ' must be between ' + min + ' and ' + max);
  return n;
}

function print(data) {
  process.stdout.write(JSON.stringify(data, null, 2) + '\n');
}

async function call(base, token, action, payload) {
  let res;
  try {
    res = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify(Object.assign({ action }, payload || {})),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    return { ok: false, status: 0, data: { error: 'unreachable', detail: (e && e.name) || 'Error', message: String((e && e.message) || '') } };
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch (e) {
    data = { error: 'not_json', body: text.slice(0, 200) };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = { value: data };
  return { ok: res.status >= 200 && res.status < 300, status: res.status, data };
}

function report(r) {
  print(Object.assign({ http_status: r.status }, r.data));
  return r.ok ? 0 : 1;
}

async function keys() {
  const crypto = await import(pathToFileURL(path.join(__dirname, '..', 'functions', 'api', '_push-crypto.js')).href);
  const pair = await crypto.generateVapidKeys();
  process.stderr.write(
    'push-campaign: a new VAPID key pair. VAPID_PUBLIC_KEY goes in the Pages project (and in the client\n' +
    'config as push.vapidPublicKey). VAPID_PRIVATE_JWK is a secret: store it only with\n' +
    '  npx wrangler pages secret put VAPID_PRIVATE_JWK --project-name <project>\n' +
    'and never commit it, paste it anywhere else, or put it in the client config. Replacing a key pair\n' +
    'later orphans every existing subscription.\n'
  );
  print({ VAPID_PUBLIC_KEY: pair.publicKey, VAPID_PRIVATE_JWK: JSON.stringify(pair.privateJwk) });
  return 0;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendAll(base, token, id, batch, maxMinutes) {
  const deadline = Date.now() + maxMinutes * 60000;
  const totals = { batches: 0, claimed: 0, sent: 0, failed: 0, gone: 0, rate_limited: 0 };
  let idle = 0;
  const line = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
  const finish = (code, extra) => {
    line({ summary: Object.assign({ id }, totals, extra) });
    return code;
  };
  for (;;) {
    const r = await call(base, token, 'campaign_send', { id, limit: batch });
    line(Object.assign({ http_status: r.status }, r.data));
    if (!r.ok) return finish(1, { done: false, stopped: 'error' });
    totals.batches++;
    for (const k of ['claimed', 'sent', 'failed', 'gone', 'rate_limited']) totals[k] += Number(r.data[k]) || 0;
    if (r.data.done) return finish(0, { done: true });
    const left = { exhausted: r.data.exhausted, in_flight: r.data.in_flight, waiting: r.data.waiting };
    let wait = 0;
    if (r.data.retry_after) {
      // A push service asked us to slow down, or every target left is
      // waiting for its retry time: the server says how long.
      wait = Number(r.data.retry_after) * 1000;
      idle = 0;
    } else if (!r.data.claimed) {
      // Claims held by another sender, or left pending by an interrupted run
      // (the server defers those after 15 minutes).
      idle++;
      if (idle >= 3) return finish(3, Object.assign({ done: false, stopped: 'no_progress' }, left));
      wait = 30000;
    } else {
      idle = 0;
    }
    if (Date.now() + wait >= deadline) {
      // budget_exhausted: the day's PUSH_DAILY_DELIVERIES are claimed; the wait runs to 00:00 UTC.
      const stopped = r.data.budget_exhausted ? 'daily_budget' : 'max_minutes';
      return finish(3, Object.assign({ done: false, stopped, next_wait_seconds: Math.ceil(wait / 1000) }, left));
    }
    if (wait) await sleep(wait);
  }
}

// What one command asks the API for: { action, payload }, or a send --all plan.
// Every argument is checked here, before anything is sent.
function plan(args) {
  const { command, flags, bools } = args;
  switch (command) {
    case 'create': {
      for (const f of ['title', 'url', 'topics']) if (!flags[f]) usage('create needs --' + f);
      const payload = { title: flags.title, body: flags.body || '', url: flags.url, topics: list(flags.topics) };
      if (flags.locales !== undefined) payload.locales = list(flags.locales);
      // A collection topic names one page in one language, and following it never
      // changes the locale a reader subscribed in, so a locale filter drops followers.
      const followed = payload.topics.filter((topic) => topic.startsWith('c:'));
      if (payload.locales && payload.locales.length && followed.length) {
        process.stderr.write('push-campaign: warning: --locales leaves out the followers of ' + followed.join(', ') +
          ' who subscribed in another language; a collection topic already names one page in one language, so send it without --locales\n');
      }
      if (flags.ttl !== undefined) payload.ttl = integer(flags.ttl, 'ttl', 0, Number.MAX_SAFE_INTEGER);
      if (flags.urgency !== undefined) payload.urgency = flags.urgency;
      return { action: 'campaign_create', payload };
    }
    case 'get': return { action: 'campaign_get', payload: { id: args.arg } };
    case 'list': return { action: 'campaign_list', payload: flags.limit !== undefined ? { limit: integer(flags.limit, 'limit', 1, 100) } : {} };
    case 'estimate': return { action: 'campaign_estimate', payload: { id: args.arg } };
    case 'test': return { action: 'campaign_test', payload: { id: args.arg } };
    case 'approve': return { action: 'campaign_approve', payload: { id: args.arg } };
    case 'cancel': return { action: 'campaign_cancel', payload: { id: args.arg } };
    case 'send': {
      const batch = flags.batch !== undefined ? integer(flags.batch, 'batch', 1, 40) : 25;
      if (!bools.all) {
        if (flags['max-minutes'] !== undefined) usage('--max-minutes goes with --all');
        return { action: 'campaign_send', payload: { id: args.arg, limit: batch } };
      }
      const minutes = flags['max-minutes'] !== undefined ? integer(flags['max-minutes'], 'max-minutes', 1, 240) : 10;
      return { all: { id: args.arg, batch, minutes } };
    }
    case 'pause': return { action: 'pause' };
    case 'resume': return { action: 'resume' };
    case 'stats': return { action: 'stats' };
    case 'cleanup': // 100000: LIMITS.purgeRowsMax in functions/api/_push-rules.js
      return { action: 'cleanup', payload: flags['max-rows'] !== undefined ? { max_rows: integer(flags['max-rows'], 'max-rows', 1, 100000) } : {} };
    case 'vapid-public': return { action: 'vapid_public' };
    case 'mark-test': {
      const target = /^[0-9a-f]{64}$/.test(args.arg) ? { id: args.arg } : { id_prefix: args.arg };
      return { action: 'mark_test', payload: Object.assign(target, { on: !bools.off }) };
    }
    case 'retire': {
      const bulk = flags.host !== undefined || flags.status !== undefined || flags['min-refused'] !== undefined || bools['dry-run'];
      if (args.arg !== null) {
        if (bulk) usage('retire takes an id, or --host and --status, not both');
        return { action: 'retire', payload: /^[0-9a-f]{64}$/.test(args.arg) ? { id: args.arg } : { id_prefix: args.arg } };
      }
      if (flags.host === undefined || flags.status === undefined) usage('retire needs an id, or --host and --status');
      const payload = { host: flags.host, status: integer(flags.status, 'status', 400, 499) };
      if (flags['min-refused'] !== undefined) payload.min_refused = integer(flags['min-refused'], 'min-refused', 1, 1000);
      if (bools['dry-run']) payload.dry_run = true;
      return { action: 'retire', payload };
    }
    default: return usage('unknown command: ' + command);
  }
}

// What stats counts that this checkout cannot vouch for. A collection topic
// is c:<path>, followed from the page at <path>/; a locale is "en" or one in
// the locale registry. Anyone can subscribe with any well-formed topic or
// locale, so a count here is not demand until the page or locale exists.
// An unreadable registry is reported as UNKNOWN, never as "nothing found".
function unverified(data) {
  const fs = require('fs');
  const root = path.join(__dirname, '..');
  const topics = {};
  for (const [topic, n] of Object.entries(data.by_topic || {})) {
    if (!topic.startsWith('c:')) continue;
    if (!fs.existsSync(path.join(root, topic.slice(2), 'index.html'))) topics[topic] = n;
  }
  let locales;
  try {
    const list = require('./lib/locale-parent-registry.js').LOCALES;
    if (!Array.isArray(list) || !list.length) throw new Error('empty');
    const known = new Set(['en'].concat(list));
    locales = {};
    for (const [code, n] of Object.entries(data.by_locale || {})) if (!known.has(code)) locales[code] = n;
  } catch (e) {
    locales = 'UNKNOWN: the locale registry could not be read';
  }
  return { topics, locales };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === 'keys') return keys();
  const base = apiBase();
  const token = process.env.PUSH_ADMIN_TOKEN;
  if (!token) usage('PUSH_ADMIN_TOKEN is not set');
  const p = plan(args);
  process.stderr.write('push-campaign: ' + args.command + ' -> ' + new URL(base).origin + '\n');
  if (p.all) return sendAll(base, token, p.all.id, p.all.batch, p.all.minutes);
  const r = await call(base, token, p.action, p.payload);
  if (p.action === 'stats' && r.ok) r.data.unverified = unverified(r.data);
  return report(r);
}

main().then(
  (code) => process.exit(code || 0),
  (e) => {
    process.stderr.write('push-campaign: ' + ((e && e.name) || 'Error') + ': ' + ((e && e.message) || '') + '\n');
    process.exit(1);
  }
);
