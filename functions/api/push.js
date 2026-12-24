// /api/push: the site's own Web Push subscriber registry and campaign sender.
//
// Routed by /_routes.json, so it is invoked only when a reader uses the
// feature (subscribes, changes topics, unsubscribes, checks their status, or
// clicks a notification) or when the owner runs scripts/push-campaign.js.
// A page view never calls it. No push network, no third-party push service,
// no dependency: Web Push is implemented in _push-crypto.js on WebCrypto.
//
// POST {action:"subscribe", subscription, topics, locale, source, replaces?:{endpoint, auth}}
//                                  201 new / 200 updated. `replaces` deletes an older
//                                  subscription of the same browser when its auth matches
//                                  (the service worker's pushsubscriptionchange).
// POST {action:"update", endpoint, auth, topics?, locale?}
// POST {action:"unsubscribe", endpoint, auth}     idempotent
// POST {action:"status", endpoint, auth}
// POST {action:"click", c}                        a notification was opened; 204
//   These five are public writes: the Origin must be this site's, and each is
//   rate limited per visitor per day (_push-rules.js LIMITS). A visitor is an
//   IPv4 address or an IPv6 /64; a new subscription also spends its network's
//   share (Cloudflare's AS number, else the /24 or /48) of the daily ceiling.
//
// POST {action:"campaign_create"|"campaign_get"|"campaign_list"|"campaign_estimate"|
//       "campaign_test"|"campaign_approve"|"campaign_send"|"campaign_cancel"|
//       "pause"|"resume"|"mark_test"|"retire"|"stats"|"cleanup"|"vapid_public", ...}
//   Owner only: the X-Admin-Token header must equal PUSH_ADMIN_TOKEN. No Origin
//   is required, so the CLI works from a terminal.
//
// Needs, in the Pages project settings (production and preview):
//   PUSH_DB            D1 database binding (tables are created on first use)
//   PUSH_ADMIN_TOKEN   secret, 24+ characters: admin actions
//   PUSH_VISITOR_SALT  secret, 24+ characters, not the admin token: the salt of the
//                      rate-limit hashes. Server-only: no command or person needs it.
//   VAPID_PUBLIC_KEY   base64url P-256 public key (the client config holds the same string)
//   VAPID_PRIVATE_JWK  secret: the matching private key as JWK JSON
//   VAPID_SUBJECT      mailto: or https: contact the push services can reach
//   PUSH_SENDING       "on" to allow real campaign sends; anything else refuses them
//   PUSH_DAILY_DELIVERIES  optional: deliveries campaign_send may claim per UTC day, every
//                      campaign together (default LIMITS.dailyDeliveriesDefault, sized for
//                      D1's Free plan). Once they are claimed a send answers 200 with
//                      claimed 0, budget_exhausted and retry_after until 00:00 UTC.
// Without PUSH_DB, or without a usable PUSH_ADMIN_TOKEN and PUSH_VISITOR_SALT,
// every action answers 503 not_configured; a D1 database made by an older
// build that lacks a column this one reads answers 503 schema_outdated (the
// log line names the table). A real send also needs PUSH_SENDING "on", the
// D1 setting `paused` not "1", and a campaign that is approved or already
// sending.
//
// Retention runs by itself: the first request of each UTC day, whatever its
// action, runs the store's cleanup once (_push-store.js claimDailyCleanup),
// after its answer has been sent (context.waitUntil), deleting at most
// purgeRows rows that day.
//
// Logging: one JSON line per action with its outcome and counts. Never an
// endpoint (nor the host of a refused one), a key, an IP address or the admin
// token; a subscription appears at most as the first 8 hex characters of its
// id. Refused push hosts are counted in D1 instead, by hostname, for `stats`.
import {
  LIMITS, PUSH_HOSTS, validateSubscription, normaliseEndpoint, canonicalAuth, normaliseTopics, normaliseLocale,
  normaliseSource, validateCampaign, buildPayload, isCampaignId, isPushHost, clientKeys, dailyDeliveries, purgeRows
} from "./_push-rules.js";
import {
  ensureSchema, visitorId, spend, spendClick, subscriptionId, authHash, getSubscription, upsertSubscription, verifyOwner,
  setTopics, deleteSubscription, getStatus, outcomeStatements, runAll, markTest, retireOne, retireRefused,
  countRefused, testTargets, getSetting, setSetting, createCampaign, getCampaign, listCampaigns, setCampaignStatus,
  markTestSent, estimateAudience, claimBatch, releaseStale, finishBatch, campaignProgress, countRemaining,
  incrementClicks, stats, cleanup, claimDailyCleanup, noteRejectedHost, deliveriesClaimed, DELIVERIES_KEY
} from "./_push-store.js";
import { importVapidKeys, isVapidSubject, isP256Point, b64urlDecode, PushCryptoError } from "./_push-crypto.js";
import { sendBatch, loggable } from "./_push-send.js";

const ALLOWED_ORIGIN = /^(https:\/\/(www\.)?ultratextgen\.com|https:\/\/[a-z0-9-]+\.ultratextgen\.pages\.dev|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const BODY_MAX = 4000;
const ADMIN_TOKEN_MIN = 24;
const VISITOR_SALT_MIN = 24;
const STALE_PENDING_MS = 15 * 60 * 1000;
const schemaReady = new WeakMap();
const cleanupChecked = new WeakMap(); // PUSH_DB -> the UTC day this isolate last checked for cleanup

// VAPID tokens this isolate has signed, kept from one request to the next
// so consecutive sends reuse a push service's token (_push-crypto.js
// vapidAuthHeader `shared`). Finished strings only, never a pending promise.
const SHARED_JWTS = new Map();

function json(status, data, extra) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign(
      { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" },
      extra || {}
    )
  });
}

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// { db }, or { error } (and `table`, for schema_outdated) when the registry
// cannot run.
async function ready(env) {
  const off = { error: "not_configured" };
  if (!env || !env.PUSH_DB || typeof env.PUSH_DB.prepare !== "function") return off;
  if (typeof env.PUSH_ADMIN_TOKEN !== "string" || env.PUSH_ADMIN_TOKEN.length < ADMIN_TOKEN_MIN) return off;
  // The rate-limit hashes are SHA-256(address | day | salt): without the
  // salt anyone can recompute one by enumerating addresses, so the salt is a
  // secret of its own that the CLI and its operator never hold. A registry
  // without a real one does not run at all.
  const salt = env.PUSH_VISITOR_SALT;
  if (typeof salt !== "string" || salt.length < VISITOR_SALT_MIN || salt === env.PUSH_ADMIN_TOKEN) return off;
  const db = env.PUSH_DB;
  // Checked once per isolate. Only a usable schema is remembered: after the
  // owner replaces an outdated database, the next request checks again.
  let p = schemaReady.get(db);
  if (!p) {
    p = ensureSchema(db).then(
      (res) => { if (!res.ok) schemaReady.delete(db); return res; },
      (e) => { schemaReady.delete(db); throw e; }
    );
    schemaReady.set(db, p);
  }
  const schema = await p;
  if (!schema.ok) return { error: "schema_outdated", table: schema.table };
  return { db };
}

function isAdmin(request, env) {
  return sameSecret(request.headers.get("x-admin-token") || "", (env && env.PUSH_ADMIN_TOKEN) || "");
}

// The body, or null when it is larger than `max` octets. Read as a stream so
// an oversized request is refused without being buffered whole.
async function readBody(request, max) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      try { await reader.cancel(); } catch (e) { /* ignore */ }
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(all);
}

function fail(entry, status, error, extra) {
  entry.error = error;
  return json(status, Object.assign({ error }, extra || {}));
}

function log(entry) {
  try { console.log(JSON.stringify(Object.assign({ evt: "push" }, entry))); } catch (e) { /* never let logging fail a request */ }
}

async function loadVapid(env) {
  if (!env.VAPID_SUBJECT) return { error: "vapid_not_configured" };
  if (!isVapidSubject(env.VAPID_SUBJECT)) return { error: "vapid_bad_subject" };
  try {
    return { keys: await importVapidKeys(env), subject: env.VAPID_SUBJECT };
  } catch (e) {
    return { error: e instanceof PushCryptoError ? e.code : "vapid_invalid" };
  }
}

function view(c) {
  return {
    id: c.id, status: c.status, title: c.title, body: c.body, url: c.url, topics: c.topics, locales: c.locales,
    ttl: c.ttl, urgency: c.urgency, created_at: c.created_at, approved_at: c.approved_at, started_at: c.started_at,
    finished_at: c.finished_at, test_sent_at: c.test_sent_at, sent: c.sent, failed: c.failed, gone: c.gone, clicks: c.clicks
  };
}

function reasons(results) {
  const out = {};
  for (const r of results) if (r.outcome === "failed" && r.reason) out[r.reason] = (out[r.reason] || 0) + 1;
  return out;
}

// ── public actions ────────────────────────────────────────────────────────

// The endpoint + auth pair a browser proves it holds a subscription with.
function ownerRequest(body) {
  const ep = normaliseEndpoint(body.endpoint);
  if (!ep.ok) return { error: ep.error };
  const auth = canonicalAuth(body.auth);
  if (!auth) return { error: "bad_auth" };
  return { endpoint: ep.value.endpoint, auth };
}

async function subscribe(ctx) {
  const { db, body, entry } = ctx;
  const v = validateSubscription(body.subscription);
  if (!v.ok) {
    // A push host outside the allowlist is counted in D1 (hostname only, a few
    // per visitor a day) so the owner sees a browser that moved to a new
    // service. The log line carries the error alone, never the host.
    if (v.error === "endpoint_not_allowed" && v.host) {
      if (await spend(db, ctx.visitor, ctx.day, "rejected_host", LIMITS.rejectedHostNotesPerDay)) {
        await noteRejectedHost(db, ctx.day, v.host, LIMITS.rejectedHostsPerDay);
      }
    }
    return fail(entry, 400, v.error);
  }
  if (!(await isP256Point(b64urlDecode(v.value.p256dh)))) return fail(entry, 400, "bad_p256dh");
  const topics = normaliseTopics(body.topics);
  if (!topics.ok) return fail(entry, 400, topics.error);
  const locale = normaliseLocale(body.locale);
  if (!locale.ok) return fail(entry, 400, locale.error);
  const source = normaliseSource(body.source);
  if (!(await spend(db, ctx.visitor, ctx.day, "subscribe", LIMITS.subscribePerDay))) return fail(entry, 429, "rate_limited");

  const id = await subscriptionId(v.value.endpoint);
  const existing = await getSubscription(db, id);
  // A known endpoint, active or gone, belongs to the browser holding its auth
  // secret: anyone else who learned the endpoint is refused, not let in.
  if (existing && !sameSecret(existing.auth_hash, await authHash(v.value.auth))) {
    return fail(entry, 409, "key_mismatch");
  }
  if (!existing || existing.status !== "active") {
    // One network may take only a share of the day's new subscriptions, so
    // no single provider can spend the ceiling every other reader needs.
    if (!(await spend(db, ctx.network, ctx.day, "new_subscription", LIMITS.newSubscriptionsPerNetworkPerDay))) {
      return fail(entry, 429, "network_cap");
    }
    if (!(await spend(db, "global", ctx.day, "new_subscription", LIMITS.newSubscriptionsPerDay))) {
      return fail(entry, 429, "daily_cap");
    }
  }
  const res = await upsertSubscription(db, v.value, { locale: locale.value, source, topics: topics.value }, ctx.now);
  if (!res.ok) return fail(entry, 409, res.error);

  let replaced = false;
  if (body.replaces && typeof body.replaces === "object") {
    const old = ownerRequest(body.replaces);
    if (!old.error) {
      const oldId = await subscriptionId(old.endpoint);
      if (oldId !== res.id) {
        const own = await verifyOwner(db, oldId, old.auth);
        if (own.state === "ok" || own.state === "gone") replaced = await deleteSubscription(db, oldId);
      }
    }
  }
  entry.id = res.id.slice(0, 8);
  entry.created = res.created;
  entry.topics = topics.value.length;
  entry.replaced = replaced;
  return json(res.created ? 201 : 200, {
    ok: true, id: res.id, created: res.created, reactivated: res.reactivated, replaced, topics: topics.value, locale: locale.value
  });
}

async function update(ctx) {
  const { db, body, entry } = ctx;
  const req = ownerRequest(body);
  if (req.error) return fail(entry, 400, req.error);
  let topics, locale;
  if (body.topics !== undefined && body.topics !== null) {
    const t = normaliseTopics(body.topics, { allowEmpty: true });
    if (!t.ok) return fail(entry, 400, t.error);
    topics = t.value;
  }
  if (body.locale !== undefined && body.locale !== null && body.locale !== "") {
    const l = normaliseLocale(body.locale);
    if (!l.ok) return fail(entry, 400, l.error);
    locale = l.value;
  }
  if (topics === undefined && locale === undefined) return fail(entry, 400, "nothing_to_update");
  if (!(await spend(db, ctx.visitor, ctx.day, "update", LIMITS.updatePerDay))) return fail(entry, 429, "rate_limited");
  const id = await subscriptionId(req.endpoint);
  const own = await verifyOwner(db, id, req.auth);
  entry.id = id.slice(0, 8);
  // A wrong auth is answered exactly as an unknown endpoint, so the answer
  // never says whether someone else's endpoint is registered.
  if (own.state !== "ok") return fail(entry, 404, "not_found");
  // Written only while the row is still active: an unsubscribe that got in
  // first wins, and nothing is left behind.
  if (!(await setTopics(db, id, topics, locale, ctx.now))) return fail(entry, 404, "not_found");
  const st = await getStatus(db, id);
  if (!st || st.status !== "active") return fail(entry, 404, "not_found");
  entry.topics = st.topics.length;
  return json(200, { ok: true, id, topics: st.topics, locale: st.locale });
}

async function unsubscribe(ctx) {
  const { db, body, entry } = ctx;
  const req = ownerRequest(body);
  if (req.error) return fail(entry, 400, req.error);
  if (!(await spend(db, ctx.visitor, ctx.day, "unsubscribe", LIMITS.unsubscribePerDay))) return fail(entry, 429, "rate_limited");
  const id = await subscriptionId(req.endpoint);
  const own = await verifyOwner(db, id, req.auth);
  entry.id = id.slice(0, 8);
  // A wrong auth is answered exactly as an unknown endpoint, and removes nothing.
  if (own.state === "missing" || own.state === "forbidden") return json(200, { ok: true, removed: false });
  const removed = await deleteSubscription(db, id); // its own, active or gone
  entry.removed = removed;
  return json(200, { ok: true, removed });
}

async function status(ctx) {
  const { db, body, entry } = ctx;
  const req = ownerRequest(body);
  if (req.error) return fail(entry, 400, req.error);
  if (!(await spend(db, ctx.visitor, ctx.day, "status", LIMITS.statusPerDay))) return fail(entry, 429, "rate_limited");
  const id = await subscriptionId(req.endpoint);
  const own = await verifyOwner(db, id, req.auth);
  entry.id = id.slice(0, 8);
  // A wrong auth is answered exactly as an unknown endpoint.
  if (own.state === "missing" || own.state === "forbidden") return json(200, { ok: true, subscribed: false });
  if (own.state === "gone") return json(200, { ok: true, subscribed: false, status: "gone" });
  const st = await getStatus(db, id);
  if (!st || st.status !== "active") return json(200, { ok: true, subscribed: false }); // removed meanwhile
  const out = { ok: true, subscribed: true, id, status: "active", topics: st.topics, locale: st.locale };
  if (st.is_test) out.test = true;
  return json(200, out);
}

async function click(ctx) {
  const { db, body, entry } = ctx;
  if (!isCampaignId(body.c)) return fail(entry, 400, "bad_campaign");
  if (!(await spend(db, ctx.visitor, ctx.day, "click", LIMITS.clickPerDay))) return fail(entry, 429, "rate_limited");
  entry.campaign = body.c;
  // One click per visitor per campaign a day, its row written only for a
  // campaign that has started; incrementClicks never lets a campaign's
  // clicks pass the devices it reached.
  entry.counted = (await spendClick(db, ctx.visitor, ctx.day, body.c)) && (await incrementClicks(db, body.c));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

// ── owner actions ─────────────────────────────────────────────────────────

// A row changed in D1 by hand (_push-store.js campaignFromRow `valid`) is
// refused with 500 bad_campaign_row by every action that would estimate,
// test, approve or send it; `inspect` (campaign_get, campaign_cancel) loads
// it anyway, so a tampered campaign can still be read and stopped.
async function loadCampaign(ctx, inspect) {
  const id = ctx.body.id;
  if (!isCampaignId(id)) return { res: fail(ctx.entry, 400, "bad_id") };
  ctx.entry.campaign = id;
  const c = await getCampaign(ctx.db, id);
  if (!c) return { res: fail(ctx.entry, 404, "not_found") };
  if (!c.valid && !inspect) return { res: fail(ctx.entry, 500, "bad_campaign_row") };
  return { c };
}

async function campaignCreate(ctx) {
  const v = validateCampaign(ctx.body);
  if (!v.ok) return fail(ctx.entry, 400, v.error);
  const probe = buildPayload(Object.assign({ id: "cmp_aaaaaaaaaa" }, v.value));
  if (!probe.ok) return fail(ctx.entry, 400, probe.error);
  const c = await createCampaign(ctx.db, v.value, ctx.now);
  ctx.entry.campaign = c.id;
  return json(201, { ok: true, campaign: view(c) });
}

async function campaignGet(ctx) {
  const { c, res } = await loadCampaign(ctx, true);
  if (res) return res;
  // Counted only when its topics and locales still say who it is for.
  const left = c.targetable ? await countRemaining(ctx.db, c) : { remaining: null, pending: null, deferred: null };
  if (!c.valid) ctx.entry.valid = false;
  return json(200, {
    ok: true, valid: c.valid, campaign: view(c), remaining: left.remaining, pending: left.pending, deferred: left.deferred
  });
}

async function campaignList(ctx) {
  let limit = 20;
  if (ctx.body.limit !== undefined) {
    limit = Number(ctx.body.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return fail(ctx.entry, 400, "bad_limit");
  }
  const list = await listCampaigns(ctx.db, limit);
  ctx.entry.count = list.length;
  return json(200, { ok: true, campaigns: list.map(view) });
}

async function campaignEstimate(ctx) {
  const { c, res } = await loadCampaign(ctx);
  if (res) return res;
  const est = await estimateAudience(ctx.db, c);
  ctx.entry.total = est.total;
  return json(200, { ok: true, id: c.id, topics: c.topics, locales: c.locales, total: est.total, by_locale: est.by_locale });
}

// The owner's own devices only (mark_test), at most LIMITS.testDevicesMax.
// Allowed while PUSH_SENDING is off and while paused: it reaches nobody else.
async function campaignTest(ctx) {
  const { c, res } = await loadCampaign(ctx);
  if (res) return res;
  if (c.status === "cancelled") return fail(ctx.entry, 423, "bad_status", { status: c.status });
  const vapid = await loadVapid(ctx.env);
  if (vapid.error) return fail(ctx.entry, 503, vapid.error);
  const payload = buildPayload(c);
  if (!payload.ok) return fail(ctx.entry, 500, payload.error);
  const targets = await testTargets(ctx.db, LIMITS.testDevicesMax);
  ctx.entry.devices = targets.length;
  if (!targets.length) return json(200, { ok: true, devices: 0, sent: 0, failed: 0, gone: 0, note: "no_test_devices" });
  const batch = await sendBatch({
    subs: targets, payloadBytes: payload.value, campaign: c, keys: vapid.keys, subject: vapid.subject, now: Date.now(),
    sharedJwts: SHARED_JWTS
  });
  const now = new Date().toISOString();
  await runAll(ctx.db, outcomeStatements(ctx.db, batch.results, now));
  const count = (o) => batch.results.filter((r) => r.outcome === o).length;
  // Tested means a device took the message: a test every device refused,
  // lost or deferred leaves approve's not_tested warning in place.
  if (count("sent") > 0) await markTestSent(ctx.db, c.id, now);
  Object.assign(ctx.entry, { sent: count("sent"), failed: count("failed"), gone: count("gone") });
  return json(200, {
    ok: true, devices: targets.length, sent: count("sent"), failed: count("failed"), gone: count("gone"),
    rate_limited: count("rate_limited"), results: batch.results.map(loggable)
  });
}

async function campaignApprove(ctx) {
  const { c, res } = await loadCampaign(ctx);
  if (res) return res;
  if (!(await setCampaignStatus(ctx.db, c.id, "approved", ctx.now))) return fail(ctx.entry, 409, "bad_status", { status: c.status });
  const out = { ok: true, campaign: view(await getCampaign(ctx.db, c.id)) };
  if (!c.test_sent_at) out.warning = "not_tested";
  return json(200, out);
}

async function campaignCancel(ctx) {
  const { c, res } = await loadCampaign(ctx, true);
  if (res) return res;
  if (!(await setCampaignStatus(ctx.db, c.id, "cancelled", ctx.now))) return fail(ctx.entry, 409, "bad_status", { status: c.status });
  return json(200, { ok: true, campaign: view(await getCampaign(ctx.db, c.id)) });
}

// Seconds from `now` (ISO) to the next 00:00 UTC, when D1's daily limits and
// the delivery budget start again.
function secondsToNextUtcDay(now) {
  const t = Date.parse(now);
  return Math.max(1, Math.ceil(((Math.floor(t / 86400000) + 1) * 86400000 - t) / 1000));
}

// One batch of a real send. Refused (423) unless PUSH_SENDING is "on", the
// registry is not paused, and the campaign is approved or already sending.
// It claims no more than what is left of the day's delivery budget
// (PUSH_DAILY_DELIVERIES); once that is spent it answers 200 with claimed 0,
// budget_exhausted true and retry_after until 00:00 UTC, so `send --all`
// stops with exit 3 (unless 00:00 UTC falls within its --max-minutes: then it
// waits and carries on) and continues when it is run again.
async function campaignSend(ctx) {
  const { db, env, body, entry } = ctx;
  if (env.PUSH_SENDING !== "on") return fail(entry, 423, "sending_disabled");
  const ceiling = dailyDeliveries(env.PUSH_DAILY_DELIVERIES);
  if (!ceiling.ok) return fail(entry, 503, ceiling.error);
  if ((await getSetting(db, "paused")) === "1") return fail(entry, 423, "paused");
  let limit = LIMITS.sendBatchDefault;
  if (body.limit !== undefined) {
    limit = Number(body.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > LIMITS.sendBatchMax) return fail(entry, 400, "bad_limit");
  }
  const loaded = await loadCampaign(ctx);
  if (loaded.res) return loaded.res;
  let c = loaded.c;
  if (c.status !== "approved" && c.status !== "sending") return fail(entry, 423, "bad_status", { status: c.status });
  const vapid = await loadVapid(env);
  if (vapid.error) return fail(entry, 503, vapid.error);
  const payload = buildPayload(c);
  if (!payload.ok) return fail(entry, 500, payload.error);
  // Read before anything is claimed. Two senders at once can each read the
  // same figure, so the day can end at most one batch per sender over it.
  const budget = Math.max(0, ceiling.value - (await deliveriesClaimed(db, ctx.day)));
  if (c.status === "approved") {
    await setCampaignStatus(db, c.id, "sending", ctx.now);
    c = await getCampaign(db, c.id); // a concurrent cancel wins
    if (c.status !== "sending") return fail(entry, 423, "bad_status", { status: c.status });
  }

  const stale = await releaseStale(db, c.id, new Date(Date.parse(ctx.now) - STALE_PENDING_MS).toISOString(), ctx.now);
  const claim = await claimBatch(db, c, Math.min(limit, budget), ctx.now, { countKey: DELIVERIES_KEY + ctx.day });
  let batch = { results: [], notStarted: [], rateLimited: false, retryAfter: null, retryAfterByService: {} };
  if (claim.claimed.length) {
    batch = await sendBatch({
      subs: claim.claimed, payloadBytes: payload.value, campaign: c, keys: vapid.keys, subject: vapid.subject,
      now: Date.now(), sharedJwts: SHARED_JWTS
    });
  }
  const finished = new Date().toISOString();
  const attempts = new Map(claim.claimed.map((x) => [x.id, x.attempts || 0]));
  const tally = await finishBatch(db, c.id, batch, attempts, finished);
  // Three probes of the delivery index, whatever the campaign's size. The
  // campaign is done once every target has been claimed (`exhausted`) and
  // none is in flight or waiting for a retry.
  const progress = await campaignProgress(db, c.id);
  const done = claim.exhausted && !progress.inFlight && !progress.waiting;
  if (done) await setCampaignStatus(db, c.id, "sent", finished);
  // The budget this call read, less the deliveries it claimed itself (not
  // the targets another sender took first).
  const dailyLeft = Math.max(0, budget - claim.counted);
  const budgetExhausted = !done && dailyLeft === 0;
  let retryAfter = null;
  if (budgetExhausted) retryAfter = Math.max(secondsToNextUtcDay(finished), batch.rateLimited ? batch.retryAfter || 0 : 0);
  else if (batch.rateLimited) retryAfter = batch.retryAfter;
  else if (!claim.claimed.length && progress.waiting && progress.nextRetryAt) {
    retryAfter = Math.max(1, Math.ceil((Date.parse(progress.nextRetryAt) - Date.parse(finished)) / 1000));
  }
  const why = reasons(batch.results);
  Object.assign(entry, {
    claimed: claim.claimed.length, sent: tally.sent, failed: tally.failed, gone: tally.gone,
    rate_limited: tally.rateLimited.length, dropped: claim.dropped, waiting: progress.waiting, done, stale_released: stale,
    daily_left: dailyLeft
  });
  if (budgetExhausted) entry.budget_exhausted = true;
  if (tally.rateLimited.length) entry.rate_limited_ids = tally.rateLimited.map((x) => x.slice(0, 8));
  if (Object.keys(why).length) entry.reasons = why;
  return json(200, {
    ok: true, id: c.id, claimed: claim.claimed.length, sent: tally.sent, failed: tally.failed, gone: tally.gone,
    rate_limited: tally.rateLimited.length,
    // 12 characters: enough for `retire` or `mark_test` to name the device
    rate_limited_ids: tally.rateLimited.map((x) => x.slice(0, 12)),
    released: tally.deferred,
    // deferred deliveries whose subscriber has left the campaign's audience since
    dropped: claim.dropped,
    retry_after: retryAfter,
    // whether a claim is in flight or a delivery waits for its retry; the
    // counts, and the targets not yet claimed, are campaign_get's
    in_flight: progress.inFlight, waiting: progress.waiting, exhausted: claim.exhausted, done,
    budget_exhausted: budgetExhausted, daily_deliveries: ceiling.value, daily_left: dailyLeft, reasons: why
  });
}

async function pause(ctx) {
  await setSetting(ctx.db, "paused", "1");
  return json(200, { ok: true, paused: true });
}

async function resume(ctx) {
  await setSetting(ctx.db, "paused", "0");
  return json(200, { ok: true, paused: false });
}

async function markTestAction(ctx) {
  const { body, entry } = ctx;
  if (body.on !== undefined && typeof body.on !== "boolean") return fail(entry, 400, "bad_on");
  const on = body.on !== false;
  let target;
  if (typeof body.id === "string" && /^[0-9a-f]{64}$/.test(body.id)) target = { id: body.id };
  else if (typeof body.id_prefix === "string" && /^[0-9a-f]{12,64}$/.test(body.id_prefix)) target = { prefix: body.id_prefix };
  else return fail(entry, 400, "bad_id");
  const res = await markTest(ctx.db, target, on, ctx.now);
  if (!res.ok) return fail(entry, res.error === "ambiguous" ? 409 : 404, res.error);
  entry.id = res.id.slice(0, 8);
  entry.on = on;
  return json(200, { ok: true, id_prefix: res.id.slice(0, 12), test: on });
}

// Retire subscriptions by hand: marked gone and wiped, exactly as a 410 would.
//   {id} or {id_prefix (12+ hex)}           one active subscription
//   {host, status, min_refused?, dry_run?}  every active one (test devices
//       excepted) on that push host whose last answer was that 4xx status and
//       that has been refused at least min_refused times since a push service
//       last accepted a message for it (default LIMITS.failuresToGone). `host` is an allowlisted host, or a service
//       as stats names it ("*.notify.windows.com"). dry_run counts, retires
//       nothing. Read stats.last_accepted_by_service first: a service that
//       refuses everyone is refusing us, not them.
async function retireAction(ctx) {
  const { body, entry } = ctx;
  if (body.host !== undefined || body.status !== undefined || body.min_refused !== undefined || body.dry_run !== undefined) {
    const host = body.host;
    const service = typeof host === "string" && PUSH_HOSTS.suffixes.some((s) => host === "*" + s);
    if (!service && !isPushHost(host)) return fail(entry, 400, "bad_host");
    const status = body.status;
    if (!Number.isInteger(status) || status < 400 || status > 499 || status === 404 || status === 410 || status === 429) {
      return fail(entry, 400, "bad_http_status");
    }
    const minRefused = body.min_refused === undefined ? LIMITS.failuresToGone : body.min_refused;
    if (!Number.isInteger(minRefused) || minRefused < 1 || minRefused > 1000) return fail(entry, 400, "bad_min_refused");
    if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") return fail(entry, 400, "bad_dry_run");
    const which = { host, status, minRefused };
    const n = body.dry_run ? await countRefused(ctx.db, which) : await retireRefused(ctx.db, which, ctx.now);
    Object.assign(entry, { status_matched: status, min_refused: minRefused, dry_run: !!body.dry_run, retired: body.dry_run ? 0 : n });
    return json(200, { ok: true, dry_run: !!body.dry_run, matched: n, retired: body.dry_run ? 0 : n, host, status, min_refused: minRefused });
  }
  let target;
  if (typeof body.id === "string" && /^[0-9a-f]{64}$/.test(body.id)) target = { id: body.id };
  else if (typeof body.id_prefix === "string" && /^[0-9a-f]{12,64}$/.test(body.id_prefix)) target = { prefix: body.id_prefix };
  else return fail(entry, 400, "bad_id");
  const res = await retireOne(ctx.db, target, ctx.now);
  if (!res.ok) return fail(entry, res.error === "ambiguous" ? 409 : 404, res.error);
  entry.id = res.id.slice(0, 8);
  entry.retired = 1;
  return json(200, { ok: true, retired: 1, id_prefix: res.id.slice(0, 12) });
}

async function statsAction(ctx) {
  const s = await stats(ctx.db, ctx.now);
  const paused = (await getSetting(ctx.db, "paused")) === "1";
  ctx.entry.active = s.subscriptions.active;
  return json(200, Object.assign({ ok: true, paused, sending_enabled: ctx.env.PUSH_SENDING === "on" }, s));
}

// The owner's cleanup: the daily run's purges, plus the sweep of topic rows
// left without a subscription, sharing one budget of `max_rows` deletions
// (default: the daily run's). `more: true` in the answer: run it again.
async function cleanupAction(ctx) {
  let rows = purgeRows(ctx.env.PUSH_DAILY_DELIVERIES);
  if (ctx.body.max_rows !== undefined) {
    rows = ctx.body.max_rows;
    if (!Number.isInteger(rows) || rows < 1 || rows > LIMITS.purgeRowsMax) return fail(ctx.entry, 400, "bad_max_rows");
  }
  const res = await cleanup(ctx.db, ctx.now, { rows, full: true });
  Object.assign(ctx.entry, res);
  return json(200, Object.assign({ ok: true, max_rows: rows }, res));
}

// Which public key the server signs for, and whether it is usable, so the
// owner can compare it with push.vapidPublicKey in the client config.
async function vapidPublic(ctx) {
  const vapid = await loadVapid(ctx.env);
  const out = { ok: true, publicKey: ctx.env.VAPID_PUBLIC_KEY || null, valid: !vapid.error };
  if (vapid.error) out.error = vapid.error;
  return json(200, out);
}

const PUBLIC_ACTIONS = { subscribe, update, unsubscribe, status, click };
const ADMIN_ACTIONS = {
  campaign_create: campaignCreate,
  campaign_get: campaignGet,
  campaign_list: campaignList,
  campaign_estimate: campaignEstimate,
  campaign_test: campaignTest,
  campaign_approve: campaignApprove,
  campaign_send: campaignSend,
  campaign_cancel: campaignCancel,
  pause,
  resume,
  mark_test: markTestAction,
  retire: retireAction,
  stats: statsAction,
  cleanup: cleanupAction,
  vapid_public: vapidPublic
};
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// The address Cloudflare saw. With Pseudo IPv4 set to overwrite, the
// CF-Connecting-IP header holds a stand-in from 240.0.0.0/4 and the real
// address is in CF-Connecting-IPv6; a client cannot make Cloudflare's
// CF-Connecting-IP a class E address, so that is the only time the second
// header is read.
function clientAddress(request) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (/^2(4\d|5[0-5])\./.test(ip)) return request.headers.get("cf-connecting-ipv6") || ip;
  return ip;
}

// Retention without a scheduler (Pages Functions have none): the first
// request of each UTC day runs cleanup once, after its answer is on its way
// (onRequestPost), so no reader waits for it, and it deletes at most
// purgeRows rows: a backlog is worked through over the following days.
// claimDailyCleanup lets exactly one request win the day; an isolate that
// has checked does not ask again.
async function dailyCleanup(ctx) {
  if (cleanupChecked.get(ctx.db) === ctx.day) return;
  cleanupChecked.set(ctx.db, ctx.day);
  try {
    if (await claimDailyCleanup(ctx.db, ctx.day)) {
      ctx.entry.auto_cleanup = await cleanup(ctx.db, ctx.now, { rows: purgeRows(ctx.env.PUSH_DAILY_DELIVERIES) });
    }
  } catch (e) {
    ctx.entry.auto_cleanup = "error"; // tried again tomorrow
  }
}

// `after` collects what runs once the answer is built (the daily cleanup).
async function handle(request, env, entry, after) {
  const r = await ready(env);
  if (r.error) {
    if (r.table) entry.table = r.table; // a fixed table name: which one an older build made
    return fail(entry, 503, r.error);
  }
  const db = r.db;

  const raw = await readBody(request, BODY_MAX).catch(() => undefined);
  if (raw === null) return fail(entry, 413, "too_large");
  let body;
  try { body = JSON.parse(raw); } catch (e) { return fail(entry, 400, "bad_json"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(entry, 400, "bad_body");
  const action = typeof body.action === "string" ? body.action : "";
  const isAdminAction = hasOwn(ADMIN_ACTIONS, action);
  const isPublicAction = hasOwn(PUBLIC_ACTIONS, action);
  entry.action = isAdminAction || isPublicAction ? action : "unknown"; // a client's string is never logged

  const now = new Date().toISOString();
  const ctx = { request, env, db, body, now, day: now.slice(0, 10), entry };
  if (isAdminAction) {
    if (!isAdmin(request, env)) return fail(entry, 403, "forbidden");
    const res = await ADMIN_ACTIONS[action](ctx);
    after.push(() => dailyCleanup(ctx));
    return res;
  }
  if (isPublicAction) {
    // Public writes come from this site's pages and its service worker only:
    // a form on another site, or a script with no Origin, is turned away
    // before anything is counted.
    if (!ALLOWED_ORIGIN.test(request.headers.get("origin") || "")) return fail(entry, 403, "origin");
    const who = clientKeys(clientAddress(request), request.cf && request.cf.asn);
    ctx.visitor = await visitorId(who.visitor, ctx.day, env.PUSH_VISITOR_SALT);
    ctx.network = await visitorId(who.network, ctx.day, env.PUSH_VISITOR_SALT);
    const res = await PUBLIC_ACTIONS[action](ctx);
    after.push(() => dailyCleanup(ctx));
    return res;
  }
  return fail(entry, 400, "bad_action");
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const entry = { action: null };
  const after = [];
  let res;
  try {
    res = await handle(request, env, entry, after);
  } catch (e) {
    // The error's name or code only: a message can quote a URL or a value.
    entry.error = e instanceof PushCryptoError ? e.code : "internal";
    entry.exception = String((e && e.name) || "Error").slice(0, 40);
    res = json(500, { error: "internal" });
  }
  entry.status = res.status;
  // Still one log line per request, written once the work after the answer
  // is done, so it carries auto_cleanup. With waitUntil (Cloudflare) the
  // answer goes first; without it (a direct call, as in the tests) the work
  // is awaited here.
  const rest = (async () => {
    for (const job of after) {
      try { await job(); } catch (e) { /* each job records its own failure */ }
    }
    log(entry);
  })();
  if (typeof context.waitUntil === "function") context.waitUntil(rest);
  else await rest;
  return res;
}

function methodNotAllowed() {
  return json(405, { error: "method_not_allowed" }, { allow: "POST" });
}

export const onRequestGet = methodNotAllowed;
export const onRequestHead = methodNotAllowed;
export const onRequestPut = methodNotAllowed;
export const onRequestPatch = methodNotAllowed;
export const onRequestDelete = methodNotAllowed;
export const onRequestOptions = methodNotAllowed;
