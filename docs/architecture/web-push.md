# Web Push: the site's own subscriber registry

Status 2026-12-08: built and tested, not provisioned. Until the `PUSH_DB` binding and the secrets below exist,
every action answers `503 not_configured`; real sends stay off until the owner turns them on. No push network,
no third-party push service, no runtime dependency. The browser side (subscribe UI, service worker, and
`push.vapidPublicKey` and `push.enabled` in `js/return/return-config.js`) is separate work.

## What exists

| File | Role |
|---|---|
| `functions/api/push.js` | The one routed endpoint, `POST /api/push {action, ...}`: reader actions and owner actions. |
| `functions/api/_push-rules.js` | Validation: the push-service host allowlist, topics, locales, campaigns, the payload, rate-limit keys. |
| `functions/api/_push-crypto.js` | Web Push on WebCrypto: RFC 8291 `aes128gcm` encryption and RFC 8292 VAPID. |
| `functions/api/_push-store.js` | The D1 tables (created on first use, no migrations) and every query. |
| `functions/api/_push-send.js` | One encrypted POST per subscription, outcome mapping, at most 6 in flight. |
| `scripts/push-campaign.js` | The owner's command line. |
| `scripts/push-candidates.js` | Pages added or materially changed since a date. It never sends. |
| `scripts/push.test.mjs` | `npm run test:push`. |

## What is stored, and for how long

- Per subscription: the endpoint URL and the two browser keys (`p256dh`, `auth`) a push service needs, a
  SHA-256 of `auth`, the endpoint's host, the chosen topics, a locale, an optional page label (`source`, for
  example `home_cta`), timestamps, a failure counter, a refusal counter with the last HTTP status a push service
  gave, and a test-device flag. The id is the SHA-256 of the endpoint.
- Never stored: IP addresses, user agents, names, email addresses, or anything that joins a subscription to
  analytics. Rate limits count under `SHA-256(key | day | PUSH_VISITOR_SALT)` cut to 32 hex characters, a value
  that changes every day, where the key is an IPv4 address or an IPv6 /64 (or a network, below). The rows are
  deleted after 7 days.
- Unsubscribing deletes the row and its topics at once. When a push service answers 404 or 410, five sends in a
  row fail, or the owner retires it, the row becomes `gone`: its endpoint and keys are overwritten with empty
  strings in the same write and its topics are deleted. The hash of `auth` stays, so nobody can take the
  endpoint over with other keys, until the row is deleted 30 days later.
- Delivery rows (campaign id, subscription id, outcome, HTTP status, time, tries) stop a campaign from reaching
  a device twice. They are deleted 180 days after their campaign finished; a campaign still sending keeps its
  rows, because its claims are made of them.
- Refused push hosts: the hostname alone (never the URL or the keys), counted per day, at most 3 times per
  visitor a day and for at most 50 hosts a day (a host already listed that day keeps counting once the list is
  full). `stats` shows the last 7 days; they are deleted after 30 days.
- Logs: one JSON line per request with the action, outcome and counts. Never an endpoint (nor a refused one's
  host), a key, an IP address or the token; a subscription appears at most as the first 8 hex characters of its id.

Retention runs by itself: the first request of each UTC day, whatever its action, runs the cleanup once (after
its `Origin` or token has been checked), and that request's log line carries `auto_cleanup` with the counts. A day
with no request at all waits for the next one. `node scripts/push-campaign.js cleanup` runs it at once. Topic rows
whose subscription no longer exists are deleted by the same pass.

## Security model

- Reader actions (`subscribe`, `update`, `unsubscribe`, `status`, `click`) need this site's `Origin` and are
  rate limited per visitor per day. A visitor is an IPv4 address or an IPv6 /64, because a provider hands one
  machine a whole /64; an IPv4-mapped IPv6 address counts as the IPv4 one, and with Cloudflare's Pseudo IPv4 on,
  the real IPv6 address is read from `CF-Connecting-IPv6`. A new subscription also spends its network's share
  (Cloudflare's AS number for the request, else the /24 or /48): at most 250 a day per network
  (`429 network_cap`) out of a ceiling of 5,000 a day site-wide (`429 daily_cap`). A real network that reaches
  its share shows up as `network_cap` in the logs; raise `newSubscriptionsPerNetworkPerDay` in `_push-rules.js`
  then.
- A click counts once per visitor per campaign a day, and a campaign's clicks never exceed the devices it reached.
- Reading or changing a subscription needs its `auth` secret, which only the subscribing browser holds. A wrong
  `auth` gets exactly the answer an unknown endpoint gets (`status`: not subscribed; `update`: 404;
  `unsubscribe`: removed false), so the endpoint URL alone tells nobody whether it is registered here. A
  `subscribe` for a known endpoint (active or gone) with other keys is refused, `409 key_mismatch`; a browser in
  that state unsubscribes and subscribes again, which gives it a new endpoint.
- Owner actions need an `X-Admin-Token` equal to `PUSH_ADMIN_TOKEN` (constant-time compare). No reader action can
  send anything.
- What this does not stop: many addresses (a botnet, or one owner of many /64s in many networks) can still spend
  Workers requests and D1 writes up to the ceilings above. Before launch, add a Cloudflare WAF rate-limiting rule
  on `/api/push`, so such a flood is turned away before it costs an invocation. That is a zone setting in the
  Cloudflare dashboard, not a file here.
- The server only ever POSTs to a push service on the allowlist in `_push-rules.js`: `fcm.googleapis.com`
  (Chrome and other Chromium browsers), `jmt17.google.com` (Chrome 158 put its endpoints there on 2026-12-08),
  `updates.push.services.mozilla.com` (Firefox), `*.push.apple.com` (Safari; Apple's documentation for web push
  senders names the whole range) and `*.notify.windows.com` (Edge on Windows), a suffix matching at a dot
  boundary only. The host is checked at subscribe time and again before every request; a redirect is never
  followed. Any other host gets `400 endpoint_not_allowed` and is counted in `stats` (`rejected_hosts_7d`), so
  a browser that moves to a new push service shows up as a number, not as a button that fails in silence.
- Anyone can write to `rejected_hosts_7d`: a script can make any hostname appear there, as often as the limits
  allow. A count there is a reason to look, never a reason to admit a host. Admit one only on a primary source
  (the browser vendor's documentation, or a subscription made on a device of your own), by its exact host and
  with a test case, never a broader suffix.
- A campaign links to a path on this site, never an absolute URL, and its text is encrypted to each browser.

## Bindings and secrets

| Name | Kind | Purpose |
|---|---|---|
| `PUSH_DB` | D1 binding | The registry. Without it every action answers 503. |
| `PUSH_ADMIN_TOKEN` | Secret, 24+ characters | Owner actions, and nothing else. |
| `PUSH_VISITOR_SALT` | Secret, 24+ characters | The salt of the daily rate-limit hashes. Must differ from the admin token. |
| `VAPID_PUBLIC_KEY` | Variable | P-256 public key, base64url. The client config's `push.vapidPublicKey` must be the same string. |
| `VAPID_PRIVATE_JWK` | Secret | The matching private key as JWK JSON. |
| `VAPID_SUBJECT` | Variable | A `mailto:` address (or `https:` URL) the push services can contact. |
| `PUSH_SENDING` | Variable | `on` allows real sends. Leave it unset until the first campaign. |

Without a usable `PUSH_ADMIN_TOKEN` and `PUSH_VISITOR_SALT` (each 24 characters or more, and not equal to each
other) every action answers `503 not_configured`.

```sh
npx wrangler d1 create utg-push                    # then bind it as PUSH_DB: Pages project, Settings, Bindings
openssl rand -base64 33                            # a PUSH_ADMIN_TOKEN value
npx wrangler pages secret put PUSH_ADMIN_TOKEN --project-name <project>
openssl rand -base64 33 | npx wrangler pages secret put PUSH_VISITOR_SALT --project-name <project>
node scripts/push-campaign.js keys                 # prints VAPID_PUBLIC_KEY and VAPID_PRIVATE_JWK
npx wrangler pages secret put VAPID_PRIVATE_JWK --project-name <project>
```

`secret put` asks for the value (or reads standard input), so it never sits in a file. It writes Production;
`--env preview` writes Preview. Set `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` under Settings, Variables and
Secrets, give Preview its own D1 database, and redeploy after any change: bindings apply from the next deployment.

The visitor salt is piped straight in and never shown, because nothing needs it but the server: the CLI and the
owner never send it. Whoever holds it can turn a stored hash back into an IPv4 address by trying all of them, so
it must not be the admin token, which sits in the owner's shell. Replacing it only restarts that day's counters.

The VAPID pair is for keeps: browsers subscribe to one public key, so a new pair orphans every subscription.
`node scripts/push-campaign.js vapid-public` prints the key the server signs with and whether it matches.

The tables are created on first use and there are no migrations, so a column added later never reaches a
database that already exists. The schema last changed on 2026-12-08, before any database was provisioned; a D1
database made from an earlier build must be deleted and created again.

## Sending a campaign

```sh
npm run push:candidates -- --since 2026-12-01      # what was added or materially changed (exit 3: history too shallow)
export PUSH_ADMIN_TOKEN=...                        # the CLI reads it from the environment only
node scripts/push-campaign.js create --title "New heart symbols" --body "Twelve new hearts to copy" \
  --url /library/heart-symbols/ --topics new-symbols,c:library/heart-symbols --locales en
node scripts/push-campaign.js estimate <id>        # devices it would reach, by locale
node scripts/push-campaign.js mark-test <id prefix of 12+ hex>   # once per device of your own
node scripts/push-campaign.js test <id>            # your test devices only; works while sending is off
node scripts/push-campaign.js approve <id>
node scripts/push-campaign.js send <id> --all --batch 10   # batches until done; see Invocation and D1 budget
```

Topics: `updates`, `new-symbols`, `new-fonts`, `emoji`, `seasonal`, `platform-changes`, `printables`, and one
per collection, `c:<path>` (`c:ko/library/byeol-giho`). A device gets a campaign when it follows any of its topics
and its locale is listed (empty: all). Test devices never get a real send. `test` records the campaign as tested
only when at least one test device accepted the message. A device's id, from its console on the site:

```js
const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
(await (await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "status", endpoint: s.endpoint, auth: s.toJSON().keys.auth }) })).json()).id
```

`stats` from the CLI adds `unverified`: followed collections with no page in the checkout and locales the site
does not publish. The API accepts any well-formed topic and locale, so a script, a typo or a removed page can put
them in the counts; read them as unverified, never as demand.

### What one `send` call does

Each call is one invocation. It claims up to the batch size by walking the subscribers in id order from where
the previous call stopped (the campaign's cursor), one delivery row per device: that row's primary key stops two
senders from reaching a device twice. It sends at most 6 at a time and records every outcome in one D1 batch.
Deliveries waiting for a retry are claimed only after the fresh targets, so one slow device never holds the rest
back. The campaign is `done` once the cursor has reached the end and nothing is in flight or waiting.

| Answer | What happens |
|---|---|
| 2xx | Sent. Resets the subscription's failure and refusal counters. |
| 404, 410 | The subscription is gone (see above). |
| 429 | Applies to that push service only (RFC 8030 section 8.4). No new request goes to that service for the rest of the call; the others carry on. The device's delivery, and that service's claims not yet started, wait exactly as long as `Retry-After` says (60 seconds without one, an hour or a day if that is what it says). A device that answers 429 three times in one campaign has that delivery given up as failed; it never counts against the subscription. |
| 401, 403, other 4xx | A refusal. It can be ours (a VAPID key or configuration problem refuses everyone at once) or the subscription's (RFC 8292 section 4.2: a subscription made for another server's key gets 403). Each one adds to the row's `refused_count` and `last_status`; it counts toward retiring the subscription only when the same push service accepted another of our messages within the last hour. A refusal that hits everyone therefore retires nobody. |
| 413 | The payload is ours to fix; never held against the subscription. |
| 3xx | A failure, never followed. Counts toward retiring. |
| 5xx, timeout, network | A failure. Five in a row retire the subscription. |

The answer carries `sent`, `failed`, `gone`, `rate_limited`, `rate_limited_ids` (12-character id prefixes, enough
for `retire` or `mark-test`), `released` (claims put back to wait), `retry_after` (seconds until a retry is due),
`pending`, `deferred`, `exhausted` and `done`. `remaining` is exact once `exhausted` is true and `null` before,
because counting it earlier would read every subscriber on every call; `campaign_get` counts it on demand.
`send --all` waits out `retry_after` within `--max-minutes` (default 10); a longer wait stops it with exit 3 and
`next_wait_seconds`, and running it again then continues.

Claims an interrupted call left are put back after 15 minutes and sent again, so a device it already reached can
get a second copy; the campaign's one `Topic` header, and a service worker that uses the payload's `g` as its
notification tag, make that copy replace the first instead of adding one.

### Retiring subscriptions a push service keeps refusing

```sh
node scripts/push-campaign.js stats                          # last_accepted_by_service: when each took one of ours
node scripts/push-campaign.js retire --host fcm.googleapis.com --status 400 --dry-run
node scripts/push-campaign.js retire --host '*.push.apple.com' --status 403 --min-refused 5
node scripts/push-campaign.js retire <id prefix of 12+ hex>  # one device
```

A bulk retire takes every active subscription (test devices excepted) on that host whose last answer was that
status and that was refused at least `--min-refused` times since a push service last accepted a message for it
(default 5). Retired rows are wiped exactly as a 410 would wipe them; a browser gets one back only by subscribing
again. Before one, read `last_accepted_by_service` for that host: if the service has taken nothing of ours
lately, the refusals are most likely ours, and `vapid-public` is the first thing to check. Always run it with
`--dry-run` first.

## Kill switches

1. `node scripts/push-campaign.js pause`: immediate (a D1 setting); every real send answers 423 until `resume`.
   Test sends still work. `cancel <id>` stops one campaign for good.
2. `PUSH_SENDING`: anything but `on` refuses real sends, from the next deployment.
3. `push.enabled: false` in the client config: the subscribe UI stays hidden, so no new subscriptions arrive.

## Invocation and D1 budget

`/api/push` is an included route in `_routes.json`, so every call is a Functions invocation billed against the
Workers quota. Readers call it only when they act (subscribe, change topics, unsubscribe, check their status, open
a notification), never on a page view; each `send` batch is one more. On the Free plan an invocation gets 50
subrequests (each push is one), 50 D1 queries (a send batch uses about 10: its writes go in one `batch()`) and
10 ms of CPU. Encrypting one message took about 0.6 ms of CPU in Node 22 (2026-12-08): about 6 ms for a batch of
10 and 15 ms for the default 25, which assumes the Paid plan. On Free, send with `--batch 10` or less and check
the function's CPU time in the dashboard. A VAPID token is signed once per push service and reused by every later
call the same isolate serves while more than an hour of it is left, so a warm isolate signs about once per
service every 11 hours; it is never stored in D1.

D1 on the Free plan allows 5 million rows read and 100,000 rows written a day for the whole account, the
`/api/name-reports` board included; past either, every D1 query fails until 00:00 UTC. Measured on 2026-12-08
against a local D1 under `wrangler` (workerd), from each query's `rows_read` and `rows_written`, with a push
service that accepted everything:

| Subscribers | Batch | Reached | Calls | Rows read | Rows written |
|---|---|---|---|---|---|
| 2,000 | 10 | all | 201 | 9,410 | 12,605 |
| 2,000 | 25 | 1 in 20 (100) | 5 | 2,337 | 617 |
| 500 | 25 | all | 21 | 2,150 | 3,065 |

Before claims walked a cursor, the first of those runs read 1,805,403 rows: every call re-read every subscriber
already passed. Writes now bind first, at about 6.2 rows per delivery, so the Free plan's 100,000 a day carries
about 16,000 deliveries, less what subscribes, clicks and the name board write that day. A larger campaign needs
the Paid plan or several days (`send` continues where it stopped). The daily cleanup reads each topic row about
twice and each rate-limit row once, plus the rows it deletes.

## Tests

`npm run test:push` (Node 22, `node:sqlite`, no dependencies) checks RFC 8291 Appendix A byte for byte, the RFC
8292 example token, an independent decrypter, the SSRF table, campaign paths and the whole API over SQLite with a
fake push service that decrypts every request: one delivery per device with two senders racing, 404, 410, 429
and 4xx handling, retries, rate-limit keys, ownership checks, retention, the query plans of the claims and the
cleanup, and no endpoint, key, IP address or token in any log line. It is not yet a CI gate. Run `pages dev`
with every value as a flag: it serves the directory it is given, so a `.dev.vars` there is served too.

```sh
npx wrangler pages dev . --port 8788 --d1 PUSH_DB --persist-to <a directory outside the checkout> \
  --binding PUSH_ADMIN_TOKEN=<24+ characters> PUSH_VISITOR_SALT=<24+ other characters> \
  VAPID_PUBLIC_KEY=<key> 'VAPID_PRIVATE_JWK=<jwk json>' VAPID_SUBJECT=mailto:<address> PUSH_SENDING=on
```

## References

- RFC 8030, Generic Event Delivery Using HTTP Push: https://www.rfc-editor.org/rfc/rfc8030
- RFC 8291, Message Encryption for Web Push: https://www.rfc-editor.org/rfc/rfc8291
- RFC 8292, VAPID for Web Push: https://www.rfc-editor.org/rfc/rfc8292
- RFC 8188, Encrypted Content-Encoding for HTTP: https://www.rfc-editor.org/rfc/rfc8188
- Cloudflare Pages Functions bindings: https://developers.cloudflare.com/pages/functions/bindings/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare D1 pricing (rows read and written): https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare WAF rate limiting rules: https://developers.cloudflare.com/waf/rate-limiting-rules/
