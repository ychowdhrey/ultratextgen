// _push-store.js: the push subscriber registry and campaigns, on Cloudflare D1.
//
// Unrouted module. `db` is anything with D1's prepared-statement API
// (prepare(sql).bind(...).all() / .first() / .run(), run() answering
// { meta: { changes } }): the PUSH_DB binding in production, and a node:sqlite
// adapter in scripts/push.test.mjs, so the SQL below is executed by a real
// SQLite engine in CI rather than trusted. When the binding also has
// batch() (D1 does), several statements go in one call: D1 counts a batch as
// ONE query against the per-invocation limit (50 on the Workers Free plan),
// and runs it as one transaction. Without batch() they run one by one.
//
// What is stored, and what never is:
//   - a subscription is its endpoint and the two keys the browser generated
//     for it, the reader's locale and topics, an optional non-personal
//     `source` (where on the site they subscribed) and delivery counters.
//     No IP address, no user agent, no account, no cookie.
//   - its id is SHA-256(endpoint) in hex, so a log can name a subscription
//     by an 8-character prefix without carrying the endpoint.
//   - auth_hash is SHA-256 of the subscription's auth secret. It is how a
//     returning browser proves it is the one that subscribed, and it is
//     useless as a key: nothing can be encrypted or signed with it.
//   - when a push service says a subscription is gone, the endpoint and both
//     keys are wiped at once: no secret outlives the subscription. The
//     emptied row keeps auth_hash, so only that browser can bring it back or
//     remove it, and is deleted by cleanup after 30 days.
//   - rate limits count a visitor (an IPv4 address or an IPv6 /64) and a
//     network as SHA-256(key | day | PUSH_VISITOR_SALT). The salt is a
//     server-only secret nobody needs to hold, and the hash cannot be turned
//     back into an address without it.
//   - a push host the allowlist refused is counted per day by hostname only,
//     or, once the day's list is full, by its parent domain.
//
// Tables are created on first use. The schema's version is kept in
// push_settings ("schema_version"): a later build that needs a new column
// adds an additive step to MIGRATIONS, and a database made before a column
// this build reads answers 503 schema_outdated instead of wrong answers.

import { sha256Hex } from "./_push-crypto.js";
import { LIMITS, isTopic, isLocale, isStoredCampaign } from "./_push-rules.js";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     id TEXT PRIMARY KEY,
     endpoint TEXT NOT NULL,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     auth_hash TEXT NOT NULL DEFAULT '',
     host TEXT NOT NULL,
     locale TEXT NOT NULL,
     source TEXT,
     is_test INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'active',
     created_at TEXT,
     updated_at TEXT,
     last_success_at TEXT,
     last_status INTEGER,
     failure_count INTEGER NOT NULL DEFAULT 0,
     refused_count INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS push_topics (
     subscription_id TEXT NOT NULL,
     topic TEXT NOT NULL,
     PRIMARY KEY (subscription_id, topic)
   )`,
  `CREATE TABLE IF NOT EXISTS push_campaigns (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     body TEXT NOT NULL DEFAULT '',
     url TEXT NOT NULL,
     topics TEXT NOT NULL,
     locales TEXT NOT NULL,
     ttl INTEGER NOT NULL,
     urgency TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'draft',
     created_at TEXT,
     approved_at TEXT,
     started_at TEXT,
     finished_at TEXT,
     test_sent_at TEXT,
     sent INTEGER NOT NULL DEFAULT 0,
     failed INTEGER NOT NULL DEFAULT 0,
     gone INTEGER NOT NULL DEFAULT 0,
     clicks INTEGER NOT NULL DEFAULT 0,
     cursor TEXT NOT NULL DEFAULT ''
   )`,
  // status: pending (claimed by a sender now) | sent | failed | gone |
  // deferred (not delivered yet: claimable again from retry_at).
  `CREATE TABLE IF NOT EXISTS push_deliveries (
     campaign_id TEXT NOT NULL,
     subscription_id TEXT NOT NULL,
     status TEXT NOT NULL,
     http_status INTEGER,
     attempted_at TEXT,
     attempts INTEGER NOT NULL DEFAULT 0,
     retry_at TEXT,
     PRIMARY KEY (campaign_id, subscription_id)
   )`,
  `CREATE TABLE IF NOT EXISTS push_settings (
     key TEXT PRIMARY KEY,
     value TEXT
   )`,
  // Keyed day first, so the purge of old days is a range read, not a scan.
  `CREATE TABLE IF NOT EXISTS push_limits (
     visitor TEXT NOT NULL,
     day TEXT NOT NULL,
     kind TEXT NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, visitor, kind)
   )`,
  // Push hosts a browser offered that the allowlist refused: the hostname
  // only, never the URL, so a browser moving to a new push service shows up
  // in stats instead of as subscriptions that silently fail. Anyone can
  // write to it, within the limits in subscribe: a count here is a hint to
  // go and read a primary source, never a reason to admit a host.
  `CREATE TABLE IF NOT EXISTS push_rejected_hosts (
     day TEXT NOT NULL,
     host TEXT NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, host)
   )`,
  // Once a day's push_rejected_hosts is full: refusals by parent domain
  // ("*.googleapis.com"), capped too, so junk hosts cannot hide a real one.
  `CREATE TABLE IF NOT EXISTS push_rejected_parents (
     day TEXT NOT NULL,
     parent TEXT NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, parent)
   )`
];

// Created once the columns they cover are known to exist (an index on a
// column an old table lacks would fail before the probe could say so).
const INDEXES = [
  `CREATE INDEX IF NOT EXISTS push_subscriptions_target ON push_subscriptions (status, is_test, locale)`,
  `CREATE INDEX IF NOT EXISTS push_topics_topic ON push_topics (topic, subscription_id)`,
  // One index serves every read of a campaign's deliveries: the due retries
  // in claim order (a range read that stops at the batch size), whether any
  // claim is in flight or waiting, the next retry time, and the purge.
  `CREATE INDEX IF NOT EXISTS push_deliveries_due ON push_deliveries (campaign_id, status, retry_at, subscription_id)`,
  `DROP INDEX IF EXISTS push_deliveries_status`
];

// The schema this build reads. A build that needs more adds the statements
// that bring a version n - 1 database to n as MIGRATIONS[n] and raises
// SCHEMA_VERSION; ensureSchema applies the steps a database has not had.
// Additive only (ALTER TABLE ... ADD COLUMN, CREATE ... IF NOT EXISTS): a row
// an older build wrote stays readable, and a build rolled back still runs.
export const SCHEMA_VERSION = 1;
const MIGRATIONS = {};
const VERSION_KEY = "schema_version";

// The columns this build reads that the first build of these tables did not
// have. Without them the answers would be wrong rather than refused (an
// unsubscribe that reports success and leaves the row active), so a
// database that lacks one fails closed: ensureSchema names the table.
const PROBES = [
  ["push_subscriptions", "auth_hash, last_status, refused_count"],
  ["push_campaigns", "cursor"],
  ["push_deliveries", "attempts, retry_at"]
];

// Several statements in one round trip when the binding can, else in order.
export async function runAll(db, statements) {
  if (!statements.length) return [];
  if (typeof db.batch === "function") return db.batch(statements);
  const out = [];
  for (const st of statements) out.push(await st.run());
  return out;
}

function changes(res) {
  return (res && res.meta && res.meta.changes) || 0;
}

async function rows(stmt) {
  const out = await stmt.all();
  return (out && out.results) || [];
}

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const isoMinus = (now, ms) => new Date(Date.parse(now) - ms).toISOString();

export async function ensureSchema(db) {
  await runAll(db, SCHEMA.map((sql) => db.prepare(sql)));
}

// ── rate limits ───────────────────────────────────────────────────────────

// `key` is one of the strings _push-rules.js clientKeys returns (a visitor
// or a network); `salt` is PUSH_VISITOR_SALT. Changes every day.
export async function visitorId(key, day, salt) {
  return (await sha256Hex(String(key || "") + "|" + day + "|" + String(salt || ""))).slice(0, 32);
}

// Count one action against today's allowance; false once the limit is reached.
// One statement, so two concurrent requests cannot both take the last unit.
export async function spend(db, visitor, day, kind, limit) {
  const res = await db
    .prepare(
      "INSERT INTO push_limits (visitor, day, kind, count) VALUES (?, ?, ?, 1) " +
      "ON CONFLICT (visitor, day, kind) DO UPDATE SET count = count + 1 WHERE push_limits.count < ?"
    )
    .bind(visitor, day, kind, limit)
    .run();
  return changes(res) === 1;
}

// Count a refused push host for today. A host already recorded today keeps
// counting; a new one is added only while fewer than `maxHosts` are recorded.
export async function noteRejectedHost(db, day, host, maxHosts) {
  await db
    .prepare(
      "INSERT INTO push_rejected_hosts (day, host, count) " +
      "SELECT ?, ?, 1 WHERE EXISTS (SELECT 1 FROM push_rejected_hosts WHERE day = ? AND host = ?) " +
      "OR (SELECT COUNT(*) FROM push_rejected_hosts WHERE day = ?) < ? " +
      "ON CONFLICT (day, host) DO UPDATE SET count = count + 1"
    )
    .bind(day, host, day, host, day, maxHosts)
    .run();
}

// ── subscriptions ─────────────────────────────────────────────────────────

export async function subscriptionId(endpoint) {
  return sha256Hex(endpoint);
}

export async function authHash(auth) {
  return sha256Hex(String(auth || ""));
}

export async function getSubscription(db, id) {
  return db.prepare("SELECT * FROM push_subscriptions WHERE id = ?").bind(id).first();
}

// Replace a subscription's topics, but only while `guard` (SQL over `id`)
// holds, so a write that lost a race with an unsubscribe changes nothing.
function topicStatements(db, id, topics, guard) {
  const out = [db.prepare("DELETE FROM push_topics WHERE subscription_id = ? AND " + guard.sql).bind(id, ...guard.args)];
  if (topics.length) {
    out.push(
      db.prepare(
        "INSERT OR IGNORE INTO push_topics (subscription_id, topic) SELECT ?, column1 FROM (VALUES " +
        topics.map(() => "(?)").join(", ") + ") WHERE " + guard.sql
      ).bind(id, ...topics, ...guard.args)
    );
  }
  return out;
}

const activeGuard = (id) => ({ sql: "EXISTS (SELECT 1 FROM push_subscriptions WHERE id = ? AND status = 'active')", args: [id] });
const ownedGuard = (id, hash) => ({
  sql: "EXISTS (SELECT 1 FROM push_subscriptions WHERE id = ? AND status = 'active' AND auth_hash = ?)", args: [id, hash]
});

// Store a subscription. A new endpoint is inserted. An existing row, active
// or gone, is updated only when the request carries the same auth secret
// (its SHA-256 matches auth_hash): the browser's own re-subscribe. Knowing
// someone's endpoint is never enough to take it over, not even once its
// keys were wiped. The row and its topics are written in one batch (one
// transaction on D1), and the topic writes check the row is this browser's
// and active, so a racing unsubscribe can never leave topics behind.
// Returns { ok: true, id, created, reactivated } or { ok: false, error: "key_mismatch" }.
export async function upsertSubscription(db, v, { locale, source, topics }, now) {
  const id = await subscriptionId(v.endpoint);
  const hash = await authHash(v.auth);
  const before = await db.prepare("SELECT status FROM push_subscriptions WHERE id = ?").bind(id).first();
  const res = await runAll(db, [
    db.prepare(
      "INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, auth_hash, host, locale, source, is_test, status, " +
      "created_at, updated_at, failure_count, refused_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?, ?, 0, 0) " +
      "ON CONFLICT (id) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, " +
      "host = excluded.host, locale = excluded.locale, source = COALESCE(excluded.source, push_subscriptions.source), " +
      "status = 'active', updated_at = excluded.updated_at, failure_count = 0, refused_count = 0 " +
      "WHERE push_subscriptions.auth_hash = excluded.auth_hash"
    ).bind(id, v.endpoint, v.p256dh, v.auth, hash, v.host, locale, source, now, now),
    ...topicStatements(db, id, topics, ownedGuard(id, hash))
  ]);
  if (changes(res[0]) !== 1) return { ok: false, error: "key_mismatch" };
  return { ok: true, id, created: !before, reactivated: !!before && before.status === "gone" };
}

// Is the caller the browser that holds this subscription? Compares SHA-256
// of the auth secret with auth_hash, in constant time, for an active row and
// for a gone one alike. state:
//   "ok"         active, and the caller holds it
//   "gone"       retired, and the caller is the browser that held it
//   "forbidden"  a row exists, but the caller did not prove it is theirs
//   "missing"    no row
// Callers answer "forbidden" exactly as they answer "missing", so a wrong
// auth cannot be used to learn whether an endpoint is registered.
export async function verifyOwner(db, id, auth) {
  const row = await getSubscription(db, id);
  if (!row) return { state: "missing" };
  if (!sameSecret(row.auth_hash, await authHash(auth))) return { state: "forbidden" };
  return { state: row.status === "active" ? "ok" : "gone", row };
}

export async function getTopics(db, id) {
  return (await rows(db.prepare("SELECT topic FROM push_topics WHERE subscription_id = ? ORDER BY topic").bind(id)))
    .map((r) => r.topic);
}

// Replace topics and/or locale (either may be undefined: left as it is), in
// one batch, and only while the row is still active. False when it is not
// (an unsubscribe got there first): nothing was written.
export async function setTopics(db, id, topics, locale, now) {
  const statements = [];
  if (locale !== undefined) {
    statements.push(db.prepare("UPDATE push_subscriptions SET locale = ?, updated_at = ? WHERE id = ? AND status = 'active'").bind(locale, now, id));
  } else {
    statements.push(db.prepare("UPDATE push_subscriptions SET updated_at = ? WHERE id = ? AND status = 'active'").bind(now, id));
  }
  if (topics !== undefined) statements.push(...topicStatements(db, id, topics, activeGuard(id)));
  const res = await runAll(db, statements);
  return changes(res[0]) === 1;
}

// Delivery rows are kept: they carry no secret, and they are what stops the
// same endpoint receiving a campaign twice if it subscribes again mid-send.
export async function deleteSubscription(db, id) {
  const res = await runAll(db, [
    db.prepare("DELETE FROM push_topics WHERE subscription_id = ?").bind(id),
    db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(id)
  ]);
  return changes(res[1]) === 1;
}

export async function getStatus(db, id) {
  const row = await getSubscription(db, id);
  if (!row) return null;
  return { status: row.status, locale: row.locale, is_test: !!row.is_test, topics: await getTopics(db, id) };
}

// The statements that retire one subscription: endpoint and keys wiped in
// the same write that marks it gone (auth_hash kept), topics dropped.
function goneStatements(db, id, now, httpStatus) {
  return [
    db.prepare(
      "UPDATE push_subscriptions SET status = 'gone', endpoint = '', p256dh = '', auth = '', last_status = ?, updated_at = ? WHERE id = ?"
    ).bind(httpStatus === undefined ? null : httpStatus, now, id),
    db.prepare("DELETE FROM push_topics WHERE subscription_id = ?").bind(id)
  ];
}

// Retire, in two statements for a whole batch, every subscription in `ids`
// that has now failed LIMITS.failuresToGone times in a row.
function retireFailingStatements(db, ids) {
  if (!ids.length) return [];
  const list = ids.map(() => "?").join(", ");
  return [
    db.prepare(
      "UPDATE push_subscriptions SET status = 'gone', endpoint = '', p256dh = '', auth = '' " +
      "WHERE id IN (" + list + ") AND status = 'active' AND failure_count >= ?"
    ).bind(...ids, LIMITS.failuresToGone),
    db.prepare(
      "DELETE FROM push_topics WHERE subscription_id IN (" + list + ") AND EXISTS " +
      "(SELECT 1 FROM push_subscriptions s WHERE s.id = push_topics.subscription_id AND s.status = 'gone')"
    ).bind(...ids)
  ];
}

export async function markGone(db, id, now) {
  await runAll(db, goneStatements(db, id, now));
}

const ACCEPTED = "accepted:"; // push_settings key prefix: when a push service last took one of our messages

// What one batch of send outcomes does to the subscriptions it reached, as
// statements to run in one call:
//   sent      failure and refusal streaks reset, last success stamped, and
//             the push service recorded as accepting our messages
//   gone      endpoint and keys wiped (goneStatements)
//   failed, counts    failure_count + 1 (5xx, timeout, network, redirect,
//                     a browser key that cannot be used)
//   failed, refused   a 4xx: refused_count + 1, and failure_count + 1 only if
//                     the same push service accepted one of our messages,
//                     for another subscription, within the last
//                     LIMITS.peerAcceptedWindowMinutes (this batch included).
//                     Then our VAPID token and payload are fine there, and
//                     the refusal belongs to this subscription (RFC 8292
//                     section 4.2: one created for another server's key).
//                     Without such a success it may be ours and would hit
//                     every subscriber at once, so it never retires anyone.
//   anything else (a 413, our own encryption error, a 429) changes nothing.
// LIMITS.failuresToGone failures in a row retire the subscription.
// Each result carries `service` (_push-rules.js pushService) from sendOne.
export function outcomeStatements(db, results, now) {
  const since = isoMinus(now, LIMITS.peerAcceptedWindowMinutes * 60000);
  const out = [];
  const accepted = new Set();
  for (const r of results) if (r.outcome === "sent" && r.service) accepted.add(r.service);
  for (const service of accepted) {
    out.push(
      db.prepare(
        "INSERT INTO push_settings (key, value) VALUES (?, ?) " +
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE excluded.value > push_settings.value"
      ).bind(ACCEPTED + service, now)
    );
  }
  const failing = [];
  for (const r of results) {
    const status = Number.isInteger(r.status) ? r.status : null;
    if (r.outcome === "sent") {
      out.push(
        db.prepare(
          "UPDATE push_subscriptions SET failure_count = 0, refused_count = 0, last_status = ?, last_success_at = ? " +
          "WHERE id = ? AND status = 'active'"
        ).bind(status, now, r.id)
      );
    } else if (r.outcome === "gone") {
      out.push(...goneStatements(db, r.id, now, status));
    } else if (r.outcome === "failed" && r.counts) {
      out.push(
        db.prepare(
          "UPDATE push_subscriptions SET failure_count = failure_count + 1, last_status = ?, updated_at = ? WHERE id = ? AND status = 'active'"
        ).bind(status === null ? 0 : status, now, r.id)
      );
      failing.push(r.id);
    } else if (r.outcome === "failed" && r.refused && r.service) {
      out.push(
        db.prepare(
          "UPDATE push_subscriptions SET refused_count = refused_count + 1, last_status = ?, updated_at = ?, " +
          "failure_count = failure_count + (SELECT COUNT(*) FROM push_settings WHERE key = ? AND value >= ?) " +
          "WHERE id = ? AND status = 'active'"
        ).bind(status, now, ACCEPTED + r.service, since, r.id)
      );
      failing.push(r.id);
    }
  }
  out.push(...retireFailingStatements(db, failing));
  return out;
}

export async function recordOutcomes(db, results, now) {
  await runAll(db, outcomeStatements(db, results, now));
}

async function idFromTarget(db, { id, prefix }) {
  if (id) return { id };
  const found = await rows(
    db.prepare("SELECT id FROM push_subscriptions WHERE substr(id, 1, ?) = ? LIMIT 2").bind(prefix.length, prefix)
  );
  if (!found.length) return { error: "not_found" };
  if (found.length > 1) return { error: "ambiguous" };
  return { id: found[0].id };
}

export async function markTest(db, target, on, now) {
  const t = await idFromTarget(db, target);
  if (t.error) return { ok: false, error: t.error };
  const res = await db
    .prepare("UPDATE push_subscriptions SET is_test = ?, updated_at = ? WHERE id = ? AND status = 'active'")
    .bind(on ? 1 : 0, now, t.id)
    .run();
  return changes(res) === 1 ? { ok: true, id: t.id } : { ok: false, error: "not_found" };
}

// The owner retires one active subscription (by id or a 12+ character id
// prefix): marked gone and wiped, exactly as a 410 would.
export async function retireOne(db, target, now) {
  const t = await idFromTarget(db, target);
  if (t.error) return { ok: false, error: t.error };
  const row = await db.prepare("SELECT status FROM push_subscriptions WHERE id = ?").bind(t.id).first();
  if (!row || row.status !== "active") return { ok: false, error: "not_found" };
  await runAll(db, goneStatements(db, t.id, now, null));
  return { ok: true, id: t.id };
}

// Which subscriptions a bulk retire names: active, not a test device, on
// `host` (an exact host, or a service such as "*.notify.windows.com" for
// every host under it), last answered `status`, and refused at least
// `minRefused` times since a message for it was last accepted (only a 2xx
// resets refused_count).
function refusedWhere({ host, status, minRefused }) {
  const suffix = host.startsWith("*.") ? host.slice(1) : null;
  return {
    sql: "status = 'active' AND is_test = 0 AND " + (suffix ? "length(host) > ? AND substr(host, ?) = ?" : "host = ?") +
      " AND last_status = ? AND refused_count >= ?",
    args: (suffix ? [suffix.length, -suffix.length, suffix] : [host]).concat([status, minRefused])
  };
}

export async function countRefused(db, which) {
  const w = refusedWhere(which);
  const row = await db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions WHERE " + w.sql).bind(...w.args).first();
  return (row && row.n) || 0;
}

// The owner retires, in one call, every subscription refusedWhere names:
// ones a push service keeps turning away even when it accepts our other
// messages there, or that no real browser ever held. Returns how many.
export async function retireRefused(db, which, now) {
  const w = refusedWhere(which);
  const res = await runAll(db, [
    db.prepare("DELETE FROM push_topics WHERE subscription_id IN (SELECT id FROM push_subscriptions WHERE " + w.sql + ")")
      .bind(...w.args),
    db.prepare("UPDATE push_subscriptions SET status = 'gone', endpoint = '', p256dh = '', auth = '', updated_at = ? WHERE " + w.sql)
      .bind(now, ...w.args)
  ]);
  return changes(res[1]);
}

export async function testTargets(db, limit) {
  return rows(
    db.prepare(
      "SELECT id, endpoint, p256dh, auth, host FROM push_subscriptions " +
      "WHERE status = 'active' AND is_test = 1 ORDER BY updated_at DESC, id LIMIT ?"
    ).bind(limit)
  );
}

// ── settings ──────────────────────────────────────────────────────────────

export async function getSetting(db, key) {
  const row = await db.prepare("SELECT value FROM push_settings WHERE key = ?").bind(key).first();
  return row ? row.value : null;
}

export async function setSetting(db, key, value) {
  await db
    .prepare("INSERT INTO push_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}

// ── campaigns ─────────────────────────────────────────────────────────────

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
function newCampaignId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
  let id = "cmp_";
  for (const b of bytes) id += BASE32[b & 31];
  return id;
}

function parseList(text, check) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) && list.every(check) ? list : null;
  } catch (e) {
    return null;
  }
}

// A campaign row as the handler uses it: topics and locales parsed and
// re-checked, so a hand-edited row cannot widen who a send reaches.
function campaignFromRow(row) {
  if (!row) return null;
  const topics = parseList(row.topics, isTopic);
  const locales = parseList(row.locales, isLocale);
  return Object.assign({}, row, { topics, locales, valid: !!(topics && topics.length && locales) });
}

export async function createCampaign(db, v, now) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = newCampaignId();
    const res = await db
      .prepare(
        "INSERT OR IGNORE INTO push_campaigns (id, title, body, url, topics, locales, ttl, urgency, status, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)"
      )
      .bind(id, v.title, v.body, v.url, JSON.stringify(v.topics), JSON.stringify(v.locales), v.ttl, v.urgency, now)
      .run();
    if (changes(res) === 1) return getCampaign(db, id);
  }
  throw new Error("campaign_id_collision");
}

export async function getCampaign(db, id) {
  return campaignFromRow(await db.prepare("SELECT * FROM push_campaigns WHERE id = ?").bind(id).first());
}

export async function listCampaigns(db, limit) {
  return (await rows(db.prepare("SELECT * FROM push_campaigns ORDER BY created_at DESC, id LIMIT ?").bind(limit)))
    .map(campaignFromRow);
}

// Allowed moves only: draft -> approved | cancelled, approved -> sending |
// cancelled, sending -> sent | cancelled. One conditional UPDATE, so two
// callers cannot both make the same move. True when this call made it.
const TRANSITIONS = {
  approved: { from: ["draft"], stamp: "approved_at" },
  sending: { from: ["approved"], stamp: "started_at" },
  sent: { from: ["sending"], stamp: "finished_at" },
  cancelled: { from: ["draft", "approved", "sending"], stamp: "finished_at" }
};
export async function setCampaignStatus(db, id, to, now) {
  const t = TRANSITIONS[to];
  if (!t) return false;
  const res = await db
    .prepare(
      `UPDATE push_campaigns SET status = ?, ${t.stamp} = ? WHERE id = ? AND status IN (${t.from.map(() => "?").join(", ")})`
    )
    .bind(to, now, id, ...t.from)
    .run();
  return changes(res) === 1;
}

export async function markTestSent(db, id, now) {
  await db.prepare("UPDATE push_campaigns SET test_sent_at = ? WHERE id = ?").bind(now, id).run();
}

// Who a campaign reaches: active, not a test device, holding ANY of the
// campaign's topics, and (unless locales is empty) in one of its locales.
// Values are always bound, never spliced: topics <= 25 and locales <= 40 keep
// every query under D1's 100 bound parameters.
// `keyed`: the columns are written +s.status etc., which keeps SQLite off
// the (status, is_test, locale) index. A claim walks the primary key from
// the campaign's cursor instead and stops after `limit` matches; through
// that index it would read every subscriber and sort them, on every call.
function targetFilter(campaign, keyed) {
  const p = keyed ? "+" : "";
  let sql =
    p + "s.status = 'active' AND " + p + "s.is_test = 0 AND EXISTS (SELECT 1 FROM push_topics t WHERE t.subscription_id = s.id " +
    "AND t.topic IN (" + campaign.topics.map(() => "?").join(", ") + "))";
  const args = campaign.topics.slice();
  if (campaign.locales.length) {
    sql += " AND " + p + "s.locale IN (" + campaign.locales.map(() => "?").join(", ") + ")";
    args.push(...campaign.locales);
  }
  return { sql, args };
}

export async function estimateAudience(db, campaign) {
  const f = targetFilter(campaign, false);
  const list = await rows(
    db.prepare(
      "SELECT s.locale AS locale, COUNT(*) AS n FROM push_subscriptions s WHERE " + f.sql +
      " GROUP BY s.locale ORDER BY n DESC, s.locale"
    ).bind(...f.args)
  );
  const byLocale = {};
  let total = 0;
  for (const r of list) { byLocale[r.locale] = r.n; total += r.n; }
  return { total, by_locale: byLocale };
}

// Sorts after every subscription id (64 lower-case hex characters): the
// campaign's cursor once every matching subscriber has been claimed once.
export const CURSOR_END = "g";

// Claim up to `limit` targets for one send call:
//   1. fresh ones: subscriptions after the campaign's cursor, in id order,
//      with no delivery row. Each claim is an INSERT OR IGNORE of a
//      'pending' row keyed (campaign, subscription), kept only when it
//      changed exactly one row, so two senders that read the same targets
//      split them and no subscription is ever sent a campaign twice. The
//      cursor then moves past them, so each subscriber is read once per
//      campaign, not once per call. A read that finds fewer than asked has
//      reached the end: the cursor becomes CURSOR_END.
//   2. if room is left, deferred rows whose retry_at has come (a 429, or a
//      claim an earlier call could not start), oldest first. Claimed by a
//      conditional UPDATE to 'pending', with the same exactly-once rule.
// Fresh targets go first, so one device a push service keeps throttling
// never stands at the head of every batch.
// Returns { claimed: [{ id, endpoint, p256dh, auth, host, attempts }], exhausted }.
export async function claimBatch(db, campaign, limit, now) {
  const f = targetFilter(campaign, true);
  const cursor = campaign.cursor || "";
  let fresh = [];
  let exhausted = cursor >= CURSOR_END;
  if (!exhausted) {
    fresh = await rows(
      db.prepare(
        "SELECT s.id, s.endpoint, s.p256dh, s.auth, s.host FROM push_subscriptions s WHERE s.id > ? AND " + f.sql +
        " AND NOT EXISTS (SELECT 1 FROM push_deliveries d WHERE d.campaign_id = ? AND d.subscription_id = s.id)" +
        " ORDER BY s.id LIMIT ?"
      ).bind(cursor, ...f.args, campaign.id, limit)
    );
    exhausted = fresh.length < limit;
  }
  let due = [];
  if (fresh.length < limit) {
    due = await rows(
      db.prepare(
        "SELECT s.id, s.endpoint, s.p256dh, s.auth, s.host, d.attempts AS attempts FROM push_deliveries d " +
        "JOIN push_subscriptions s ON s.id = d.subscription_id " +
        "WHERE d.campaign_id = ? AND d.status = 'deferred' AND d.retry_at <= ? AND " + f.sql +
        " ORDER BY d.retry_at, d.subscription_id LIMIT ?"
      ).bind(campaign.id, now, ...f.args, limit - fresh.length)
    );
  }
  const statements = [];
  for (const c of fresh) {
    statements.push(
      db.prepare(
        "INSERT OR IGNORE INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES (?, ?, 'pending', ?)"
      ).bind(campaign.id, c.id, now)
    );
  }
  for (const c of due) {
    statements.push(
      db.prepare(
        "UPDATE push_deliveries SET status = 'pending', attempted_at = ? WHERE campaign_id = ? AND subscription_id = ? AND status = 'deferred'"
      ).bind(now, campaign.id, c.id)
    );
  }
  const next = exhausted ? CURSOR_END : fresh.length ? fresh[fresh.length - 1].id : cursor;
  if (next > cursor) {
    statements.push(db.prepare("UPDATE push_campaigns SET cursor = ? WHERE id = ? AND cursor < ?").bind(next, campaign.id, next));
  }
  const res = await runAll(db, statements);
  const claimed = [];
  fresh.forEach((c, i) => { if (changes(res[i]) === 1) claimed.push(Object.assign({}, c, { attempts: 0 })); });
  due.forEach((c, i) => { if (changes(res[fresh.length + i]) === 1) claimed.push(Object.assign({}, c, { attempts: c.attempts || 0 })); });
  return { claimed, exhausted };
}

function deliveryStatement(db, campaignId, id, status, httpStatus, now) {
  return db.prepare(
    "UPDATE push_deliveries SET status = ?, http_status = ?, attempted_at = ?, retry_at = NULL " +
    "WHERE campaign_id = ? AND subscription_id = ? AND status = 'pending'"
  ).bind(status, httpStatus, now, campaignId, id);
}

// Put a claim back for later: deferred from `retryAt`. Never deleted, so the
// cursor never has to move back and the row's attempts are kept.
function deferStatement(db, campaignId, id, retryAt) {
  return db.prepare(
    "UPDATE push_deliveries SET status = 'deferred', retry_at = ? WHERE campaign_id = ? AND subscription_id = ? AND status = 'pending'"
  ).bind(retryAt, campaignId, id);
}

export async function finishDelivery(db, campaignId, id, status, httpStatus, now) {
  await deliveryStatement(db, campaignId, id, status, httpStatus, now).run();
}

export async function releasePending(db, campaignId, ids, retryAt) {
  await runAll(db, ids.map((id) => deferStatement(db, campaignId, id, retryAt)));
}

// A pending row older than `before` belongs to an invocation that died
// mid-batch (a live one finishes in well under a minute). Deferred, due at
// once, so the campaign can finish; the price is that such a target may,
// rarely, receive the message twice, which is preferred to never receiving it.
export async function releaseStale(db, campaignId, before, now) {
  const res = await db
    .prepare("UPDATE push_deliveries SET status = 'deferred', retry_at = ? WHERE campaign_id = ? AND status = 'pending' AND attempted_at < ?")
    .bind(now, campaignId, before)
    .run();
  return changes(res);
}

// Everything one batch learned, written in one call: each delivery row,
// each subscription's state (outcomeStatements), the claims put back, and
// the campaign's counters.
//   batch.results     sendOne outcomes
//   batch.notStarted  [{ id, service }] the batch never started (a 429 from
//                     that service): deferred until its Retry-After passes
//   batch.retryAfterByService  seconds, per throttled service
//   attempts          Map id -> 429s that delivery had answered before
// A 429 defers the delivery by its Retry-After; the LIMITS.rateLimitedTries-th
// gives it up as failed (http_status 429), so a device a push service keeps
// throttling cannot hold the campaign open for ever. It never counts against
// the subscription.
// Returns { sent, failed, gone, deferred, rateLimited: [ids] }.
export async function finishBatch(db, campaignId, batch, attempts, now) {
  const statements = [];
  const tally = { sent: 0, failed: 0, gone: 0, deferred: 0, rateLimited: [] };
  const at = Date.parse(now);
  const later = (secs) => new Date(at + Math.max(0, secs || 0) * 1000).toISOString();
  const recorded = [];
  for (const r of batch.results) {
    if (r.outcome === "rate_limited") {
      tally.rateLimited.push(r.id);
      const tries = ((attempts && attempts.get(r.id)) || 0) + 1;
      if (tries >= LIMITS.rateLimitedTries) {
        statements.push(
          db.prepare(
            "UPDATE push_deliveries SET status = 'failed', http_status = 429, attempts = ?, attempted_at = ?, retry_at = NULL " +
            "WHERE campaign_id = ? AND subscription_id = ? AND status = 'pending'"
          ).bind(tries, now, campaignId, r.id)
        );
        tally.failed += 1;
      } else {
        statements.push(
          db.prepare(
            "UPDATE push_deliveries SET status = 'deferred', http_status = 429, attempts = ?, attempted_at = ?, retry_at = ? " +
            "WHERE campaign_id = ? AND subscription_id = ? AND status = 'pending'"
          ).bind(tries, now, later(r.retryAfter), campaignId, r.id)
        );
        tally.deferred += 1;
      }
      continue;
    }
    statements.push(deliveryStatement(db, campaignId, r.id, r.outcome, r.status || null, now));
    recorded.push(r);
    tally[r.outcome] += 1;
  }
  statements.push(...outcomeStatements(db, recorded, now));
  const waits = batch.retryAfterByService || {};
  for (const ns of batch.notStarted || []) {
    statements.push(deferStatement(db, campaignId, ns.id, later(waits[ns.service])));
    tally.deferred += 1;
  }
  statements.push(
    db.prepare("UPDATE push_campaigns SET sent = sent + ?, failed = failed + ?, gone = gone + ? WHERE id = ?")
      .bind(tally.sent, tally.failed, tally.gone, campaignId)
  );
  await runAll(db, statements);
  return tally;
}

// What is still open, read from the delivery index only (no scan of the
// subscribers): claims in flight, deferred rows and when the next is due.
// Once the cursor is at the end, a deferred row whose subscription no longer
// matches (unsubscribed, gone, topics changed) is dropped first, so it can
// never keep the campaign open.
export async function campaignProgress(db, campaign, exhausted) {
  if (exhausted) {
    const f = targetFilter(campaign, true);
    await db
      .prepare(
        "DELETE FROM push_deliveries WHERE campaign_id = ? AND status = 'deferred' AND NOT EXISTS " +
        "(SELECT 1 FROM push_subscriptions s WHERE s.id = push_deliveries.subscription_id AND " + f.sql + ")"
      )
      .bind(campaign.id, ...f.args)
      .run();
  }
  const row = await db
    .prepare(
      "SELECT COALESCE(SUM(status = 'pending'), 0) AS pending, COALESCE(SUM(status = 'deferred'), 0) AS deferred, " +
      "MIN(CASE WHEN status = 'deferred' THEN retry_at END) AS next_retry_at " +
      "FROM push_deliveries WHERE campaign_id = ? AND status IN ('pending', 'deferred')"
    )
    .bind(campaign.id)
    .first();
  return { pending: (row && row.pending) || 0, deferred: (row && row.deferred) || 0, next_retry_at: (row && row.next_retry_at) || null };
}

// The full picture, for campaign_get only (it reads every matching
// subscriber): targets not yet claimed, claims in flight, deferred rows.
export async function countRemaining(db, campaign) {
  const f = targetFilter(campaign, false);
  const cursor = campaign.cursor || "";
  const row = await db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM push_subscriptions s WHERE s.id > ? AND " + f.sql +
      " AND NOT EXISTS (SELECT 1 FROM push_deliveries d WHERE d.campaign_id = ? AND d.subscription_id = s.id)) AS remaining"
    )
    .bind(cursor, ...f.args, campaign.id)
    .first();
  const progress = await campaignProgress(db, campaign, false);
  return { remaining: (row && row.remaining) || 0, pending: progress.pending, deferred: progress.deferred };
}

// Counted only once the campaign has really started sending, only for a
// campaign that exists, and never beyond the number of devices that took it:
// a click on a test notification, on an id nobody issued, or one more than
// there were devices to click, changes nothing.
export async function incrementClicks(db, id) {
  const res = await db
    .prepare("UPDATE push_campaigns SET clicks = clicks + 1 WHERE id = ? AND started_at IS NOT NULL AND clicks < sent")
    .bind(id)
    .run();
  return changes(res) === 1;
}

// ── owner views and housekeeping ──────────────────────────────────────────

export async function stats(db, now) {
  const live = "status = 'active' AND is_test = 0";
  const byLocale = await rows(db.prepare(`SELECT locale AS k, COUNT(*) AS n FROM push_subscriptions WHERE ${live} GROUP BY locale ORDER BY n DESC, locale`));
  const byHost = await rows(db.prepare(`SELECT host AS k, COUNT(*) AS n FROM push_subscriptions WHERE ${live} GROUP BY host`));
  const byTopic = await rows(
    db.prepare(
      "SELECT t.topic AS k, COUNT(*) AS n FROM push_topics t JOIN push_subscriptions s ON s.id = t.subscription_id " +
      "WHERE s.status = 'active' AND s.is_test = 0 GROUP BY t.topic ORDER BY n DESC, t.topic"
    )
  );
  const totals = await rows(db.prepare("SELECT status, is_test, COUNT(*) AS n FROM push_subscriptions GROUP BY status, is_test"));
  const campaigns = await rows(db.prepare("SELECT status AS k, COUNT(*) AS n FROM push_campaigns GROUP BY status"));
  const since = new Date(Date.parse(now) - 6 * 86400000).toISOString().slice(0, 10);
  const rejected = await rows(
    db.prepare(
      "SELECT host, SUM(count) AS n FROM push_rejected_hosts WHERE day >= ? GROUP BY host ORDER BY n DESC, host LIMIT 20"
    ).bind(since)
  );
  const accepted = await rows(
    db.prepare("SELECT substr(key, ?) AS k, value FROM push_settings WHERE key >= ? AND key < ? ORDER BY key")
      .bind(ACCEPTED.length + 1, ACCEPTED, ACCEPTED.slice(0, -1) + ";")
  );
  const toMap = (list) => { const m = {}; for (const r of list) m[r.k] = (m[r.k] || 0) + r.n; return m; };
  const t = { active: 0, test: 0, gone: 0 };
  for (const r of totals) {
    if (r.status === "gone") t.gone += r.n;
    else if (r.is_test) t.test += r.n;
    else t.active += r.n;
  }
  // Edge hands out one host per WNS shard; they are one service.
  const hosts = {};
  for (const r of byHost) {
    const k = /\.notify\.windows\.com$/.test(r.k) ? "*.notify.windows.com" : r.k;
    hosts[k] = (hosts[k] || 0) + r.n;
  }
  const lastAccepted = {};
  for (const r of accepted) lastAccepted[r.k] = r.value;
  return {
    subscriptions: t,
    by_locale: toMap(byLocale),
    by_topic: toMap(byTopic),
    by_host: hosts,
    campaigns: toMap(campaigns),
    last_accepted_by_service: lastAccepted,
    rejected_hosts_7d: rejected.map((r) => ({ host: r.host, count: r.n }))
  };
}

// Retention: emptied `gone` rows after 30 days, the delivery rows of a
// campaign 180 days after it finished (every one of them was attempted
// before that; a campaign still sending keeps its rows, which its claims
// need), rate-limit counters after 7 days, refused-host counts after 30
// days, and any topic row whose subscription no longer exists. push.js runs
// this once a UTC day by itself (claimDailyCleanup); the `cleanup` action
// runs it now. Deliveries are found through their campaign (the primary
// key's first column), so a day's run reads the rows it deletes, never the
// whole of the largest table.
export async function cleanup(db, now) {
  const at = Date.parse(now);
  const iso = (days) => new Date(at - days * 86400000).toISOString();
  const res = await runAll(db, [
    db.prepare(
      "DELETE FROM push_topics WHERE subscription_id IN (SELECT id FROM push_subscriptions WHERE status = 'gone' AND updated_at < ?)"
    ).bind(iso(30)),
    db.prepare("DELETE FROM push_subscriptions WHERE status = 'gone' AND updated_at < ?").bind(iso(30)),
    db.prepare("DELETE FROM push_deliveries WHERE campaign_id IN (SELECT id FROM push_campaigns WHERE finished_at < ?)").bind(iso(180)),
    db.prepare("DELETE FROM push_limits WHERE day < ?").bind(iso(7).slice(0, 10)),
    db.prepare("DELETE FROM push_rejected_hosts WHERE day < ?").bind(iso(30).slice(0, 10)),
    db.prepare(
      "DELETE FROM push_topics WHERE NOT EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.id = push_topics.subscription_id)"
    ),
    db.prepare(
      "INSERT INTO push_settings (key, value) VALUES ('last_cleanup', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value " +
      "WHERE excluded.value > push_settings.value"
    ).bind(now.slice(0, 10))
  ]);
  return {
    gone_deleted: changes(res[1]), deliveries_deleted: changes(res[2]), limits_deleted: changes(res[3]),
    rejected_hosts_deleted: changes(res[4]), orphan_topics_deleted: changes(res[5])
  };
}

// True for exactly one caller a UTC day: the one that moved last_cleanup to
// `day`. That caller runs cleanup, so retention holds without anyone
// remembering to run it.
export async function claimDailyCleanup(db, day) {
  const res = await db
    .prepare(
      "INSERT INTO push_settings (key, value) VALUES ('last_cleanup', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value " +
      "WHERE excluded.value > push_settings.value"
    )
    .bind(day)
    .run();
  return changes(res) === 1;
}
