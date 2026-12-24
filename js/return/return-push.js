/* =====================================================================
   return-push.js: the browser side of the site's own Web Push opt-in.

   Loaded by js/return/return-core.js, never by a page: only when the push
   offer is about to be shown (so the permission request can run inside the
   click), or when a visitor who turned notifications on needs the
   once-per-session check. Push is held in experiment 1, so with the
   shipped settings this file is never requested.

   It talks to /api/push (functions/api/push.js) with the browser's own
   PushSubscription, read at call time:
     subscribe    { action, subscription: sub.toJSON(), topics, locale, source, replaces? }
     update       { action, endpoint, auth, topics, locale? }
     unsubscribe  { action, endpoint, auth }
     status       { action, endpoint, auth }
   The endpoint and the auth secret go to that one same-origin URL and
   nowhere else: never into storage, a log, the console or the dataLayer.
   The caller stores only the server's id and a 32-bit hash of the
   endpoint, which is how a later page view notices that the browser
   replaced the subscription.

   Results are plain objects for return-core.js, which owns every row and
   every write to storage:
     subscribe()   { ok: true, sid, topics, locale, h }
                   { ok: false, reason: "denied" | "dismissed" | "not_configured"
                                        | "conflict" | "rate_limited" | "rejected"
                                        | "unsupported" | "error" }
                   (not_configured also for a key that is not a VAPID public
                   key, found before any permission request)
     update()      { ok: true, topics, locale }
                   { ok: false, reason: "not_subscribed", h? } when the server
                   holds no live subscription for this browser (h: the live
                   subscription's endpoint hash, when there is one), else
                   { ok: false, reason } as for subscribe
     unsubscribe() { ok: true, removed } once the browser's subscription is
                   gone (removed: the server deleted its row), else
                   { ok: false, reason: "error" }
     healthCheck() { result: "ok" | "unsupported" | "permission_revoked" | "expired"
                             | "key_changed" | "resynced" | "error", h?, sid?,
                     topics?, locale? }

   A page view makes no request to /api/push. The check reads only the
   browser's own permission and subscription; the server hears about it
   only when the subscription changed since it was stored.
   ===================================================================== */
(function () {
  "use strict";

  const UTG = (window.UltraTextGen = window.UltraTextGen || {});
  if (UTG.returnPush) return;

  const SW_URL = "/sw.js";
  const SW_SCOPE = "/";
  const DEFAULT_ENDPOINT = "/api/push";
  const READY_TIMEOUT_MS = 10000;
  const FETCH_TIMEOUT_MS = 15000;
  const RESYNC_SOURCE = "return_resync";
  const SOURCE = /^[a-z0-9_:-]{1,64}$/;
  const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/;

  let inFlight = null;
  let lateWatch = false;

  function noop() { /* nothing */ }

  function isObj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  // Only a path on this origin: the subscription never leaves for another host.
  function endpointPath(o) {
    const p = isObj(o) ? o.endpoint : null;
    return typeof p === "string" && /^\/(?!\/)[A-Za-z0-9\/_.-]*$/.test(p) ? p : DEFAULT_ENDPOINT;
  }

  function hashOf(o, str) {
    const core = UTG.returnCore;
    const f = isObj(o) && typeof o.hash === "function" ? o.hash : core && typeof core.hash === "function" ? core.hash : null;
    try {
      const h = f ? f(String(str)) : 0;
      return Number.isInteger(h) && h >= 0 ? h : 0;
    } catch (e) {
      return 0;
    }
  }

  function topicsOf(o) {
    const t = isObj(o) && Array.isArray(o.topics) ? o.topics.filter(function (x) { return typeof x === "string"; }) : [];
    return t.length ? t : ["updates"]; // the server refuses an empty list on subscribe
  }

  function localeOf(o) {
    const l = isObj(o) && typeof o.locale === "string" ? o.locale.toLowerCase() : "";
    return LOCALE.test(l) ? l : "en";
  }

  function sourceOf(o) {
    const s = isObj(o) && typeof o.source === "string" ? o.source : "";
    return SOURCE.test(s) ? s : "return_inline";
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      const timer = window.setTimeout(function () { reject(new Error("timeout")); }, ms);
      Promise.resolve(promise).then(function (v) {
        window.clearTimeout(timer);
        resolve(v);
      }, function (e) {
        window.clearTimeout(timer);
        reject(e);
      });
    });
  }

  // ── the browser's push pieces ─────────────────────────────────────────

  function swContainer() {
    try {
      const sw = window.navigator && window.navigator.serviceWorker;
      return sw && typeof sw.register === "function" ? sw : null;
    } catch (e) {
      return null;
    }
  }

  function supported() {
    try {
      return !!(swContainer() && "PushManager" in window && window.Notification);
    } catch (e) {
      return false;
    }
  }

  function permissionNow() {
    try {
      return window.Notification ? String(window.Notification.permission || "default") : "unsupported";
    } catch (e) {
      return "unsupported";
    }
  }

  // The configured VAPID key as bytes: base64url of an uncompressed P-256
  // point (65 bytes, first byte 4), or null.
  function keyBytes(b64) {
    if (typeof b64 !== "string" || !/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(b64)) return null;
    try {
      const s = b64.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
      const bin = window.atob(s + "===".slice((s.length + 3) % 4));
      if (bin.length !== 65 || bin.charCodeAt(0) !== 4) return null;
      const out = new Uint8Array(65);
      for (let i = 0; i < 65; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) {
      return null;
    }
  }

  // true: the subscription was made with `key`; false: with another key;
  // null: this browser does not say (no options.applicationServerKey).
  function sameKey(sub, key) {
    let k = null;
    try {
      k = sub && sub.options ? sub.options.applicationServerKey : null;
    } catch (e) {
      k = null;
    }
    if (!k || !key) return null;
    const a = new Uint8Array(k);
    if (a.length !== key.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== key[i]) return false;
    return true;
  }

  // { endpoint, auth } read from the live subscription, or null.
  function ownerOf(sub) {
    try {
      const j = sub && typeof sub.toJSON === "function" ? sub.toJSON() : null;
      const auth = j && j.keys ? j.keys.auth : null;
      return j && typeof j.endpoint === "string" && typeof auth === "string" ? { endpoint: j.endpoint, auth: auth } : null;
    } catch (e) {
      return null;
    }
  }

  function dropLocal(sub) {
    try {
      return Promise.resolve(sub && typeof sub.unsubscribe === "function" ? sub.unsubscribe() : null).then(noop, noop);
    } catch (e) {
      return Promise.resolve();
    }
  }

  // dropLocal, with the answer: true once the browser no longer holds the
  // subscription (unsubscribe() said so, or none is left when asked again).
  function removeLocal(sub) {
    let p;
    try {
      p = sub && typeof sub.unsubscribe === "function" ? sub.unsubscribe() : false;
    } catch (e) {
      p = false;
    }
    return Promise.resolve(p).then(function (v) { return v === true; }, function () { return false; }).then(function (gone) {
      if (gone) return true;
      return currentSubscription().then(function (left) { return !left; }, function () { return false; });
    });
  }

  function currentSubscription() {
    const sw = swContainer();
    if (!sw || typeof sw.getRegistration !== "function") return Promise.resolve(null);
    return Promise.resolve(sw.getRegistration(SW_SCOPE)).then(function (reg) {
      return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
    });
  }

  // ── the server ────────────────────────────────────────────────────────

  // { status, data }: status 0 when the request did not complete.
  function post(path, body) {
    let req;
    try {
      req = window.fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        credentials: "same-origin",
        cache: "no-store"
      });
    } catch (e) {
      return Promise.resolve({ status: 0, data: null });
    }
    return withTimeout(req, FETCH_TIMEOUT_MS).then(function (res) {
      const status = res && typeof res.status === "number" ? res.status : 0;
      if (!res || typeof res.json !== "function") return { status: status, data: null };
      return res.json().then(function (data) {
        return { status: status, data: isObj(data) ? data : null };
      }, function () {
        return { status: status, data: null };
      });
    }, function () {
      return { status: 0, data: null };
    });
  }

  function accepted(res) {
    return res.status >= 200 && res.status < 300 && !!res.data && res.data.ok === true;
  }

  function reasonFor(status) {
    if (status === 503) return "not_configured";
    if (status === 409) return "conflict";
    if (status === 429) return "rate_limited";
    if (status === 400 || status === 403) return "rejected";
    return "error";
  }

  // ── subscribe ─────────────────────────────────────────────────────────

  // Ask for permission. Called inside the click's own tick: the executor of
  // a new Promise runs synchronously. Older Safari takes a callback instead
  // of returning a promise; both forms resolve once.
  function requestPermission() {
    const N = window.Notification;
    if (!N || typeof N.requestPermission !== "function") return Promise.resolve("unsupported");
    return new Promise(function (resolve) {
      let done = false;
      const finish = function (p) {
        if (done) return;
        done = true;
        resolve(typeof p === "string" ? p : "default");
      };
      const r = N.requestPermission(finish);
      if (r && typeof r.then === "function") r.then(finish, function () { finish("default"); });
    });
  }

  function registerWorker() {
    const sw = swContainer();
    if (!sw) return Promise.reject(new Error("no service worker"));
    try {
      return Promise.resolve(sw.register(SW_URL, { scope: SW_SCOPE, updateViaCache: "none" }));
    } catch (e) {
      return Promise.reject(e);
    }
  }

  // Permission is granted: get (or make) the subscription and register it.
  function complete(o) {
    const key = keyBytes(isObj(o) ? o.key : null);
    const sw = swContainer();
    if (!key || !sw) return Promise.resolve({ ok: false, reason: key ? "unsupported" : "error" });
    let old = null;
    return withTimeout(sw.ready, READY_TIMEOUT_MS).then(function (reg) {
      const pm = reg && reg.pushManager;
      if (!pm) throw new Error("no push manager");
      return Promise.resolve(pm.getSubscription()).then(function (existing) {
        if (existing && sameKey(existing, key) === false) {
          // Made with an earlier key: replaced, and the server told which one.
          old = ownerOf(existing);
          return dropLocal(existing).then(function () { return null; });
        }
        return existing;
      }).then(function (existing) {
        return existing || pm.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      });
    }).then(function (sub) {
      let json = null;
      try {
        json = sub.toJSON();
      } catch (e) {
        json = null;
      }
      if (!json) return dropLocal(sub).then(function () { return { ok: false, reason: "error" }; });
      const body = { action: "subscribe", subscription: json, topics: topicsOf(o), locale: localeOf(o), source: sourceOf(o) };
      if (old) body.replaces = old;
      return post(endpointPath(o), body).then(function (res) {
        if (accepted(res)) {
          return {
            ok: true,
            sid: typeof res.data.id === "string" ? res.data.id : null,
            topics: Array.isArray(res.data.topics) ? res.data.topics : topicsOf(o),
            locale: typeof res.data.locale === "string" && LOCALE.test(res.data.locale) ? res.data.locale : localeOf(o),
            h: hashOf(o, json.endpoint)
          };
        }
        // Not registered: the browser's subscription goes too, so nothing
        // half-made is left behind.
        const reason = reasonFor(res.status);
        return dropLocal(sub).then(function () { return { ok: false, reason: reason }; });
      });
    }).then(null, function () {
      return { ok: false, reason: "error" };
    });
  }

  // Chrome on Android times the prompt out and resolves "default". While
  // the page stays open, a grant made later (the browser's own site
  // settings, a re-shown prompt) completes the subscription once.
  function watchLateGrant(o) {
    if (lateWatch || !isObj(o) || typeof o.onLater !== "function") return;
    let perms = null;
    try {
      perms = window.navigator && window.navigator.permissions;
    } catch (e) {
      perms = null;
    }
    if (!perms || typeof perms.query !== "function") return;
    lateWatch = true;
    let q;
    try {
      q = perms.query({ name: "notifications" });
    } catch (e) {
      return;
    }
    Promise.resolve(q).then(function (status) {
      if (!status) return;
      let done = false;
      const onChange = function () {
        if (done || String(status.state) !== "granted") return;
        done = true;
        if (typeof status.removeEventListener === "function") status.removeEventListener("change", onChange);
        else status.onchange = null;
        complete(o).then(function (r) {
          try {
            o.onLater(r);
          } catch (e) { /* the caller's problem, not the page's */ }
        });
      };
      if (typeof status.addEventListener === "function") status.addEventListener("change", onChange);
      else status.onchange = onChange;
    }).then(null, noop);
  }

  // Call it synchronously from the click handler. Notification.
  // requestPermission() and serviceWorker.register() both run before this
  // function's first await, inside the click's user activation.
  function subscribe(opts) {
    if (inFlight) return inFlight;
    const o = isObj(opts) ? opts : {};
    // A key the push service cannot take would spend the visitor's one
    // permission prompt on nothing: checked first, synchronously, so the
    // click's activation is untouched.
    if (!keyBytes(o.key)) return Promise.resolve({ ok: false, reason: "not_configured" });
    if (!supported()) return Promise.resolve({ ok: false, reason: "unsupported" });
    let perm;
    let reg;
    try {
      perm = requestPermission();
      reg = registerWorker().then(function (r) { return r || null; }, function () { return null; });
    } catch (e) {
      return Promise.resolve({ ok: false, reason: "error" });
    }
    inFlight = Promise.all([perm, reg]).then(function (both) {
      const p = both[0];
      if (p === "denied") return { ok: false, reason: "denied" };
      if (p !== "granted") {
        if (p === "default") {
          watchLateGrant(o);
          return { ok: false, reason: "dismissed" };
        }
        return { ok: false, reason: "unsupported" };
      }
      if (!both[1]) return { ok: false, reason: "error" }; // the worker did not register
      return complete(o);
    }).then(function (r) {
      inFlight = null;
      return r;
    }, function () {
      inFlight = null;
      return { ok: false, reason: "error" };
    });
    return inFlight;
  }

  // ── unsubscribe, update, status ───────────────────────────────────────

  // The server first, then the browser's own subscription whatever the
  // server answered: a visitor who turns notifications off is off. ok only
  // once the browser's subscription is gone, since that is what stops
  // delivery; the server's answer alone decides nothing. No subscription
  // to read is ok; one that could not be read (an error) is not.
  function unsubscribe(opts) {
    return currentSubscription().then(function (sub) {
      if (!sub) return { ok: true, removed: false };
      const owner = ownerOf(sub);
      const server = owner ? post(endpointPath(opts), { action: "unsubscribe", endpoint: owner.endpoint, auth: owner.auth }) :
        Promise.resolve({ status: 0, data: null });
      return server.then(function (res) {
        return removeLocal(sub).then(function (gone) {
          return gone ? { ok: true, removed: accepted(res) && res.data.removed === true } : { ok: false, reason: "error" };
        });
      });
    }).then(null, function () {
      return { ok: false, reason: "error" };
    });
  }

  // New topic list (a follow added or removed) for the live subscription.
  // A locale only when the caller passes one: otherwise the server keeps
  // the one it stored. A 404 means the server holds no live subscription
  // for this browser; h (the live endpoint's hash) lets the caller tell a
  // subscription the browser replaced from one the server retired.
  function update(opts) {
    const o = isObj(opts) ? opts : {};
    return currentSubscription().then(function (sub) {
      const owner = ownerOf(sub);
      if (!owner) return { ok: false, reason: "not_subscribed" };
      const body = { action: "update", endpoint: owner.endpoint, auth: owner.auth };
      const locale = typeof o.locale === "string" ? o.locale.toLowerCase() : "";
      if (LOCALE.test(locale)) body.locale = locale;
      if (Array.isArray(o.topics)) body.topics = o.topics.filter(function (x) { return typeof x === "string"; });
      return post(endpointPath(o), body).then(function (res) {
        if (accepted(res)) {
          return { ok: true, topics: Array.isArray(res.data.topics) ? res.data.topics : [], locale: String(res.data.locale || "") };
        }
        if (res.status === 404) return { ok: false, reason: "not_subscribed", h: hashOf(o, owner.endpoint) };
        return { ok: false, reason: reasonFor(res.status) };
      });
    }).then(null, function () {
      return { ok: false, reason: "error" };
    });
  }

  // What the server holds for this browser. For a settings view the visitor
  // opened; never called on a page view.
  function status(opts) {
    return currentSubscription().then(function (sub) {
      const owner = ownerOf(sub);
      if (!owner) return { ok: true, subscribed: false };
      return post(endpointPath(opts), { action: "status", endpoint: owner.endpoint, auth: owner.auth }).then(function (res) {
        if (!accepted(res)) return { ok: false, reason: reasonFor(res.status) };
        const d = res.data;
        return {
          ok: true,
          subscribed: d.subscribed === true,
          status: typeof d.status === "string" ? d.status : undefined,
          topics: Array.isArray(d.topics) ? d.topics : [],
          locale: typeof d.locale === "string" ? d.locale : ""
        };
      });
    }).then(null, function () {
      return { ok: false, reason: "error" };
    });
  }

  // ── the once-per-session check ────────────────────────────────────────

  // opts: { endpoint, key, h, topics, locale, hash }. Local reads only,
  // except in two cases that follow a real change: the configured key was
  // rotated (the old subscription is removed here and on the server), or
  // the browser replaced the subscription (registered once, with the
  // stored topics).
  function healthCheck(opts) {
    const o = isObj(opts) ? opts : {};
    if (!supported()) return Promise.resolve({ result: "unsupported" });
    if (permissionNow() !== "granted") return Promise.resolve({ result: "permission_revoked" });
    const path = endpointPath(o);
    return currentSubscription().then(function (sub) {
      if (!sub) return { result: "expired" };
      const owner = ownerOf(sub);
      if (!owner) return { result: "error" };
      const key = keyBytes(o.key);
      if (key && sameKey(sub, key) === false) {
        return post(path, { action: "unsubscribe", endpoint: owner.endpoint, auth: owner.auth }).then(function () {
          return dropLocal(sub);
        }).then(function () {
          return { result: "key_changed" };
        });
      }
      const h = hashOf(o, owner.endpoint);
      if (h === o.h) return { result: "ok" };
      let json = null;
      try {
        json = sub.toJSON();
      } catch (e) {
        json = null;
      }
      if (!json) return { result: "error" };
      return post(path, { action: "subscribe", subscription: json, topics: topicsOf(o), locale: localeOf(o), source: RESYNC_SOURCE }).then(function (res) {
        if (accepted(res)) {
          return {
            result: "resynced",
            h: h,
            sid: typeof res.data.id === "string" ? res.data.id : null,
            topics: Array.isArray(res.data.topics) ? res.data.topics : topicsOf(o),
            locale: typeof res.data.locale === "string" && LOCALE.test(res.data.locale) ? res.data.locale : localeOf(o)
          };
        }
        if (res.status === 400 || res.status === 409) {
          // The server will not take this subscription (a push host it does
          // not accept, or a key it does not match): it can never deliver,
          // so it is removed rather than left looking switched on.
          return dropLocal(sub).then(function () { return { result: "expired" }; });
        }
        return { result: "error" }; // busy or unreachable: the next session tries again
      });
    }).then(null, function () {
      return { result: "error" };
    });
  }

  UTG.returnPush = {
    subscribe: subscribe,
    unsubscribe: unsubscribe,
    update: update,
    status: status,
    healthCheck: healthCheck,
    permission: permissionNow,
    supported: supported
  };
})();
