// _push-send.js: deliver one encrypted message to one push service.
//
// Unrouted module, used by functions/api/push.js and scripts/push.test.mjs.
// It does no D1 work: it returns an outcome per subscription and the caller
// records them in one write (functions/api/_push-store.js finishBatch).
//
// Outcomes (RFC 8030 section 5 and the push services' own documentation):
//   2xx            sent          the service accepted the message
//   404, 410       gone          the subscription no longer exists; never retry it
//   429            rate_limited  slow down; Retry-After says for how long
//   400, 401, 403  failed,       the service refused this request. On its own
//   (any other 4xx) refused      that can be our side (a VAPID or configuration
//                                problem that hits every subscriber at once), or
//                                this subscription's (RFC 8292 section 4.2: one
//                                created for another server's key is refused,
//                                403; FCM answers 400 for a token it never
//                                issued). The store tells them apart: it holds a
//                                refusal against the subscription only when the
//                                same service accepted one of our messages for
//                                another subscription within the last hour.
//   413            failed        the payload: ours, never the subscription's
//   3xx            failed        a redirect is never followed
//   5xx, network   failed        counts toward retiring the subscription
// `counts` marks the kinds that always count (the last kind, and a
// subscription key that cannot be used); `refused` the kind that counts
// only when the service is known to accept our messages.

import { encryptPayload, vapidAuthHeader, b64urlDecode, b64urlEncode, sha256, PushCryptoError } from "./_push-crypto.js";
import { isPushEndpoint, normaliseEndpoint, pushService } from "./_push-rules.js";

export const FETCH_TIMEOUT_MS = 10000;
export const DEFAULT_CONCURRENCY = 6; // the Workers limit on connections waiting for headers

// RFC 8030 section 5.4: at most 32 characters of the base64url alphabet.
// base64url of 24 octets is exactly 32. One topic per campaign, so a newer
// copy of the same campaign replaces an undelivered older one.
export async function campaignTopic(campaignId) {
  return b64urlEncode((await sha256(campaignId)).subarray(0, 24));
}

// RETRY_AFTER_GUARD is not a policy: it only keeps a nonsense header (a
// 30-digit number) from overflowing a Date. Any real wait, an hour or a week,
// is returned as the push service gave it.
export const RETRY_AFTER_DEFAULT = 60;
const RETRY_AFTER_GUARD = 2147483647;
export function retryAfterSeconds(value, now) {
  if (value) {
    const s = String(value).trim();
    const secs = /^\d+$/.test(s) ? Number(s) : Math.ceil((Date.parse(s) - now) / 1000);
    if (Number.isFinite(secs)) return Math.min(RETRY_AFTER_GUARD, Math.max(1, secs));
  }
  return RETRY_AFTER_DEFAULT;
}

// A short machine reason from an error body, never the body itself: Apple
// sends {"reason":"BadJwtToken"}, Mozilla {"errno":109,...}. Nothing that
// could carry an endpoint survives this.
function errorReason(text) {
  try {
    const data = JSON.parse(text);
    if (data && typeof data.reason === "string" && /^[A-Za-z]{1,40}$/.test(data.reason)) return data.reason;
    if (data && Number.isInteger(data.errno)) return "errno_" + data.errno;
  } catch (e) { /* not JSON */ }
  return null;
}

function prefix(id) {
  return String(id || "").slice(0, 8);
}

// sub           { id, endpoint, p256dh, auth } as stored
// payloadBytes  from _push-rules.js buildPayload
// campaign      { id, ttl, urgency }  topic: precomputed campaignTopic(id), optional
// keys, subject VAPID identity (importVapidKeys) and VAPID_SUBJECT
// fetchImpl     fetch (the test passes a recorder); now: ms
// jwtCache      Map for this invocation; sharedJwts: Map that outlives it (_push-crypto.js vapidAuthHeader)
export async function sendOne({ sub, payloadBytes, campaign, keys, subject, fetchImpl, now, jwtCache, sharedJwts, topic }) {
  const at = now === undefined ? Date.now() : now;
  const base = { id: sub.id, service: serviceOf(sub) };
  // Defence in depth: the endpoint was allowlisted at subscribe time and is
  // checked again here, immediately before the only fetch this module makes.
  if (!isPushEndpoint(sub.endpoint)) return Object.assign(base, { outcome: "failed", reason: "host_not_allowed", counts: false });

  let body;
  try {
    body = await encryptPayload({
      plaintext: payloadBytes,
      uaPublic: b64urlDecode(sub.p256dh),
      authSecret: b64urlDecode(sub.auth)
    });
  } catch (e) {
    const code = e instanceof PushCryptoError ? e.code : "encrypt_failed";
    // A key the browser gave us that cannot be used is this subscription's
    // fault; a payload that is too large is ours.
    return Object.assign(base, { outcome: "failed", reason: code, counts: code !== "payload_too_large" });
  }

  let authorization;
  try {
    authorization = await vapidAuthHeader({ endpoint: sub.endpoint, subject, keys, now: at, cache: jwtCache, shared: sharedJwts });
  } catch (e) {
    return Object.assign(base, { outcome: "failed", reason: e instanceof PushCryptoError ? e.code : "vapid_failed", counts: false });
  }
  const headers = {
    "content-encoding": "aes128gcm",
    "content-type": "application/octet-stream",
    ttl: String(campaign.ttl),
    urgency: campaign.urgency,
    topic: topic || (await campaignTopic(campaign.id)),
    authorization
  };
  const init = { method: "POST", headers, body, redirect: "manual" };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    init.signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  }

  let res;
  try {
    res = await (fetchImpl || fetch)(sub.endpoint, init);
  } catch (e) {
    return Object.assign(base, { outcome: "failed", reason: e && e.name === "TimeoutError" ? "timeout" : "network", counts: true });
  }
  const status = res.status;
  let text = "";
  try { text = status >= 200 && status < 300 ? "" : (await res.text()).slice(0, 2000); } catch (e) { text = ""; }
  if (status >= 200 && status < 300) {
    try { if (res.body && typeof res.body.cancel === "function") await res.body.cancel(); } catch (e) { /* already consumed */ }
    return Object.assign(base, { outcome: "sent", status });
  }
  const reason = errorReason(text);
  if (status === 404 || status === 410) return Object.assign(base, { outcome: "gone", status });
  if (status === 429) {
    return Object.assign(base, { outcome: "rate_limited", status, retryAfter: retryAfterSeconds(res.headers.get("retry-after"), at) });
  }
  if (status >= 300 && status < 400) return Object.assign(base, { outcome: "failed", status, reason: "redirect", counts: true });
  if (status === 413) return Object.assign(base, { outcome: "failed", status, reason: reason || "payload_too_large", counts: false });
  if (status === 401 || status === 403) {
    return Object.assign(base, { outcome: "failed", status, reason: reason || "vapid_refused", counts: false, refused: true });
  }
  if (status >= 400 && status < 500) return Object.assign(base, { outcome: "failed", status, reason: reason || "rejected", counts: false, refused: true });
  if (status >= 500) return Object.assign(base, { outcome: "failed", status, reason: reason || "server_error", counts: true });
  return Object.assign(base, { outcome: "failed", status, reason: reason || "unexpected_status", counts: true });
}

// The push service of a stored subscription, from its host column or, for a
// row without one, its endpoint.
function serviceOf(sub) {
  if (sub && typeof sub.host === "string" && sub.host) return pushService(sub.host);
  const ep = normaliseEndpoint(sub && sub.endpoint);
  return ep.ok ? pushService(ep.value.host) : "";
}

// Send to many subscriptions, at most `concurrency` at a time. A 429 is the
// service asking us to slow down (RFC 8030 section 8.4), so once one push
// service has answered 429 no new request to that service starts in this
// batch; the others carry on, and requests already in flight finish. Each
// subscription not attempted comes back in `notStarted` as { id, service },
// with `retryAfter` per throttled service, so the caller can put its claim
// back for later rather than lose it.
export async function sendBatch({ subs, payloadBytes, campaign, keys, subject, fetchImpl, now, concurrency, jwtCache, sharedJwts }) {
  const results = new Array(subs.length);
  const cache = jwtCache || new Map();
  const topic = await campaignTopic(campaign.id);
  const services = subs.map(serviceOf);
  const throttled = new Map(); // service -> longest Retry-After seen, in seconds
  let next = 0;
  async function worker() {
    for (;;) {
      while (next < subs.length && throttled.has(services[next])) next++;
      if (next >= subs.length) return;
      const i = next++;
      const r = await sendOne({ sub: subs[i], payloadBytes, campaign, keys, subject, fetchImpl, now, jwtCache: cache, sharedJwts, topic });
      results[i] = r;
      if (r.outcome === "rate_limited") throttled.set(services[i], Math.max(throttled.get(services[i]) || 0, r.retryAfter));
    }
  }
  const lanes = Math.max(1, Math.min(concurrency || DEFAULT_CONCURRENCY, subs.length));
  await Promise.all(Array.from({ length: lanes }, worker));
  const done = [];
  const notStarted = [];
  subs.forEach((s, i) => (results[i] ? done.push(results[i]) : notStarted.push({ id: s.id, service: services[i] })));
  let retryAfter = null;
  for (const secs of throttled.values()) retryAfter = Math.max(retryAfter || 0, secs);
  return { results: done, notStarted, rateLimited: throttled.size > 0, retryAfter, retryAfterByService: Object.fromEntries(throttled) };
}

// For logs: an outcome with nothing but an id prefix, a status and a reason.
export function loggable(result) {
  const out = { id: prefix(result.id), outcome: result.outcome };
  if (result.status) out.status = result.status;
  if (result.reason) out.reason = result.reason;
  return out;
}
