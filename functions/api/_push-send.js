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
//   401, 403       failed        the VAPID token was refused: a key or
//                                configuration problem on our side
//   400, 413       failed        the request itself was refused
//   3xx            failed        a redirect is never followed
//   5xx, network   failed        counts toward retiring the subscription
// Only the last kind (and a subscription key that cannot be used) `counts`:
// the others come from our side and would hit every subscriber at once.

import { encryptPayload, vapidAuthHeader, b64urlDecode, b64urlEncode, sha256, PushCryptoError } from "./_push-crypto.js";
import { isPushEndpoint } from "./_push-rules.js";

export const FETCH_TIMEOUT_MS = 10000;
export const DEFAULT_CONCURRENCY = 6; // the Workers limit on connections waiting for headers

// RFC 8030 section 5.4: at most 32 characters of the base64url alphabet.
// base64url of 24 octets is exactly 32. One topic per campaign, so a newer
// copy of the same campaign replaces an undelivered older one.
export async function campaignTopic(campaignId) {
  return b64urlEncode((await sha256(campaignId)).subarray(0, 24));
}

function retryAfterSeconds(value, now) {
  if (value) {
    const s = String(value).trim();
    let secs = /^\d+$/.test(s) ? Number(s) : Math.ceil((Date.parse(s) - now) / 1000);
    if (Number.isFinite(secs)) return Math.min(3600, Math.max(1, secs));
  }
  return 60;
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
// fetchImpl     fetch (the test passes a recorder); now: ms; jwtCache: Map per invocation
export async function sendOne({ sub, payloadBytes, campaign, keys, subject, fetchImpl, now, jwtCache, topic }) {
  const at = now === undefined ? Date.now() : now;
  const base = { id: sub.id };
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
    authorization = await vapidAuthHeader({ endpoint: sub.endpoint, subject, keys, now: at, cache: jwtCache });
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
  if (status === 401 || status === 403) return Object.assign(base, { outcome: "failed", status, reason: reason || "vapid_refused", counts: false });
  if (status === 413) return Object.assign(base, { outcome: "failed", status, reason: reason || "payload_too_large", counts: false });
  if (status >= 500) return Object.assign(base, { outcome: "failed", status, reason: reason || "server_error", counts: true });
  return Object.assign(base, { outcome: "failed", status, reason: reason || "rejected", counts: false });
}

// Send to many subscriptions, at most `concurrency` at a time. After the
// first 429 no new request starts (the ones already in flight finish), and
// every subscription that was not attempted is returned in `notStarted`, so
// the caller can release its claim for a later run.
export async function sendBatch({ subs, payloadBytes, campaign, keys, subject, fetchImpl, now, concurrency, jwtCache }) {
  const results = new Array(subs.length);
  const cache = jwtCache || new Map();
  const topic = await campaignTopic(campaign.id);
  let next = 0;
  let stopped = false;
  let retryAfter = null;
  async function worker() {
    while (!stopped && next < subs.length) {
      const i = next++;
      const r = await sendOne({ sub: subs[i], payloadBytes, campaign, keys, subject, fetchImpl, now, jwtCache: cache, topic });
      results[i] = r;
      if (r.outcome === "rate_limited") {
        stopped = true;
        retryAfter = Math.max(retryAfter || 0, r.retryAfter);
      }
    }
  }
  const lanes = Math.max(1, Math.min(concurrency || DEFAULT_CONCURRENCY, subs.length));
  await Promise.all(Array.from({ length: lanes }, worker));
  const done = [];
  const notStarted = [];
  subs.forEach((s, i) => (results[i] ? done.push(results[i]) : notStarted.push(s.id)));
  return { results: done, notStarted, rateLimited: stopped, retryAfter };
}

// For logs: an outcome with nothing but an id prefix, a status and a reason.
export function loggable(result) {
  const out = { id: prefix(result.id), outcome: result.outcome };
  if (result.status) out.status = result.status;
  if (result.reason) out.reason = result.reason;
  return out;
}
