// _push-rules.js: what a push subscription and a campaign may contain.
//
// Unrouted module, pure validation, no I/O. Shared by functions/api/push.js,
// functions/api/_push-send.js, scripts/push-candidates.js and
// scripts/push.test.mjs, so the rule the test asserts is the rule production
// enforces.
//
// The endpoint check is the SSRF defence. A subscription's endpoint is a URL
// the browser hands us, and the server later POSTs to it. Unless the host is
// one of the browser push services below, the server never fetches it: not
// at subscribe time, and not at send time either (push-send re-checks right
// before every fetch).

import { b64urlDecode, b64urlEncode } from "./_push-crypto.js";

// Push service hosts, matched exactly or by a dot-boundary suffix, never by a
// bare endsWith. Each is the service a browser hands out in
// PushSubscription.endpoint:
export const PUSH_HOSTS = Object.freeze({
  exact: Object.freeze([
    "fcm.googleapis.com",                // Chrome and other Chromium browsers (Firebase Cloud Messaging)
    "jmt17.google.com",                  // Chrome too: Chrome 158 handed out https://jmt17.google.com/fcm/send/... on
                                         // 2026-12-08, and the host accepted an RFC 8291 + VAPID message (201)
    "updates.push.services.mozilla.com", // Firefox (Mozilla autopush)
    "web.push.apple.com"                 // Safari 16+ on macOS, Home Screen web apps on iOS/iPadOS 16.4+
  ]),
  suffixes: Object.freeze([
    ".notify.windows.com",               // Microsoft Edge (Windows Push Notification Services), e.g. wns2-par02p.notify.windows.com
    ".push.apple.com"                    // Apple's documentation for web push senders: "allow access for https://*.push.apple.com"
  ])
});

// Lower-case DNS labels only. No empty label, no leading or trailing dot, and
// a last label that starts with a letter, so no IP literal in any notation
// (URL() turns 0x7f.1 into 127.0.0.1). URL() has already lower-cased and
// punycoded it.
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isPushHost(host) {
  if (typeof host !== "string" || !HOSTNAME.test(host)) return false;
  if (PUSH_HOSTS.exact.indexOf(host) !== -1) return true;
  for (const suffix of PUSH_HOSTS.suffixes) {
    // The suffix starts with a dot, so "evilnotify.windows.com" and
    // "notify.windows.com" itself both fail; at least one label must precede it.
    if (host.length > suffix.length && host.slice(host.length - suffix.length) === suffix) return true;
  }
  return false;
}

// The push service a host belongs to: a suffix family (every WNS shard, every
// *.push.apple.com host) is one service with one way of checking our VAPID
// token, so it is named by its suffix; any other host is its own service.
export function pushService(host) {
  if (typeof host !== "string") return "";
  for (const suffix of PUSH_HOSTS.suffixes) {
    if (host.length > suffix.length && host.slice(host.length - suffix.length) === suffix) return "*" + suffix;
  }
  return host;
}

// ── Who is acting: rate-limit keys ────────────────────────────────────────

function parseIPv4(s) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

// Eight 16-bit groups, or null. Accepts "::" compression, a trailing dotted
// IPv4 part, brackets and a zone id.
function parseIPv6(raw) {
  let s = raw.toLowerCase();
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);
  if (s[0] === "[" && s[s.length - 1] === "]") s = s.slice(1, -1);
  if (s.indexOf(":") === -1 || !/^[0-9a-f:.]+$/.test(s)) return null;
  let v4 = null;
  const lastColon = s.lastIndexOf(":");
  if (s.indexOf(".", lastColon) !== -1) {
    v4 = parseIPv4(s.slice(lastColon + 1));
    if (!v4) return null;
    s = s.slice(0, lastColon + 1) + "0:0"; // two groups stand in for the IPv4 part
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 ? left.length !== 8 : left.length + right.length > 7) return null;
  const groups = [];
  for (const g of left.concat(new Array(8 - left.length - right.length).fill("0"), right)) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    groups.push(parseInt(g, 16));
  }
  if (v4) { groups[6] = (v4[0] << 8) | v4[1]; groups[7] = (v4[2] << 8) | v4[3]; }
  return groups;
}

// The client a request came from, reduced to the two units rate limits count:
//   visitor  an IPv4 address, or the /64 of an IPv6 one. A provider hands one
//            customer (one VPS, one home) a whole /64, so the full address
//            would give one machine 2^64 identities.
//   network  the autonomous system Cloudflare names for the request, or
//            without one the IPv4 /24 or the IPv6 /48: the unit that may take
//            only a small share of the site-wide daily ceiling.
// Plain strings; the store hashes them with a server-only secret before they
// are used, so neither is ever stored.
export function clientKeys(ip, asn) {
  const raw = typeof ip === "string" ? ip.trim() : "";
  let visitor = "x:" + raw.slice(0, 64);
  let prefix = visitor;
  const v4 = parseIPv4(raw);
  const v6 = v4 ? null : parseIPv6(raw);
  if (v4) {
    visitor = "v4:" + v4.join(".");
    prefix = "n4:" + v4.slice(0, 3).join(".") + ".0/24";
  } else if (v6 && v6.slice(0, 5).every((g) => g === 0) && v6[5] === 0xffff) {
    const mapped = [v6[6] >> 8, v6[6] & 255, v6[7] >> 8, v6[7] & 255]; // ::ffff:a.b.c.d is IPv4
    visitor = "v4:" + mapped.join(".");
    prefix = "n4:" + mapped.slice(0, 3).join(".") + ".0/24";
  } else if (v6) {
    const hex = (list) => list.map((g) => g.toString(16)).join(":");
    visitor = "v6:" + hex(v6.slice(0, 4)) + "::/64";
    prefix = "n6:" + hex(v6.slice(0, 3)) + "::/48";
  }
  const n = Number(asn);
  const network = Number.isInteger(n) && n > 0 && n < 4294967296 ? "as:" + n : prefix;
  return { visitor, network };
}

export const ENDPOINT_MAX = 1024;

// The syntactic half of the endpoint check: an https URL with no userinfo,
// no explicit port, no fragment, printable ASCII only. Returns the URL in its
// normalised form (url.href), which is what is stored, hashed into the
// subscription id and fetched: what was validated is what is used.
// update / status / unsubscribe use this alone, so a host later dropped from
// PUSH_HOSTS can still be unsubscribed; subscribe adds the host allowlist.
export function normaliseEndpoint(endpoint) {
  if (typeof endpoint !== "string" || !endpoint.length || endpoint.length > ENDPOINT_MAX) {
    return { ok: false, error: "bad_endpoint" };
  }
  if (!/^[\x21-\x7E]+$/.test(endpoint)) return { ok: false, error: "bad_endpoint" }; // whitespace, controls, non-ASCII
  let url;
  try { url = new URL(endpoint); } catch (e) { return { ok: false, error: "bad_endpoint" }; }
  if (url.protocol !== "https:") return { ok: false, error: "endpoint_not_https" };
  if (url.username !== "" || url.password !== "") return { ok: false, error: "bad_endpoint" };
  if (url.port !== "") return { ok: false, error: "bad_endpoint" };
  if (url.hash !== "") return { ok: false, error: "bad_endpoint" };
  if (url.href.length > ENDPOINT_MAX) return { ok: false, error: "bad_endpoint" };
  return { ok: true, value: { endpoint: url.href, host: url.hostname } };
}

// The full check: syntax, then the push-service allowlist.
export function isPushEndpoint(endpoint) {
  const ep = normaliseEndpoint(endpoint);
  return ep.ok && ep.value.endpoint === endpoint && isPushHost(ep.value.host);
}

function decodeFixed(str, length) {
  if (typeof str !== "string" || str.length > 200) return null;
  try {
    const bytes = b64urlDecode(str);
    return bytes.length === length ? bytes : null;
  } catch (e) {
    return null;
  }
}

// The subscription's auth secret in canonical form (unpadded base64url of
// exactly 16 octets), or null. Stored and compared in this form only.
export function canonicalAuth(str) {
  const bytes = decodeFixed(str, 16);
  return bytes ? b64urlEncode(bytes) : null;
}

// PushSubscription.toJSON(): { endpoint, keys: { p256dh, auth } }.
// Returns { ok: true, value: { endpoint, p256dh, auth, host } } or { ok: false, error }.
export function validateSubscription(sub) {
  if (!sub || typeof sub !== "object" || Array.isArray(sub)) return { ok: false, error: "bad_subscription" };
  const ep = normaliseEndpoint(sub.endpoint);
  if (!ep.ok) return ep;
  if (!isPushHost(ep.value.host)) {
    // The host alone (never the URL) comes back so the refusal can be counted:
    // a browser that moves to a new push host shows up in the owner's stats.
    const out = { ok: false, error: "endpoint_not_allowed" };
    if (HOSTNAME.test(ep.value.host)) out.host = ep.value.host;
    return out;
  }
  const keys = sub.keys && typeof sub.keys === "object" ? sub.keys : {};
  const p256dh = decodeFixed(keys.p256dh, 65);
  if (!p256dh || p256dh[0] !== 0x04) return { ok: false, error: "bad_p256dh" };
  const auth = decodeFixed(keys.auth, 16);
  if (!auth) return { ok: false, error: "bad_auth" };
  return {
    ok: true,
    value: { endpoint: ep.value.endpoint, p256dh: b64urlEncode(p256dh), auth: b64urlEncode(auth), host: ep.value.host }
  };
}

// ── Topics, locale, source ────────────────────────────────────────────────

export const GENERAL_TOPICS = Object.freeze([
  "updates", "new-symbols", "new-fonts", "emoji", "seasonal", "platform-changes", "printables"
]);
// One collection a reader follows: its path without slashes at either end,
// e.g. c:library/heart-symbols or c:ko/library/byeol-giho.
const COLLECTION_TOPIC = /^c:[a-z0-9-]{1,60}(\/[a-z0-9-]{1,80}){1,2}$/;

export function isCollectionTopic(topic) {
  return typeof topic === "string" && COLLECTION_TOPIC.test(topic);
}

export function isTopic(topic) {
  return typeof topic === "string" && (GENERAL_TOPICS.indexOf(topic) !== -1 || COLLECTION_TOPIC.test(topic));
}

// Deduplicated and sorted; an unknown topic is an error, never dropped in
// silence. `allowEmpty` is for update, where a reader may switch every topic
// off and keep the device registered.
export function normaliseTopics(raw, { allowEmpty = false, max } = {}) {
  const limit = max || LIMITS.topicsMax;
  if (!Array.isArray(raw) || raw.length > limit * 4) return { ok: false, error: "bad_topics" };
  const set = new Set();
  for (const t of raw) {
    if (!isTopic(t)) return { ok: false, error: "bad_topic" };
    set.add(t);
  }
  if (set.size > limit) return { ok: false, error: "too_many_topics" };
  if (!set.size && !allowEmpty) return { ok: false, error: "no_topics" };
  return { ok: true, value: Array.from(set).sort() };
}

const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/;

export function isLocale(code) {
  return typeof code === "string" && LOCALE.test(code);
}

export function normaliseLocale(raw) {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: "en" };
  if (typeof raw !== "string") return { ok: false, error: "bad_locale" };
  const code = raw.toLowerCase();
  return LOCALE.test(code) ? { ok: true, value: code } : { ok: false, error: "bad_locale" };
}

// Where on the site the reader subscribed (e.g. "home_cta", "library:heart").
// Non-personal by construction; anything else is dropped, not stored.
export function normaliseSource(raw) {
  return typeof raw === "string" && raw.length > 0 && /^[a-z0-9_:-]{1,64}$/.test(raw) ? raw : null;
}

// ── Campaigns ─────────────────────────────────────────────────────────────

export const CAMPAIGN_ID = /^cmp_[a-z2-7]{10}$/;
export const URGENCIES = Object.freeze(["very-low", "low", "normal", "high"]);
export const TTL_MIN = 60;
export const TTL_MAX = 2419200; // 28 days, the longest every push service keeps a message
export const TTL_DEFAULT = 86400;
export const TITLE_MAX = 80;
export const BODY_TEXT_MAX = 180;
export const URL_MAX = 300;
export const LOCALES_MAX = 40;
export const PAYLOAD_MAX = 3000;

export function isCampaignId(id) {
  return typeof id === "string" && CAMPAIGN_ID.test(id);
}

const CONTROLS = new RegExp("[\\u0000-\\u001F\\u007F-\\u009F\\u2028\\u2029]+", "g");
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

// NFC, lone surrogates replaced, each run of control characters (line breaks
// included) turned into one space, then trimmed.
export function cleanText(raw) {
  if (typeof raw !== "string") return null;
  return raw.normalize("NFC").replace(LONE_SURROGATE, "�").replace(CONTROLS, " ").trim();
}

function charLength(str) {
  return Array.from(str).length;
}

// A same-origin PATH, never a URL: the notification opens it on this site
// and nowhere else. Absolute URLs, protocol-relative "//host", backslashes,
// "javascript:"/"data:" and dot segments (raw or percent-encoded) are refused.
const PATH = /^\/(?!\/)[A-Za-z0-9\-._~%\/]*$/;
export function isCampaignPath(url) {
  if (typeof url !== "string" || !url.length || url.length > URL_MAX) return false;
  if (!PATH.test(url) || url.indexOf("\\") !== -1 || url.startsWith("//")) return false;
  if (/%(?![0-9A-Fa-f]{2})/.test(url)) return false; // malformed percent-escape
  for (const seg of url.split("/")) {
    const plain = seg.toLowerCase().replace(/%2e/g, ".");
    if (plain === "." || plain === "..") return false;
  }
  return true;
}

// Validate a campaign_create body. Returns { ok: true, value } or { ok: false, error }.
//   title    1..80 characters          body     0..180 characters
//   url      same-origin path          topics   one or more; a subscription is
//            matches when it has ANY of them ("updates" reaches everyone who opted into updates)
//   locales  [] = every locale, else locale codes
//   ttl      60..2419200 s, default 86400        urgency  very-low|low|normal|high, default normal
export function validateCampaign(body) {
  if (!body || typeof body !== "object") return { ok: false, error: "bad_body" };
  const title = cleanText(body.title);
  if (title === null || !title.length || charLength(title) > TITLE_MAX) return { ok: false, error: "bad_title" };
  const text = body.body === undefined || body.body === null ? "" : cleanText(body.body);
  if (text === null || charLength(text) > BODY_TEXT_MAX) return { ok: false, error: "bad_body_text" };
  if (!isCampaignPath(body.url)) return { ok: false, error: "bad_url" };

  const topics = normaliseTopics(body.topics);
  if (!topics.ok) return { ok: false, error: topics.error === "no_topics" ? "no_topics" : "bad_topics" };

  let locales = [];
  if (body.locales !== undefined && body.locales !== null) {
    if (!Array.isArray(body.locales) || body.locales.length > LOCALES_MAX * 2) return { ok: false, error: "bad_locales" };
    const set = new Set();
    for (const l of body.locales) {
      if (!isLocale(l)) return { ok: false, error: "bad_locales" };
      set.add(l);
    }
    if (set.size > LOCALES_MAX) return { ok: false, error: "bad_locales" };
    locales = Array.from(set).sort();
  }

  let ttl = TTL_DEFAULT;
  if (body.ttl !== undefined && body.ttl !== null && body.ttl !== "") {
    ttl = Number(body.ttl);
    if (!Number.isInteger(ttl) || ttl < TTL_MIN || ttl > TTL_MAX) return { ok: false, error: "bad_ttl" };
  }
  let urgency = "normal";
  if (body.urgency !== undefined && body.urgency !== null && body.urgency !== "") {
    if (URGENCIES.indexOf(body.urgency) === -1) return { ok: false, error: "bad_urgency" };
    urgency = body.urgency;
  }
  return { ok: true, value: { title, body: text, url: body.url, topics: topics.value, locales, ttl, urgency } };
}

// A stored campaign's title, body, path, TTL and urgency exactly as
// validateCampaign leaves them. A row changed in D1 by hand fails this and is
// never tested, approved or sent: its text and path go to every device, and
// its TTL and urgency into a header of every request.
export function isStoredCampaign(c) {
  if (!c || typeof c.title !== "string" || typeof c.body !== "string") return false;
  if (!c.title.length || cleanText(c.title) !== c.title || charLength(c.title) > TITLE_MAX) return false;
  if (cleanText(c.body) !== c.body || charLength(c.body) > BODY_TEXT_MAX) return false;
  if (!isCampaignPath(c.url)) return false;
  if (!Number.isInteger(c.ttl) || c.ttl < TTL_MIN || c.ttl > TTL_MAX) return false;
  return URGENCIES.indexOf(c.urgency) !== -1;
}

// The notification the service worker shows. Short keys keep it well under
// the 4096-octet record: v version, t title, b body, u path, c campaign id
// (sent back on click), g tag (a newer notification for the same campaign
// replaces an older one on the device).
export function buildPayload(campaign) {
  if (!campaign || !isCampaignId(campaign.id)) return { ok: false, error: "bad_campaign" };
  const json = JSON.stringify({
    v: 1,
    t: campaign.title,
    b: campaign.body || "",
    u: campaign.url,
    c: campaign.id,
    g: "utg-" + campaign.id
  });
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > PAYLOAD_MAX) return { ok: false, error: "payload_too_large" };
  return { ok: true, value: bytes };
}

export const LIMITS = {
  subscribePerDay: 10,          // per visitor (an IPv4 address or an IPv6 /64) per day
  updatePerDay: 30,
  unsubscribePerDay: 10,
  statusPerDay: 60,
  clickPerDay: 60,
  newSubscriptionsPerDay: 5000, // across everyone: a ceiling on how fast the registry can grow
  newSubscriptionsPerNetworkPerDay: 250, // one network's share of that ceiling (5%), so one network cannot spend it
  sendBatchMax: 40,             // one campaign_send call; see docs/architecture/web-push.md on Workers limits
  sendBatchDefault: 25,
  testDevicesMax: 10,
  topicsMax: 25,                // per subscription and per campaign
  failuresToGone: 5,            // consecutive failures that retire a subscription
  peerAcceptedWindowMinutes: 60, // a 4xx counts against a subscription only if its push service accepted
                                 // one of our messages for another subscription this recently
  rateLimitedTries: 3,          // 429s one device may answer in one campaign before that delivery is given up
  rejectedHostNotesPerDay: 3,   // per visitor: refused push hosts counted for the owner's stats
  rejectedHostsPerDay: 50,      // distinct refused hosts recorded per day, across everyone
  rejectedParentsPerDay: 20,    // once those are taken: distinct parent domains ("*.google.com") a day,
                                // PUSH_PARENTS.length of them kept for the allowlisted services' own
  dailyDeliveriesDefault: 10000, // PUSH_DAILY_DELIVERIES when unset: deliveries claimed per UTC day, every
                                 // campaign together (D1 Free plan arithmetic: docs/architecture/web-push.md)
  dailyDeliveriesMax: 10000000,
  purgeRowsPerDay: 20000,       // most rows the daily cleanup deletes, every table together; never less than
                                // twice the daily delivery ceiling (purgeRows), so the purge outruns the sends
  purgeRowsMax: 100000          // most rows the owner's cleanup command may ask for in one call
};

// PUSH_DAILY_DELIVERIES: how many deliveries campaign_send may claim in one
// UTC day. Unset or empty is the default; anything but a whole number from 1
// to dailyDeliveriesMax is refused rather than guessed at.
export function dailyDeliveries(raw) {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: LIMITS.dailyDeliveriesDefault };
  const s = String(raw).trim();
  const n = /^\d{1,9}$/.test(s) ? Number(s) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > LIMITS.dailyDeliveriesMax) return { ok: false, error: "bad_daily_deliveries" };
  return { ok: true, value: n };
}

// Rows the daily cleanup may delete, every table together: LIMITS.purgeRowsPerDay,
// and never less than twice the day's delivery ceiling, so a raised ceiling
// cannot leave the delivery table growing faster than it is purged.
export function purgeRows(raw) {
  const ceiling = dailyDeliveries(raw);
  return Math.max(LIMITS.purgeRowsPerDay, 2 * (ceiling.ok ? ceiling.value : LIMITS.dailyDeliveriesDefault));
}

// Where a refused push host is counted once the day's host list is full:
// its last two labels, "fcm2.googleapis.com" -> "*.googleapis.com".
export function parentDomain(host) {
  if (typeof host !== "string" || !HOSTNAME.test(host)) return null;
  return "*." + host.split(".").slice(-2).join(".");
}

// The parent domains of the allowlisted push services ("*.googleapis.com",
// "*.google.com", "*.mozilla.com", "*.apple.com", "*.windows.com").
export const PUSH_PARENTS = Object.freeze(Array.from(new Set(
  PUSH_HOSTS.exact.concat(PUSH_HOSTS.suffixes.map((s) => s.slice(1))).map(parentDomain)
)));
