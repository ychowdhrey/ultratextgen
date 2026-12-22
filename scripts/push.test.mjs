#!/usr/bin/env node
// push.test.mjs: node scripts/push.test.mjs
//
// Assertions for the site's own Web Push backend:
//   1. functions/api/_push-crypto.js: RFC 8291 Appendix A reproduced byte for
//      byte, random round trips through an independent decrypter, and VAPID
//      (RFC 8292) tokens that verify with the public key
//   2. functions/api/_push-rules.js: the SSRF table (the only hosts the server
//      will ever POST to), topics, locales, campaign paths
//   3. functions/api/push.js end to end, over a real SQLite engine (node:sqlite
//      behind a D1-shaped adapter) and a fake push service that records every
//      request and decrypts it with the receiving device's own key
//
// Zero dependencies, same idiom as scripts/name-reports.test.mjs.
import { DatabaseSync } from "node:sqlite";
import http from "node:http";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  b64urlEncode, b64urlDecode, concat, encryptPayload, importVapidKeys, vapidAuthHeader, generateVapidKeys,
  sha256Hex, MAX_PLAINTEXT, VAPID_SHARED_MAX
} from "../functions/api/_push-crypto.js";
import {
  isPushHost, validateSubscription, normaliseTopics, normaliseLocale, normaliseSource, validateCampaign,
  isCampaignPath, buildPayload, cleanText, LIMITS, clientKeys, pushService, dailyDeliveries, purgeRows, parentDomain, PUSH_PARENTS,
  isStoredCampaign
} from "../functions/api/_push-rules.js";
import { claimBatch, getCampaign, visitorId, ensureSchema, cleanup, SCHEMA_VERSION } from "../functions/api/_push-store.js";
import { sendOne, sendBatch, campaignTopic, retryAfterSeconds } from "../functions/api/_push-send.js";
import { onRequestPost, onRequestGet } from "../functions/api/push.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// PASS/FAIL go straight to stdout: console.log is captured below to check
// what the handler logs. Failures go there too: the CI step keeps only stdout
// in its log (`| tee`), and the gate runner shows stdout when there is any.
let pass = 0;
let fail = 0;
const failures = [];
function t(name, cond, detail) {
  if (cond) { pass++; process.stdout.write("PASS " + name + "\n"); }
  else {
    fail++;
    const line = "FAIL " + name + (detail !== undefined ? "  got=" + show(detail) : "");
    failures.push(line);
    process.stdout.write(line + "\n");
  }
}
function show(v) { try { return JSON.stringify(v); } catch (e) { return String(v); } }

const subtle = crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
const ws = (s) => s.replace(/\s+/g, "");
const bytesEq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
async function codeOf(fn) {
  try { await fn(); return "no_throw"; } catch (e) { return (e && e.code) || (e && e.name) || "error"; }
}

// An independent RFC 8291 receiver: HKDF written out as HMAC steps (RFC 5869)
// rather than WebCrypto's HKDF, so it cannot share a mistake with the sender.
async function hmac(key, data) {
  const k = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle.sign("HMAC", k, data));
}
async function hkdfSteps(salt, ikm, info, length) {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}
async function decryptBody(body, uaPrivateKey, uaPublic, authSecret) {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(16);
  const idlen = body[20];
  const keyid = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const asKey = await subtle.importKey("raw", keyid, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: asKey }, uaPrivateKey, 256));
  const ikm = await hkdfSteps(authSecret, ecdh, concat(enc.encode("WebPush: info"), new Uint8Array([0]), uaPublic, keyid), 32);
  const cek = await hkdfSteps(salt, ikm, concat(enc.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), 16);
  const nonce = await hkdfSteps(salt, ikm, concat(enc.encode("Content-Encoding: nonce"), new Uint8Array([0])), 12);
  const key = await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const padded = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ciphertext));
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end--;
  if (end < 0 || padded[end] !== 0x02) throw new Error("bad padding delimiter");
  return { plaintext: padded.slice(0, end), rs, idlen, ecdh, ikm, cek, nonce };
}
function ecJwk(publicRaw, d) {
  return { kty: "EC", crv: "P-256", x: b64urlEncode(publicRaw.subarray(1, 33)), y: b64urlEncode(publicRaw.subarray(33)), d };
}

// ── 1a. RFC 8291 Appendix A ────────────────────────────────────────
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV- JvLexhqUzORcx aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  ecdh: "kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs",
  ikm: "S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg",
  cek: "oIhVW04MRdy2XN9CiKLxTg",
  nonce: "4h_95klXJ5E_qnoN",
  header: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z 9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A8",
  // Section 5: the whole encrypted body.
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml " +
        "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT " +
        "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
};
const rfcAsPub = b64urlDecode(ws(RFC.asPublic));
const rfcUaPub = b64urlDecode(ws(RFC.uaPublic));
const rfcAsPriv = await subtle.importKey("jwk", ecJwk(rfcAsPub, RFC.asPrivate), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
const rfcUaPriv = await subtle.importKey("jwk", ecJwk(rfcUaPub, RFC.uaPrivate), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
const rfcBody = await encryptPayload({
  plaintext: enc.encode(RFC.plaintext),
  uaPublic: rfcUaPub,
  authSecret: b64urlDecode(RFC.auth),
  salt: b64urlDecode(RFC.salt),
  asKeyPair: { privateKey: rfcAsPriv, publicKey: rfcAsPub }
});
t("RFC 8291 App. A: encrypted body reproduced byte for byte", b64urlEncode(rfcBody) === ws(RFC.body), b64urlEncode(rfcBody));
t("RFC 8291 App. A: 144 octets = 86-octet header + 41 + 1 + 16", rfcBody.length === 144, rfcBody.length);
t("RFC 8291 App. A: header is salt, rs 4096, idlen 65, as_public", bytesEq(rfcBody.subarray(0, 86), b64urlDecode(ws(RFC.header))));
const opened = await decryptBody(b64urlDecode(ws(RFC.body)), rfcUaPriv, rfcUaPub, b64urlDecode(RFC.auth));
t("RFC 8291 App. A: independent decrypter recovers the plaintext", dec.decode(opened.plaintext) === RFC.plaintext);
t("RFC 8291 App. A: decrypter's ecdh_secret, IKM, CEK and NONCE equal the RFC's",
  b64urlEncode(opened.ecdh) === RFC.ecdh && b64urlEncode(opened.ikm) === RFC.ikm &&
  b64urlEncode(opened.cek) === RFC.cek && b64urlEncode(opened.nonce) === RFC.nonce);
t("RFC 8291 App. A: record size 4096, key id 65 octets", opened.rs === 4096 && opened.idlen === 65);

// ── 1b. Round trips with a generated browser key ───────────────────
const ua = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPub = new Uint8Array(await subtle.exportKey("raw", ua.publicKey));
const uaAuth = crypto.getRandomValues(new Uint8Array(16));
for (const n of [0, 1, 100, 1000, MAX_PLAINTEXT]) {
  const pt = crypto.getRandomValues(new Uint8Array(n));
  const body = await encryptPayload({ plaintext: pt, uaPublic: uaPub, authSecret: uaAuth });
  const back = await decryptBody(body, ua.privateKey, uaPub, uaAuth);
  t("round trip: " + n + "-octet payload decrypts with the device key (" + body.length + " octets)", bytesEq(back.plaintext, pt) && body.length === 103 + n);
}
t("round trip: the largest payload makes exactly a 4096-octet body", 103 + MAX_PLAINTEXT === 4096);
t("one octet more is refused before encrypting: payload_too_large",
  (await codeOf(() => encryptPayload({ plaintext: new Uint8Array(MAX_PLAINTEXT + 1), uaPublic: uaPub, authSecret: uaAuth }))) === "payload_too_large");
const e1 = await encryptPayload({ plaintext: enc.encode("same"), uaPublic: uaPub, authSecret: uaAuth });
const e2 = await encryptPayload({ plaintext: enc.encode("same"), uaPublic: uaPub, authSecret: uaAuth });
t("fresh salt and fresh sender key per message", !bytesEq(e1.subarray(0, 16), e2.subarray(0, 16)) && !bytesEq(e1.subarray(21, 86), e2.subarray(21, 86)));
const tampered = e1.slice();
tampered[tampered.length - 20] ^= 1;
t("a flipped ciphertext bit fails authentication", (await codeOf(() => decryptBody(tampered, ua.privateKey, uaPub, uaAuth))) === "OperationError");
t("the wrong auth secret cannot decrypt", (await codeOf(() => decryptBody(e1, ua.privateKey, uaPub, new Uint8Array(16)))) === "OperationError");
const offCurve = new Uint8Array(65).fill(1);
offCurve[0] = 4;
t("an off-curve browser key is refused: bad_ua_key",
  (await codeOf(() => encryptPayload({ plaintext: enc.encode("x"), uaPublic: offCurve, authSecret: uaAuth }))) === "bad_ua_key");
t("a compressed (33-octet) key is refused: bad_ua_key",
  (await codeOf(() => encryptPayload({ plaintext: enc.encode("x"), uaPublic: uaPub.slice(0, 33), authSecret: uaAuth }))) === "bad_ua_key");

// ── 1c. VAPID ──────────────────────────────────────────────────────
function parseVapid(header) {
  const m = /^vapid t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(header);
  if (!m) return null;
  return {
    header: JSON.parse(dec.decode(b64urlDecode(m[1]))),
    headerJson: dec.decode(b64urlDecode(m[1])),
    claims: JSON.parse(dec.decode(b64urlDecode(m[2]))),
    sig: b64urlDecode(m[3]),
    k: m[4],
    signingInput: m[1] + "." + m[2]
  };
}
async function verifyVapid(p) {
  const key = await subtle.importKey("raw", b64urlDecode(p.k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  return subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, p.sig, enc.encode(p.signingInput));
}
// RFC 8292 section 2.4's own example, signed by its authors: proves the
// verifier (and so the r||s signature form) is the standard one.
const rfcVapid = parseVapid(
  "vapid t=" + ws(`eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3
    B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1ha
    Wx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_H
    LGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA`) +
  ", k=" + ws(`BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dR
    uU_RCPCfA5aq9ojSwk5Y2EmClBPs`)
);
t("RFC 8292 2.4: the RFC's example token verifies under its k", rfcVapid && (await verifyVapid(rfcVapid)), rfcVapid && rfcVapid.claims);

const SUBJECT_UNIT = "mailto:push@example.com";
const vk = await generateVapidKeys();
const vEnv = { VAPID_PUBLIC_KEY: vk.publicKey, VAPID_PRIVATE_JWK: JSON.stringify(vk.privateJwk) };
const keys = await importVapidKeys(vEnv);
const NOW = Date.parse("2026-12-08T12:00:00Z");
const NOW_S = NOW / 1000;
const fcmEndpoint = "https://fcm.googleapis.com/fcm/send/abc:APA91bdef";
const hdr = await vapidAuthHeader({ endpoint: fcmEndpoint, subject: "mailto:push@example.com", keys, now: NOW });
const pv = parseVapid(hdr);
t("VAPID: header is 'vapid t=<jwt>, k=<public key>'", !!pv, hdr);
t("VAPID: k is the configured public key", pv && pv.k === vk.publicKey);
t("VAPID: JWT header is exactly {typ:JWT, alg:ES256}", pv && pv.headerJson === '{"typ":"JWT","alg":"ES256"}', pv && pv.headerJson);
t("VAPID: aud is the endpoint's origin", pv && pv.claims.aud === "https://fcm.googleapis.com", pv && pv.claims);
t("VAPID: exp is now + 12 h, so within the 24 h RFC 8292 allows", pv && pv.claims.exp === NOW_S + 43200 && pv.claims.exp - NOW_S <= 86400);
t("VAPID: sub is the contact", pv && pv.claims.sub === "mailto:push@example.com");
t("VAPID: signature is 64 octets (r||s) and verifies with the public key", pv && pv.sig.length === 64 && (await verifyVapid(pv)));
t("VAPID: a changed claim no longer verifies", pv && !(await verifyVapid(Object.assign({}, pv, { signingInput: pv.signingInput + "A" }))));
for (const [endpoint, aud] of [
  ["https://updates.push.services.mozilla.com/wpush/v2/gAAAAABk", "https://updates.push.services.mozilla.com"],
  ["https://web.push.apple.com/QGuhAbCd", "https://web.push.apple.com"],
  ["https://jmt17.google.com/fcm/send/dXyZ:APA91b", "https://jmt17.google.com"],
  ["https://wns2-par02p.notify.windows.com/w/?token=BQYAAAD%3d", "https://wns2-par02p.notify.windows.com"]
]) {
  const p = parseVapid(await vapidAuthHeader({ endpoint, subject: "https://ultratextgen.com/", keys, now: NOW }));
  t("VAPID: aud for " + aud, p && p.claims.aud === aud && (await verifyVapid(p)), p && p.claims);
}
t("VAPID: a lifetime over 24 h is refused",
  (await codeOf(() => vapidAuthHeader({ endpoint: fcmEndpoint, subject: "mailto:push@example.com", keys, now: NOW, ttlSeconds: 86401 }))) === "vapid_bad_ttl");
for (const subject of ["push@example.com", "http://example.com/", "mailto:", "", "mailto:a b@example.com"]) {
  t("VAPID: subject refused: " + JSON.stringify(subject),
    (await codeOf(() => vapidAuthHeader({ endpoint: fcmEndpoint, subject, keys, now: NOW }))) === "vapid_bad_subject");
}
const cache = new Map();
const c1 = await vapidAuthHeader({ endpoint: fcmEndpoint, subject: "mailto:push@example.com", keys, now: NOW, cache });
const c2 = await vapidAuthHeader({ endpoint: fcmEndpoint + "2", subject: "mailto:push@example.com", keys, now: NOW + 60000, cache });
const c3 = await vapidAuthHeader({ endpoint: "https://web.push.apple.com/x", subject: "mailto:push@example.com", keys, now: NOW, cache });
const c4 = await vapidAuthHeader({ endpoint: fcmEndpoint, subject: "mailto:push@example.com", keys, now: NOW + 11.5 * 3600000, cache });
t("VAPID cache: one token per push service within an invocation", c1 === c2 && c1 !== c3);
t("VAPID cache: refreshed once less than an hour is left", c4 !== c1 && parseVapid(c4).claims.exp === NOW_S + 11.5 * 3600 + 43200);
// Across invocations: a Map that outlives the request (push.js keeps one at
// module scope), so consecutive sends do not each sign a new token.
const sharedJwts = new Map();
const appleEp = "https://web.push.apple.com/QGuhAbCd";
const sj1 = await vapidAuthHeader({ endpoint: appleEp, subject: SUBJECT_UNIT, keys, now: NOW, cache: new Map(), shared: sharedJwts });
const sj2 = await vapidAuthHeader({ endpoint: appleEp + "x", subject: SUBJECT_UNIT, keys, now: NOW + 3600000, cache: new Map(), shared: sharedJwts });
const sj3 = await vapidAuthHeader({ endpoint: appleEp, subject: SUBJECT_UNIT, keys, now: NOW + 11.5 * 3600000, cache: new Map(), shared: sharedJwts });
t("VAPID shared: a later invocation (its own cache) reuses the token an hour on", sj1 === sj2, [parseVapid(sj1).claims, parseVapid(sj2).claims]);
t("VAPID shared: refreshed once less than an hour of it is left", sj3 !== sj1 && parseVapid(sj3).claims.exp === NOW_S + 11.5 * 3600 + 43200);
t("VAPID shared: holds finished strings only, never a pending promise", [...sharedJwts.values()].every((v) => typeof v.value === "string"));
for (let i = 0; i < VAPID_SHARED_MAX + 8; i++) {
  await vapidAuthHeader({ endpoint: "https://wns" + i + "-x.notify.windows.com/w/?token=t", subject: SUBJECT_UNIT, keys, now: NOW, shared: sharedJwts });
}
t("VAPID shared: bounded to " + VAPID_SHARED_MAX + " tokens, the oldest dropped first", sharedJwts.size === VAPID_SHARED_MAX &&
  ![...sharedJwts.keys()].some((k) => k.includes("web.push.apple.com")), sharedJwts.size);

const other = await generateVapidKeys();
t("VAPID keys: missing -> vapid_not_configured", (await codeOf(() => importVapidKeys({}))) === "vapid_not_configured");
t("VAPID keys: public key of another pair -> vapid_key_mismatch",
  (await codeOf(() => importVapidKeys({ VAPID_PUBLIC_KEY: other.publicKey, VAPID_PRIVATE_JWK: vEnv.VAPID_PRIVATE_JWK }))) === "vapid_key_mismatch");
t("VAPID keys: right x,y but another pair's d -> vapid_key_mismatch",
  (await codeOf(() => importVapidKeys({ VAPID_PUBLIC_KEY: vk.publicKey, VAPID_PRIVATE_JWK: JSON.stringify(Object.assign({}, vk.privateJwk, { d: other.privateJwk.d })) }))) === "vapid_key_mismatch");
t("VAPID keys: JWK that is not JSON -> vapid_bad_private_key",
  (await codeOf(() => importVapidKeys({ VAPID_PUBLIC_KEY: vk.publicKey, VAPID_PRIVATE_JWK: "{nope" }))) === "vapid_bad_private_key");
t("VAPID keys: public key of the wrong length -> vapid_bad_public_key",
  (await codeOf(() => importVapidKeys({ VAPID_PUBLIC_KEY: vk.publicKey.slice(0, 40), VAPID_PRIVATE_JWK: vEnv.VAPID_PRIVATE_JWK }))) === "vapid_bad_public_key");
t("VAPID keys: a JWK carrying extra fields (key_ops, ext) still imports",
  (await codeOf(() => importVapidKeys({ VAPID_PUBLIC_KEY: vk.publicKey, VAPID_PRIVATE_JWK: JSON.stringify(Object.assign({ key_ops: ["sign"], ext: true }, vk.privateJwk)) }))) === "no_throw");

// ── 2a. SSRF: which endpoints the server will ever POST to ─────────
const goodKeys = { p256dh: b64urlEncode(uaPub), auth: b64urlEncode(uaAuth) };
const ACCEPT = [
  "https://fcm.googleapis.com/fcm/send/dXyZ123:APA91bHPRgkF",
  "https://jmt17.google.com/fcm/send/dXyZ123:APA91bHPRgkF",
  "https://updates.push.services.mozilla.com/wpush/v2/gAAAAABkZ",
  "https://web.push.apple.com/QGuhAbCdEf",
  "https://web2.push.apple.com/QGuhAbCdEf",
  "https://wns2-par02p.notify.windows.com/w/?token=BQYAAAD%2bAbc%3d%3d",
  "HTTPS://FCM.GOOGLEAPIS.COM/fcm/send/upper"
];
for (const endpoint of ACCEPT) {
  const r = validateSubscription({ endpoint, keys: goodKeys });
  t("SSRF accept: " + endpoint, r.ok, r);
}
const upper = validateSubscription({ endpoint: ACCEPT.find((e) => e.startsWith("HTTPS://")), keys: goodKeys });
t("SSRF: an upper-case host is stored as URL() normalises it", upper.ok && upper.value.endpoint === "https://fcm.googleapis.com/fcm/send/upper" && upper.value.host === "fcm.googleapis.com", upper);
const REFUSE = [
  ["http://fcm.googleapis.com/fcm/send/x", "plain http"],
  ["https://142.250.185.74/fcm/send/x", "IPv4 literal"],
  ["https://[2001:db8::1]/x", "IPv6 literal"],
  ["https://0x7f.1/x", "IPv4 in hex"],
  ["https://169.254.169.254/latest/meta-data/", "metadata address"],
  ["https://localhost/x", "localhost"],
  ["https://fcm.googleapis.com.evil.example/x", "allowlisted name used as a prefix"],
  ["https://evilfcm.googleapis.com/x", "allowlisted name matched as a bare suffix"],
  ["https://jmt18.google.com/fcm/send/x", "a Google host not observed handing out endpoints"],
  ["https://script.google.com/macros/s/x/exec", "another google.com host"],
  ["https://jmt17.google.com.evil.example/x", "the Chrome host used as a prefix"],
  ["https://fcm.googleapis.com%2eevil.example/x", "percent-encoded dot in the host"],
  ["https://user:pw@fcm.googleapis.com/x", "userinfo"],
  ["https://user@fcm.googleapis.com/x", "username only"],
  ["https://fcm.googleapis.com:8443/x", "explicit port"],
  ["https://notify.windows.com/w/?token=x", "WNS suffix with no subdomain"],
  ["https://evilnotify.windows.com/w/?token=x", "WNS suffix without the dot boundary"],
  ["https://a.notify.windows.com.evil.example/x", "WNS suffix used as a prefix"],
  ["https://push.apple.com/x", "Apple suffix with no subdomain"],
  ["https://evilpush.apple.com/x", "Apple suffix without the dot boundary"],
  ["https://web.push.apple.com.evil.example/x", "Apple host used as a prefix"],
  ["https://fcm.googleapis.com./x", "trailing-dot host"],
  [" https://fcm.googleapis.com/x", "leading space"],
  ["https://fcm.googleapis.com/x y", "inner space"],
  ["https://fcm.googleapis.com/x\ty", "tab"],
  ["https://fcm.googleapis.com/x\n", "line break"],
  ["https://fcm" + String.fromCharCode(0xff0e) + "googleapis" + String.fromCharCode(0xff0e) + "com/x", "full-width dots"],
  ["https://fcm.googleapis.com/" + "a".repeat(1100), "overlong"],
  ["https://fcm.googleapis.com/x#frag", "fragment"],
  ["javascript:alert(1)", "javascript:"],
  ["data:text/plain,x", "data:"],
  ["file:///etc/passwd", "file:"],
  ["//fcm.googleapis.com/x", "protocol-relative"],
  [42, "not a string"]
];
for (const [endpoint, label] of REFUSE) {
  const r = validateSubscription({ endpoint, keys: goodKeys });
  t("SSRF refuse: " + label, !r.ok, r);
}
for (const host of ["fcm.googleapis.com", "jmt17.google.com", "updates.push.services.mozilla.com", "web.push.apple.com", "api.push.apple.com",
  "wns2-par02p.notify.windows.com", "db5p.notify.windows.com"]) {
  t("host allowed: " + host, isPushHost(host));
}
for (const host of ["evilfcm.googleapis.com", "fcm.googleapis.com.evil.example", "googleapis.com", "google.com", "jmt18.google.com",
  "xjmt17.google.com", "push.services.mozilla.com",
  "xupdates.push.services.mozilla.com", "push.apple.com", "evilpush.apple.com", "notify.windows.com", "evilnotify.windows.com",
  ".notify.windows.com", "a..notify.windows.com", "FCM.GOOGLEAPIS.COM", "127.0.0.1", "[::1]", ""]) {
  t("host refused: " + JSON.stringify(host), !isPushHost(host));
}
const KEY_CASES = [
  [{ p256dh: b64urlEncode(uaPub.subarray(0, 64)), auth: goodKeys.auth }, "bad_p256dh", "p256dh of 64 octets"],
  [{ p256dh: b64urlEncode(concat(uaPub, new Uint8Array([0]))), auth: goodKeys.auth }, "bad_p256dh", "p256dh of 66 octets"],
  [{ p256dh: b64urlEncode(concat(new Uint8Array([3]), uaPub.subarray(1))), auth: goodKeys.auth }, "bad_p256dh", "p256dh not starting 0x04"],
  [{ p256dh: goodKeys.p256dh.slice(0, -1) + "+", auth: goodKeys.auth }, "bad_p256dh", "p256dh in standard (not URL-safe) base64"],
  [{ p256dh: goodKeys.p256dh, auth: b64urlEncode(uaAuth.subarray(0, 15)) }, "bad_auth", "auth of 15 octets"],
  [{ p256dh: goodKeys.p256dh, auth: b64urlEncode(concat(uaAuth, new Uint8Array([1]))) }, "bad_auth", "auth of 17 octets"],
  [{ p256dh: goodKeys.p256dh }, "bad_auth", "auth missing"],
  [{}, "bad_p256dh", "keys missing"]
];
for (const [k, error, label] of KEY_CASES) {
  const r = validateSubscription({ endpoint: ACCEPT[0], keys: k });
  t("keys refused: " + label, !r.ok && r.error === error, r);
}
const refusedHost = validateSubscription({ endpoint: "https://Push.NewVendor.example/x/y?z=1", keys: goodKeys });
t("refused endpoint: the hostname alone comes back, for counting", refusedHost.error === "endpoint_not_allowed" &&
  refusedHost.host === "push.newvendor.example" && !JSON.stringify(refusedHost).includes("/x/y"), refusedHost);
const refusedIp = validateSubscription({ endpoint: "https://169.254.169.254/x", keys: goodKeys });
t("refused endpoint: an IP literal is not handed back as a host", refusedIp.error === "endpoint_not_allowed" && refusedIp.host === undefined, refusedIp);
const padded = validateSubscription({ endpoint: ACCEPT[0], keys: { p256dh: goodKeys.p256dh + "=", auth: goodKeys.auth + "==" } });
t("keys: padded base64url accepted and stored unpadded", padded.ok && padded.value.auth === goodKeys.auth && padded.value.p256dh === goodKeys.p256dh, padded);

// ── 2b. Topics, locale, source ─────────────────────────────────────
t("topics: deduplicated and sorted", show(normaliseTopics(["updates", "emoji", "updates"]).value) === '["emoji","updates"]');
t("topics: collection topics accepted", normaliseTopics(["c:library/heart-symbols", "c:ko/library/byeol-giho"]).ok);
for (const bad of ["nope", "c:", "c:library", "c:Library/heart", "c:library/heart symbols", "c:a/b/c/d", "c:library/" + "x".repeat(81), "C:library/x", "c:library/heart/", 5, null]) {
  t("topic refused: " + show(bad), normaliseTopics([bad]).error === "bad_topic", normaliseTopics([bad]));
}
t("topics: 25 accepted", normaliseTopics(Array.from({ length: 25 }, (_, i) => "c:library/t" + i)).ok);
t("topics: 26 refused", normaliseTopics(Array.from({ length: 26 }, (_, i) => "c:library/t" + i)).error === "too_many_topics");
t("topics: none refused at subscribe", normaliseTopics([]).error === "no_topics");
t("topics: none allowed at update", normaliseTopics([], { allowEmpty: true }).ok);
t("topics: a string instead of a list refused", normaliseTopics("updates").error === "bad_topics");
t("locale: missing means en", normaliseLocale(undefined).value === "en" && normaliseLocale("").value === "en");
t("locale: zh-TW folded to zh-tw", normaliseLocale("zh-TW").value === "zh-tw");
for (const bad of ["english", "e", "zh-hant", "ko_KR", 5]) t("locale refused: " + show(bad), !normaliseLocale(bad).ok);
t("source: non-personal labels kept", normaliseSource("home_cta") === "home_cta" && normaliseSource("library:heart-symbols") === "library:heart-symbols");
for (const bad of ["Has Space", "x".repeat(65), "", "a@b.com", 7, null]) t("source dropped: " + show(bad), normaliseSource(bad) === null);

// ── 2c. Campaigns ──────────────────────────────────────────────────
const CAMP = { title: "New heart symbols", body: "Twelve new hearts to copy", url: "/library/heart-symbols/", topics: ["new-symbols"] };
const cv = validateCampaign(CAMP);
t("campaign: valid, with defaults (every locale, ttl 86400, urgency normal)",
  cv.ok && cv.value.locales.length === 0 && cv.value.ttl === 86400 && cv.value.urgency === "normal", cv);
for (const url of ["/", "/library/heart-symbols/", "/ko/", "/printables/bubble-letters/", "/a-b_c.d~e/%E2%9D%A4/"]) {
  t("campaign url accepted: " + url, isCampaignPath(url));
}
for (const url of ["https://x", "//evil.com", "/\\evil", "javascript:alert(1)", "/a/../b", "/a/%2e%2E/b", "/./x", "/..",
  "data:text/html,x", "/" + "a".repeat(300), "", "library/x", "/a?b=c", "/a#b", "/a b", "/%zz", " /x", 7]) {
  t("campaign url refused: " + show(url).slice(0, 60), !isCampaignPath(url));
}
const variant = (patch) => validateCampaign(Object.assign({}, CAMP, patch));
t("campaign: empty title refused", variant({ title: "   " }).error === "bad_title");
t("campaign: 81-character title refused, 80 accepted", variant({ title: "x".repeat(81) }).error === "bad_title" && variant({ title: "x".repeat(80) }).ok);
t("campaign: 181-character body refused, 180 accepted", variant({ body: "y".repeat(181) }).error === "bad_body_text" && variant({ body: "y".repeat(180) }).ok);
const lineSep = String.fromCharCode(0x2028);
t("campaign: control characters and line separators become single spaces",
  variant({ title: "a\nb\u0000c" + lineSep + "d", body: "e\r\n\tf" }).value.title === "a b c d" && variant({ body: "e\r\n\tf" }).value.body === "e f",
  variant({ title: "a\nb\u0000c" + lineSep + "d" }).value);
t("campaign: text normalised to NFC", variant({ title: "Caf" + String.fromCharCode(0x65, 0x301) }).value.title === "Caf" + String.fromCharCode(0xe9));
t("campaign: a lone surrogate becomes U+FFFD", cleanText("a" + String.fromCharCode(0xd800) + "b") === "a" + String.fromCharCode(0xfffd) + "b");
t("campaign: no topics refused", variant({ topics: [] }).error === "no_topics");
t("campaign: unknown topic refused", variant({ topics: ["bogus"] }).error === "bad_topics");
t("campaign: locales sorted and deduplicated", show(variant({ locales: ["ko", "id", "ko"] }).value.locales) === '["id","ko"]');
t("campaign: bad locales refused", variant({ locales: ["english"] }).error === "bad_locales" && variant({ locales: "ko" }).error === "bad_locales");
t("campaign: ttl bounds", variant({ ttl: 59 }).error === "bad_ttl" && variant({ ttl: 2419201 }).error === "bad_ttl" &&
  variant({ ttl: 1.5 }).error === "bad_ttl" && variant({ ttl: "3600" }).value.ttl === 3600);
t("campaign: urgency must be one of four", variant({ urgency: "urgent" }).error === "bad_urgency" && variant({ urgency: "high" }).value.urgency === "high");
const payload = buildPayload(Object.assign({ id: "cmp_abcdefghij" }, cv.value));
t("payload: {v,t,b,u,c,g} with tag utg-<id>", payload.ok && dec.decode(payload.value) ===
  '{"v":1,"t":"New heart symbols","b":"Twelve new hearts to copy","u":"/library/heart-symbols/","c":"cmp_abcdefghij","g":"utg-cmp_abcdefghij"}');
const emoji = String.fromCodePoint(0x1f496);
const heavy = buildPayload({ id: "cmp_abcdefghij", title: emoji.repeat(80), body: emoji.repeat(180), url: "/" + "a".repeat(299) });
t("payload: the largest valid campaign stays far under 3000 octets", heavy.ok && heavy.value.length < 3000, heavy.value && heavy.value.length);
t("payload: over 3000 octets refused", buildPayload({ id: "cmp_abcdefghij", title: "x".repeat(3001), body: "", url: "/" }).error === "payload_too_large");
// What a send trusts from D1: a row changed by hand is refused, whatever
// the field, because its text and path go to every device and its TTL and
// urgency into a header of every request.
t("stored campaign: what validateCampaign leaves passes", isStoredCampaign(cv.value) &&
  isStoredCampaign(variant({ title: "a\nb", body: " c ", urgency: "high", ttl: 3600 }).value));
for (const [label, patch] of [["an absolute url", { url: "https://evil.example/" }], ["a protocol-relative url", { url: "//evil.example/" }],
  ["a control character in the title", { title: "a\nb" }], ["an 81-character title", { title: "x".repeat(81) }], ["an empty title", { title: "" }],
  ["a 181-character body", { body: "y".repeat(181) }], ["untrimmed text", { body: " x" }], ["a title that is not text", { title: 7 }],
  ["a header-breaking urgency", { urgency: "high\r\nx-injected: 1" }], ["a ttl under 60", { ttl: 0 }], ["a ttl stored as text", { ttl: "3600" }]]) {
  t("stored campaign refused: " + label, !isStoredCampaign(Object.assign({}, cv.value, patch)));
}
t("daily deliveries: unset or empty is the default, " + LIMITS.dailyDeliveriesDefault, [undefined, null, ""].every((x) =>
  dailyDeliveries(x).ok && dailyDeliveries(x).value === LIMITS.dailyDeliveriesDefault));
t("daily deliveries: a whole number is taken as given", dailyDeliveries("2500").value === 2500 && dailyDeliveries(" 7 ").value === 7 &&
  dailyDeliveries(String(LIMITS.dailyDeliveriesMax)).value === LIMITS.dailyDeliveriesMax);
t("daily deliveries: anything else is refused, never guessed at", ["0", "-5", "1.5", "abc", "1e4", "0x10", String(LIMITS.dailyDeliveriesMax + 1)]
  .every((x) => dailyDeliveries(x).ok === false && dailyDeliveries(x).error === "bad_daily_deliveries"));
t("purge budget: " + LIMITS.purgeRowsPerDay + " rows a day, never under twice the delivery ceiling", purgeRows(undefined) === LIMITS.purgeRowsPerDay &&
  purgeRows(undefined) >= 2 * LIMITS.dailyDeliveriesDefault && purgeRows("50000") === 100000 && purgeRows("10") === LIMITS.purgeRowsPerDay &&
  purgeRows("abc") === purgeRows(undefined), [purgeRows(undefined), purgeRows("50000")]);
t("parent domain: the last two labels", parentDomain("fcm2.googleapis.com") === "*.googleapis.com" && parentDomain("a.b.example") === "*.b.example" &&
  parentDomain("late.example") === "*.late.example" && parentDomain("169.254.169.254") === null && parentDomain("") === null);
t("parent domains kept a place for the allowlisted services: " + PUSH_PARENTS.join(" "), show(PUSH_PARENTS.slice().sort()) ===
  show(["*.apple.com", "*.google.com", "*.googleapis.com", "*.mozilla.com", "*.windows.com"]) && PUSH_PARENTS.length < LIMITS.rejectedParentsPerDay);

// ── 2d. Who is acting: the units rate limits count ─────────────────
const K = (ip, asn) => clientKeys(ip, asn);
t("visitor: an IPv4 address is one visitor, its /24 the network", show(K("203.0.113.7")) === show({ visitor: "v4:203.0.113.7", network: "n4:203.0.113.0/24" }), K("203.0.113.7"));
t("visitor: an IPv6 address counts as its /64, its network as the /48", show(K("2001:db8:1:2:3:4:5:6")) === show({ visitor: "v6:2001:db8:1:2::/64", network: "n6:2001:db8:1::/48" }), K("2001:db8:1:2:3:4:5:6"));
const same64 = ["2001:db8:1:2::9", "2001:0DB8:0001:0002:ffff:ffff:ffff:ffff", "[2001:db8:1:2::1]", "2001:db8:1:2::1%eth0", "2001:db8:1:2:0:0:0:0"];
t("visitor: every address of one /64 is the same visitor, however it is written", same64.every((ip) => K(ip).visitor === "v6:2001:db8:1:2::/64"), same64.map((ip) => K(ip).visitor));
t("visitor: the next /64 is another visitor", K("2001:db8:1:3::1").visitor === "v6:2001:db8:1:3::/64");
t("visitor: '::' at the front", K("::1").visitor === "v6:0:0:0:0::/64" && K("::").visitor === "v6:0:0:0:0::/64");
t("visitor: an IPv4-mapped IPv6 address is that IPv4 address", show(K("::ffff:203.0.113.7")) === show(K("203.0.113.7")), K("::ffff:203.0.113.7"));
t("network: Cloudflare's AS number when it names one", K("203.0.113.7", 13335).network === "as:13335" && K("2001:db8::1", 64500).network === "as:64500" &&
  K("2001:db8::1", "64500").network === "as:64500");
t("network: without a usable AS number, the prefix", [0, -1, 1.5, "abc", 4294967296, null, undefined].every((asn) => K("203.0.113.7", asn).network === "n4:203.0.113.0/24"));
t("visitor: anything that is not an address stays text, bounded", K("not an ip").visitor === "x:not an ip" && K("x".repeat(200)).visitor.length === 66 &&
  K(undefined).visitor === "x:" && K("256.1.1.1").visitor === "x:256.1.1.1" && K("1:2:3:4:5:6:7:8:9").visitor.startsWith("x:"));
t("push service: a suffix family is one service, any other host its own", pushService("wns2-par02p.notify.windows.com") === "*.notify.windows.com" &&
  pushService("web.push.apple.com") === "*.push.apple.com" && pushService("fcm.googleapis.com") === "fcm.googleapis.com");

// ── 2e. Retry-After is taken as the push service gives it ──────────
t("Retry-After: seconds as given, however long", retryAfterSeconds("120", NOW) === 120 && retryAfterSeconds("7200", NOW) === 7200 &&
  retryAfterSeconds("86400", NOW) === 86400, [retryAfterSeconds("7200", NOW), retryAfterSeconds("86400", NOW)]);
t("Retry-After: an HTTP-date 2 h ahead is 7200 s, a day ahead 86400 s", retryAfterSeconds(new Date(NOW + 7200000).toUTCString(), NOW) === 7200 &&
  retryAfterSeconds(new Date(NOW + 86400000).toUTCString(), NOW) === 86400, retryAfterSeconds(new Date(NOW + 7200000).toUTCString(), NOW));
t("Retry-After: none or nonsense is the default 60; zero or a past date is 1", retryAfterSeconds(null, NOW) === 60 && retryAfterSeconds("soon", NOW) === 60 &&
  retryAfterSeconds("0", NOW) === 1 && retryAfterSeconds(new Date(NOW - 5000).toUTCString(), NOW) === 1);

// ── 3. End to end over SQLite and a recording push service ────────
// A D1-shaped adapter. batch() runs as one transaction with nothing
// interleaved, as D1's does; `{ batch: false }` leaves it out so the store's
// statement-by-statement path runs too. `hold(sql, kind)` lets a test pause
// right after a statement has run (kind "all", "first" or "run"; never inside
// a batch), to force two requests into the same race every time. `seen(sql,
// args)` sees every statement. Like D1, prepare() touches nothing (the SQL is
// compiled when it runs, so a batch can create a table and then its index)
// and bind() returns a new statement.
function d1(sqlite, { batch = true, hold = null, seen = null } = {}) {
  function statement(sql, args) {
    return {
      bind(...a) { return statement(sql, a); },
      async all() {
        if (seen) seen(sql, args);
        const results = sqlite.prepare(sql).all(...args);
        if (hold) await hold(sql, "all");
        return { results };
      },
      async first() {
        if (seen) seen(sql, args);
        const row = sqlite.prepare(sql).get(...args) ?? null;
        if (hold) await hold(sql, "first");
        return row;
      },
      async run() {
        if (seen) seen(sql, args);
        const r = sqlite.prepare(sql).run(...args);
        if (hold) await hold(sql, "run");
        return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
      },
      runNow() {
        if (seen) seen(sql, args);
        return { meta: { changes: sqlite.prepare(sql).run(...args).changes } };
      }
    };
  }
  const adapter = { prepare(sql) { return statement(sql, []); } };
  if (batch) {
    adapter.batch = async (statements) => {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => s.runNow());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    };
  }
  return adapter;
}
function freshDb(opts) {
  const sql = new DatabaseSync(":memory:");
  return { sql, db: d1(sql, opts) };
}

const SECRET = "test-admin-token-0123456789-abcdef";
const SALT = "test-visitor-salt-9876543210-zyxwvu";
const SUBJECT = "mailto:push-test@example.com";
const ORIGIN = "https://ultratextgen.com";
const API = "https://ultratextgen.com/api/push";
function makeEnv(db, extra) {
  return Object.assign({
    PUSH_DB: db, PUSH_ADMIN_TOKEN: SECRET, PUSH_VISITOR_SALT: SALT, VAPID_PUBLIC_KEY: vk.publicKey,
    VAPID_PRIVATE_JWK: JSON.stringify(vk.privateJwk), VAPID_SUBJECT: SUBJECT, PUSH_SENDING: "on"
  }, extra || {});
}

let requestsMade = 0;
const ipsUsed = new Set();
// `asn` stands in for request.cf.asn, the network Cloudflare names.
// `waitUntil` stands in for the Pages context's: without one, the handler
// awaits its after-the-answer work itself.
async function call(env, body, { ip = "203.0.113.7", origin = ORIGIN, admin = false, token, asn, headers: extra, waitUntil } = {}) {
  const headers = Object.assign({ "content-type": "application/json", "cf-connecting-ip": ip }, extra || {});
  ipsUsed.add(ip);
  if (extra && extra["cf-connecting-ipv6"]) ipsUsed.add(extra["cf-connecting-ipv6"]);
  if (origin) headers.origin = origin;
  if (admin) headers["x-admin-token"] = token || SECRET;
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  requestsMade++;
  const request = new Request(API, { method: "POST", headers, body: raw });
  if (asn !== undefined) Object.defineProperty(request, "cf", { value: { asn } });
  const res = await onRequestPost(waitUntil ? { request, env, waitUntil } : { request, env });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { status: res.status, data, headers: res.headers };
}
const admin = (env, body, opts) => call(env, body, Object.assign({ admin: true, origin: null }, opts || {}));
let ipCounter = 0;
function nextIp() {
  ipCounter++;
  return "198.51." + (100 + Math.floor(ipCounter / 250)) + "." + ((ipCounter % 250) + 1);
}

// Browsers: each device holds its own key pair and auth secret, exactly as a
// PushSubscription does, so every recorded request can be opened with it.
const SHAPES = {
  fcm: (tok) => "https://fcm.googleapis.com/fcm/send/" + tok + ":APA91b" + tok,
  chrome: (tok) => "https://jmt17.google.com/fcm/send/" + tok + ":APA91b" + tok,
  mozilla: (tok) => "https://updates.push.services.mozilla.com/wpush/v2/" + tok,
  apple: (tok) => "https://web.push.apple.com/" + tok,
  wns: (tok) => "https://wns2-par02p.notify.windows.com/w/?token=" + tok
};
const devices = new Map();
async function device(kind) {
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const tok = b64urlEncode(crypto.getRandomValues(new Uint8Array(18)));
  const endpoint = SHAPES[kind](tok);
  const d = {
    kind, tok, endpoint, kp, pub, auth, p256dh: b64urlEncode(pub), authB64: b64urlEncode(auth),
    sub: { endpoint, keys: { p256dh: b64urlEncode(pub), auth: b64urlEncode(auth) } }, id: await sha256Hex(endpoint)
  };
  devices.set(endpoint, d);
  return d;
}
async function enroll(env, kind, topics, locale) {
  const d = await device(kind);
  const r = await call(env, { action: "subscribe", subscription: d.sub, topics, locale }, { ip: nextIp() });
  if (r.status !== 201) throw new Error("enroll failed: " + r.status + " " + show(r.data));
  return d;
}

// The push service: records every request, answers per a plan.
const pushLog = [];
const plans = new Map();
let throttleAll = false;
async function fakeFetch(input, init) {
  const endpoint = String(input);
  await new Promise((r) => setTimeout(r, 2));
  const headers = {};
  for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
  const n = pushLog.filter((x) => x.endpoint === endpoint).length;
  let res = { status: 201 };
  if (throttleAll) res = { status: 429, headers: { "retry-after": "120" } };
  else if (plans.has(endpoint)) {
    const p = plans.get(endpoint)(n);
    res = typeof p === "number" ? { status: p } : p;
  }
  if (res.delay) await new Promise((r) => setTimeout(r, res.delay));
  pushLog.push({ endpoint, init, headers, body: init.body, status: res.status });
  return new Response(res.body || null, { status: res.status, headers: res.headers || {} });
}
async function openPush(rec) {
  const d = devices.get(rec.endpoint);
  return JSON.parse(dec.decode((await decryptBody(rec.body, d.kp.privateKey, d.pub, d.auth)).plaintext));
}
const countBy = (list) => list.reduce((m, x) => { m[x.endpoint] = (m[x.endpoint] || 0) + 1; return m; }, {});
const rowsOf = (sql, q, ...a) => sql.prepare(q).all(...a);
const one = (sql, q, ...a) => sql.prepare(q).get(...a);
const today = () => new Date().toISOString().slice(0, 10);

// The owner's CLI, run as the owner runs it, against the handler behind a
// local HTTP server (each request counted, like call()).
async function serve(env) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = {};
    for (const k of ["content-type", "x-admin-token", "origin"]) if (typeof req.headers[k] === "string") headers[k] = req.headers[k];
    requestsMade++;
    const response = await onRequestPost({ request: new Request(API, { method: "POST", headers, body: Buffer.concat(chunks) }), env });
    const body = Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, { "content-type": response.headers.get("content-type") || "application/json" });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}
function cli(args, base) {
  const childEnv = Object.assign({}, process.env, { PUSH_API_BASE: base, PUSH_ADMIN_TOKEN: SECRET, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" });
  for (const k of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "NODE_USE_ENV_PROXY"]) delete childEnv[k];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["scripts/push-campaign.js", ...args], { cwd: ROOT, env: childEnv });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

const realFetch = globalThis.fetch;
const logged = [];
const realConsole = { log: console.log, error: console.error, warn: console.warn, info: console.info };
for (const k of Object.keys(realConsole)) console[k] = (...a) => logged.push(a.map(String).join(" "));
globalThis.fetch = fakeFetch;
try {
  // ── configuration and request hygiene ────────────────────────────
  let r = await call({}, { action: "subscribe" });
  t("no PUSH_DB binding: 503 not_configured", r.status === 503 && r.data.error === "not_configured", r);
  r = await admin({}, { action: "campaign_list" });
  t("no PUSH_DB binding: admin actions answer 503 too", r.status === 503 && r.data.error === "not_configured", r);
  r = await call({ PUSH_DB: freshDb().db, PUSH_ADMIN_TOKEN: "too-short", PUSH_VISITOR_SALT: SALT }, { action: "status" });
  t("a PUSH_ADMIN_TOKEN under 24 characters: 503 not_configured", r.status === 503, r);
  // The rate-limit hashes are salted with a secret of their own, never the
  // admin token the owner's shell holds: without a real one nothing runs.
  for (const [label, salt] of [["no PUSH_VISITOR_SALT", undefined], ["a PUSH_VISITOR_SALT under 24 characters", "short-salt-0123"],
    ["a PUSH_VISITOR_SALT equal to the admin token", SECRET]]) {
    const envSalt = makeEnv(freshDb().db, { PUSH_VISITOR_SALT: salt });
    if (salt === undefined) delete envSalt.PUSH_VISITOR_SALT;
    r = await call(envSalt, { action: "status", endpoint: "https://fcm.googleapis.com/fcm/send/x", auth: b64urlEncode(new Uint8Array(16)) });
    const ra = await admin(envSalt, { action: "campaign_list" });
    t(label + ": 503 not_configured, public and admin actions alike", r.status === 503 && r.data.error === "not_configured" && ra.status === 503, [r, ra.status]);
  }
  const g = await onRequestGet({ request: new Request(API), env: {} });
  t("GET: 405 with Allow: POST", g.status === 405 && g.headers.get("allow") === "POST", g.status);

  // ── a D1 database an older build made ─────────────────────────────
  // CREATE TABLE IF NOT EXISTS never adds a column to a table that exists,
  // so without a probe such a database would give wrong answers (an
  // unsubscribe that succeeds and leaves the row active) instead of failing.
  {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("CREATE TABLE push_subscriptions (id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, " +
      "host TEXT NOT NULL, locale TEXT NOT NULL, source TEXT, is_test INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', " +
      "created_at TEXT, updated_at TEXT, last_success_at TEXT, failure_count INTEGER NOT NULL DEFAULT 0)");
    const e = makeEnv(d1(sqlite));
    const dev = await device("fcm");
    const asked = { action: "status", endpoint: dev.endpoint, auth: dev.authB64 };
    const before = logged.length;
    r = await call(e, asked, { ip: nextIp() });
    t("old schema: a reader's request answers 503 schema_outdated, not an answer read from the wrong columns",
      r.status === 503 && r.data.error === "schema_outdated", r);
    const ra = await admin(e, { action: "stats" });
    t("old schema: owner actions answer 503 schema_outdated too", ra.status === 503 && ra.data.error === "schema_outdated", ra);
    r = await call(e, { action: "subscribe", subscription: dev.sub, topics: ["updates"], locale: "en" }, { ip: nextIp() });
    t("old schema: a subscribe is refused (503), nothing written", r.status === 503 && one(sqlite, "SELECT COUNT(*) AS n FROM push_subscriptions").n === 0, r);
    const lines = logged.slice(before).map((l) => JSON.parse(l));
    t("old schema: each log line names the table, and nothing else about it (503, no exception)", lines.length === 3 &&
      lines.every((x) => x.status === 503 && x.error === "schema_outdated" && x.table === "push_subscriptions" && !x.exception), lines);
    sqlite.exec("DROP TABLE push_subscriptions"); // the owner replaces the database
    r = await call(e, asked, { ip: nextIp() });
    t("old schema: once replaced, the same isolate runs again (an outdated schema is not remembered)", r.status === 200 && r.data.subscribed === false, r);
    t("schema: the database records the version this build set up (" + SCHEMA_VERSION + ")",
      (one(sqlite, "SELECT value FROM push_settings WHERE key = 'schema_version'") || {}).value === String(SCHEMA_VERSION));
    const idx = rowsOf(sqlite, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'push_deliveries' AND sql IS NOT NULL").map((x) => x.name);
    t("schema: one index on push_deliveries, (campaign_id, status, retry_at, subscription_id)", show(idx) === '["push_deliveries_due"]' &&
      show(rowsOf(sqlite, "PRAGMA index_info(push_deliveries_due)").map((x) => x.name)) === '["campaign_id","status","retry_at","subscription_id"]', idx);
  }
  {
    // An index this build replaced, and a later column, reach a database
    // made before them: additive steps keyed on the version, each applied once.
    const sqlite = new DatabaseSync(":memory:");
    const db = d1(sqlite);
    t("schema: a fresh database is ready at once", show(await ensureSchema(db)) === show({ ok: true, version: SCHEMA_VERSION }));
    sqlite.exec("CREATE INDEX push_deliveries_status ON push_deliveries (campaign_id, status)");
    sqlite.exec("DROP INDEX push_deliveries_due");
    sqlite.prepare("UPDATE push_settings SET value = '0' WHERE key = 'schema_version'").run();
    await ensureSchema(d1(sqlite));
    t("schema: a database from before the version marker gets the new index and loses the old one",
      show(rowsOf(sqlite, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'push_deliveries' AND sql IS NOT NULL").map((x) => x.name)) ===
      '["push_deliveries_due"]');
    const next = SCHEMA_VERSION + 1;
    const migrations = { [next]: ["ALTER TABLE push_campaigns ADD COLUMN note TEXT"] };
    const up = await ensureSchema(d1(sqlite), { version: next, migrations });
    t("schema: a step for the next version adds its column once and records the version", up.ok && up.version === next &&
      rowsOf(sqlite, "PRAGMA table_info(push_campaigns)").some((c) => c.name === "note") &&
      (one(sqlite, "SELECT value FROM push_settings WHERE key = 'schema_version'") || {}).value === String(next), up);
    sqlite.prepare("UPDATE push_settings SET value = ? WHERE key = 'schema_version'").run(String(SCHEMA_VERSION));
    t("schema: a step whose column is already there counts as applied (a database made by the newer build)",
      (await ensureSchema(d1(sqlite), { version: next, migrations })).ok === true);
    t("schema: a step that fails for any other reason is not swallowed",
      (await codeOf(() => ensureSchema(d1(sqlite), { version: next + 1, migrations: { [next + 1]: ["ALTER TABLE no_such_table ADD COLUMN x TEXT"] } }))) !== "no_throw");
    const old = new DatabaseSync(":memory:");
    old.exec("CREATE TABLE push_deliveries (campaign_id TEXT NOT NULL, subscription_id TEXT NOT NULL, status TEXT NOT NULL, http_status INTEGER, " +
      "attempted_at TEXT, PRIMARY KEY (campaign_id, subscription_id))");
    const named = await ensureSchema(d1(old)).catch((e) => ({ threw: String((e && e.message) || e) }));
    t("schema: a table without a column this build reads is named, and no index is built on it",
      show(named) === show({ ok: false, table: "push_deliveries" }) &&
      !rowsOf(old, "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'push_deliveries_due'").length, named);
  }

  const main = freshDb();
  const env = makeEnv(main.db);
  r = await call(env, "x".repeat(4001));
  t("a body over 4000 octets: 413", r.status === 413 && r.data.error === "too_large", r);
  r = await call(env, JSON.stringify({ action: "status", pad: String.fromCharCode(0xe9).repeat(1990) }));
  t("the cap counts octets, not characters (1990 x 2-octet letters): 413", r.status === 413, r);
  r = await call(env, "{not json");
  t("bad JSON: 400", r.status === 400 && r.data.error === "bad_json", r);
  r = await call(env, "[1,2]");
  t("a JSON array: 400 bad_body", r.status === 400 && r.data.error === "bad_body", r);
  for (const action of ["nope", "__proto__", "constructor", "toString"]) {
    r = await call(env, { action });
    t("unknown action " + action + ": 400 bad_action", r.status === 400 && r.data.error === "bad_action", r);
  }
  t("responses are JSON, nosniff, no-store", r.headers.get("x-content-type-options") === "nosniff" && r.headers.get("cache-control") === "no-store");

  // ── origin ────────────────────────────────────────────────────────
  const d1v = await device("fcm");
  const subscribeBody = (d, extra) => Object.assign(
    { action: "subscribe", subscription: d.sub, topics: ["updates", "c:library/heart-symbols"], locale: "en", source: "home_cta" }, extra || {}
  );
  for (const origin of ["https://evil.example", "https://ultratextgen.com.evil.example", "null", null]) {
    r = await call(env, subscribeBody(d1v), { origin });
    t("subscribe from origin " + show(origin) + ": 403", r.status === 403 && r.data.error === "origin", r);
  }
  t("nothing was stored from a refused origin", one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions").n === 0);

  // ── subscribe ─────────────────────────────────────────────────────
  const ipA = nextIp();
  r = await call(env, subscribeBody(d1v), { ip: ipA });
  t("subscribe: 201 for a new subscription", r.status === 201 && r.data.ok && r.data.created === true, r);
  t("subscribe: id is SHA-256 of the endpoint", r.data.id === d1v.id, r.data.id);
  t("subscribe: topics come back sorted", show(r.data.topics) === '["c:library/heart-symbols","updates"]', r.data.topics);
  r = await call(env, subscribeBody(d1v), { ip: ipA });
  t("subscribe again: 200 and still one row", r.status === 200 && r.data.created === false &&
    one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions").n === 1, r);
  const row = one(main.sql, "SELECT * FROM push_subscriptions WHERE id = ?", d1v.id);
  t("stored: endpoint, keys, host, locale, source, active", row.endpoint === d1v.endpoint && row.p256dh === d1v.p256dh &&
    row.auth === d1v.authB64 && row.host === "fcm.googleapis.com" && row.locale === "en" && row.source === "home_cta" && row.status === "active", row);
  t("stored: no IP address anywhere in the database", !JSON.stringify(rowsOf(main.sql, "SELECT * FROM push_subscriptions")).includes(ipA) &&
    !JSON.stringify(rowsOf(main.sql, "SELECT * FROM push_limits")).includes(ipA));
  t("stored: topics", show(rowsOf(main.sql, "SELECT topic FROM push_topics WHERE subscription_id = ? ORDER BY topic", d1v.id).map((x) => x.topic)) ===
    '["c:library/heart-symbols","updates"]');
  const dChrome = await device("chrome");
  r = await call(env, subscribeBody(dChrome), { ip: nextIp() });
  t("subscribe: a Chrome endpoint on jmt17.google.com 201", r.status === 201 &&
    one(main.sql, "SELECT host FROM push_subscriptions WHERE id = ?", dChrome.id).host === "jmt17.google.com", r);
  r = await call(env, subscribeBody(await device("fcm"), { topics: ["nope"] }), { ip: nextIp() });
  t("subscribe: unknown topic 400", r.status === 400 && r.data.error === "bad_topic", r);
  r = await call(env, subscribeBody(await device("fcm"), { topics: [] }), { ip: nextIp() });
  t("subscribe: no topics 400", r.status === 400 && r.data.error === "no_topics", r);
  r = await call(env, subscribeBody(await device("fcm"), { locale: "english" }), { ip: nextIp() });
  t("subscribe: bad locale 400", r.status === 400 && r.data.error === "bad_locale", r);
  r = await call(env, Object.assign(subscribeBody(d1v), { subscription: { endpoint: "https://push.evil.example/x", keys: d1v.sub.keys } }), { ip: nextIp() });
  t("subscribe: endpoint outside the push services 400", r.status === 400 && r.data.error === "endpoint_not_allowed", r);
  r = await call(env, Object.assign(subscribeBody(d1v), { subscription: { endpoint: d1v.endpoint + "x", keys: { p256dh: b64urlEncode(offCurve), auth: d1v.authB64 } } }), { ip: nextIp() });
  t("subscribe: a p256dh that is not on P-256 400", r.status === 400 && r.data.error === "bad_p256dh", r);
  r = await call(env, Object.assign(subscribeBody(d1v), { subscription: { endpoint: d1v.endpoint, keys: { p256dh: d1v.p256dh, auth: b64urlEncode(new Uint8Array(16).fill(9)) } } }), { ip: nextIp() });
  t("subscribe: the same endpoint with another auth secret is refused (409), not taken over", r.status === 409 && r.data.error === "key_mismatch" &&
    one(main.sql, "SELECT auth FROM push_subscriptions WHERE id = ?", d1v.id).auth === d1v.authB64, r);
  const dSrc = await device("mozilla");
  r = await call(env, subscribeBody(dSrc, { source: "Not Allowed!" }), { ip: nextIp() });
  t("subscribe: a source that is not a plain label is dropped, the subscription kept", r.status === 201 &&
    one(main.sql, "SELECT source FROM push_subscriptions WHERE id = ?", dSrc.id).source === null, r);

  // ── status, update, unsubscribe: only the browser that holds the auth ──
  const owner = (d, extra) => Object.assign({ endpoint: d.endpoint, auth: d.authB64 }, extra || {});
  r = await call(env, Object.assign({ action: "status" }, owner(d1v)), { ip: nextIp() });
  t("status: subscribed, with topics and locale", r.status === 200 && r.data.subscribed === true && r.data.locale === "en" && r.data.topics.length === 2, r);
  const unknownDev = await device("apple");
  const unknownStatus = await call(env, Object.assign({ action: "status" }, owner(unknownDev)), { ip: nextIp() });
  t("status: an unknown endpoint is simply not subscribed", unknownStatus.status === 200 && unknownStatus.data.subscribed === false, unknownStatus);
  r = await call(env, Object.assign({ action: "status" }, owner(d1v, { auth: dSrc.authB64 })), { ip: nextIp() });
  t("status: the wrong auth is answered exactly as an unknown endpoint, so it tells nothing", r.status === unknownStatus.status &&
    show(r.data) === show(unknownStatus.data), [r, unknownStatus]);
  const unknownUpdate = await call(env, Object.assign({ action: "update", locale: "de" }, owner(unknownDev)), { ip: nextIp() });
  t("update: an unknown endpoint 404", unknownUpdate.status === 404 && unknownUpdate.data.error === "not_found", unknownUpdate);
  r = await call(env, Object.assign({ action: "update", topics: ["emoji"], locale: "ko" }, owner(d1v, { auth: dSrc.authB64 })), { ip: nextIp() });
  t("update: the wrong auth is answered exactly as an unknown endpoint (404), nothing changed", r.status === 404 &&
    show(r.data) === show(unknownUpdate.data) && one(main.sql, "SELECT locale FROM push_subscriptions WHERE id = ?", d1v.id).locale === "en", r);
  r = await call(env, Object.assign({ action: "update", topics: ["emoji", "c:ko/library/byeol-giho"], locale: "ko" }, owner(d1v)), { ip: nextIp() });
  t("update: the right auth changes topics and locale", r.status === 200 && show(r.data.topics) === '["c:ko/library/byeol-giho","emoji"]' && r.data.locale === "ko", r);
  r = await call(env, Object.assign({ action: "update", topics: [] }, owner(d1v)), { ip: nextIp() });
  t("update: every topic off is allowed (the device stays registered)", r.status === 200 && r.data.topics.length === 0 && r.data.locale === "ko", r);
  r = await call(env, Object.assign({ action: "update" }, owner(d1v)), { ip: nextIp() });
  t("update: nothing to change 400", r.status === 400 && r.data.error === "nothing_to_update", r);
  r = await call(env, Object.assign({ action: "unsubscribe" }, owner(d1v, { auth: dSrc.authB64 })), { ip: nextIp() });
  t("unsubscribe: the wrong auth is answered as an unknown endpoint (200, removed false), row kept", r.status === 200 &&
    r.data.removed === false && one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", d1v.id).n === 1, r);
  r = await call(env, Object.assign({ action: "unsubscribe" }, owner(d1v)), { ip: nextIp() });
  t("unsubscribe: the right auth removes row and topics", r.status === 200 && r.data.removed === true &&
    one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", d1v.id).n === 0 &&
    one(main.sql, "SELECT COUNT(*) AS n FROM push_topics WHERE subscription_id = ?", d1v.id).n === 0, r);
  r = await call(env, Object.assign({ action: "unsubscribe" }, owner(d1v)), { ip: nextIp() });
  t("unsubscribe: idempotent (200, removed false)", r.status === 200 && r.data.removed === false, r);

  // ── pushsubscriptionchange: replaces ──────────────────────────────
  const oldDev = await enroll(env, "fcm", ["updates"], "en");
  const newDev = await device("fcm");
  r = await call(env, subscribeBody(newDev, { replaces: { endpoint: oldDev.endpoint, auth: dSrc.authB64 } }), { ip: nextIp() });
  t("replaces: an old subscription is not deleted without its auth", r.status === 201 && r.data.replaced === false &&
    one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", oldDev.id).n === 1, r);
  const newer = await device("fcm");
  r = await call(env, subscribeBody(newer, { replaces: { endpoint: oldDev.endpoint, auth: oldDev.authB64 } }), { ip: nextIp() });
  t("replaces: with its auth, the old subscription is deleted", r.status === 201 && r.data.replaced === true &&
    one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", oldDev.id).n === 0, r);

  // ── rate limits ───────────────────────────────────────────────────
  const ipS = nextIp();
  let limitedAt = null;
  for (let i = 0; i < LIMITS.statusPerDay + 2; i++) {
    const res = await call(env, Object.assign({ action: "status" }, owner(newer)), { ip: ipS });
    if (res.status === 429) { limitedAt = i; break; }
  }
  t("rate limit: status refused (429) after " + LIMITS.statusPerDay + " a day", limitedAt === LIMITS.statusPerDay, limitedAt);
  const ipSub = nextIp();
  limitedAt = null;
  for (let i = 0; i < LIMITS.subscribePerDay + 2; i++) {
    const res = await call(env, subscribeBody(newer), { ip: ipSub });
    if (res.status === 429) { limitedAt = i; break; }
  }
  t("rate limit: subscribe refused (429) after " + LIMITS.subscribePerDay + " a day", limitedAt === LIMITS.subscribePerDay, limitedAt);
  r = await call(env, Object.assign({ action: "status" }, owner(newer)), { ip: nextIp() });
  t("rate limit: counted per visitor (another visitor is still served)", r.status === 200, r);
  main.sql.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('global', ?, 'new_subscription', ?) " +
    "ON CONFLICT (visitor, day, kind) DO UPDATE SET count = excluded.count").run(today(), LIMITS.newSubscriptionsPerDay - 1);
  r = await call(env, subscribeBody(await device("apple")), { ip: nextIp() });
  const r2 = await call(env, subscribeBody(await device("apple")), { ip: nextIp() });
  const r3 = await call(env, subscribeBody(newer), { ip: nextIp() });
  t("daily ceiling: the " + LIMITS.newSubscriptionsPerDay + "th new subscription is taken, the next refused (429 daily_cap)",
    r.status === 201 && r2.status === 429 && r2.data.error === "daily_cap", [r.status, r2.status, r2.data]);
  t("daily ceiling: an existing subscription can still re-subscribe", r3.status === 200, r3);
  main.sql.prepare("DELETE FROM push_limits WHERE visitor = 'global'").run();

  // ── admin ─────────────────────────────────────────────────────────
  r = await call(env, { action: "campaign_list" });
  t("admin: no token 403", r.status === 403 && r.data.error === "forbidden", r);
  r = await admin(env, { action: "campaign_list" }, { token: SECRET.slice(0, -1) + "X" });
  t("admin: wrong token 403", r.status === 403, r);
  r = await admin(env, { action: "campaign_list" });
  t("admin: right token, no Origin needed (the CLI)", r.status === 200 && Array.isArray(r.data.campaigns), r);

  // ── campaigns: audience, gating, test send, batched send ──────────
  const camp = freshDb();
  const envC = makeEnv(camp.db);
  const pop = { en: [], ko: [], id: [], de: [], test: [] };
  for (let i = 0; i < 3; i++) pop.en.push(await enroll(envC, "fcm", ["updates"], "en"));
  for (let i = 0; i < 2; i++) pop.ko.push(await enroll(envC, "mozilla", ["updates", "c:ko/library/byeol-giho"], "ko"));
  for (let i = 0; i < 2; i++) pop.id.push(await enroll(envC, "apple", ["emoji"], "id"));
  pop.de.push(await enroll(envC, "wns", ["new-fonts"], "de"));
  for (let i = 0; i < 2; i++) pop.test.push(await enroll(envC, "fcm", ["updates"], "en"));
  for (const d of pop.test) {
    r = await admin(envC, { action: "mark_test", id_prefix: d.id.slice(0, 12) });
    t("mark_test by a 12-character id prefix", r.status === 200 && r.data.test === true, r);
  }
  r = await admin(envC, { action: "mark_test", id_prefix: pop.test[0].id.slice(0, 11) });
  t("mark_test: a prefix under 12 characters 400", r.status === 400 && r.data.error === "bad_id", r);
  r = await call(envC, Object.assign({ action: "status" }, owner(pop.test[0])), { ip: nextIp() });
  t("status tells a test device it is one", r.data.test === true, r);

  r = await admin(envC, { action: "campaign_create", title: "Fresh updates", body: "What changed this week", url: "/updates/", topics: ["updates"] });
  t("campaign_create: 201, draft", r.status === 201 && r.data.campaign.status === "draft" && /^cmp_[a-z2-7]{10}$/.test(r.data.campaign.id), r);
  const cA = r.data.campaign.id;
  r = await admin(envC, { action: "campaign_estimate", id: cA });
  t("estimate: topic 'updates', every locale: 5 (3 en + 2 ko), test devices excluded",
    r.status === 200 && r.data.total === 5 && r.data.by_locale.en === 3 && r.data.by_locale.ko === 2, r.data);
  r = await admin(envC, { action: "campaign_create", title: "Emoji and updates", url: "/", topics: ["updates", "emoji"], locales: ["ko", "id"], ttl: 3600, urgency: "high" });
  const cB = r.data.campaign.id;
  r = await admin(envC, { action: "campaign_estimate", id: cB });
  t("estimate: ANY of two topics, locales ko+id: 4", r.data.total === 4 && r.data.by_locale.ko === 2 && r.data.by_locale.id === 2, r.data);
  r = await admin(envC, { action: "campaign_create", title: "Byeol giho", url: "/ko/library/byeol-giho/", topics: ["c:ko/library/byeol-giho"] });
  const cC = r.data.campaign.id;
  r = await admin(envC, { action: "campaign_estimate", id: cC });
  t("estimate: a collection topic reaches its followers only (2)", r.data.total === 2 && r.data.by_locale.ko === 2, r.data);
  r = await admin(envC, { action: "campaign_create", title: "x", url: "https://evil.example/", topics: ["updates"] });
  t("campaign_create: an absolute URL 400", r.status === 400 && r.data.error === "bad_url", r);
  r = await admin(envC, { action: "campaign_get", id: cA });
  t("campaign_get: remaining 5, pending 0, deferred 0", r.status === 200 && r.data.remaining === 5 && r.data.pending === 0 && r.data.deferred === 0, r.data);
  r = await admin(envC, { action: "campaign_get", id: "cmp_zzzzzzzzzz" });
  t("campaign_get: unknown id 404", r.status === 404, r);

  const envOff = makeEnv(camp.db, { PUSH_SENDING: "off" });
  const envUnset = makeEnv(camp.db);
  delete envUnset.PUSH_SENDING;
  r = await admin(envOff, { action: "campaign_send", id: cA });
  t("send refused (423) when PUSH_SENDING is not \"on\"", r.status === 423 && r.data.error === "sending_disabled", r);
  r = await admin(envUnset, { action: "campaign_send", id: cA });
  t("send refused (423) when PUSH_SENDING is unset", r.status === 423 && r.data.error === "sending_disabled", r);
  r = await admin(envC, { action: "campaign_send", id: cA });
  t("send refused (423) while the campaign is a draft", r.status === 423 && r.data.error === "bad_status" && r.data.status === "draft", r);
  t("nothing reached a push service yet", pushLog.length === 0, pushLog.length);

  r = await admin(envOff, { action: "campaign_test", id: cA });
  t("test send works with PUSH_SENDING off: 2 devices, 2 sent", r.status === 200 && r.data.devices === 2 && r.data.sent === 2, r);
  t("test send reached only the test devices", pushLog.length === 2 && pushLog.every((x) => pop.test.some((d) => d.endpoint === x.endpoint)), pushLog.map((x) => x.endpoint));
  const testPayload = await openPush(pushLog[0]);
  t("test send: the device decrypts {v,t,b,u,c,g}", show(testPayload) ===
    show({ v: 1, t: "Fresh updates", b: "What changed this week", u: "/updates/", c: cA, g: "utg-" + cA }), testPayload);
  t("test send writes no delivery rows", one(camp.sql, "SELECT COUNT(*) AS n FROM push_deliveries").n === 0);
  r = await admin(envC, { action: "campaign_get", id: cA });
  t("test send records test_sent_at", !!r.data.campaign.test_sent_at, r.data.campaign);

  r = await admin(envC, { action: "campaign_approve", id: cA });
  t("approve: draft -> approved, no warning after a test send", r.status === 200 && r.data.campaign.status === "approved" && !r.data.warning, r);
  r = await admin(envC, { action: "campaign_approve", id: cA });
  t("approve twice: 409", r.status === 409 && r.data.error === "bad_status", r);
  r = await admin(envC, { action: "pause" });
  r = await admin(envC, { action: "campaign_send", id: cA });
  t("send refused (423) while paused", r.status === 423 && r.data.error === "paused", r);
  r = await admin(envC, { action: "resume" });
  r = await admin(envC, { action: "campaign_send", id: cA, limit: LIMITS.sendBatchMax + 1 });
  t("send: a batch over " + LIMITS.sendBatchMax + " 400", r.status === 400 && r.data.error === "bad_limit", r);

  pushLog.length = 0;
  let rounds = 0;
  let last = await admin(envC, { action: "campaign_send", id: cA, limit: 2 });
  rounds++;
  // The owner halts a campaign that is already sending by setting
  // PUSH_SENDING to anything but "on": the next batch reaches no device, and
  // the campaign carries on from where it stopped once sending is on again.
  const sentBeforeHalt = pushLog.length;
  r = await admin(envOff, { action: "campaign_send", id: cA, limit: 2 });
  const rUnset = await admin(envUnset, { action: "campaign_send", id: cA, limit: 2 });
  t("halt while sending: PUSH_SENDING off or unset refuses the next batch (423 sending_disabled)",
    r.status === 423 && r.data.error === "sending_disabled" && rUnset.status === 423 && rUnset.data.error === "sending_disabled", [r, rUnset]);
  t("halt while sending: no device reached while sending is off", sentBeforeHalt === 2 && pushLog.length === sentBeforeHalt, [sentBeforeHalt, pushLog.length]);
  r = await admin(envC, { action: "campaign_get", id: cA });
  t("halt while sending: the campaign stays sending, its other targets untouched", r.data.campaign.status === "sending" && r.data.campaign.sent === 2, r.data);
  while (last.status === 200 && !last.data.done && rounds < 10) {
    last = await admin(envC, { action: "campaign_send", id: cA, limit: 2 });
    rounds++;
  }
  t("send: batches of 2 until done (3 calls for 5 targets)", last.status === 200 && last.data.done === true && rounds === 3, { rounds, last: last.data });
  const targetsA = pop.en.concat(pop.ko);
  const hitsA = countBy(pushLog);
  t("send: every target exactly once", pushLog.length === 5 && targetsA.every((d) => hitsA[d.endpoint] === 1), hitsA);
  t("send: test devices and other topics never reached", !pushLog.some((x) => pop.test.concat(pop.id, pop.de).some((d) => d.endpoint === x.endpoint)));
  r = await admin(envC, { action: "campaign_get", id: cA });
  t("campaign: status sent, counters sent=5", r.data.campaign.status === "sent" && r.data.campaign.sent === 5 && r.data.campaign.failed === 0 && !!r.data.campaign.finished_at, r.data.campaign);
  const topicA = await campaignTopic(cA);
  let wireOk = true;
  let wireDetail = null;
  for (const rec of pushLog) {
    const h = rec.headers;
    const p = parseVapid(h.authorization);
    const body = await openPush(rec);
    const ok = h["content-encoding"] === "aes128gcm" && h["content-type"] === "application/octet-stream" && h.ttl === "86400" &&
      h.urgency === "normal" && h.topic === topicA && /^[A-Za-z0-9_-]{32}$/.test(h.topic) && rec.init.redirect === "manual" &&
      p && p.k === vk.publicKey && p.claims.aud === new URL(rec.endpoint).origin && p.claims.sub === SUBJECT && (await verifyVapid(p)) &&
      body.c === cA && body.u === "/updates/" && body.g === "utg-" + cA;
    if (!ok && wireOk) { wireOk = false; wireDetail = { h, body }; }
  }
  t("on the wire: aes128gcm, octet-stream, TTL, Urgency, a 32-character Topic, redirect manual, a VAPID token for that service, a payload the device opens", wireOk, wireDetail);
  r = await admin(envC, { action: "campaign_send", id: cA });
  t("send after done: 423 (status sent)", r.status === 423 && r.data.status === "sent", r);

  // ── clicks ────────────────────────────────────────────────────────
  r = await call(envC, { action: "click", c: cA }, { ip: nextIp() });
  t("click: 204", r.status === 204 && r.data === null, r);
  r = await call(envC, { action: "click", c: "cmp_zzzzzzzzzz" }, { ip: nextIp() });
  r = await call(envC, { action: "click", c: cB }, { ip: nextIp() });
  r = await admin(envC, { action: "campaign_list" });
  const byId = Object.fromEntries(r.data.campaigns.map((c) => [c.id, c]));
  t("click: counted once on the sent campaign, not on one that never started, no row for an unknown id",
    byId[cA].clicks === 1 && byId[cB].clicks === 0 && !byId.cmp_zzzzzzzzzz &&
    one(camp.sql, "SELECT COUNT(*) AS n FROM push_campaigns").n === 3, Object.values(byId).map((c) => [c.id, c.clicks]));
  r = await call(envC, { action: "click", c: "../x" }, { ip: nextIp() });
  t("click: a malformed id 400", r.status === 400 && r.data.error === "bad_campaign", r);
  r = await call(envC, { action: "click", c: cA }, { origin: "https://evil.example" });
  t("click: from another origin 403", r.status === 403, r);
  {
    // A rate-limit row is written for each campaign a visitor clicks, so an
    // id nobody issued, or one that has not started, must not get one.
    const ipK = nextIp();
    const clickRows = () => one(camp.sql, "SELECT COUNT(*) AS n FROM push_limits WHERE kind LIKE 'click:%'").n;
    const allRows = () => one(camp.sql, "SELECT COUNT(*) AS n FROM push_limits").n;
    const [rowsBefore, clicksBefore] = [allRows(), clickRows()];
    const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
    const randomId = () => "cmp_" + Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => BASE32[b & 31]).join("");
    let all204 = true;
    for (let i = 0; i < 6; i++) all204 = (await call(envC, { action: "click", c: randomId() }, { ip: ipK })).status === 204 && all204;
    all204 = (await call(envC, { action: "click", c: cC }, { ip: ipK })).status === 204 && all204; // a draft
    t("click: ids nobody issued, and a draft, write no per-campaign row (only the visitor's one daily allowance)", all204 &&
      clickRows() === clicksBefore && allRows() === rowsBefore + 1, { rows: allRows() - rowsBefore, clickRows: clickRows() - clicksBefore });
    r = await call(envC, { action: "click", c: cA }, { ip: ipK });
    t("click: a campaign that has started still gets its one row per visitor a day", r.status === 204 && clickRows() === clicksBefore + 1);
  }

  // ── cancel ────────────────────────────────────────────────────────
  r = await admin(envC, { action: "campaign_approve", id: cB });
  t("approve without a test send: allowed, with a warning", r.status === 200 && r.data.warning === "not_tested", r);
  r = await admin(envC, { action: "campaign_cancel", id: cB });
  t("cancel an approved campaign", r.status === 200 && r.data.campaign.status === "cancelled", r);
  r = await admin(envC, { action: "campaign_send", id: cB });
  t("send a cancelled campaign: 423", r.status === 423 && r.data.status === "cancelled", r);
  r = await admin(envC, { action: "campaign_cancel", id: cA });
  t("cancel a sent campaign: 409", r.status === 409, r);

  // ── stats ─────────────────────────────────────────────────────────
  r = await admin(envC, { action: "stats" });
  t("stats: 8 active, 2 test, by locale/topic/host, campaigns", r.status === 200 && r.data.subscriptions.active === 8 && r.data.subscriptions.test === 2 &&
    r.data.by_locale.en === 3 && r.data.by_topic.updates === 5 && r.data.by_host["*.notify.windows.com"] === 1 &&
    r.data.by_host["fcm.googleapis.com"] === 3 && r.data.campaigns.sent === 1 && r.data.paused === false && r.data.sending_enabled === true, r.data);

  // ── two senders at once: nobody gets the campaign twice ──────────
  async function race(label, opts) {
    let waiting = 0;
    let release;
    const gate = new Promise((res) => { release = res; });
    let armed = true;
    const hold = async (sql) => {
      if (!armed || !sql.startsWith("SELECT s.id, s.endpoint")) return;
      waiting++;
      if (waiting === 2) { armed = false; release(); }
      await gate; // both senders have read the same unclaimed targets
    };
    const fx = freshDb(Object.assign({ hold }, opts));
    const e = makeEnv(fx.db);
    const ds = [];
    for (let i = 0; i < 12; i++) ds.push(await enroll(e, ["fcm", "mozilla", "apple", "wns", "chrome", "fcm"][i % 6], ["updates"], "en"));
    const created = await admin(e, { action: "campaign_create", title: "Race", url: "/", topics: ["updates"] });
    await admin(e, { action: "campaign_approve", id: created.data.campaign.id });
    pushLog.length = 0;
    const [a, b] = await Promise.all([
      admin(e, { action: "campaign_send", id: created.data.campaign.id, limit: 40 }),
      admin(e, { action: "campaign_send", id: created.data.campaign.id, limit: 40 })
    ]);
    const hits = countBy(pushLog);
    t(label + ": both senders read the same 12 targets", waiting === 2, waiting);
    t(label + ": every target received the campaign exactly once", pushLog.length === 12 && ds.every((d) => hits[d.endpoint] === 1),
      { requests: pushLog.length, a: a.data, b: b.data });
    t(label + ": the claims split the work (sent " + a.data.sent + " + " + b.data.sent + ")", a.data.sent + b.data.sent === 12, [a.data, b.data]);
    t(label + ": the campaign finished as sent", one(fx.sql, "SELECT status FROM push_campaigns").status === "sent");
    // Both counted the 12 they read; the day's budget keeps only the deliveries made.
    const counter = Number((one(fx.sql, "SELECT value FROM push_settings WHERE key = ?", "deliveries:" + today()) || {}).value);
    const made = one(fx.sql, "SELECT COUNT(*) AS n FROM push_deliveries").n;
    t(label + ": the day's delivery count is the " + made + " deliveries made, not the targets both senders read", made === 12 && counter === made,
      { counter, made });
    t(label + ": each sender's daily_left is its budget less what it claimed itself",
      [a, b].every((sender) => sender.data.daily_left === LIMITS.dailyDeliveriesDefault - sender.data.claimed), [a.data, b.data]);
    // The store alone, without the HTTP layer: two claims at once.
    const fy = freshDb(opts);
    const e2 = makeEnv(fy.db);
    for (let i = 0; i < 6; i++) await enroll(e2, "fcm", ["updates"], "en");
    const c2 = (await admin(e2, { action: "campaign_create", title: "Race 2", url: "/", topics: ["updates"] })).data.campaign.id;
    const campaign = await getCampaign(fy.db, c2);
    const count = { countKey: "deliveries:race" };
    const both = await Promise.all([claimBatch(fy.db, campaign, 40, "2026-12-08T00:00:00.000Z", count), claimBatch(fy.db, campaign, 40, "2026-12-08T00:00:00.000Z", count)]);
    const [x, y] = both.map((res) => res.claimed);
    const overlap = x.filter((s) => y.some((u) => u.id === s.id)).length;
    t(label + ": claimBatch twice at once: 6 claimed in total, none by both", x.length + y.length === 6 && overlap === 0, { x: x.length, y: y.length, overlap });
    const raced = Number((one(fy.sql, "SELECT value FROM push_settings WHERE key = ?", count.countKey) || {}).value);
    t(label + ": claimBatch twice at once: the counter holds the 6 claimed and each call's `counted` is its own claims",
      raced === 6 && both.every((res) => res.counted === res.claimed.length), { counter: raced, counted: both.map((res) => res.counted) });
    // A partial split, then the deferred path: one claim reads 6 of 10 targets and the other all 10,
    // then both read the same 4 due deferred rows. Each call that lost a target gives it back, once.
    let corrections = 0;
    const fz = freshDb(Object.assign({ seen: (sql) => { if (sql.startsWith("UPDATE push_settings SET value = CAST(value AS INTEGER) -")) corrections++; } }, opts));
    const e3 = makeEnv(fz.db);
    for (let i = 0; i < 10; i++) await enroll(e3, "fcm", ["updates"], "en");
    const c3 = (await admin(e3, { action: "campaign_create", title: "Race 3", url: "/", topics: ["updates"] })).data.campaign.id;
    const counterOf = (key) => Number((one(fz.sql, "SELECT value FROM push_settings WHERE key = ?", key) || {}).value);
    const fresh3 = await getCampaign(fz.db, c3);
    const split = await Promise.all([claimBatch(fz.db, fresh3, 6, "2026-12-08T00:00:00.000Z", { countKey: "deliveries:split" }),
      claimBatch(fz.db, fresh3, 10, "2026-12-08T00:00:00.000Z", { countKey: "deliveries:split" })]);
    t(label + ": claims of 6 and 10 at once: the counter holds the 10 claimed, given back once by the call that lost 6",
      split[0].claimed.length === 6 && split[1].claimed.length === 4 && counterOf("deliveries:split") === 10 &&
      split.every((res) => res.counted === res.claimed.length) && corrections === 1,
      { claimed: split.map((res) => res.claimed.length), counter: counterOf("deliveries:split"), corrections });
    fz.sql.prepare("UPDATE push_deliveries SET status = 'deferred', retry_at = '2026-12-08T00:00:00.000Z' WHERE rowid IN " +
      "(SELECT rowid FROM push_deliveries WHERE campaign_id = ? LIMIT 4)").run(c3);
    const due3 = await getCampaign(fz.db, c3);
    const retried = await Promise.all([claimBatch(fz.db, due3, 10, "2026-12-08T00:00:01.000Z", { countKey: "deliveries:due" }),
      claimBatch(fz.db, due3, 10, "2026-12-08T00:00:01.000Z", { countKey: "deliveries:due" })]);
    t(label + ": two claims of the same 4 due rows: the counter holds the 4 claimed",
      retried[0].claimed.length + retried[1].claimed.length === 4 && counterOf("deliveries:due") === 4 &&
      retried.every((res) => res.counted === res.claimed.length) && corrections === 2,
      { claimed: retried.map((res) => res.claimed.length), counter: counterOf("deliveries:due"), corrections });
  }
  await race("concurrent sends (D1 batch)", { batch: true });
  await race("concurrent sends (statement by statement)", { batch: false });

  // ── 410 gone, 429 back-off, 5xx retirement, redirects ─────────────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const goneDev = await enroll(e, "fcm", ["updates"], "en");
    const okDev = await enroll(e, "mozilla", ["updates"], "en");
    plans.set(goneDev.endpoint, () => 410);
    const id = (await admin(e, { action: "campaign_create", title: "Gone", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    r = await admin(e, { action: "campaign_send", id });
    plans.delete(goneDev.endpoint);
    t("410: counted as gone, the other delivered", r.status === 200 && r.data.gone === 1 && r.data.sent === 1 && r.data.done === true, r.data);
    const gr = one(fx.sql, "SELECT * FROM push_subscriptions WHERE id = ?", goneDev.id);
    t("410: marked gone and endpoint and both keys wiped", gr.status === "gone" && gr.endpoint === "" && gr.p256dh === "" && gr.auth === "", gr);
    t("410: its topics dropped", one(fx.sql, "SELECT COUNT(*) AS n FROM push_topics WHERE subscription_id = ?", goneDev.id).n === 0);
    r = await call(e, Object.assign({ action: "status" }, owner(goneDev)), { ip: nextIp() });
    t("410: the device is told it is not subscribed", r.status === 200 && r.data.subscribed === false && r.data.status === "gone", r);
    r = await call(e, subscribeBody(goneDev), { ip: nextIp() });
    t("410: re-subscribing reactivates the row with its keys", r.status === 200 && r.data.reactivated === true &&
      one(fx.sql, "SELECT status, auth FROM push_subscriptions WHERE id = ?", goneDev.id).auth === goneDev.authB64, r);
    r = await call(e, Object.assign({ action: "unsubscribe" }, owner(okDev)), { ip: nextIp() });

    // cleanup: an emptied row older than 30 days, deliveries older than 180, old rate-limit days
    fx.sql.prepare("UPDATE push_subscriptions SET status = 'gone', endpoint = '', p256dh = '', auth = '', updated_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 40 * 86400000).toISOString(), goneDev.id);
    const longAgo = new Date(Date.now() - 200 * 86400000).toISOString();
    fx.sql.prepare("INSERT INTO push_campaigns (id, title, url, topics, locales, ttl, urgency, status, created_at, finished_at) " +
      "VALUES ('cmp_oldoldoldo', 'Old', '/', '[\"updates\"]', '[]', 60, 'normal', 'sent', ?, ?)").run(longAgo, longAgo);
    fx.sql.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES ('cmp_oldoldoldo', 'x', 'sent', ?)").run(longAgo);
    // drafted long ago and still sending: its old deferred row is a claim it needs
    fx.sql.prepare("INSERT INTO push_campaigns (id, title, url, topics, locales, ttl, urgency, status, created_at) " +
      "VALUES ('cmp_slowslowsl', 'Slow', '/', '[\"updates\"]', '[]', 60, 'normal', 'sending', ?)").run(longAgo);
    fx.sql.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at, attempts, retry_at) " +
      "VALUES ('cmp_slowslowsl', 'x', 'deferred', ?, 1, ?)").run(longAgo, longAgo);
    fx.sql.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('v', '2026-01-01', 'status', 3)").run();
    r = await admin(e, { action: "cleanup" });
    t("cleanup: old gone row, old delivery and old rate-limit day removed", r.status === 200 && r.data.gone_deleted === 1 &&
      r.data.deliveries_deleted === 1 && r.data.limits_deleted === 1, r.data);
    t("cleanup: a campaign still sending keeps its delivery rows, however old they are",
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_deliveries WHERE campaign_id = 'cmp_slowslowsl'").n === 1);
  }
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const ds = [];
    for (let i = 0; i < 12; i++) ds.push(await enroll(e, "fcm", ["updates"], "en"));
    const id = (await admin(e, { action: "campaign_create", title: "Slow down", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    pushLog.length = 0;
    throttleAll = true;
    r = await admin(e, { action: "campaign_send", id, limit: 40 });
    throttleAll = false;
    t("429: no request to that push service starts after its first 429 (6 in flight, not 12)", pushLog.length === 6, pushLog.length);
    t("429: retry_after from Retry-After, not done, nothing counted sent", r.status === 200 && r.data.retry_after === 120 &&
      r.data.done === false && r.data.rate_limited === 6 && r.data.released === 12 && r.data.sent === 0, r.data);
    t("429: every claim kept, deferred until Retry-After has passed", r.data.in_flight === false && r.data.waiting === true &&
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_deliveries WHERE status = 'deferred' AND retry_at > ?", new Date().toISOString()).n === 12, r.data);
    pushLog.length = 0;
    r = await admin(e, { action: "campaign_send", id, limit: 40 });
    t("429: before then a send asks nobody and says how long is left", pushLog.length === 0 && r.data.claimed === 0 && r.data.done === false &&
      r.data.retry_after > 100 && r.data.retry_after <= 120, r.data);
    fx.sql.prepare("UPDATE push_deliveries SET retry_at = ? WHERE status = 'deferred'").run(new Date(Date.now() - 1000).toISOString());
    r = await admin(e, { action: "campaign_send", id, limit: 40 });
    const hits = countBy(pushLog);
    t("429: once it has passed, the next send delivers all 12, each once", r.data.done === true && r.data.sent === 12 && pushLog.length === 12 && ds.every((d) => hits[d.endpoint] === 1), r.data);
  }
  {
    const fx = freshDb();
    const e = makeEnv(fx.db, { PUSH_SENDING: "off" });
    const flaky = await enroll(e, "mozilla", ["updates"], "en");
    const refused = await enroll(e, "apple", ["updates"], "en");
    const moved = await enroll(e, "fcm", ["updates"], "en");
    for (const d of [flaky, refused, moved]) await admin(e, { action: "mark_test", id: d.id });
    plans.set(flaky.endpoint, () => 503);
    plans.set(refused.endpoint, () => ({ status: 403, body: '{"reason":"BadJwtToken"}' }));
    plans.set(moved.endpoint, () => ({ status: 301, headers: { location: "https://evil.example/collect" } }));
    const id = (await admin(e, { action: "campaign_create", title: "Flaky", url: "/", topics: ["updates"] })).data.campaign.id;
    pushLog.length = 0;
    let results = null;
    for (let i = 1; i <= LIMITS.failuresToGone; i++) {
      r = await admin(e, { action: "campaign_test", id });
      if (i === 1) results = r.data.results;
      if (i === LIMITS.failuresToGone - 1) {
        t("5xx: still active after " + i + " failures in a row", one(fx.sql, "SELECT status, failure_count FROM push_subscriptions WHERE id = ?", flaky.id).failure_count === i);
      }
    }
    const fr = one(fx.sql, "SELECT * FROM push_subscriptions WHERE id = ?", flaky.id);
    t("5xx: retired after " + LIMITS.failuresToGone + " failures in a row, keys wiped", fr.status === "gone" && fr.endpoint === "" && fr.auth === "", fr);
    const rr = one(fx.sql, "SELECT status, failure_count, refused_count, last_status FROM push_subscriptions WHERE id = ?", refused.id);
    t("403 while that push service has taken none of our messages: never counts against the subscription (it may be our token)",
      rr.status === "active" && rr.failure_count === 0, rr);
    t("403: still recorded on the row: refused " + LIMITS.failuresToGone + " times in a row, last status 403",
      rr.refused_count === LIMITS.failuresToGone && rr.last_status === 403, rr);
    t("403: the push service's reason is reported (BadJwtToken), and only an 8-character id",
      results.some((x) => x.reason === "BadJwtToken" && x.status === 403 && x.id === refused.id.slice(0, 8)), results);
    t("3xx: reported as a failed redirect", results.some((x) => x.reason === "redirect" && x.status === 301), results);
    t("3xx: the redirect is never followed (no request to its Location)", !pushLog.some((x) => x.endpoint.includes("evil.example")) &&
      pushLog.every((x) => x.init.redirect === "manual"));
    plans.clear();
  }

  // ── refused push hosts are counted for the owner, by hostname ────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const probe = await device("fcm");
    const refused = (endpoint) => Object.assign(subscribeBody(probe), { subscription: { endpoint, keys: probe.sub.keys } });
    const ipR = nextIp();
    for (let i = 0; i < 5; i++) r = await call(e, refused("https://push.newvendor.example/push/abc123"), { ip: ipR });
    t("refused host: still 400 endpoint_not_allowed", r.status === 400 && r.data.error === "endpoint_not_allowed", r);
    await call(e, refused("https://jmt18.google.com/fcm/send/abc123"), { ip: nextIp() });
    await call(e, refused("https://169.254.169.254/latest/meta-data/"), { ip: nextIp() });
    r = await admin(e, { action: "stats" });
    t("stats: refused hosts by name, at most " + LIMITS.rejectedHostNotesPerDay + " a visitor a day, no IP literal",
      show(r.data.rejected_hosts_7d) === '[{"host":"push.newvendor.example","count":3},{"host":"jmt18.google.com","count":1}]', r.data.rejected_hosts_7d);
    t("refused hosts: nothing stored as a subscription", one(fx.sql, "SELECT COUNT(*) AS n FROM push_subscriptions").n === 0);
    const hostCount = (host) => (one(fx.sql, "SELECT count FROM push_rejected_hosts WHERE host = ?", host) || { count: null }).count;
    for (let i = 0; i < 5; i++) await call(e, refused("https://push.other-vendor.example/p"), { ip: "2001:db8:5e:1::" + (i + 1) });
    t("refused hosts: noted at most " + LIMITS.rejectedHostNotesPerDay + " times for one IPv6 /64, whatever address it uses",
      hostCount("push.other-vendor.example") === LIMITS.rejectedHostNotesPerDay, hostCount("push.other-vendor.example"));
    for (let i = 0; i < LIMITS.rejectedHostsPerDay + 5; i++) await call(e, refused("https://h" + i + ".example/x"), { ip: nextIp() });
    t("refused hosts: at most " + LIMITS.rejectedHostsPerDay + " distinct hosts recorded a day",
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_rejected_hosts").n === LIMITS.rejectedHostsPerDay);
    // Once the day's distinct hosts have run out, a host already recorded
    // still counts: filling the table must not freeze the real signal.
    const was = hostCount("push.newvendor.example");
    for (let i = 0; i < 4; i++) await call(e, refused("https://push.newvendor.example/push/later" + i), { ip: nextIp() });
    t("refused hosts: a host recorded before the table filled keeps counting (" + was + " -> " + (was + 4) + ")",
      hostCount("push.newvendor.example") === was + 4, hostCount("push.newvendor.example"));
    t("refused hosts: a new host is still not added once the table is full", hostCount("late.example") === null &&
      (await call(e, refused("https://late.example/x"), { ip: nextIp() })).status === 400 && hostCount("late.example") === null);
    t("the log records the refusal, never the refused host or its URL", logged.some((l) => l.includes('"error":"endpoint_not_allowed"')) &&
      !logged.some((l) => l.includes("newvendor") || l.includes("jmt18") || l.includes("/push/abc123") || l.includes("169.254") || l.includes("meta-data")));
    // Junk can fill the day's host list; what comes after is counted by its
    // parent domain, in a capped table with places kept for the known services.
    const parentCount = (parent) => (one(fx.sql, "SELECT count FROM push_rejected_parents WHERE parent = ?", parent) || { count: null }).count;
    const parents = () => one(fx.sql, "SELECT COUNT(*) AS n FROM push_rejected_parents").n;
    t("refused hosts: once the list is full, a new host is counted under its parent domain", parentCount("*.late.example") === 1, parents());
    const room = LIMITS.rejectedParentsPerDay - PUSH_PARENTS.length;
    for (let i = 0; parents() < room && i < 100; i++) await call(e, refused("https://x.junk" + i + ".example/x"), { ip: nextIp() });
    await call(e, refused("https://x.onemore.example/x"), { ip: nextIp() });
    t("refused hosts: at most " + room + " parent domains a day for hosts outside the known services", parents() === room &&
      parentCount("*.onemore.example") === null, parents());
    for (let i = 0; i < 3; i++) await call(e, refused("https://fcm" + (i + 2) + ".googleapis.com/fcm/send/x"), { ip: nextIp() });
    await call(e, refused("https://web2.push.apple.example.com/x"), { ip: nextIp() });
    t("refused hosts: a crowded-out host under a known service's domain still shows (*.googleapis.com: 3), a lookalike elsewhere does not",
      parentCount("*.googleapis.com") === 3 && parentCount("*.example.com") === null && parents() <= LIMITS.rejectedParentsPerDay,
      { googleapis: parentCount("*.googleapis.com"), parents: parents() });
    r = await admin(e, { action: "stats" });
    t("stats: rejected_parents_7d lists it, at most " + LIMITS.rejectedParentsPerDay, r.status === 200 &&
      r.data.rejected_parents_7d.some((x) => x.parent === "*.googleapis.com" && x.count === 3) &&
      r.data.rejected_parents_7d.length <= LIMITS.rejectedParentsPerDay, r.data.rejected_parents_7d);
    t("the log never names a refused host's parent domain either", !logged.some((l) => l.includes("googleapis.com\"") || l.includes("junk") ||
      l.includes("onemore") || l.includes("late.example")));
    fx.sql.prepare("INSERT INTO push_rejected_hosts (day, host, count) VALUES ('2026-01-01', 'old.example', 1)").run();
    fx.sql.prepare("INSERT INTO push_rejected_parents (day, parent, count) VALUES ('2026-01-01', '*.old.example', 1)").run();
    r = await admin(e, { action: "cleanup" });
    t("cleanup: refused-host and parent-domain counts older than 30 days removed", r.status === 200 && r.data.rejected_hosts_deleted === 1 &&
      r.data.rejected_parents_deleted === 1, r.data);
  }

  // ── the host is checked again right before every fetch ────────────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const fine = await enroll(e, "fcm", ["updates"], "en");
    const smuggledId = "f".repeat(64);
    const now = new Date().toISOString();
    fx.sql.prepare("INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, host, locale, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'en', 'active', ?, ?)")
      .run(smuggledId, "https://169.254.169.254/latest/meta-data/", fine.p256dh, fine.authB64, "169.254.169.254", now, now);
    fx.sql.prepare("INSERT INTO push_topics (subscription_id, topic) VALUES (?, 'updates')").run(smuggledId);
    const id = (await admin(e, { action: "campaign_create", title: "Smuggled", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    pushLog.length = 0;
    r = await admin(e, { action: "campaign_send", id });
    t("a row written straight into D1 with a non-push endpoint is never fetched", pushLog.length === 1 && pushLog[0].endpoint === fine.endpoint &&
      r.data.reasons.host_not_allowed === 1, { log: pushLog.map((x) => x.endpoint), data: r.data });
    const p = buildPayload({ id: "cmp_aaaaaaaaaa", title: "x", body: "", url: "/" }).value;
    for (const endpoint of ["https://169.254.169.254/x", "http://fcm.googleapis.com/fcm/send/x", "https://fcm.googleapis.com.evil.example/x",
      "HTTPS://FCM.GOOGLEAPIS.COM/fcm/send/x", "https://evilfcm.googleapis.com/x"]) {
      let called = false;
      const res = await sendOne({
        sub: { id: "x", endpoint, p256dh: fine.p256dh, auth: fine.authB64 }, payloadBytes: p,
        campaign: { id: "cmp_aaaaaaaaaa", ttl: 60, urgency: "normal" }, keys, subject: SUBJECT,
        fetchImpl: () => { called = true; return new Response(null, { status: 201 }); }
      });
      t("sendOne refuses before any fetch: " + endpoint, !called && res.outcome === "failed" && res.reason === "host_not_allowed", res);
    }

    // A wrong VAPID pair is caught before anything is claimed or sent.
    const id2 = (await admin(e, { action: "campaign_create", title: "Bad keys", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id: id2 });
    const envBad = makeEnv(fx.db, { VAPID_PRIVATE_JWK: JSON.stringify(other.privateJwk) });
    pushLog.length = 0;
    r = await admin(envBad, { action: "campaign_send", id: id2 });
    t("mismatched VAPID keys: 503 vapid_key_mismatch, nothing claimed or sent", r.status === 503 && r.data.error === "vapid_key_mismatch" &&
      pushLog.length === 0 && one(fx.sql, "SELECT COUNT(*) AS n FROM push_deliveries WHERE campaign_id = ?", id2).n === 0, r);
    r = await admin(envBad, { action: "vapid_public" });
    t("vapid_public: reports the mismatch", r.status === 200 && r.data.valid === false && r.data.error === "vapid_key_mismatch", r.data);
    r = await admin(e, { action: "vapid_public" });
    t("vapid_public: the configured public key, valid", r.status === 200 && r.data.valid === true && r.data.publicKey === vk.publicKey, r.data);
    const envNoSubject = makeEnv(fx.db);
    delete envNoSubject.VAPID_SUBJECT;
    r = await admin(envNoSubject, { action: "campaign_test", id: id2 });
    t("no VAPID_SUBJECT: 503 vapid_not_configured", r.status === 503 && r.data.error === "vapid_not_configured", r);
    const a1 = "aaaaaaaaaaaa" + "0".repeat(52);
    const a2 = "aaaaaaaaaaaa" + "1".repeat(52);
    for (const sid of [a1, a2]) {
      fx.sql.prepare("INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, host, locale, status) VALUES (?, 'x', 'x', 'x', 'x', 'en', 'active')").run(sid);
    }
    r = await admin(e, { action: "mark_test", id_prefix: "aaaaaaaaaaaa" });
    t("mark_test: a prefix that matches two devices 409", r.status === 409 && r.data.error === "ambiguous", r);
  }
  // ── one IPv6 /64 is one visitor; one network takes only a share ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    let firstRefused = null;
    for (let i = 0; i <= LIMITS.subscribePerDay; i++) {
      const res = await call(e, subscribeBody(await device("fcm")), { ip: "2001:db8:77:1::" + (i + 1).toString(16) });
      if (res.status !== 201) { firstRefused = { i, status: res.status, error: res.data && res.data.error }; break; }
    }
    t("rate limit: " + (LIMITS.subscribePerDay + 1) + " addresses of one IPv6 /64 are one visitor (subscribe " + (LIMITS.subscribePerDay + 1) + " is 429)",
      firstRefused && firstRefused.i === LIMITS.subscribePerDay && firstRefused.status === 429 && firstRefused.error === "rate_limited", firstRefused);
    r = await call(e, subscribeBody(await device("fcm")), { ip: "2001:db8:77:2::1" });
    t("rate limit: the next /64 is another visitor", r.status === 201, r);
    const v64 = await visitorId("v6:2001:db8:77:1::/64", today(), SALT);
    const counted = one(fx.sql, "SELECT count FROM push_limits WHERE visitor = ? AND kind = 'subscribe'", v64);
    t("rate limit: one counter for the whole /64, keyed SHA-256(/64 | day | PUSH_VISITOR_SALT)", counted && counted.count === LIMITS.subscribePerDay, counted);
    const withToken = await visitorId("v6:2001:db8:77:1::/64", today(), SECRET);
    const perAddress = await visitorId("2001:db8:77:1::1", today(), SECRET);
    t("rate limit: the admin token the owner's shell holds cannot recompute a stored hash",
      !one(fx.sql, "SELECT 1 AS x FROM push_limits WHERE visitor IN (?, ?)", withToken, perAddress));
    // AS64500 is one short of its share of the day's new subscriptions.
    const net = await visitorId(clientKeys("2001:db8:88:1::1", 64500).network, today(), SALT);
    fx.sql.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES (?, ?, 'new_subscription', ?)")
      .run(net, today(), LIMITS.newSubscriptionsPerNetworkPerDay - 1);
    const lastOfShare = await device("apple");
    r = await call(e, subscribeBody(lastOfShare), { ip: "2001:db8:88:1::1", asn: 64500 });
    const r2 = await call(e, subscribeBody(await device("apple")), { ip: "198.18.0.9", asn: 64500 });
    const r3 = await call(e, subscribeBody(await device("apple")), { ip: "2001:db8:88:1::2", asn: 64501 });
    const r4 = await call(e, subscribeBody(lastOfShare), { ip: "2001:db8:88:3::1", asn: 64500 });
    t("network share: the network's " + LIMITS.newSubscriptionsPerNetworkPerDay + "th new subscription is taken, the next (another address, same AS) refused, 429 network_cap",
      r.status === 201 && r2.status === 429 && r2.data.error === "network_cap", [r.status, r2.status, r2.data]);
    t("network share: another network is still served", r3.status === 201, r3);
    t("network share: a subscription that already exists can still re-subscribe from the capped network", r4.status === 200, r4);
    // Pseudo IPv4 (overwrite): the real IPv6 address is read, and only then.
    const ipv6 = "2001:db8:99:1::5";
    for (let i = 0; i < 2; i++) {
      await call(e, Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: "240.10.0." + (i + 1), headers: { "cf-connecting-ipv6": ipv6 } });
    }
    const p64 = await visitorId("v6:2001:db8:99:1::/64", today(), SALT);
    t("Pseudo IPv4: behind a class E stand-in, CF-Connecting-IPv6 names the visitor",
      (one(fx.sql, "SELECT count FROM push_limits WHERE visitor = ? AND kind = 'status'", p64) || {}).count === 2);
    await call(e, Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: "198.18.7.7", headers: { "cf-connecting-ipv6": "2001:db8:99:2::1" } });
    t("Pseudo IPv4: next to a real address, a CF-Connecting-IPv6 header is ignored",
      !one(fx.sql, "SELECT 1 AS x FROM push_limits WHERE visitor = ?", await visitorId("v6:2001:db8:99:2::/64", today(), SALT)) &&
      !!one(fx.sql, "SELECT 1 AS x FROM push_limits WHERE visitor = ?", await visitorId("v4:198.18.7.7", today(), SALT)));
  }

  // ── clicks: once per visitor per campaign, never more than delivered ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    for (let i = 0; i < 3; i++) await enroll(e, "fcm", ["updates"], "en");
    const id = (await admin(e, { action: "campaign_create", title: "Clicks", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    r = await admin(e, { action: "campaign_send", id });
    t("clicks: the campaign reached 3 devices", r.data.sent === 3 && r.data.done === true, r.data);
    const clicks = () => one(fx.sql, "SELECT clicks FROM push_campaigns WHERE id = ?", id).clicks;
    for (const ip of ["2001:db8:c1:1::1", "2001:db8:c1:1::2", "2001:db8:c1:1:ffff::3", "2001:db8:c1:1::1"]) {
      r = await call(e, { action: "click", c: id }, { ip });
    }
    t("clicks: four clicks from one /64 count once (and still answer 204)", clicks() === 1 && r.status === 204, clicks());
    await call(e, { action: "click", c: id }, { ip: "2001:db8:c1:2::1" });
    t("clicks: another /64 counts", clicks() === 2, clicks());
    for (const ip of ["198.18.1.1", "198.18.2.1", "198.18.3.1"]) await call(e, { action: "click", c: id }, { ip });
    t("clicks: never more than the devices the campaign reached (3)", clicks() === 3, clicks());
  }

  // ── a 4xx counts once its push service is known to take our messages ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db, { PUSH_SENDING: "off" });
    const good = await enroll(e, "apple", ["updates"], "en");
    const bad = await enroll(e, "apple", ["updates"], "en"); // made for someone else's VAPID key
    const lonely = await enroll(e, "mozilla", ["updates"], "en"); // refused where nothing of ours is accepted
    const fcmOk = await enroll(e, "fcm", ["updates"], "en");
    for (const d of [good, bad, lonely, fcmOk]) await admin(e, { action: "mark_test", id: d.id });
    plans.set(bad.endpoint, () => ({ status: 403, body: '{"reason":"VapidPkHashMismatch"}' }));
    plans.set(lonely.endpoint, () => ({ status: 401 }));
    const id = (await admin(e, { action: "campaign_create", title: "Peers", url: "/", topics: ["updates"] })).data.campaign.id;
    for (let i = 0; i < LIMITS.failuresToGone; i++) r = await admin(e, { action: "campaign_test", id });
    plans.clear();
    const rowOf = (d) => one(fx.sql, "SELECT status, failure_count, refused_count, last_status, endpoint, p256dh, auth FROM push_subscriptions WHERE id = ?", d.id);
    const b = rowOf(bad);
    t("4xx: refused " + LIMITS.failuresToGone + " times while the same push service took our other messages: retired, keys wiped",
      b.status === "gone" && b.endpoint === "" && b.p256dh === "" && b.auth === "" && b.last_status === 403, b);
    const l = rowOf(lonely);
    t("4xx: refused at a service that took nothing of ours (successes elsewhere do not vouch): kept, not counted",
      l.status === "active" && l.failure_count === 0 && l.refused_count === LIMITS.failuresToGone && l.last_status === 401, l);
    t("4xx: the devices that took the message are untouched", rowOf(good).status === "active" && rowOf(good).failure_count === 0 &&
      rowOf(fcmOk).status === "active" && rowOf(good).last_status === 201, [rowOf(good), rowOf(fcmOk)]);
    r = await admin(e, { action: "stats" });
    const acc = r.data.last_accepted_by_service || {};
    t("stats: when each push service last took one of our messages", typeof acc["*.push.apple.com"] === "string" &&
      typeof acc["fcm.googleapis.com"] === "string" && acc["updates.push.services.mozilla.com"] === undefined, acc);
  }

  // ── retire: by hand, one subscription or every one a service refuses ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const ds = [];
    for (let i = 0; i < 4; i++) ds.push(await enroll(e, "fcm", ["updates"], "en"));
    const testDev = await enroll(e, "fcm", ["updates"], "en");
    await admin(e, { action: "mark_test", id: testDev.id });
    const wns = await enroll(e, "wns", ["updates"], "en");
    const setRow = (d, refusedN, last) => fx.sql.prepare("UPDATE push_subscriptions SET refused_count = ?, last_status = ? WHERE id = ?").run(refusedN, last, d.id);
    setRow(ds[0], 6, 400); setRow(ds[1], 6, 400); setRow(testDev, 6, 400); setRow(ds[2], 2, 400); setRow(ds[3], 9, 403); setRow(wns, 7, 400);
    const st = (d) => one(fx.sql, "SELECT status, endpoint, auth FROM push_subscriptions WHERE id = ?", d.id);
    r = await admin(e, { action: "retire", host: "fcm.googleapis.com", status: 400, min_refused: 5, dry_run: true });
    t("retire, dry run: counts 2, retires nothing", r.status === 200 && r.data.matched === 2 && r.data.retired === 0 &&
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE status = 'gone'").n === 0, r.data);
    r = await admin(e, { action: "retire", host: "fcm.googleapis.com", status: 400, min_refused: 5 });
    t("retire in bulk: only active, non-test rows on that host, with that last status, refused that often",
      r.status === 200 && r.data.retired === 2 && st(ds[0]).status === "gone" && st(ds[0]).endpoint === "" && st(ds[0]).auth === "" &&
      st(ds[1]).status === "gone" && st(testDev).status === "active" && st(ds[2]).status === "active" && st(ds[3]).status === "active" &&
      st(wns).status === "active", r.data);
    t("retire in bulk: their topics dropped", one(fx.sql, "SELECT COUNT(*) AS n FROM push_topics WHERE subscription_id IN (?, ?)", ds[0].id, ds[1].id).n === 0);
    r = await admin(e, { action: "retire", host: "*.notify.windows.com", status: 400 });
    t("retire in bulk: a service as stats names it covers every host under it (min_refused defaults to " + LIMITS.failuresToGone + ")",
      r.status === 200 && r.data.retired === 1 && st(wns).status === "gone", r.data);
    r = await admin(e, { action: "retire", id_prefix: ds[3].id.slice(0, 12) });
    t("retire one: by a 12-character id prefix, wiped as a 410 would", r.status === 200 && r.data.retired === 1 && st(ds[3]).status === "gone" &&
      st(ds[3]).endpoint === "", r);
    r = await admin(e, { action: "retire", id: ds[3].id });
    t("retire one: a row already retired 404", r.status === 404 && r.data.error === "not_found", r);
    for (const [body, error] of [
      [{ host: "evil.example", status: 400 }, "bad_host"],
      [{ host: "*.example.com", status: 400 }, "bad_host"],
      [{ status: 400 }, "bad_host"],
      [{ host: "fcm.googleapis.com", status: 404 }, "bad_http_status"],
      [{ host: "fcm.googleapis.com", status: 410 }, "bad_http_status"],
      [{ host: "fcm.googleapis.com", status: 429 }, "bad_http_status"],
      [{ host: "fcm.googleapis.com", status: 503 }, "bad_http_status"],
      [{ host: "fcm.googleapis.com", status: "400" }, "bad_http_status"],
      [{ host: "fcm.googleapis.com", status: 400, min_refused: 0 }, "bad_min_refused"],
      [{ host: "fcm.googleapis.com", status: 400, dry_run: "yes" }, "bad_dry_run"],
      [{ id_prefix: "abcdef" }, "bad_id"],
      [{}, "bad_id"]
    ]) {
      r = await admin(e, Object.assign({ action: "retire" }, body));
      t("retire refused: " + show(body) + " 400 " + error, r.status === 400 && r.data.error === error, r);
    }
    r = await call(e, { action: "retire", id: ds[2].id });
    t("retire: without the admin token 403, nothing retired", r.status === 403 && st(ds[2]).status === "active", r);
  }

  // ── an emptied (gone) row stays its browser's ────────────────────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const victim = await enroll(e, "apple", ["updates"], "en");
    plans.set(victim.endpoint, () => 410);
    const id = (await admin(e, { action: "campaign_create", title: "Gone", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    await admin(e, { action: "campaign_send", id });
    plans.delete(victim.endpoint);
    const vrow = () => one(fx.sql, "SELECT status, p256dh, auth, auth_hash FROM push_subscriptions WHERE id = ?", victim.id) || {};
    t("gone: keys wiped, a hash of the auth secret kept", vrow().status === "gone" && vrow().auth === "" && vrow().p256dh === "" &&
      vrow().auth_hash === await sha256Hex(victim.authB64), vrow());
    const thief = await device("apple");
    const unknownAnswer = await call(e, Object.assign({ action: "status" }, owner(await device("apple"))), { ip: nextIp() });
    r = await call(e, Object.assign({ action: "status" }, owner(victim, { auth: thief.authB64 })), { ip: nextIp() });
    t("gone: status with the wrong auth is answered exactly as an unknown endpoint", r.status === 200 && show(r.data) === show(unknownAnswer.data), [r.data, unknownAnswer.data]);
    r = await call(e, Object.assign(subscribeBody(victim), { subscription: { endpoint: victim.endpoint, keys: thief.sub.keys } }), { ip: nextIp() });
    const after = vrow();
    t("gone: someone else's keys for its endpoint are refused (409), the row stays gone and empty", r.status === 409 && r.data.error === "key_mismatch" &&
      after.status === "gone" && after.p256dh === "" && after.auth === "", [r, after]);
    r = await call(e, Object.assign({ action: "unsubscribe" }, owner(victim, { auth: thief.authB64 })), { ip: nextIp() });
    t("gone: an unsubscribe with the wrong auth removes nothing (200, removed false)", r.status === 200 && r.data.removed === false &&
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", victim.id).n === 1, r);
    r = await call(e, subscribeBody(await device("apple"), { replaces: { endpoint: victim.endpoint, auth: thief.authB64 } }), { ip: nextIp() });
    t("gone: `replaces` with the wrong auth deletes nothing", r.status === 201 && r.data.replaced === false &&
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", victim.id).n === 1, r);
    r = await call(e, Object.assign({ action: "status" }, owner(victim)), { ip: nextIp() });
    t("gone: its own browser is told it is gone", r.status === 200 && r.data.subscribed === false && r.data.status === "gone", r);
    r = await call(e, subscribeBody(victim), { ip: nextIp() });
    t("gone: its own browser re-subscribes and gets the row back", r.status === 200 && r.data.reactivated === true &&
      vrow().status === "active" && vrow().auth === victim.authB64, r);
  }

  // ── one VAPID token per push service, from one call to the next ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    for (let i = 0; i < 3; i++) await enroll(e, "apple", ["updates"], "en");
    const id = (await admin(e, { action: "campaign_create", title: "One token", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    pushLog.length = 0;
    for (let i = 0; i < 3; i++) await admin(e, { action: "campaign_send", id, limit: 1 });
    const tokens = new Set(pushLog.map((x) => x.headers.authorization));
    t("VAPID: three consecutive campaign_send calls send one and the same token to web.push.apple.com", pushLog.length === 3 && tokens.size === 1,
      { requests: pushLog.length, tokens: tokens.size });
    const p = parseVapid([...tokens][0]);
    t("VAPID: that token still verifies and has more than an hour left", p && (await verifyVapid(p)) && p.claims.exp - Date.now() / 1000 > 3600, p && p.claims);
  }

  // ── one device that keeps answering 429 cannot hold a campaign open ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const ds = [];
    for (let i = 0; i < 30; i++) ds.push(await enroll(e, "apple", ["updates"], "en"));
    ds.sort((a, b) => (a.id < b.id ? -1 : 1));
    const stuck = ds[0]; // first in claim order
    plans.set(stuck.endpoint, () => ({ status: 429, body: '{"reason":"TooManyRequests"}' }));
    const id = (await admin(e, { action: "campaign_create", title: "Throttled", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    pushLog.length = 0;
    const calls = [];
    let idle = null;
    const makeDue = () => fx.sql.prepare("UPDATE push_deliveries SET retry_at = ? WHERE campaign_id = ? AND status = 'deferred'")
      .run(new Date(Date.now() - 1000).toISOString(), id);
    for (let i = 0; i < 12; i++) {
      r = await admin(e, { action: "campaign_send", id, limit: 10 });
      calls.push(r.data);
      if (r.status !== 200 || r.data.done) break;
      // After the first call its deferred rows are due at once, so the next
      // calls show fresh targets being taken before due retries.
      if (i === 0) makeDue();
      if (r.data.claimed === 0) {
        if (!idle) idle = r.data;
        makeDue();
      }
    }
    plans.delete(stuck.endpoint);
    const hits = countBy(pushLog);
    const first = calls[0];
    // Which of the other 9 were already in flight when the 429 came back is a
    // matter of timing; that every one is either sent or kept for later is not.
    t("429 from one device: the batch names it (12-character prefix), keeps it and every claim not started, and says wait 60 s",
      first.rate_limited === 1 && show(first.rate_limited_ids) === show([stuck.id.slice(0, 12)]) && first.sent >= 5 &&
      first.sent + first.released === 10 && first.waiting === true && first.in_flight === false && first.retry_after === 60, first);
    t("429 from one device: fresh targets go before due retries, so the next two batches deliver 10 each", calls[1] && calls[1].sent === 10 &&
      calls[1].rate_limited === 0 && calls[2] && calls[2].sent === 10 && calls[2].rate_limited === 0, calls.slice(1, 3));
    t("429 from one device: once only deferred rows are left, a call sends nothing and says how long to wait", idle && idle.sent === 0 &&
      idle.retry_after >= 1 && idle.retry_after <= 60 && idle.done === false && idle.exhausted === true, idle);
    const cr = one(fx.sql, "SELECT status, sent, failed FROM push_campaigns WHERE id = ?", id);
    t("429 from one device: the campaign finishes (status sent): 29 delivered, that one given up as failed", r.data.done === true &&
      cr.status === "sent" && cr.sent === 29 && cr.failed === 1, { last: r.data, cr, calls: calls.length });
    t("429 from one device: asked " + LIMITS.rateLimitedTries + " times in all, never more", hits[stuck.endpoint] === LIMITS.rateLimitedTries, hits[stuck.endpoint]);
    t("429 from one device: every other device received the campaign exactly once", ds.slice(1).every((d) => hits[d.endpoint] === 1), hits);
    const dr = one(fx.sql, "SELECT status, http_status, attempts FROM push_deliveries WHERE campaign_id = ? AND subscription_id = ?", id, stuck.id) || {};
    t("429 from one device: its delivery row reads failed, 429, 3 attempts", dr.status === "failed" && dr.http_status === 429 && dr.attempts === 3, dr);
    const sr = one(fx.sql, "SELECT status, failure_count FROM push_subscriptions WHERE id = ?", stuck.id) || {};
    t("429 never counts against the subscription", sr.status === "active" && sr.failure_count === 0, sr);
    t("the log names a throttled device by 8 characters only", logged.some((line) => line.includes('"rate_limited_ids":["' + stuck.id.slice(0, 8) + '"]')));

    // A 429 stops new requests to that push service only.
    const mk = (d) => ({ id: d.id, endpoint: d.endpoint, p256dh: d.p256dh, auth: d.authB64, host: new URL(d.endpoint).hostname });
    const apple429 = await device("apple");
    const fcmA = await device("fcm");
    const fcmB = await device("fcm");
    const appleLater = await device("apple");
    plans.set(apple429.endpoint, () => ({ status: 429, headers: { "retry-after": "30" } }));
    const pb = buildPayload({ id: "cmp_aaaaaaaaaa", title: "x", body: "", url: "/" }).value;
    const sb = await sendBatch({
      subs: [apple429, fcmA, fcmB, appleLater].map(mk), payloadBytes: pb, campaign: { id: "cmp_aaaaaaaaaa", ttl: 60, urgency: "normal" },
      keys, subject: SUBJECT, fetchImpl: fakeFetch, concurrency: 1
    });
    plans.delete(apple429.endpoint);
    const outcome = (d) => (sb.results.find((x) => x.id === d.id) || {}).outcome;
    t("429 from one push service: the other service's devices are still sent in the same batch", outcome(fcmA) === "sent" && outcome(fcmB) === "sent", sb);
    t("429 from one push service: its own later device is not started, and comes back with that service's wait",
      show(sb.notStarted) === show([{ id: appleLater.id, service: "*.push.apple.com" }]) && sb.retryAfterByService["*.push.apple.com"] === 30, sb);
  }

  // ── Retry-After over an hour is passed on as given ─────────────────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const d = await enroll(e, "mozilla", ["updates"], "en");
    plans.set(d.endpoint, () => ({ status: 429, headers: { "retry-after": "7200" } }));
    const id = (await admin(e, { action: "campaign_create", title: "Wait", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    r = await admin(e, { action: "campaign_send", id });
    plans.delete(d.endpoint);
    const row = one(fx.sql, "SELECT retry_at FROM push_deliveries WHERE campaign_id = ?", id) || {};
    t("429 with Retry-After 7200: retry_after 7200, not cut to an hour, and the delivery waits the full 2 h", r.data.retry_after === 7200 &&
      Date.parse(row.retry_at) - Date.now() > 7100000, [r.data.retry_after, row]);
  }

  // ── the day's delivery budget (PUSH_DAILY_DELIVERIES) ─────────────
  // D1's Free plan stops every query of the account for the rest of the UTC
  // day once 100,000 rows are written; a send must stop well before that.
  {
    const fx = freshDb();
    const e = makeEnv(fx.db, { PUSH_DAILY_DELIVERIES: "3" });
    const ds = [];
    for (let i = 0; i < 5; i++) ds.push(await enroll(e, ["fcm", "mozilla"][i % 2], ["updates"], "en"));
    const id = (await admin(e, { action: "campaign_create", title: "Budget", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    pushLog.length = 0;
    const a = await admin(e, { action: "campaign_send", id, limit: 2 });
    const b = await admin(e, { action: "campaign_send", id, limit: 2 });
    const c = await admin(e, { action: "campaign_send", id, limit: 2 });
    const nowMs = Date.now();
    const toMidnight = Math.ceil(((Math.floor(nowMs / 86400000) + 1) * 86400000 - nowMs) / 1000);
    t("budget: 3 deliveries a day are claimed as 2, then 1, then none, and 3 devices are reached", a.data.claimed === 2 && b.data.claimed === 1 &&
      c.data.claimed === 0 && pushLog.length === 3, [a.data, b.data, c.data]);
    t("budget: the call that spends the last one, and every call after it, answer 200 budget_exhausted with retry_after until 00:00 UTC",
      a.status === 200 && a.data.budget_exhausted === false && a.data.daily_left === 1 && a.data.daily_deliveries === 3 &&
      b.status === 200 && b.data.budget_exhausted === true && c.status === 200 && c.data.budget_exhausted === true && c.data.done === false &&
      c.data.daily_left === 0 && Math.abs(c.data.retry_after - toMidnight) <= 5 && Math.abs(b.data.retry_after - toMidnight) <= 5,
      { b: b.data, c: c.data, toMidnight });
    // A missing row reads as a FAIL here, never a TypeError that ends the run.
    const counted = one(fx.sql, "SELECT value FROM push_settings WHERE key = ?", "deliveries:" + today());
    t("budget: counted in D1 under the UTC day, in the claim's own batch", Number((counted || {}).value) === 3, counted || null);
    r = await admin(makeEnv(fx.db, { PUSH_DAILY_DELIVERIES: "lots" }), { action: "campaign_send", id });
    t("budget: an unusable PUSH_DAILY_DELIVERIES answers 503 and claims nothing", r.status === 503 && r.data.error === "bad_daily_deliveries" &&
      pushLog.length === 3, r);
    const yesterday = new Date(nowMs - 86400000).toISOString().slice(0, 10);
    fx.sql.prepare("UPDATE push_settings SET key = ? WHERE key = ?").run("deliveries:" + yesterday, "deliveries:" + today()); // a new UTC day
    const d = await admin(e, { action: "campaign_send", id, limit: 10 });
    const hits = countBy(pushLog);
    t("budget: the next day's budget finishes the campaign, each device reached once", d.data.claimed === 2 && d.data.done === true &&
      pushLog.length === 5 && ds.every((x) => hits[x.endpoint] === 1), d.data);
    fx.sql.prepare("INSERT INTO push_settings (key, value) VALUES ('deliveries:2026-01-01', '9')").run();
    r = await admin(e, { action: "cleanup" });
    t("budget: cleanup deletes day counters older than 7 days, and keeps the recent ones", r.status === 200 && r.data.counters_deleted === 1 &&
      !!one(fx.sql, "SELECT value FROM push_settings WHERE key = ?", "deliveries:" + yesterday), r.data);
  }

  // ── send --all stops on a spent budget, and says how long to wait ──
  {
    const stub = http.createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, id: "cmp_aaaaaaaaaa", claimed: 0, sent: 0, failed: 0, gone: 0, rate_limited: 0, rate_limited_ids: [],
        released: 0, dropped: 0, retry_after: 50000, in_flight: false, waiting: false, exhausted: false, done: false, budget_exhausted: true,
        daily_deliveries: 10000, daily_left: 0, reasons: {} }));
    });
    await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
    const out = await cli(["send", "cmp_aaaaaaaaaa", "--all", "--batch", "10"], "http://127.0.0.1:" + stub.address().port + "/api/push");
    stub.close();
    const lines = out.stdout.trim().split("\n").map((l) => { try { return JSON.parse(l); } catch (err) { return null; } });
    const summary = lines.length && lines[lines.length - 1] ? lines[lines.length - 1].summary : null;
    t("CLI send --all: a spent daily budget stops it at once with exit 3, stopped daily_budget and next_wait_seconds", out.code === 3 &&
      lines.length === 2 && summary && summary.stopped === "daily_budget" && summary.next_wait_seconds === 50000 && summary.done === false,
      { code: out.code, summary, stderr: out.stderr.slice(0, 200) });
  }

  // ── ...unless 00:00 UTC falls within --max-minutes: then it waits and carries on ──
  {
    let calls = 0;
    const stub = http.createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      const spent = ++calls === 1; // the first answer spends the day's budget, 1 second before 00:00 UTC
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, id: "cmp_aaaaaaaaaa", claimed: spent ? 10 : 5, sent: spent ? 10 : 5, failed: 0, gone: 0, rate_limited: 0,
        rate_limited_ids: [], released: 0, dropped: 0, retry_after: spent ? 1 : null, in_flight: false, waiting: false, exhausted: !spent, done: !spent,
        budget_exhausted: spent, daily_deliveries: 10, daily_left: spent ? 0 : 5, reasons: {} }));
    });
    await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
    const out = await cli(["send", "cmp_aaaaaaaaaa", "--all", "--batch", "10", "--max-minutes", "1"], "http://127.0.0.1:" + stub.address().port + "/api/push");
    stub.close();
    const lines = out.stdout.trim().split("\n").map((l) => { try { return JSON.parse(l); } catch (err) { return null; } });
    const summary = lines.length && lines[lines.length - 1] ? lines[lines.length - 1].summary : null;
    t("CLI send --all: a spent budget whose 00:00 UTC falls within --max-minutes is waited out, and the next day's finishes the campaign (exit 0)",
      out.code === 0 && calls === 2 && summary && summary.done === true && summary.batches === 2 && summary.sent === 15,
      { code: out.code, calls, summary, stderr: out.stderr.slice(0, 200) });
  }

  // ── the owner's CLI sends the admin token only over https or to this
  // machine, and never after a redirect ──
  {
    let hits = 0;
    const stub = http.createServer(async (req, res) => {
      hits++;
      for await (const chunk of req) void chunk;
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
    await new Promise((resolve) => stub.listen(0, "127.0.0.2", resolve));
    const out = await cli(["stats"], "http://127.0.0.2:" + stub.address().port + "/api/push");
    stub.close();
    t("CLI: an http address on another host is refused before any request (exit 2), so the token never travels in clear",
      out.code === 2 && hits === 0 && /must be https/.test(out.stderr), { code: out.code, hits, stderr: out.stderr.slice(0, 200) });
  }
  {
    const seen = [];
    const elsewhere = http.createServer(async (req, res) => {
      seen.push(req.headers["x-admin-token"] || "");
      for await (const chunk of req) void chunk;
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
    await new Promise((resolve) => elsewhere.listen(0, "127.0.0.1", resolve));
    let first = "";
    const redirector = http.createServer(async (req, res) => {
      first = req.headers["x-admin-token"] || "";
      for await (const chunk of req) void chunk;
      res.writeHead(307, { location: "http://127.0.0.1:" + elsewhere.address().port + "/api/push" });
      res.end();
    });
    await new Promise((resolve) => redirector.listen(0, "127.0.0.1", resolve));
    const out = await cli(["stats"], "http://127.0.0.1:" + redirector.address().port + "/api/push");
    redirector.close();
    elsewhere.close();
    t("CLI: a redirect is not followed, so the token reaches no second address", out.code !== 0 && first === SECRET && seen.length === 0,
      { code: out.code, sentToFirst: first === SECRET, seen: seen.length, stderr: out.stderr.slice(0, 200) });
  }

  // ── a campaign row changed in D1 by hand is never tested or sent ──
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    const td = await enroll(e, "fcm", ["updates"], "en");
    await admin(e, { action: "mark_test", id: td.id });
    await enroll(e, "mozilla", ["updates"], "en");
    for (const [label, column, value] of [["a URL off this site", "url", "https://evil.example/"], ["a line break in the title", "title", "Hi\nthere"],
      ["a header-breaking urgency", "urgency", "high\r\nx-injected: 1"], ["unreadable topics", "topics", "not json"]]) {
      const id = (await admin(e, { action: "campaign_create", title: "Fine", url: "/updates/", topics: ["updates"] })).data.campaign.id;
      await admin(e, { action: "campaign_approve", id });
      fx.sql.prepare("UPDATE push_campaigns SET " + column + " = ? WHERE id = ?").run(value, id);
      pushLog.length = 0;
      const tested = await admin(e, { action: "campaign_test", id });
      const sent = await admin(e, { action: "campaign_send", id });
      t("tampered row (" + label + "): test and send answer 500 bad_campaign_row and reach nobody", tested.status === 500 &&
        tested.data.error === "bad_campaign_row" && sent.status === 500 && sent.data.error === "bad_campaign_row" && pushLog.length === 0,
        { tested: tested.data, sent: sent.data, pushed: pushLog.length });
      const got = await admin(e, { action: "campaign_get", id });
      t("tampered row (" + label + "): campaign_get still shows it, valid false", got.status === 200 && got.data.valid === false &&
        got.data.campaign.id === id, got.data);
      const cancelled = await admin(e, { action: "campaign_cancel", id });
      t("tampered row (" + label + "): campaign_cancel still stops it", cancelled.status === 200 && cancelled.data.campaign.status === "cancelled", cancelled.data);
      // A draft changed by hand is neither estimated nor approved.
      const draft = (await admin(e, { action: "campaign_create", title: "Fine", url: "/updates/", topics: ["updates"] })).data.campaign.id;
      fx.sql.prepare("UPDATE push_campaigns SET " + column + " = ? WHERE id = ?").run(value, draft);
      const estimated = await admin(e, { action: "campaign_estimate", id: draft });
      const approved = await admin(e, { action: "campaign_approve", id: draft });
      const kept = (one(fx.sql, "SELECT status FROM push_campaigns WHERE id = ?", draft) || {}).status;
      t("tampered row (" + label + "): campaign_estimate and campaign_approve answer 500 bad_campaign_row, and the draft stays a draft",
        estimated.status === 500 && estimated.data.error === "bad_campaign_row" && approved.status === 500 &&
        approved.data.error === "bad_campaign_row" && kept === "draft", { estimated: estimated.data, approved: approved.data, kept });
    }
  }

  // ── waiting deliveries: read in claim order, dropped once they no longer match ──
  {
    const seenSql = [];
    const fx = freshDb({ seen: (sql, args) => seenSql.push({ sql, args }) });
    const e = makeEnv(fx.db);
    const ds = [];
    for (let i = 0; i < 4; i++) ds.push(await enroll(e, "mozilla", ["updates"], "en"));
    const id = (await admin(e, { action: "campaign_create", title: "Wait for it", url: "/", topics: ["updates"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    throttleAll = true;
    r = await admin(e, { action: "campaign_send", id, limit: 10 });
    throttleAll = false;
    t("waiting: a 429 on the first call leaves all 4 waiting", r.data.waiting === true && r.data.exhausted === true && r.data.done === false &&
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_deliveries WHERE campaign_id = ? AND status = 'deferred'", id).n === 4, r.data);
    // While their deliveries wait, one reader unsubscribes and another stops following the topic.
    await call(e, { action: "unsubscribe", endpoint: ds[0].endpoint, auth: ds[0].authB64 }, { ip: nextIp() });
    await call(e, { action: "update", endpoint: ds[1].endpoint, auth: ds[1].authB64, topics: ["emoji"] }, { ip: nextIp() });
    fx.sql.prepare("UPDATE push_deliveries SET retry_at = ? WHERE campaign_id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
    seenSql.length = 0;
    pushLog.length = 0;
    r = await admin(e, { action: "campaign_send", id, limit: 10 });
    t("waiting: as they come due, the two that no longer match are dropped, the two that do are sent, and the campaign finishes",
      r.data.done === true && r.data.dropped === 2 && r.data.sent === 2 && pushLog.length === 2 &&
      !pushLog.some((x) => x.endpoint === ds[0].endpoint || x.endpoint === ds[1].endpoint) &&
      one(fx.sql, "SELECT status FROM push_campaigns WHERE id = ?", id).status === "sent", r.data);
    const planOf = (re) => {
      const hit = seenSql.find((x) => re.test(x.sql));
      return hit ? rowsOf(fx.sql, "EXPLAIN QUERY PLAN " + hit.sql, ...hit.args).map((p) => p.detail) : [];
    };
    const duePlan = planOf(/FROM push_deliveries d\b[^]*d\.status = 'deferred' AND d\.retry_at <= \?/);
    t("claim: due retries are a range of push_deliveries_due, in claim order, so the read stops at the batch size; no sort",
      duePlan.some((d) => /^SEARCH d USING INDEX push_deliveries_due \(campaign_id=\? AND status=\? AND retry_at<\?\)$/.test(d)) &&
      !duePlan.some((d) => /TEMP B-TREE|^SCAN d\b/.test(d)), duePlan);
    t("campaign_send: no count over the campaign's deliveries on a send call", r.status === 200 &&
      !seenSql.some((x) => /SUM\(|COUNT\(\*\)[^]*FROM push_deliveries/.test(x.sql)),
      seenSql.filter((x) => /SUM\(|COUNT\(/.test(x.sql)).map((x) => x.sql.slice(0, 100)));
    const progPlan = planOf(/^SELECT EXISTS \(SELECT 1 FROM push_deliveries/);
    t("campaign_send: whether anything is open, and when the next retry is due, are probes of the index (covering, no scan)",
      progPlan.length > 0 && progPlan.filter((d) => /^SEARCH push_deliveries USING COVERING INDEX push_deliveries_due \(campaign_id=\? AND status=\?/.test(d)).length === 3 &&
      !progPlan.some((d) => /^SCAN (?!CONSTANT ROW$)/.test(d)), progPlan);
    r = await admin(e, { action: "campaign_get", id });
    t("campaign_get still counts: nothing remaining, pending or deferred", r.data.remaining === 0 && r.data.pending === 0 && r.data.deferred === 0, r.data);
  }

  // ── a waiting delivery is kept when its reader follows again mid-claim ──
  // The claim reads a due row whose reader no longer follows the topic, and
  // the reader follows it again before the claim's batch runs. The cursor is
  // already past them, so a DELETE that did not check again would lose them
  // the campaign for good.
  {
    let comeBack = null;
    const fx = freshDb({ hold: async (sql) => { if (comeBack && sql.startsWith("SELECT d.subscription_id AS id")) { comeBack(); comeBack = null; } } });
    const e = makeEnv(fx.db);
    const d = await enroll(e, "mozilla", ["updates"], "en");
    const id = (await admin(e, { action: "campaign_create", title: "Back again", url: "/", topics: ["updates"] })).data.campaign.id;
    const first = await claimBatch(fx.db, await getCampaign(fx.db, id), 10, new Date().toISOString());
    fx.sql.prepare("UPDATE push_deliveries SET status = 'deferred', retry_at = ? WHERE campaign_id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
    fx.sql.prepare("DELETE FROM push_topics WHERE subscription_id = ?").run(d.id);
    comeBack = () => fx.sql.prepare("INSERT INTO push_topics (subscription_id, topic) VALUES (?, 'updates')").run(d.id);
    const raced = await claimBatch(fx.db, await getCampaign(fx.db, id), 10, new Date().toISOString());
    const row = one(fx.sql, "SELECT status FROM push_deliveries WHERE campaign_id = ? AND subscription_id = ?", id, d.id);
    t("waiting: a reader who follows again between the due read and the claim keeps the delivery (the DELETE checks again)",
      first.claimed.length === 1 && first.exhausted === true && comeBack === null && raced.dropped === 0 && raced.claimed.length === 0 &&
      !!row && row.status === "deferred", { first: first.claimed.length, dropped: raced.dropped, claimed: raced.claimed.length, row });
    const next = await claimBatch(fx.db, await getCampaign(fx.db, id), 10, new Date().toISOString());
    const after = one(fx.sql, "SELECT status FROM push_deliveries WHERE campaign_id = ? AND subscription_id = ?", id, d.id);
    t("waiting: the next claim takes it for them", next.claimed.length === 1 && next.claimed[0].id === d.id && next.dropped === 0 &&
      !!after && after.status === "pending", { claimed: next.claimed.length, dropped: next.dropped, after });
  }

  // ── a claim reads about `limit` rows, not the registry ─────────────
  {
    const seenSql = [];
    const fx = freshDb({ seen: (sql, args) => seenSql.push({ sql, args }) });
    const e = makeEnv(fx.db);
    for (let i = 0; i < 30; i++) await enroll(e, ["fcm", "mozilla", "apple"][i % 3], i % 4 ? ["updates", "emoji"] : ["emoji"], i % 2 ? "ko" : "en");
    const id = (await admin(e, { action: "campaign_create", title: "Plan", url: "/", topics: ["updates"], locales: ["en", "ko"] })).data.campaign.id;
    await admin(e, { action: "campaign_approve", id });
    seenSql.length = 0;
    r = await admin(e, { action: "campaign_send", id, limit: 10 });
    const fresh = seenSql.find((x) => /^SELECT s\.id, s\.endpoint, s\.p256dh, s\.auth, s\.host FROM push_subscriptions s WHERE s\.id > \?/.test(x.sql));
    const plan = fresh ? rowsOf(fx.sql, "EXPLAIN QUERY PLAN " + fresh.sql, ...fresh.args).map((p) => p.detail) : [];
    t("claim: walks the primary key from the campaign's cursor; no sort, no read through the (status, is_test, locale) index",
      plan.some((d) => /^SEARCH s USING INDEX sqlite_autoindex_push_subscriptions_1 \(id>\?\)$/.test(d)) &&
      !plan.some((d) => /TEMP B-TREE|push_subscriptions_target|^SCAN s\b/.test(d)), plan);
    t("campaign_send: no full count of the registry on a send call", r.status === 200 &&
      !seenSql.some((x) => /COUNT\(\*\)[^]*FROM push_subscriptions/.test(x.sql)), seenSql.filter((x) => /COUNT/.test(x.sql)).map((x) => x.sql.slice(0, 90)));
    const cursor = one(fx.sql, "SELECT cursor FROM push_campaigns WHERE id = ?", id).cursor;
    t("claim: the cursor moved past the 10 claimed", /^[0-9a-f]{64}$/.test(cursor) &&
      one(fx.sql, "SELECT MAX(subscription_id) AS m FROM push_deliveries WHERE campaign_id = ?", id).m === cursor, cursor);
    let rounds = 1;
    while (!r.data.done && rounds < 10) { r = await admin(e, { action: "campaign_send", id, limit: 10 }); rounds++; }
    const audience = one(fx.sql, "SELECT COUNT(*) AS n FROM push_subscriptions s WHERE EXISTS (SELECT 1 FROM push_topics t WHERE t.subscription_id = s.id AND t.topic = 'updates')").n;
    t("claim: the cursor walk still reaches every target once (" + audience + ")", r.data.done === true &&
      one(fx.sql, "SELECT sent FROM push_campaigns WHERE id = ?", id).sent === audience &&
      one(fx.sql, "SELECT cursor FROM push_campaigns WHERE id = ?", id).cursor === "g", { rounds, data: r.data });
  }

  // ── an unsubscribe racing subscribe, update or status leaves nothing behind ──
  async function raceUnsubscribe(label, opts) {
    let armed = null;
    const hold = async (sql, kind) => {
      if (!armed || !armed.match(sql, kind)) return;
      const a = armed;
      armed = null;
      a.reached();
      await a.gate;
    };
    const arm = (match) => {
      const a = { match };
      const reached = new Promise((res) => { a.reached = res; });
      a.gate = new Promise((res) => { a.release = res; });
      armed = a;
      return { reached, release: () => a.release() };
    };
    const fx = freshDb(Object.assign({ hold }, opts));
    const e = makeEnv(fx.db);
    const orphans = () => one(fx.sql, "SELECT COUNT(*) AS n FROM push_topics t WHERE NOT EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.id = t.subscription_id)").n;

    const d = await enroll(e, "fcm", ["updates"], "en");
    const h = arm(opts.batch === false
      ? (sql, kind) => kind === "run" && sql.startsWith("INSERT INTO push_subscriptions")
      : (sql, kind) => kind === "first" && sql.startsWith("SELECT status FROM push_subscriptions WHERE id = ?"));
    const pendingSub = call(e, subscribeBody(d, { topics: ["emoji", "seasonal"] }), { ip: nextIp() });
    await h.reached;
    const un = await call(e, Object.assign({ action: "unsubscribe" }, owner(d)), { ip: nextIp() });
    h.release();
    const sr = await pendingSub;
    t(label + ": subscribe racing unsubscribe: both answered, and no topic row outlives its subscription", un.status === 200 &&
      (sr.status === 200 || sr.status === 201) && orphans() === 0, { sr: sr.status, un: un.data, orphans: orphans() });

    const d2 = await enroll(e, "mozilla", ["updates"], "en");
    const h2 = arm((sql, kind) => kind === "first" && sql.startsWith("SELECT * FROM push_subscriptions WHERE id = ?"));
    const pendingUpd = call(e, Object.assign({ action: "update", topics: ["emoji", "seasonal"] }, owner(d2)), { ip: nextIp() });
    await h2.reached;
    const un2 = await call(e, Object.assign({ action: "unsubscribe" }, owner(d2)), { ip: nextIp() });
    h2.release();
    const ur = await pendingUpd;
    t(label + ": update racing unsubscribe: 404 not_found (not 500), no topic row left", un2.data.removed === true && ur.status === 404 &&
      ur.data.error === "not_found" && orphans() === 0, { ur, orphans: orphans() });

    const d3 = await enroll(e, "apple", ["updates"], "en");
    const h3 = arm((sql, kind) => kind === "first" && sql.startsWith("SELECT * FROM push_subscriptions WHERE id = ?"));
    const pendingStatus = call(e, Object.assign({ action: "status" }, owner(d3)), { ip: nextIp() });
    await h3.reached;
    await call(e, Object.assign({ action: "unsubscribe" }, owner(d3)), { ip: nextIp() });
    h3.release();
    const str = await pendingStatus;
    t(label + ": status racing unsubscribe: 200 not subscribed (not 500)", str.status === 200 && str.data.subscribed === false, str);

    fx.sql.prepare("INSERT INTO push_topics (subscription_id, topic) VALUES (?, 'updates')").run("9".repeat(64));
    r = await admin(e, { action: "cleanup" });
    t(label + ": cleanup removes a topic row with no subscription", r.status === 200 && r.data.orphan_topics_deleted === 1 && orphans() === 0, r.data);
  }
  await raceUnsubscribe("D1 batch", { batch: true });
  await raceUnsubscribe("statement by statement", { batch: false });

  // ── tested means a device took the message ────────────────────────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db, { PUSH_SENDING: "off" });
    const td = await enroll(e, "fcm", ["updates"], "en");
    await admin(e, { action: "mark_test", id: td.id });
    plans.set(td.endpoint, () => 503);
    const id = (await admin(e, { action: "campaign_create", title: "Untested", url: "/", topics: ["updates"] })).data.campaign.id;
    r = await admin(e, { action: "campaign_test", id });
    plans.delete(td.endpoint);
    t("test send that no device took: 1 device, 0 sent, and test_sent_at stays empty", r.status === 200 && r.data.devices === 1 && r.data.sent === 0 &&
      !one(fx.sql, "SELECT test_sent_at FROM push_campaigns WHERE id = ?", id).test_sent_at, r.data);
    r = await admin(e, { action: "campaign_approve", id });
    t("approve after a test nobody received: still warns not_tested", r.status === 200 && r.data.warning === "not_tested", r.data);
  }

  // ── retention runs by itself, once a UTC day ─────────────────────
  {
    const sqlite = new DatabaseSync(":memory:");
    const seenSql = [];
    const db = d1(sqlite, { seen: (sql, args) => seenSql.push({ sql, args }) });
    await ensureSchema(db);
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
    sqlite.prepare("INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, host, locale, status, updated_at) VALUES (?, '', '', '', 'fcm.googleapis.com', 'en', 'gone', ?)")
      .run("e".repeat(64), ago(40));
    sqlite.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('v', ?, 'status', 1)").run(ago(10).slice(0, 10));
    sqlite.prepare("INSERT INTO push_campaigns (id, title, url, topics, locales, ttl, urgency, status, created_at, finished_at) " +
      "VALUES ('cmp_oldoldoldo', 'Old', '/', '[\"updates\"]', '[]', 60, 'normal', 'sent', ?, ?)").run(ago(200), ago(200));
    sqlite.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES ('cmp_oldoldoldo', 'x', 'sent', ?)").run(ago(200));
    sqlite.prepare("INSERT INTO push_topics (subscription_id, topic) VALUES (?, 'updates')").run("d".repeat(64));
    sqlite.prepare("INSERT INTO push_settings (key, value) VALUES ('last_cleanup', ?)").run(ago(1).slice(0, 10));
    const before = logged.length;
    r = await call(makeEnv(db), Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: nextIp() });
    const count = (q) => one(sqlite, q).n;
    t("retention: the first request of a UTC day runs cleanup (old gone row, rate-limit day and delivery removed)", r.status === 200 &&
      count("SELECT COUNT(*) AS n FROM push_subscriptions") === 0 && count("SELECT COUNT(*) AS n FROM push_limits WHERE visitor = 'v'") === 0 &&
      count("SELECT COUNT(*) AS n FROM push_deliveries") === 0 &&
      one(sqlite, "SELECT value FROM push_settings WHERE key = 'last_cleanup'").value === today(), r);
    t("retention: the request's log line carries the counts, and the backlog is done (more: false)", logged.slice(before).some((line) => {
      const x = JSON.parse(line);
      return x.auto_cleanup && x.auto_cleanup.gone_deleted === 1 && x.auto_cleanup.deliveries_deleted === 1 && x.auto_cleanup.limits_deleted === 1 &&
        x.auto_cleanup.more === false;
    }), logged.slice(before));
    // Finding a topic row with no subscription reads every topic row, so
    // the daily run leaves it to the owner's cleanup command.
    t("retention: the daily run does not sweep topic rows left without a subscription", count("SELECT COUNT(*) AS n FROM push_topics") === 1 &&
      logged.slice(before).every((line) => !JSON.parse(line).auto_cleanup || !("orphan_topics_deleted" in JSON.parse(line).auto_cleanup)));
    // A day's run is paid for in D1 rows read: each purge finds its rows
    // through an index, never by reading a whole table.
    const planOf = (re) => seenSql.filter((x) => re.test(x.sql)).flatMap((x) => rowsOf(sqlite, "EXPLAIN QUERY PLAN " + x.sql, ...x.args).map((p) => p.detail));
    const delPlan = planOf(/^DELETE FROM push_deliveries\b/);
    t("retention: old deliveries are found through their campaign, never a scan of the deliveries table",
      seenSql.filter((x) => /^DELETE FROM push_deliveries\b/.test(x.sql)).length === 1 &&
      delPlan.some((d) => /^SEARCH (push_deliveries|d) USING ((COVERING )?INDEX \w+|PRIMARY KEY) \(campaign_id=\?\)$/.test(d)) &&
      !delPlan.some((d) => /^SCAN (push_deliveries|d)\b/.test(d)), delPlan);
    const limPlan = planOf(/^DELETE FROM push_limits\b/);
    t("retention: old rate-limit days are a range of push_limits' key (day first), never a scan",
      limPlan.some((d) => /^SEARCH push_limits USING (COVERING )?INDEX \w+ \(day<\?\)$/.test(d)) && !limPlan.some((d) => /^SCAN push_limits\b/.test(d)), limPlan);
    sqlite.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('w', ?, 'status', 1)").run(ago(10).slice(0, 10));
    await call(makeEnv(d1(sqlite)), Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: nextIp() }); // another isolate, same D1
    t("retention: not a second time the same day, not even from another isolate", count("SELECT COUNT(*) AS n FROM push_limits WHERE visitor = 'w'") === 1);
    r = await admin(makeEnv(db), { action: "cleanup" });
    t("retention: the owner's cleanup command sweeps the topic row left without a subscription", r.status === 200 && r.data.orphan_topics_deleted === 1 &&
      r.data.limits_deleted === 1 && count("SELECT COUNT(*) AS n FROM push_topics") === 0, r.data);
  }

  // ── the daily run starts after the answer, so no reader waits for it ──
  {
    const sqlite = new DatabaseSync(":memory:");
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let held = 0;
    const db = d1(sqlite, { hold: async (sql) => { if (/^DELETE FROM push_limits\b/.test(sql)) { held++; await gate; } } });
    await ensureSchema(db);
    sqlite.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('v', ?, 'status', 1)").run(new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10));
    sqlite.prepare("INSERT INTO push_settings (key, value) VALUES ('last_cleanup', ?)").run(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
    const waits = [];
    const before = logged.length;
    const pending = call(makeEnv(db), Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: nextIp(), waitUntil: (p) => waits.push(p) });
    const first = await Promise.race([pending, new Promise((resolve) => setTimeout(() => resolve("still waiting"), 3000))]);
    for (let i = 0; i < 100 && held === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    t("after the answer: the reader has its 200 while the cleanup is still running (held), handed to waitUntil",
      first !== "still waiting" && first.status === 200 && held === 1 && waits.length === 1 && logged.length === before,
      { first: first === "still waiting" ? first : first.status, held, waits: waits.length, logged: logged.length - before });
    release();
    await pending;
    await Promise.all(waits);
    const lines = logged.slice(before).map((l) => JSON.parse(l));
    t("after the answer: once it is done, the request writes its one log line, with auto_cleanup", lines.length === 1 && lines[0].status === 200 &&
      lines[0].auto_cleanup && lines[0].auto_cleanup.limits_deleted === 1, lines);
  }

  // ── one purge that fails undoes none of the others ───────────────
  {
    const sqlite = new DatabaseSync(":memory:");
    const db = d1(sqlite, { seen: (sql) => { if (/^DELETE FROM push_deliveries\b/.test(sql)) throw new Error("D1_ERROR: simulated"); } });
    await ensureSchema(db);
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
    sqlite.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('v', ?, 'status', 1)").run(ago(10).slice(0, 10));
    sqlite.prepare("INSERT INTO push_rejected_hosts (day, host, count) VALUES (?, 'old.example', 1)").run(ago(40).slice(0, 10));
    sqlite.prepare("INSERT INTO push_campaigns (id, title, url, topics, locales, ttl, urgency, status, created_at, finished_at) " +
      "VALUES ('cmp_oldoldoldo', 'Old', '/', '[\"updates\"]', '[]', 60, 'normal', 'sent', ?, ?)").run(ago(200), ago(200));
    sqlite.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES ('cmp_oldoldoldo', 'x', 'sent', ?)").run(ago(200));
    sqlite.prepare("INSERT INTO push_settings (key, value) VALUES ('last_cleanup', ?)").run(ago(1).slice(0, 10));
    const before = logged.length;
    r = await call(makeEnv(db), Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: nextIp() });
    const x = logged.slice(before).map((l) => JSON.parse(l)).find((l) => l.auto_cleanup) || {};
    t("one purge fails: it reads error, and the rate-limit day and the refused host are still deleted", r.status === 200 &&
      x.auto_cleanup && x.auto_cleanup.deliveries_deleted === "error" && x.auto_cleanup.limits_deleted === 1 &&
      x.auto_cleanup.rejected_hosts_deleted === 1 && one(sqlite, "SELECT COUNT(*) AS n FROM push_limits WHERE visitor = 'v'").n === 0 &&
      one(sqlite, "SELECT COUNT(*) AS n FROM push_deliveries").n === 1, x.auto_cleanup);
  }

  // ── a large backlog is purged over several days, within a budget ──
  {
    const sqlite = new DatabaseSync(":memory:");
    const db = d1(sqlite);
    await ensureSchema(db);
    const k = purgeRows(undefined);
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
    const camp = (id, finished) => sqlite.prepare("INSERT INTO push_campaigns (id, title, url, topics, locales, ttl, urgency, status, created_at, finished_at) " +
      "VALUES (?, 'Big', '/', '[\"updates\"]', '[]', 60, 'normal', 'sent', ?, ?)").run(id, finished, finished);
    camp("cmp_bigbigbigb", ago(200));
    camp("cmp_newnewnewn", ago(10));
    const ins = sqlite.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES (?, ?, 'sent', ?)");
    sqlite.exec("BEGIN");
    for (let i = 0; i < k + 5; i++) ins.run("cmp_bigbigbigb", i.toString(16).padStart(64, "0"), ago(200));
    for (let i = 0; i < 3; i++) ins.run("cmp_newnewnewn", i.toString(16).padStart(64, "0"), ago(10));
    sqlite.exec("COMMIT");
    const of = (id) => one(sqlite, "SELECT COUNT(*) AS n FROM push_deliveries WHERE campaign_id = ?", id).n;
    const runDay = async () => {
      sqlite.prepare("INSERT INTO push_settings (key, value) VALUES ('last_cleanup', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
        .run(ago(1).slice(0, 10));
      const mark = logged.length;
      await call(makeEnv(d1(sqlite)), Object.assign({ action: "status" }, owner(await device("fcm"))), { ip: nextIp() }); // a new isolate each day
      return (logged.slice(mark).map((l) => JSON.parse(l)).find((l) => l.auto_cleanup) || {}).auto_cleanup || {};
    };
    const day1 = await runDay();
    t("backlog: the first day deletes " + k + " rows, the day's budget, and says more is left", day1.deliveries_deleted === k && day1.more === true &&
      of("cmp_bigbigbigb") === 5, day1);
    const day2 = await runDay();
    t("backlog: the next day finishes it; a campaign that finished 10 days ago keeps its rows", day2.deliveries_deleted === 5 && day2.more === false &&
      of("cmp_bigbigbigb") === 0 && of("cmp_newnewnewn") === 3, day2);
  }
  {
    // One budget for every table: rate-limit days first, then gone rows, then deliveries.
    const sqlite = new DatabaseSync(":memory:");
    const db = d1(sqlite);
    await ensureSchema(db);
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
    for (let i = 0; i < 30; i++) sqlite.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES (?, ?, 'status', 1)").run("v" + i, ago(10).slice(0, 10));
    sqlite.prepare("INSERT INTO push_campaigns (id, title, url, topics, locales, ttl, urgency, status, created_at, finished_at) " +
      "VALUES ('cmp_oldoldoldo', 'Old', '/', '[\"updates\"]', '[]', 60, 'normal', 'sent', ?, ?)").run(ago(200), ago(200));
    for (let i = 0; i < 250; i++) {
      sqlite.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES ('cmp_oldoldoldo', ?, 'sent', ?)").run("s" + i, ago(200));
    }
    const now = new Date().toISOString();
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await cleanup(db, now, { rows: 100 }));
    t("purge budget: shared by every table (30 rate-limit rows + 70 deliveries, then 100, then the last 80)", runs[0].limits_deleted === 30 &&
      runs[0].deliveries_deleted === 70 && runs[0].more === true && runs[1].limits_deleted === 0 && runs[1].deliveries_deleted === 100 &&
      runs[1].more === true && runs[2].deliveries_deleted === 80 && runs[2].more === false, runs);
    const e = makeEnv(db);
    for (const bad of [0, -1, 1.5, "5", LIMITS.purgeRowsMax + 1]) {
      r = await admin(e, { action: "cleanup", max_rows: bad });
      t("cleanup: max_rows " + show(bad) + " refused, 400 bad_max_rows", r.status === 400 && r.data.error === "bad_max_rows", r);
    }
    for (let i = 0; i < 3; i++) sqlite.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES (?, ?, 'status', 1)").run("w" + i, ago(10).slice(0, 10));
    r = await admin(e, { action: "cleanup", max_rows: 2 });
    t("cleanup: max_rows 2 deletes 2 and says more is left", r.status === 200 && r.data.max_rows === 2 && r.data.limits_deleted === 2 && r.data.more === true, r.data);
    const server = await serve(e);
    const out = await cli(["cleanup", "--max-rows", "5"], "http://127.0.0.1:" + server.address().port + "/api/push");
    server.close();
    let data = null;
    try { data = JSON.parse(out.stdout); } catch (err) { data = null; }
    t("CLI cleanup --max-rows 5: passed on as max_rows (exit 0)", out.code === 0 && data && data.max_rows === 5 && data.limits_deleted === 1 && data.more === false,
      { code: out.code, data, stderr: out.stderr.slice(0, 200) });
    const bad = await cli(["cleanup", "--max-rows", "0"], "http://127.0.0.1:9/api/push");
    t("CLI cleanup --max-rows 0: a usage error (exit 2), nothing sent", bad.code === 2, bad.stderr.slice(0, 200));
  }

  // ── the owner's CLI marks what stats cannot vouch for ────────────
  {
    const fx = freshDb();
    const e = makeEnv(fx.db);
    await enroll(e, "fcm", ["updates", "c:library/heart-symbols"], "en");
    await enroll(e, "fcm", ["c:library/no-such-collection-zz"], "zz");
    await enroll(e, "mozilla", ["c:library/no-such-collection-zz", "c:ko/library/byeol-giho"], "ko");
    const server = await serve(e);
    const out = await cli(["stats"], "http://127.0.0.1:" + server.address().port + "/api/push");
    server.close();
    let data = null;
    try { data = JSON.parse(out.stdout); } catch (err) { data = null; }
    t("CLI stats: followed collections with no page here and unpublished locales are listed apart (exit 0)", out.code === 0 && data &&
      data.by_topic["c:library/no-such-collection-zz"] === 2 &&
      show(data.unverified) === show({ topics: { "c:library/no-such-collection-zz": 2 }, locales: { zz: 1 } }),
      { code: out.code, unverified: data && data.unverified, stderr: out.stderr.slice(0, 300) });
  }

  // ── the CLI warns when --locales comes with a collection topic ─────
  // Following never changes a reader's locale, so the filter would leave
  // out the followers who subscribed in another language.
  {
    const fx = freshDb();
    const server = await serve(makeEnv(fx.db));
    const base = "http://127.0.0.1:" + server.address().port + "/api/push";
    const create = (topics, locales) => cli(["create", "--title", "New hearts", "--url", "/library/heart-symbols/", "--topics", topics]
      .concat(locales ? ["--locales", locales] : []), base);
    const mixed = await create("new-symbols,c:library/heart-symbols", "en");
    const general = await create("new-symbols", "en");
    const followed = await create("c:library/heart-symbols");
    server.close();
    t("CLI create: --locales with a collection topic warns on stderr, naming it, and the campaign is still created (exit 0)",
      mixed.code === 0 && /"http_status": 201/.test(mixed.stdout) &&
      /warning: --locales leaves out the followers of c:library\/heart-symbols who subscribed in another language/.test(mixed.stderr),
      { code: mixed.code, stderr: mixed.stderr.slice(0, 300) });
    t("CLI create: no warning for --locales on a general topic, nor for a collection topic without --locales",
      [general, followed].every((out) => out.code === 0 && /"http_status": 201/.test(out.stdout) && !/warning/.test(out.stderr)),
      { general: general.stderr.slice(0, 200), followed: followed.stderr.slice(0, 200) });
  }
} finally {
  globalThis.fetch = realFetch;
  for (const k of Object.keys(realConsole)) console[k] = realConsole[k];
}

// ── 4. What the handler logged ─────────────────────────────────────
t("one log line per request", logged.length === requestsMade, { logged: logged.length, requestsMade });
t("every log line is one JSON object with evt:push", logged.every((l) => { try { return JSON.parse(l).evt === "push"; } catch (e) { return false; } }),
  logged.find((l) => { try { return JSON.parse(l).evt !== "push"; } catch (e) { return true; } }));
const blob = logged.join("\n");
const secrets = [SECRET, SALT, vk.privateJwk.d, other.privateJwk.d];
for (const d of devices.values()) secrets.push(d.endpoint, d.tok, d.p256dh, d.authB64, d.id.slice(0, 9));
for (const ip of ipsUsed) secrets.push(ip);
const leaks = secrets.filter((s) => s && blob.includes(s));
t("nothing logged carries an endpoint, a key, an IP, the admin token or more than 8 hex of an id (" + secrets.length + " values checked)", leaks.length === 0, leaks.slice(0, 3));
t("a send logs its counts", logged.some((l) => { const x = JSON.parse(l); return x.action === "campaign_send" && x.status === 200 && typeof x.sent === "number"; }));

// ── 5. What the owner reads before deploying ──────────────────────
// Every variable the registry or the CLI reads is named in the runbook, and
// the middleware's banner names every API route _routes.json sends to
// Functions (each one bills an invocation per request).
{
  const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const runbook = read("docs/architecture/web-push.md");
  const vars = new Set();
  for (const f of ["push.js", "_push-crypto.js", "_push-rules.js", "_push-send.js", "_push-store.js"]) {
    for (const m of read("functions/api/" + f).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)) vars.add(m[1]);
  }
  for (const m of read("scripts/push-campaign.js").matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]+)/g)) vars.add(m[1]);
  const undocumented = Array.from(vars).filter((v) => !runbook.includes("`" + v));
  t("runbook: every variable the registry and the CLI read is documented (" + vars.size + " read)",
    vars.size >= 9 && vars.has("PUSH_API_BASE") && vars.has("PUSH_DAILY_DELIVERIES") && undocumented.length === 0, undocumented);
  const lines = read("functions/_middleware.js").split("\n");
  const banner = lines.slice(0, lines.findIndex((l) => !l.startsWith("//"))).join("\n");
  const routes = JSON.parse(read("_routes.json")).include.filter((r) => r !== "/");
  const unnamed = routes.filter((r) => !banner.includes(r));
  t("middleware banner names every API route _routes.json includes", routes.includes("/api/push") && unnamed.length === 0, unnamed);
}

process.stdout.write("\n" + pass + " passed, " + fail + " failed\n");
// The failures again after the count: the CI gate runner shows only the last 25 lines of a suite's output.
if (failures.length) {
  process.stdout.write("\nFailed:\n");
  for (const l of failures.slice(0, 20)) process.stdout.write((l.length > 400 ? l.slice(0, 400) + "..." : l) + "\n");
  if (failures.length > 20) process.stdout.write("... and " + (failures.length - 20) + " more above\n");
}
process.exit(fail ? 1 : 0);
