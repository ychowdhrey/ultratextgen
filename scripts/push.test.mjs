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
import {
  b64urlEncode, b64urlDecode, concat, encryptPayload, importVapidKeys, vapidAuthHeader, generateVapidKeys,
  sha256Hex, MAX_PLAINTEXT
} from "../functions/api/_push-crypto.js";
import {
  isPushHost, validateSubscription, normaliseTopics, normaliseLocale, normaliseSource, validateCampaign,
  isCampaignPath, buildPayload, cleanText, LIMITS
} from "../functions/api/_push-rules.js";
import { claimBatch, getCampaign } from "../functions/api/_push-store.js";
import { sendOne, campaignTopic } from "../functions/api/_push-send.js";
import { onRequestPost, onRequestGet } from "../functions/api/push.js";

// PASS/FAIL go straight to the streams: console.log is captured below to
// check what the handler logs.
let pass = 0;
let fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; process.stdout.write("PASS " + name + "\n"); }
  else { fail++; process.stderr.write("FAIL " + name + (detail !== undefined ? "  got=" + show(detail) : "") + "\n"); }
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

// ── 3. End to end over SQLite and a recording push service ────────
// A D1-shaped adapter. batch() runs as one transaction with nothing
// interleaved, as D1's does; `{ batch: false }` leaves it out so the store's
// statement-by-statement path runs too. `hold(sql)` lets a test pause a query
// after it has read, to force two senders into the same race every time.
// Like D1, prepare() touches nothing (the SQL is compiled when it runs, so a
// batch can create a table and then its index) and bind() returns a new
// statement.
function d1(sqlite, { batch = true, hold = null } = {}) {
  function statement(sql, args) {
    return {
      bind(...a) { return statement(sql, a); },
      async all() {
        const results = sqlite.prepare(sql).all(...args);
        if (hold) await hold(sql);
        return { results };
      },
      async first() { return sqlite.prepare(sql).get(...args) ?? null; },
      async run() { const r = sqlite.prepare(sql).run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
      runNow() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; }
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
const SUBJECT = "mailto:push-test@example.com";
const ORIGIN = "https://ultratextgen.com";
const API = "https://ultratextgen.com/api/push";
function makeEnv(db, extra) {
  return Object.assign({
    PUSH_DB: db, PUSH_ADMIN_TOKEN: SECRET, VAPID_PUBLIC_KEY: vk.publicKey,
    VAPID_PRIVATE_JWK: JSON.stringify(vk.privateJwk), VAPID_SUBJECT: SUBJECT, PUSH_SENDING: "on"
  }, extra || {});
}

let requestsMade = 0;
const ipsUsed = new Set();
async function call(env, body, { ip = "203.0.113.7", origin = ORIGIN, admin = false, token } = {}) {
  const headers = { "content-type": "application/json", "cf-connecting-ip": ip };
  ipsUsed.add(ip);
  if (origin) headers.origin = origin;
  if (admin) headers["x-admin-token"] = token || SECRET;
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  requestsMade++;
  const res = await onRequestPost({ request: new Request(API, { method: "POST", headers, body: raw }), env });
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
  r = await call({ PUSH_DB: freshDb().db, PUSH_ADMIN_TOKEN: "too-short" }, { action: "status" });
  t("a PUSH_ADMIN_TOKEN under 24 characters: 503 not_configured", r.status === 503, r);
  const g = await onRequestGet({ request: new Request(API), env: {} });
  t("GET: 405 with Allow: POST", g.status === 405 && g.headers.get("allow") === "POST", g.status);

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
  r = await call(env, Object.assign({ action: "status" }, owner(d1v, { auth: dSrc.authB64 })), { ip: nextIp() });
  t("status: the wrong auth 403", r.status === 403 && r.data.error === "forbidden", r);
  r = await call(env, Object.assign({ action: "status" }, owner(await device("apple"))), { ip: nextIp() });
  t("status: an unknown endpoint is simply not subscribed", r.status === 200 && r.data.subscribed === false, r);
  r = await call(env, Object.assign({ action: "update", topics: ["emoji"], locale: "ko" }, owner(d1v, { auth: dSrc.authB64 })), { ip: nextIp() });
  t("update: the wrong auth 403, nothing changed", r.status === 403 &&
    one(main.sql, "SELECT locale FROM push_subscriptions WHERE id = ?", d1v.id).locale === "en", r);
  r = await call(env, Object.assign({ action: "update", topics: ["emoji", "c:ko/library/byeol-giho"], locale: "ko" }, owner(d1v)), { ip: nextIp() });
  t("update: the right auth changes topics and locale", r.status === 200 && show(r.data.topics) === '["c:ko/library/byeol-giho","emoji"]' && r.data.locale === "ko", r);
  r = await call(env, Object.assign({ action: "update", topics: [] }, owner(d1v)), { ip: nextIp() });
  t("update: every topic off is allowed (the device stays registered)", r.status === 200 && r.data.topics.length === 0 && r.data.locale === "ko", r);
  r = await call(env, Object.assign({ action: "update" }, owner(d1v)), { ip: nextIp() });
  t("update: nothing to change 400", r.status === 400 && r.data.error === "nothing_to_update", r);
  r = await call(env, Object.assign({ action: "update", locale: "de" }, owner(await device("fcm"))), { ip: nextIp() });
  t("update: an unknown endpoint 404", r.status === 404, r);
  r = await call(env, Object.assign({ action: "unsubscribe" }, owner(d1v, { auth: dSrc.authB64 })), { ip: nextIp() });
  t("unsubscribe: the wrong auth 403, row kept", r.status === 403 && one(main.sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?", d1v.id).n === 1, r);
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
  t("campaign_get: remaining 5, pending 0", r.status === 200 && r.data.remaining === 5 && r.data.pending === 0, r.data);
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
  let last;
  do {
    last = await admin(envC, { action: "campaign_send", id: cA, limit: 2 });
    rounds++;
  } while (last.status === 200 && !last.data.done && rounds < 10);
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
    // The store alone, without the HTTP layer: two claims at once.
    const fy = freshDb(opts);
    const e2 = makeEnv(fy.db);
    for (let i = 0; i < 6; i++) await enroll(e2, "fcm", ["updates"], "en");
    const c2 = (await admin(e2, { action: "campaign_create", title: "Race 2", url: "/", topics: ["updates"] })).data.campaign.id;
    const campaign = await getCampaign(fy.db, c2);
    const [x, y] = await Promise.all([claimBatch(fy.db, campaign, 40, "2026-12-08T00:00:00.000Z"), claimBatch(fy.db, campaign, 40, "2026-12-08T00:00:00.000Z")]);
    const overlap = x.filter((s) => y.some((u) => u.id === s.id)).length;
    t(label + ": claimBatch twice at once: 6 claimed in total, none by both", x.length + y.length === 6 && overlap === 0, { x: x.length, y: y.length, overlap });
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
    fx.sql.prepare("INSERT INTO push_deliveries (campaign_id, subscription_id, status, attempted_at) VALUES ('cmp_oldoldoldo', 'x', 'sent', ?)")
      .run(new Date(Date.now() - 200 * 86400000).toISOString());
    fx.sql.prepare("INSERT INTO push_limits (visitor, day, kind, count) VALUES ('v', '2026-01-01', 'status', 3)").run();
    r = await admin(e, { action: "cleanup" });
    t("cleanup: old gone row, old delivery and old rate-limit day removed", r.status === 200 && r.data.gone_deleted === 1 &&
      r.data.deliveries_deleted === 1 && r.data.limits_deleted === 1, r.data);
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
    t("429: no request starts after the first 429 (6 in flight, not 12)", pushLog.length === 6, pushLog.length);
    t("429: retry_after from Retry-After, not done, nothing counted sent", r.status === 200 && r.data.retry_after === 120 &&
      r.data.done === false && r.data.rate_limited === 6 && r.data.released === 12 && r.data.sent === 0, r.data);
    t("429: every claim released, so all 12 are still to send", r.data.pending === 0 && r.data.remaining === 12 &&
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_deliveries").n === 0, r.data);
    pushLog.length = 0;
    r = await admin(e, { action: "campaign_send", id, limit: 40 });
    const hits = countBy(pushLog);
    t("429: the next send delivers all 12, each once", r.data.done === true && r.data.sent === 12 && pushLog.length === 12 && ds.every((d) => hits[d.endpoint] === 1), r.data);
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
    const rr = one(fx.sql, "SELECT status, failure_count FROM push_subscriptions WHERE id = ?", refused.id);
    t("403 (VAPID refused) never counts against the subscription", rr.status === "active" && rr.failure_count === 0, rr);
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
    for (let i = 0; i < LIMITS.rejectedHostsPerDay + 5; i++) await call(e, refused("https://h" + i + ".example/x"), { ip: nextIp() });
    t("refused hosts: at most " + LIMITS.rejectedHostsPerDay + " distinct hosts recorded a day",
      one(fx.sql, "SELECT COUNT(*) AS n FROM push_rejected_hosts").n === LIMITS.rejectedHostsPerDay);
    t("the log records the refusal, never the refused host or its URL", logged.some((l) => l.includes('"error":"endpoint_not_allowed"')) &&
      !logged.some((l) => l.includes("newvendor") || l.includes("jmt18") || l.includes("/push/abc123") || l.includes("169.254") || l.includes("meta-data")));
    fx.sql.prepare("INSERT INTO push_rejected_hosts (day, host, count) VALUES ('2026-01-01', 'old.example', 1)").run();
    r = await admin(e, { action: "cleanup" });
    t("cleanup: refused-host counts older than 30 days removed", r.status === 200 && r.data.rejected_hosts_deleted === 1, r.data);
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
} finally {
  globalThis.fetch = realFetch;
  for (const k of Object.keys(realConsole)) console[k] = realConsole[k];
}

// ── 4. What the handler logged ─────────────────────────────────────
t("one log line per request", logged.length === requestsMade, { logged: logged.length, requestsMade });
t("every log line is one JSON object with evt:push", logged.every((l) => { try { return JSON.parse(l).evt === "push"; } catch (e) { return false; } }),
  logged.find((l) => { try { return JSON.parse(l).evt !== "push"; } catch (e) { return true; } }));
const blob = logged.join("\n");
const secrets = [SECRET, vk.privateJwk.d, other.privateJwk.d];
for (const d of devices.values()) secrets.push(d.endpoint, d.tok, d.p256dh, d.authB64, d.id.slice(0, 9));
for (const ip of ipsUsed) secrets.push(ip);
const leaks = secrets.filter((s) => s && blob.includes(s));
t("nothing logged carries an endpoint, a key, an IP, the admin token or more than 8 hex of an id (" + secrets.length + " values checked)", leaks.length === 0, leaks.slice(0, 3));
t("a send logs its counts", logged.some((l) => { const x = JSON.parse(l); return x.action === "campaign_send" && x.status === 200 && typeof x.sent === "number"; }));

process.stdout.write("\n" + pass + " passed, " + fail + " failed\n");
process.exit(fail ? 1 : 0);
