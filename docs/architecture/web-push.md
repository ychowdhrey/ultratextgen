# Web Push: the site's own subscriber registry

Status 2026-12-08: built and tested, not provisioned. Until the `PUSH_DB` binding and the secrets below exist,
every action answers `503 not_configured`; real sends stay off until the owner turns them on. No push network,
no third-party push service, no runtime dependency. The browser side (subscribe UI, service worker, and
`push.vapidPublicKey` and `push.enabled` in `js/return/return-config.js`) is separate work.

## What exists

| File | Role |
|---|---|
| `functions/api/push.js` | The one routed endpoint, `POST /api/push {action, ...}`: reader actions and owner actions. |
| `functions/api/_push-rules.js` | Validation: the push-service host allowlist, topics, locales, campaigns, the payload. |
| `functions/api/_push-crypto.js` | Web Push on WebCrypto: RFC 8291 `aes128gcm` encryption and RFC 8292 VAPID. |
| `functions/api/_push-store.js` | The D1 tables (created on first use, no migrations) and every query. |
| `functions/api/_push-send.js` | One encrypted POST per subscription, outcome mapping, at most 6 in flight. |
| `scripts/push-campaign.js` | The owner's command line. |
| `scripts/push-candidates.js` | Pages added or materially changed since a date. It never sends. |
| `scripts/push.test.mjs` | `npm run test:push`. |

## What is stored, and for how long

- Per subscription: the endpoint URL and the two browser keys (`p256dh`, `auth`) a push service needs, the
  endpoint's host, the chosen topics, a locale, an optional page label (`source`, for example `home_cta`),
  timestamps, a failure counter and a test-device flag. The id is the SHA-256 of the endpoint.
- Never stored: IP addresses, user agents, names, email addresses, or anything that joins a subscription to
  analytics. Rate limits count under `SHA-256(ip | day | PUSH_ADMIN_TOKEN)` cut to 32 hex characters, a value
  that changes every day; `cleanup` deletes those rows after 7 days.
- Unsubscribing deletes the row and its topics at once. When a push service answers 404 or 410, or five sends in
  a row fail (a server error, a timeout or a redirect), the row becomes `gone` and its endpoint and keys are
  overwritten with empty strings in the same write; `cleanup` deletes it after 30 days.
- Delivery rows (campaign id, subscription id, outcome, HTTP status, time) stop a campaign from reaching a
  device twice; `cleanup` deletes them after 180 days.
- Refused push hosts: the hostname alone (never the URL or the keys), counted per day, at most 3 times per
  visitor a day and for at most 50 hosts a day. `stats` shows the last 7 days; `cleanup` deletes them after 30 days.
- Logs: one JSON line per request with the action, outcome and counts. Never an endpoint (nor a refused one's
  host), a key, an IP address or the token; a subscription appears at most as the first 8 hex characters of its id.

## Security model

- Reader actions (`subscribe`, `update`, `unsubscribe`, `status`, `click`) need this site's `Origin` and are
  rate limited per visitor per day, with a ceiling of 5,000 new subscriptions a day site-wide. Reading or
  changing a subscription needs its `auth` secret, which only the subscribing browser holds. Owner actions need
  an `X-Admin-Token` equal to `PUSH_ADMIN_TOKEN` (constant-time compare). No reader action can send anything.
- The server only ever POSTs to a push service on the allowlist in `_push-rules.js`: `fcm.googleapis.com`
  (Chrome and other Chromium browsers), `jmt17.google.com` (Chrome 158 put its endpoints there on 2026-12-08),
  `updates.push.services.mozilla.com` (Firefox), `*.push.apple.com` (Safari; Apple's documentation for web push
  senders names the whole range) and `*.notify.windows.com` (Edge on Windows), a suffix matching at a dot
  boundary only. The host is checked at subscribe time and again before every request; a redirect is never
  followed. Any other host gets `400 endpoint_not_allowed` and is counted in `stats` (`rejected_hosts_7d`), so
  a browser that moves to a new push service shows up as a number, not as a button that fails in silence. Admit
  one by its exact host and a test case, never a broader suffix.
- A campaign links to a path on this site, never an absolute URL, and its text is encrypted to each browser.

## Bindings and secrets

| Name | Kind | Purpose |
|---|---|---|
| `PUSH_DB` | D1 binding | The registry. Without it every action answers 503. |
| `PUSH_ADMIN_TOKEN` | Secret, 24+ characters | Owner actions, and the salt of the daily visitor hash. |
| `VAPID_PUBLIC_KEY` | Variable | P-256 public key, base64url. The client config's `push.vapidPublicKey` must be the same string. |
| `VAPID_PRIVATE_JWK` | Secret | The matching private key as JWK JSON. |
| `VAPID_SUBJECT` | Variable | A `mailto:` address (or `https:` URL) the push services can contact. |
| `PUSH_SENDING` | Variable | `on` allows real sends. Leave it unset until the first campaign. |

```sh
npx wrangler d1 create utg-push                    # then bind it as PUSH_DB: Pages project, Settings, Bindings
openssl rand -base64 33                            # a PUSH_ADMIN_TOKEN value
npx wrangler pages secret put PUSH_ADMIN_TOKEN --project-name <project>
node scripts/push-campaign.js keys                 # prints VAPID_PUBLIC_KEY and VAPID_PRIVATE_JWK
npx wrangler pages secret put VAPID_PRIVATE_JWK --project-name <project>
```

`secret put` asks for the value (or reads standard input), so it never sits in a file. It writes Production;
`--env preview` writes Preview. Set `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` under Settings, Variables and
Secrets, give Preview its own D1 database, and redeploy after any change: bindings apply from the next deployment.

The VAPID pair is for keeps: browsers subscribe to one public key, so a new pair orphans every subscription.
`node scripts/push-campaign.js vapid-public` prints the key the server signs with and whether it matches.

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
node scripts/push-campaign.js send <id> --all --batch 10   # batches until done; see Invocation budget
```

Topics: `updates`, `new-symbols`, `new-fonts`, `emoji`, `seasonal`, `platform-changes`, `printables`, and one
per collection, `c:<path>` (`c:ko/library/byeol-giho`). A device gets a campaign when it follows any of its topics
and its locale is listed (empty: all). Test devices never get a real send. A device's id, from its console on the site:

```js
const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
(await (await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "status", endpoint: s.endpoint, auth: s.toJSON().keys.auth }) })).json()).id
```

Each `send` call is one invocation. It claims up to the batch size with one delivery row per device (that row's
primary key stops two senders from reaching a device twice), sends at most 6 at a time and records every outcome
in one D1 batch. 2xx is sent; 404 or 410 retires the subscription; 429 stops new requests, releases the unsent
claims and returns `retry_after`; 401 or 403 means the VAPID token was refused (check `vapid-public`) and is never
held against the device; a 3xx is a failure and is not followed. Claims an interrupted call left are retried after
15 minutes, so a device it already reached can get a second copy; the campaign's one `Topic` header, and a service
worker that uses the payload's `g` as its notification tag, make that copy replace the first instead of adding one.

## Kill switches

1. `node scripts/push-campaign.js pause`: immediate (a D1 setting); every real send answers 423 until `resume`.
   Test sends still work. `cancel <id>` stops one campaign for good.
2. `PUSH_SENDING`: anything but `on` refuses real sends, from the next deployment.
3. `push.enabled: false` in the client config: the subscribe UI stays hidden, so no new subscriptions arrive.

## Invocation budget

`/api/push` is an included route in `_routes.json`, so every call is a Functions invocation billed against the
Workers quota. Readers call it only when they act (subscribe, change topics, unsubscribe, check their status, open
a notification), never on a page view; each `send` batch is one more. On the Free plan an invocation gets 50
subrequests (each push is one), 50 D1 queries (a send batch uses about 10: its writes go in one `batch()`) and
10 ms of CPU. Encrypting one message took about 0.6 ms of CPU in Node 22 (2026-12-08; the VAPID signature is made
once per push service per call): about 6 ms for a batch of 10 and 15 ms for the default 25, which assumes the Paid
plan. On Free, send with `--batch 10` or less and check the function's CPU time in the dashboard.

## Tests

`npm run test:push` (Node 22, `node:sqlite`, no dependencies) checks RFC 8291 Appendix A byte for byte, the RFC
8292 example token, an independent decrypter, the SSRF table, campaign paths and the whole API over SQLite with a
fake push service that decrypts every request: one delivery per device with two senders racing, 410 and 429
handling, rate limits, and no endpoint, key, IP address or token in any log line. It is not yet a CI gate. Run
`pages dev` with every value as a flag: it serves the directory it is given, so a `.dev.vars` there is served too.

```sh
npx wrangler pages dev . --port 8788 --d1 PUSH_DB --persist-to <a directory outside the checkout> \
  --binding PUSH_ADMIN_TOKEN=<24+ characters> VAPID_PUBLIC_KEY=<key> 'VAPID_PRIVATE_JWK=<jwk json>' \
  VAPID_SUBJECT=mailto:<address> PUSH_SENDING=on
```

## References

- RFC 8030, Generic Event Delivery Using HTTP Push: https://www.rfc-editor.org/rfc/rfc8030
- RFC 8291, Message Encryption for Web Push: https://www.rfc-editor.org/rfc/rfc8291
- RFC 8292, VAPID for Web Push: https://www.rfc-editor.org/rfc/rfc8292
- RFC 8188, Encrypted Content-Encoding for HTTP: https://www.rfc-editor.org/rfc/rfc8188
- Cloudflare Pages Functions bindings: https://developers.cloudflare.com/pages/functions/bindings/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare D1 limits: https://developers.cloudflare.com/d1/platform/limits/
