/*
 * sw.js: UltraTextGen's service worker. It shows web push notifications and
 * opens the page a notification points at. It does nothing else.
 *
 * No fetch listener, ever. A worker without one intercepts no request: pages,
 * ads, analytics and consent load exactly as they would with no worker, and
 * nothing is cached here. The worker is stateless, so install skips waiting
 * and activate claims open pages; there is nothing to migrate.
 *
 * It is registered only from the push opt-in click, at scope "/" with
 * updateViaCache "none". With push off it ships and is never registered.
 * Keep it at /sw.js and never rename it: Safari unregisters a worker whose
 * script is missing, and every push subscription ends with the registration.
 * Rolling back is a replacement served at this same URL, in one of two
 * forms. Neutral: this file with push display only, so every subscription
 * survives. Full: install calls skipWaiting and activate calls
 * self.registration.unregister(), which ends every push subscription. The
 * full replacement text of both is in docs/architecture/return-to-utg.md.
 * Never use Clear-Site-Data for a rollback: it would also wipe saved items
 * and settings.
 *
 * The payload is buildPayload()'s JSON from functions/api/_push-rules.js:
 *   { v: 1, t: title, b: body, u: same-origin path, c: campaign id, g: tag }
 * Every field is checked again here against the server's own limits. Any
 * failure shows a plain "UltraTextGen" notification that opens the homepage,
 * because a push must always show something (the userVisibleOnly promise).
 * scripts/sw.test.mjs runs these handlers against the server module.
 */
(function () {
  "use strict";

  // The server's limits (functions/api/_push-rules.js): TITLE_MAX,
  // BODY_TEXT_MAX, URL_MAX, CAMPAIGN_ID and the PATH rule of isCampaignPath.
  const TITLE_MAX = 80;
  const BODY_MAX = 180;
  const URL_MAX = 300;
  const CAMPAIGN_ID = /^cmp_[a-z2-7]{10}$/;
  const PATH = /^\/(?!\/)[A-Za-z0-9\-._~%\/]*$/;
  const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/;

  const API = "/api/push";
  const ICON = "/assets/pwa/icon-192.png";
  const BADGE = "/assets/pwa/badge-96.png";
  const FALLBACK = Object.freeze({ title: "UltraTextGen", body: "", url: "/", campaign: "", tag: "utg-fallback" });
  // Status outcomes that are not settings (see priorSettings): an answer the
  // worker could not read, and KEEP, a browser subscription kept or made
  // with nothing posted.
  const UNREADABLE = Object.freeze({});
  const KEEP = Object.freeze({});

  function noop() { /* errors are swallowed: nothing here may break a click */ }

  function isCampaignId(id) {
    return typeof id === "string" && CAMPAIGN_ID.test(id);
  }

  // The same rule as the server's isCampaignPath, line for line: a path on
  // this site, never a URL. No "//host", no backslash, no malformed escape,
  // no "." or ".." segment, raw or %2e-encoded.
  function isCampaignPath(url) {
    if (typeof url !== "string" || !url.length || url.length > URL_MAX) return false;
    if (!PATH.test(url) || url.indexOf("\\") !== -1 || url.startsWith("//")) return false;
    if (/%(?![0-9A-Fa-f]{2})/.test(url)) return false;
    const segments = url.split("/");
    for (let i = 0; i < segments.length; i++) {
      const plain = segments[i].toLowerCase().replace(/%2e/g, ".");
      if (plain === "." || plain === "..") return false;
    }
    return true;
  }

  // Length in characters (code points), as the server counts them.
  function isText(value, min, max) {
    if (typeof value !== "string") return false;
    const n = Array.from(value).length;
    return n >= min && n <= max;
  }

  function readPayload(data) {
    if (!data || typeof data.text !== "function") return null;
    let msg;
    try { msg = JSON.parse(data.text()); } catch (e) { return null; }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return null;
    if (msg.v !== 1) return null;
    if (!isText(msg.t, 1, TITLE_MAX) || !isText(msg.b, 0, BODY_MAX)) return null;
    if (!isCampaignPath(msg.u) || !isCampaignId(msg.c) || msg.g !== "utg-" + msg.c) return null;
    return { title: msg.t, body: msg.b, url: msg.u, campaign: msg.c, tag: msg.g };
  }

  function show(note) {
    return self.registration.showNotification(note.title, {
      body: note.body,
      icon: ICON,
      badge: BADGE,
      tag: note.tag,
      data: { u: note.url, c: note.campaign }
    });
  }

  function post(body) {
    return fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  }

  // Where a click goes: the notification's path on this origin, else "/",
  // with the campaign's UTM parameters. Notification data is checked again
  // here because a page on this origin can show a notification of its own.
  function targetUrl(path, campaign) {
    const origin = self.location.origin;
    let url = null;
    try { url = new URL(isCampaignPath(path) ? path : "/", origin); } catch (e) { url = null; }
    if (!url || url.origin !== origin) url = new URL("/", origin);
    url.search = "";
    url.hash = "";
    url.searchParams.set("utm_source", "web_push");
    url.searchParams.set("utm_medium", "notification");
    if (campaign) url.searchParams.set("utm_campaign", campaign);
    return url;
  }

  // Focus a window already on that page, else open one. An open tab is only
  // focused, never navigated: navigating it would wipe text the reader typed
  // in the tool, and WindowClient.navigate() rejects for a window this worker
  // does not control. A click that only focuses a tab loads no page tagged
  // web_push, so the server's click count can exceed the web_push visits GA4
  // reports.
  function openPage(target) {
    const clients = self.clients;
    return clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (let i = 0; i < list.length; i++) {
        const client = list[i];
        let here = null;
        try { here = new URL(client.url); } catch (e) { here = null; }
        if (here && here.origin === target.origin && here.pathname === target.pathname && typeof client.focus === "function") {
          return Promise.resolve()
            .then(function () { return client.focus(); })
            .catch(function () { return clients.openWindow(target.href); });
        }
      }
      return clients.openWindow(target.href);
    });
  }

  function reportClick(campaign) {
    if (!isCampaignId(campaign)) return Promise.resolve();
    return post({ action: "click", c: campaign }).then(noop, noop);
  }

  // The endpoint and auth secret a browser proves a subscription with.
  function subscriptionKeys(sub) {
    if (!sub || typeof sub.toJSON !== "function") return null;
    let json = null;
    try { json = sub.toJSON(); } catch (e) { return null; }
    const auth = json && json.keys && json.keys.auth;
    if (!json || typeof json.endpoint !== "string" || !json.endpoint || typeof auth !== "string" || !auth) return null;
    return { endpoint: json.endpoint, auth: auth };
  }

  function permitted(pushManager) {
    if (!pushManager || typeof pushManager.subscribe !== "function") return Promise.resolve(false);
    if (typeof pushManager.permissionState !== "function") return Promise.resolve(true);
    return Promise.resolve()
      .then(function () { return pushManager.permissionState({ userVisibleOnly: true }); })
      .then(function (state) { return state === "granted"; }, function () { return true; });
  }

  // One status answer, read strictly: the topics and locale of a clean
  // {subscribed: true}, KEEP for a row the server retired, null for any
  // other definite answer to stay off, or UNREADABLE for anything else. A
  // topic may run to 256 characters, past the server's longest (224): the
  // server stays the authority on what a topic is.
  function readStatus(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) return UNREADABLE;
    if (body.subscribed === false) return body.status === "gone" ? KEEP : null;
    if (body.subscribed !== true) return UNREADABLE;
    const topics = body.topics;
    if (!Array.isArray(topics) || topics.length > 100) return UNREADABLE;
    if (!topics.length) return null;
    for (let i = 0; i < topics.length; i++) {
      if (typeof topics[i] !== "string" || !topics[i] || topics[i].length > 256) return UNREADABLE;
    }
    if (typeof body.locale !== "string" || !LOCALE.test(body.locale)) return UNREADABLE;
    return { topics: topics.slice(), locale: body.locale };
  }

  function askStatus(keys) {
    return Promise.resolve()
      .then(function () { return post({ action: "status", endpoint: keys.endpoint, auth: keys.auth }); })
      .then(function (res) {
        if (!res || !res.ok || typeof res.json !== "function") return UNREADABLE;
        return Promise.resolve(res.json()).then(readStatus);
      })
      .catch(function () { return UNREADABLE; });
  }

  // What the server said about the old subscription: its topics and locale,
  // KEEP, or null. The worker never guesses settings: it posts a subscribe
  // only with the topics and locale of a clean {subscribed: true} answer,
  // and only that subscribe carries `replaces`, which deletes the old row.
  // An answer it cannot read (the request fails, a non-OK status, a body
  // that is not JSON or not that shape, a malformed topic or locale) is
  // asked for once more.
  //
  // KEEP is a second unreadable answer, or a row the server retired
  // ("gone"), which happens when the push service answers 404 or 410 for
  // it, after repeated failed sends, or by the owner's hand, and the worker
  // cannot tell which. The browser keeps the new subscription it handed
  // over, or the worker makes one with the old options, and the server hears
  // nothing until the reader's next visit, when the page's once-per-session
  // health check registers the new endpoint with the stored topics and
  // locale. A retired row is not a ban.
  //
  // null is a definite answer to stay off: the server has no record (the
  // reader turned push off, for one) or the subscription held no topic. The
  // worker then makes no subscription and posts nothing, so nothing the
  // server holds is deleted on a guess.
  function priorSettings(keys) {
    return askStatus(keys).then(function (first) {
      if (first !== UNREADABLE) return first;
      return askStatus(keys).then(function (second) { return second === UNREADABLE ? KEEP : second; });
    });
  }

  function resubscribe(event) {
    const old = event.oldSubscription;
    const before = subscriptionKeys(old);
    // Without the old subscription there is nothing to prove ownership with,
    // so nothing is posted; a new subscription the browser handed over is
    // registered by the page's own check on the reader's next visit.
    if (!before) return Promise.resolve();
    const pushManager = self.registration && self.registration.pushManager;
    return permitted(pushManager).then(function (ok) {
      if (!ok) return undefined;
      if (!event.newSubscription && !(old && old.options)) return undefined;
      return priorSettings(before).then(function (prior) {
        if (!prior) return undefined;
        const next = event.newSubscription ? Promise.resolve(event.newSubscription) : pushManager.subscribe(old.options);
        if (prior === KEEP) return next.then(noop);
        return next.then(function (sub) {
          const json = sub && typeof sub.toJSON === "function" ? sub.toJSON() : null;
          if (!json || typeof json.endpoint !== "string" || !json.endpoint) return undefined;
          return post({
            action: "subscribe",
            subscription: json,
            topics: prior.topics,
            locale: prior.locale,
            source: "sw_resubscribe",
            replaces: { endpoint: before.endpoint, auth: before.auth }
          });
        });
      });
    });
  }

  self.addEventListener("install", function (event) {
    event.waitUntil(self.skipWaiting());
  });

  self.addEventListener("activate", function (event) {
    event.waitUntil(self.clients.claim());
  });

  self.addEventListener("push", function (event) {
    let note = FALLBACK;
    try { note = readPayload(event.data) || FALLBACK; } catch (e) { note = FALLBACK; }
    event.waitUntil(
      show(note)
        .catch(function () { return note === FALLBACK ? undefined : show(FALLBACK); })
        .catch(noop)
    );
  });

  self.addEventListener("notificationclick", function (event) {
    const notification = event.notification;
    const data = (notification && notification.data) || {};
    try { notification.close(); } catch (e) { /* already closed */ }
    const campaign = isCampaignId(data.c) ? data.c : "";
    const target = targetUrl(data.u, campaign);
    event.waitUntil(Promise.all([
      Promise.resolve().then(function () { return openPage(target); }).catch(noop),
      reportClick(campaign)
    ]).then(noop, noop));
  });

  self.addEventListener("pushsubscriptionchange", function (event) {
    event.waitUntil(Promise.resolve().then(function () { return resubscribe(event); }).then(noop, noop));
  });
})();
