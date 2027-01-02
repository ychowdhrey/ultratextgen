// _push-crypto.js: Web Push message encryption and VAPID, on WebCrypto alone.
//
// Unrouted module (the leading underscore keeps it a code module, and it
// exports no onRequest handler). Shared by functions/api/push.js,
// scripts/push-campaign.js (key generation) and scripts/push.test.mjs, so the
// bytes the test reproduces are the bytes production sends.
//
// No dependency of any kind: globalThis.crypto.subtle is the same API in
// Cloudflare Workers and in Node 22, and nothing here touches the network.
//
//   encryptPayload   RFC 8291 (Message Encryption for Web Push) over the
//                    RFC 8188 "aes128gcm" content coding, one record
//   vapidAuthHeader  RFC 8292 (VAPID): "vapid t=<ES256 JWT>, k=<public key>"
//   importVapidKeys  the server's identity key pair from the environment,
//                    refused unless the private key matches the public one
//
// A push service can read none of the payload: it is encrypted to the keys
// the browser generated for this one subscription, and only that browser can
// decrypt it.

const subtle = () => globalThis.crypto.subtle;
const utf8 = (s) => new TextEncoder().encode(s);

// Every failure here carries a stable `code`, so callers can answer with it
// and log it without ever logging key material or a message that might
// contain an endpoint.
export class PushCryptoError extends Error {
  constructor(code) {
    super(code);
    this.name = "PushCryptoError";
    this.code = code;
  }
}

// ── bytes ─────────────────────────────────────────────────────────────────

export function concat(...parts) {
  let size = 0;
  for (const p of parts) size += p.length;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function b64urlEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Strict: only the URL-safe alphabet, optional "=" padding, nothing else.
// Throws PushCryptoError("bad_base64url") rather than guessing.
const B64URL = /^[A-Za-z0-9_-]*={0,2}$/;
export function b64urlDecode(str) {
  if (typeof str !== "string" || !B64URL.test(str)) throw new PushCryptoError("bad_base64url");
  const s = str.replace(/=+$/, "");
  if (s.length % 4 === 1) throw new PushCryptoError("bad_base64url");
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256(data) {
  const bytes = typeof data === "string" ? utf8(data) : data;
  return new Uint8Array(await subtle().digest("SHA-256", bytes));
}

export async function sha256Hex(data) {
  return Array.from(await sha256(data), (b) => b.toString(16).padStart(2, "0")).join("");
}

// True when `bytes` is an uncompressed P-256 point that lies on the curve.
// RFC 8291 section 7 asks the sender to validate the receiver's key; WebCrypto
// does it at import, so an import that throws is the answer.
export async function isP256Point(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 65 || bytes[0] !== 0x04) return false;
  try {
    await subtle().importKey("raw", bytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return true;
  } catch (e) {
    return false;
  }
}

// ── HKDF (RFC 5869) through WebCrypto ─────────────────────────────────────

async function hkdf(salt, ikm, info, length) {
  const key = await subtle().importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

// ── RFC 8291 + RFC 8188 ───────────────────────────────────────────────────

export const RECORD_SIZE = 4096;
// salt 16 + record size 4 + key id length 1 + key id 65 = 86 header octets;
// each record adds the 0x02 delimiter and a 16-octet AES-GCM tag.
const HEADER_SIZE = 86;
export const MAX_PLAINTEXT = RECORD_SIZE - HEADER_SIZE - 1 - 16; // 3993

const KEY_INFO = utf8("WebPush: info\0");
const CEK_INFO = utf8("Content-Encoding: aes128gcm\0");
const NONCE_INFO = utf8("Content-Encoding: nonce\0");

// plaintext   Uint8Array, at most MAX_PLAINTEXT octets
// uaPublic    the subscription's p256dh key, 65 octets
// authSecret  the subscription's auth secret, 16 octets
// salt, asKeyPair are injectable ONLY so a test can reproduce RFC 8291
//   Appendix A byte for byte. Production passes neither: every message gets
//   a fresh random salt and a fresh application-server key pair, as
//   RFC 8291 section 3.1 requires.
export async function encryptPayload({ plaintext, uaPublic, authSecret, salt, asKeyPair }) {
  if (!(plaintext instanceof Uint8Array)) throw new PushCryptoError("bad_plaintext");
  if (plaintext.length > MAX_PLAINTEXT) throw new PushCryptoError("payload_too_large");
  if (!(uaPublic instanceof Uint8Array) || uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new PushCryptoError("bad_ua_key");
  }
  if (!(authSecret instanceof Uint8Array) || authSecret.length !== 16) throw new PushCryptoError("bad_auth_secret");
  const saltBytes = salt || globalThis.crypto.getRandomValues(new Uint8Array(16));
  if (!(saltBytes instanceof Uint8Array) || saltBytes.length !== 16) throw new PushCryptoError("bad_salt");

  let uaKey;
  try {
    uaKey = await subtle().importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  } catch (e) {
    throw new PushCryptoError("bad_ua_key"); // not a point on P-256
  }
  const pair = asKeyPair || (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
  const asPublic = pair.publicKey instanceof Uint8Array
    ? pair.publicKey
    : new Uint8Array(await subtle().exportKey("raw", pair.publicKey));

  const ecdhSecret = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: uaKey }, pair.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdhSecret, concat(KEY_INFO, uaPublic, asPublic), 32);
  const cek = await hkdf(saltBytes, ikm, CEK_INFO, 16);
  const nonce = await hkdf(saltBytes, ikm, NONCE_INFO, 12);

  const aesKey = await subtle().importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = concat(plaintext, new Uint8Array([0x02])); // last (and only) record
  const ciphertext = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, record)
  );

  const header = new Uint8Array(HEADER_SIZE);
  header.set(saltBytes, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE, false);
  header[20] = 65;
  header.set(asPublic, 21);
  const body = concat(header, ciphertext);
  if (body.length > RECORD_SIZE) throw new PushCryptoError("payload_too_large");
  return body;
}

// ── VAPID (RFC 8292) ──────────────────────────────────────────────────────

// VAPID_PUBLIC_KEY   base64url of the 65-octet uncompressed P-256 point (the
//                    same string the browser passes as applicationServerKey)
// VAPID_PRIVATE_JWK  JSON text of the matching P-256 JWK with d, x and y
// Returns { publicKey (65 octets), publicKeyB64, privateKey (CryptoKey) }.
export async function importVapidKeys(env) {
  const pubText = env && env.VAPID_PUBLIC_KEY;
  const jwkText = env && env.VAPID_PRIVATE_JWK;
  if (!pubText || !jwkText) throw new PushCryptoError("vapid_not_configured");

  let publicKey;
  try { publicKey = b64urlDecode(String(pubText).trim()); } catch (e) { throw new PushCryptoError("vapid_bad_public_key"); }
  if (publicKey.length !== 65 || publicKey[0] !== 0x04) throw new PushCryptoError("vapid_bad_public_key");

  let jwk;
  try { jwk = JSON.parse(String(jwkText)); } catch (e) { throw new PushCryptoError("vapid_bad_private_key"); }
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256") throw new PushCryptoError("vapid_bad_private_key");
  let d, x, y;
  try { d = b64urlDecode(jwk.d); x = b64urlDecode(jwk.x); y = b64urlDecode(jwk.y); } catch (e) {
    throw new PushCryptoError("vapid_bad_private_key");
  }
  if (d.length !== 32 || x.length !== 32 || y.length !== 32) throw new PushCryptoError("vapid_bad_private_key");
  if (!bytesEqual(x, publicKey.subarray(1, 33)) || !bytesEqual(y, publicKey.subarray(33, 65))) {
    throw new PushCryptoError("vapid_key_mismatch");
  }

  let privateKey, verifyKey;
  try {
    // A clean JWK: any key_ops, ext or alg the stored text carries is ignored.
    privateKey = await subtle().importKey(
      "jwk",
      { kty: "EC", crv: "P-256", d: b64urlEncode(d), x: b64urlEncode(x), y: b64urlEncode(y) },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  } catch (e) {
    // x and y matched the public key above, so a refusal here means d does
    // not belong to them.
    throw new PushCryptoError("vapid_key_mismatch");
  }
  try {
    verifyKey = await subtle().importKey("raw", publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  } catch (e) {
    throw new PushCryptoError("vapid_bad_public_key");
  }
  // Not every runtime checks d against x,y at import. A signature that the
  // public key cannot verify would be refused by every push service, so the
  // pair is proven here, once, instead of failing every message.
  const probe = utf8("utg-vapid-self-test");
  const sig = await subtle().sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, probe);
  if (!(await subtle().verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, sig, probe))) {
    throw new PushCryptoError("vapid_key_mismatch");
  }
  return { publicKey, publicKeyB64: b64urlEncode(publicKey), privateKey };
}

const VAPID_MAX_SECONDS = 24 * 3600; // RFC 8292 section 2: exp no more than 24 h ahead
const VAPID_DEFAULT_SECONDS = 12 * 3600;
const VAPID_MIN_LEFT = 3600; // a cached token is reused only while > 1 h remains

export function isVapidSubject(subject) {
  if (typeof subject !== "string" || subject.length > 200 || /\s/.test(subject)) return false;
  if (/^mailto:[^@]+@[^@]+\.[^@]+$/.test(subject)) return true;
  try { return new URL(subject).protocol === "https:"; } catch (e) { return false; }
}

// Finished tokens kept across invocations: at most this many (a few push
// services, plus one per WNS shard), the oldest dropped first.
export const VAPID_SHARED_MAX = 256;

// "vapid t=<jwt>, k=<public key>" for one push service.
//   endpoint    the subscription's endpoint; aud is its origin
//   subject     VAPID_SUBJECT, a mailto: or https: contact for the push service
//   keys        from importVapidKeys
//   now         milliseconds since the epoch (default Date.now())
//   ttlSeconds  token lifetime, default 12 h, never more than 24 h
//   cache       optional Map for one invocation: may hold a token still being
//               signed, so the requests of one batch share one signature.
//   shared      optional Map that outlives the invocation (push.js keeps one
//               at module scope, so every call an isolate serves reuses it).
//               It only ever holds finished strings: a promise is never
//               handed from one request to another.
// A token is per push service (aud) and is reused while more than an hour
// of it is left, so a warm isolate signs about once per service every 11 h.
// Apple asks senders not to refresh it more often than once an hour; a new
// isolate (another location, or after a deploy) still signs its own, which
// is the price of never storing a live token where D1 readers could use it.
export async function vapidAuthHeader({ endpoint, subject, keys, now, ttlSeconds, cache, shared }) {
  const ttl = ttlSeconds === undefined ? VAPID_DEFAULT_SECONDS : ttlSeconds;
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > VAPID_MAX_SECONDS) throw new PushCryptoError("vapid_bad_ttl");
  if (!isVapidSubject(subject)) throw new PushCryptoError("vapid_bad_subject");
  if (!keys || !keys.privateKey || !keys.publicKeyB64) throw new PushCryptoError("vapid_not_configured");
  let aud;
  try { aud = new URL(endpoint).origin; } catch (e) { throw new PushCryptoError("bad_endpoint"); }
  if (!/^https:\/\//.test(aud)) throw new PushCryptoError("bad_endpoint");

  const nowSec = Math.floor((now === undefined ? Date.now() : now) / 1000);
  const usable = (hit) => hit && hit.exp - nowSec >= VAPID_MIN_LEFT && hit.exp - nowSec <= VAPID_MAX_SECONDS;
  const cacheKey = keys.publicKeyB64 + " " + aud + " " + subject;
  if (cache) {
    const hit = cache.get(cacheKey);
    if (usable(hit)) return hit.value;
  }
  if (shared) {
    const hit = shared.get(cacheKey);
    if (usable(hit) && typeof hit.value === "string") {
      if (cache) cache.set(cacheKey, hit);
      return hit.value;
    }
  }
  const exp = nowSec + ttl;
  const value = signVapid(aud, exp, subject, keys);
  if (cache) {
    cache.set(cacheKey, { exp, value });
    value.catch(() => cache.delete(cacheKey));
  }
  if (shared) {
    value.then((token) => {
      shared.delete(cacheKey); // re-inserted last, so the oldest entry is the first key
      shared.set(cacheKey, { exp, value: token });
      while (shared.size > VAPID_SHARED_MAX) shared.delete(shared.keys().next().value);
    }, () => {});
  }
  return value;
}

async function signVapid(aud, exp, subject, keys) {
  const header = b64urlEncode(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(utf8(JSON.stringify({ aud, exp, sub: subject })));
  const signingInput = header + "." + claims;
  // WebCrypto's ECDSA output is already IEEE P1363 r||s, which is exactly
  // the JWS ES256 signature encoding (RFC 7518 section 3.4); no DER to unwrap.
  const sig = new Uint8Array(
    await subtle().sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, utf8(signingInput))
  );
  if (sig.length !== 64) throw new PushCryptoError("vapid_bad_signature");
  return "vapid t=" + signingInput + "." + b64urlEncode(sig) + ", k=" + keys.publicKeyB64;
}

// A new VAPID identity, for scripts/push-campaign.js keys. The public key goes
// into the client config and VAPID_PUBLIC_KEY; the JWK only into the
// VAPID_PRIVATE_JWK secret.
export async function generateVapidKeys() {
  const pair = await subtle().generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = new Uint8Array(await subtle().exportKey("raw", pair.publicKey));
  const jwk = await subtle().exportKey("jwk", pair.privateKey);
  return {
    publicKey: b64urlEncode(publicKey),
    privateJwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d }
  };
}
