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
//   - when a push service says a subscription is gone, the endpoint and both
//     keys are wiped at once: no secret outlives the subscription. The
//     emptied row is deleted by cleanup after 30 days.
//   - rate limits count a visitor as SHA-256(ip | day | secret): it changes
//     every day and cannot be turned back into an address.
//   - a push host the allowlist refused is counted per day by hostname only.

import { sha256Hex } from "./_push-crypto.js";
import { LIMITS, isTopic, isLocale } from "./_push-rules.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     id TEXT PRIMARY KEY,
     endpoint TEXT NOT NULL,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     host TEXT NOT NULL,
     locale TEXT NOT NULL,
     source TEXT,
     is_test INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'active',
     created_at TEXT,
     updated_at TEXT,
     last_success_at TEXT,
     failure_count INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE INDEX IF NOT EXISTS push_subscriptions_target ON push_subscriptions (status, is_test, locale)`,
  `CREATE TABLE IF NOT EXISTS push_topics (
     subscription_id TEXT NOT NULL,
     topic TEXT NOT NULL,
     PRIMARY KEY (subscription_id, topic)
   )`,
  `CREATE INDEX IF NOT EXISTS push_topics_topic ON push_topics (topic, subscription_id)`,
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
     clicks INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS push_deliveries (
     campaign_id TEXT NOT NULL,
     subscription_id TEXT NOT NULL,
     status TEXT NOT NULL,
     http_status INTEGER,
     attempted_at TEXT,
     PRIMARY KEY (campaign_id, subscription_id)
   )`,
  `CREATE INDEX IF NOT EXISTS push_deliveries_status ON push_deliveries (campaign_id, status)`,
  `CREATE TABLE IF NOT EXISTS push_settings (
     key TEXT PRIMARY KEY,
     value TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS push_limits (
     visitor TEXT NOT NULL,
     day TEXT NOT NULL,
     kind TEXT NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (visitor, day, kind)
   )`,
  // Push hosts a browser offered that the allowlist refused: the hostname
  // only, never the URL, so a browser moving to a new push service shows up
  // in stats instead of as subscriptions that silently fail.
  `CREATE TABLE IF NOT EXISTS push_rejected_hosts (
     day TEXT NOT NULL,
     host TEXT NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, host)
   )`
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

export async function ensureSchema(db) {
  await runAll(db, SCHEMA.map((sql) => db.prepare(sql)));
}

// ── rate limits ───────────────────────────────────────────────────────────

export async function visitorId(ip, day, secret) {
  return (await sha256Hex(String(ip || "") + "|" + day + "|" + String(secret || ""))).slice(0, 32);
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

// Count a refused push host for today, up to `maxHosts` distinct hosts a day.
export async function noteRejectedHost(db, day, host, maxHosts) {
  await db
    .prepare(
      "INSERT INTO push_rejected_hosts (day, host, count) " +
      "SELECT ?, ?, 1 WHERE (SELECT COUNT(*) FROM push_rejected_hosts WHERE day = ?) < ? " +
      "ON CONFLICT (day, host) DO UPDATE SET count = count + 1"
    )
    .bind(day, host, day, maxHosts)
    .run();
}

// ── subscriptions ─────────────────────────────────────────────────────────

export async function subscriptionId(endpoint) {
  return sha256Hex(endpoint);
}

export async function getSubscription(db, id) {
  return db.prepare("SELECT * FROM push_subscriptions WHERE id = ?").bind(id).first();
}

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function topicStatements(db, id, topics) {
  const out = [db.prepare("DELETE FROM push_topics WHERE subscription_id = ?").bind(id)];
  if (topics.length) {
    const args = [];
    for (const t of topics) args.push(id, t);
    out.push(
      db.prepare("INSERT OR IGNORE INTO push_topics (subscription_id, topic) VALUES " + topics.map(() => "(?, ?)").join(", "))
        .bind(...args)
    );
  }
  return out;
}

// Store a subscription. A new endpoint is inserted; an active one is updated
// only when the request carries the same auth secret (the browser's own
// re-subscribe), so knowing someone's endpoint is not enough to take it over;
// a `gone` row is reactivated with the new keys. The owner check and the
// write are one statement. Topics are replaced whole.
// Returns { ok: true, id, created, reactivated } or { ok: false, error: "key_mismatch" }.
export async function upsertSubscription(db, v, { locale, source, topics }, now) {
  const id = await subscriptionId(v.endpoint);
  const before = await db.prepare("SELECT status FROM push_subscriptions WHERE id = ?").bind(id).first();
  const res = await db
    .prepare(
      "INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, host, locale, source, is_test, status, created_at, updated_at, failure_count) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'active', ?, ?, 0) " +
      "ON CONFLICT (id) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, " +
      "host = excluded.host, locale = excluded.locale, source = COALESCE(excluded.source, push_subscriptions.source), " +
      "status = 'active', updated_at = excluded.updated_at, failure_count = 0 " +
      "WHERE push_subscriptions.status = 'gone' OR push_subscriptions.auth = excluded.auth"
    )
    .bind(id, v.endpoint, v.p256dh, v.auth, v.host, locale, source, now, now)
    .run();
  if (changes(res) !== 1) return { ok: false, error: "key_mismatch" };
  await runAll(db, topicStatements(db, id, topics));
  return { ok: true, id, created: !before, reactivated: !!before && before.status === "gone" };
}

// Is the caller the browser that holds this subscription? Constant-time on
// the auth secret. state: "ok" | "missing" | "gone" | "forbidden".
export async function verifyOwner(db, id, auth) {
  const row = await getSubscription(db, id);
  if (!row) return { state: "missing" };
  if (row.status !== "active") return { state: "gone", row };
  if (!sameSecret(row.auth, auth)) return { state: "forbidden" };
  return { state: "ok", row };
}

export async function getTopics(db, id) {
  return (await rows(db.prepare("SELECT topic FROM push_topics WHERE subscription_id = ? ORDER BY topic").bind(id)))
    .map((r) => r.topic);
}

// Replace topics and/or locale (either may be undefined: left as it is).
export async function setTopics(db, id, topics, locale, now) {
  const statements = [];
  if (locale !== undefined) {
    statements.push(db.prepare("UPDATE push_subscriptions SET locale = ?, updated_at = ? WHERE id = ?").bind(locale, now, id));
  } else {
    statements.push(db.prepare("UPDATE push_subscriptions SET updated_at = ? WHERE id = ?").bind(now, id));
  }
  if (topics !== undefined) statements.push(...topicStatements(db, id, topics));
  await runAll(db, statements);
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
// the same write that marks it gone, topics dropped.
function goneStatements(db, id, now) {
  return [
    db.prepare(
      "UPDATE push_subscriptions SET status = 'gone', endpoint = '', p256dh = '', auth = '', updated_at = ? WHERE id = ?"
    ).bind(now, id),
    db.prepare("DELETE FROM push_topics WHERE subscription_id = ?").bind(id)
  ];
}

function successStatements(db, id, now) {
  return [
    db.prepare("UPDATE push_subscriptions SET failure_count = 0, last_success_at = ? WHERE id = ? AND status = 'active'")
      .bind(now, id)
  ];
}

// failure_count + 1; LIMITS.failuresToGone in a row retires the subscription.
function failureStatements(db, id, now) {
  return [
    db.prepare("UPDATE push_subscriptions SET failure_count = failure_count + 1, updated_at = ? WHERE id = ? AND status = 'active'")
      .bind(now, id),
    db.prepare(
      "UPDATE push_subscriptions SET status = 'gone', endpoint = '', p256dh = '', auth = '' " +
      "WHERE id = ? AND status = 'active' AND failure_count >= ?"
    ).bind(id, LIMITS.failuresToGone),
    db.prepare(
      "DELETE FROM push_topics WHERE subscription_id = ? AND EXISTS " +
      "(SELECT 1 FROM push_subscriptions WHERE id = ? AND status = 'gone')"
    ).bind(id, id)
  ];
}

export async function markGone(db, id, now) {
  await runAll(db, goneStatements(db, id, now));
}

export async function recordSuccess(db, id, now) {
  await runAll(db, successStatements(db, id, now));
}

export async function recordFailure(db, id, now) {
  await runAll(db, failureStatements(db, id, now));
}

// What one send outcome does to its subscription. `counts` is false for a
// failure that says nothing about the subscription itself (a rejected VAPID
// token, a payload the service refused, a 400): those come from our side,
// would hit every subscriber at once, and must never retire the registry.
export function outcomeStatements(db, result, now) {
  if (result.outcome === "sent") return successStatements(db, result.id, now);
  if (result.outcome === "gone") return goneStatements(db, result.id, now);
  if (result.outcome === "failed" && result.counts) return failureStatements(db, result.id, now);
  return [];
}

export async function markTest(db, { id, prefix }, on, now) {
  let target = id;
  if (!target) {
    const found = await rows(
      db.prepare("SELECT id FROM push_subscriptions WHERE substr(id, 1, ?) = ? LIMIT 2").bind(prefix.length, prefix)
    );
    if (!found.length) return { ok: false, error: "not_found" };
    if (found.length > 1) return { ok: false, error: "ambiguous" };
    target = found[0].id;
  }
  const res = await db
    .prepare("UPDATE push_subscriptions SET is_test = ?, updated_at = ? WHERE id = ? AND status = 'active'")
    .bind(on ? 1 : 0, now, target)
    .run();
  return changes(res) === 1 ? { ok: true, id: target } : { ok: false, error: "not_found" };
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
function targetFilter(campaign) {
  let sql =
    "s.status = 'active' AND s.is_test = 0 AND EXISTS (SELECT 1 FROM push_topics t WHERE t.subscription_id = s.id " +
    "AND t.topic IN (" + campaign.topics.map(() => "?").join(", ") + "))";
  const args = campaign.topics.slice();
  if (campaign.locales.length) {
    sql += " AND s.locale IN (" + campaign.locales.map(() => "?").join(", ") + ")";
    args.push(...campaign.locales);
  }
  return { sql, args };
}

export async function estimateAudience(db, campaign) {
  const f = targetFilter(campaign);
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

// Claim up to `limit` targets that have no delivery row yet. Each claim is an
// INSERT OR IGNORE of a 'pending' row keyed (campaign, subscription), and a
// target is kept only when its insert changed exactly one row: when two
// senders select the same targets, the primary key lets exactly one of them
// have each, so no subscription is ever sent the same campaign twice.
export async function claimBatch(db, campaign, limit, now) {
  const f = targetFilter(campaign);
  const candidates = await rows(
    db.prepare(
      "SELECT s.id, s.endpoint, s.p256dh, s.auth, s.host FROM push_subscriptions s WHERE " + f.sql +
      " AND NOT EXISTS (SELECT 1 FROM push_deliveries d WHERE d.campaign_id = ? AND d.subscription_id = s.id)" +
      " ORDER BY s.id LIMIT ?"
    ).bind(...f.args, campaign.id, limit)
  );
  if (!candidates.length) return [];
  const results = await runAll(
    db,
    candidates.map((c) =>
      db.prepare(
        "INSERT OR IGNORE INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES (?, ?, 'pending', ?)"
      ).bind(campaign.id, c.id, now)
    )
  );
  return candidates.filter((c, i) => changes(results[i]) === 1);
}

function deliveryStatement(db, campaignId, id, status, httpStatus, now) {
  return db.prepare(
    "UPDATE push_deliveries SET status = ?, http_status = ?, attempted_at = ? " +
    "WHERE campaign_id = ? AND subscription_id = ? AND status = 'pending'"
  ).bind(status, httpStatus, now, campaignId, id);
}

function releaseStatement(db, campaignId, id) {
  return db.prepare("DELETE FROM push_deliveries WHERE campaign_id = ? AND subscription_id = ? AND status = 'pending'")
    .bind(campaignId, id);
}

export async function finishDelivery(db, campaignId, id, status, httpStatus, now) {
  await deliveryStatement(db, campaignId, id, status, httpStatus, now).run();
}

// On a 429 the claimed rows that were not delivered are deleted, so the next
// campaign_send claims them again.
export async function releasePending(db, campaignId, ids) {
  await runAll(db, ids.map((id) => releaseStatement(db, campaignId, id)));
}

// A pending row older than `before` belongs to an invocation that died
// mid-batch (a live one finishes in well under a minute). Released so the
// campaign can finish; the price is that such a target may, rarely, receive
// the message twice, which is preferred to never receiving it.
export async function releaseStale(db, campaignId, before) {
  const res = await db
    .prepare("DELETE FROM push_deliveries WHERE campaign_id = ? AND status = 'pending' AND attempted_at < ?")
    .bind(campaignId, before)
    .run();
  return changes(res);
}

// Everything one batch learned, written in one call: each delivery row,
// each subscription's success/gone/failure state, released claims, and the
// campaign's counters.
export async function finishBatch(db, campaignId, results, releaseIds, now) {
  const statements = [];
  const tally = { sent: 0, failed: 0, gone: 0 };
  for (const r of results) {
    if (r.outcome === "rate_limited") { statements.push(releaseStatement(db, campaignId, r.id)); continue; }
    statements.push(deliveryStatement(db, campaignId, r.id, r.outcome, r.status || null, now));
    statements.push(...outcomeStatements(db, r, now));
    tally[r.outcome] += 1;
  }
  for (const id of releaseIds) statements.push(releaseStatement(db, campaignId, id));
  statements.push(
    db.prepare("UPDATE push_campaigns SET sent = sent + ?, failed = failed + ?, gone = gone + ? WHERE id = ?")
      .bind(tally.sent, tally.failed, tally.gone, campaignId)
  );
  await runAll(db, statements);
  return tally;
}

// Targets not yet claimed, and claims still pending.
export async function countRemaining(db, campaign) {
  const f = targetFilter(campaign);
  const row = await db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM push_subscriptions s WHERE " + f.sql +
      " AND NOT EXISTS (SELECT 1 FROM push_deliveries d WHERE d.campaign_id = ? AND d.subscription_id = s.id)) AS remaining," +
      " (SELECT COUNT(*) FROM push_deliveries WHERE campaign_id = ? AND status = 'pending') AS pending"
    )
    .bind(...f.args, campaign.id, campaign.id)
    .first();
  return { remaining: (row && row.remaining) || 0, pending: (row && row.pending) || 0 };
}

// Counted only once the campaign has really started sending, and only for a
// campaign that exists: a click on a test notification, or on an id nobody
// issued, changes nothing.
export async function incrementClicks(db, id) {
  const res = await db
    .prepare("UPDATE push_campaigns SET clicks = clicks + 1 WHERE id = ? AND started_at IS NOT NULL")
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
  return {
    subscriptions: t,
    by_locale: toMap(byLocale),
    by_topic: toMap(byTopic),
    by_host: hosts,
    campaigns: toMap(campaigns),
    rejected_hosts_7d: rejected.map((r) => ({ host: r.host, count: r.n }))
  };
}

// Retention: emptied `gone` rows after 30 days, delivery rows after 180 days,
// rate-limit counters after 7 days, refused-host counts after 30 days.
export async function cleanup(db, now) {
  const at = Date.parse(now);
  const iso = (days) => new Date(at - days * 86400000).toISOString();
  const res = await runAll(db, [
    db.prepare(
      "DELETE FROM push_topics WHERE subscription_id IN (SELECT id FROM push_subscriptions WHERE status = 'gone' AND updated_at < ?)"
    ).bind(iso(30)),
    db.prepare("DELETE FROM push_subscriptions WHERE status = 'gone' AND updated_at < ?").bind(iso(30)),
    db.prepare("DELETE FROM push_deliveries WHERE attempted_at < ?").bind(iso(180)),
    db.prepare("DELETE FROM push_limits WHERE day < ?").bind(iso(7).slice(0, 10)),
    db.prepare("DELETE FROM push_rejected_hosts WHERE day < ?").bind(iso(30).slice(0, 10))
  ]);
  return {
    gone_deleted: changes(res[1]), deliveries_deleted: changes(res[2]), limits_deleted: changes(res[3]),
    rejected_hosts_deleted: changes(res[4])
  };
}
