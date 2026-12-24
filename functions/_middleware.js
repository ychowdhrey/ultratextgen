// ✅ THIS MIDDLEWARE IS LIVE, and its invocation scope is governed by
// /_routes.json — pathname `/`, plus /api/name-reports (the player report
// board) and /api/push (the push registry), whose requests it passes straight
// to context.next(). Those two bill an invocation per request like any other
// route, which is why neither is called by a page view, only by a reader
// using its feature. Do not add routes to
// that include list (or new files under functions/) without checking
// the Functions invocation budget: every included route bills one
// Workers-quota invocation per request, and before /_routes.json
// existed (added 2026-08-10) Cloudflare's auto-generated routing sent
// EVERY request — CSS, JS, images, all locale pages — through this
// function just to run context.next(), burning ~100k invocations/day
// (the entire Workers free daily quota) at ~36k pageviews/day.
//
// History, so nobody "re-discovers" either half of it:
// - A PR #674 preview test (2026-07-26) concluded Pages Functions were
//   not executing on this project, and this banner used to say so.
//   That conclusion no longer holds and must not be trusted: verified
//   against production on 2026-08-10, `/?lang=de` 301s to /de/,
//   `/?lang=DE` does too (this file's .toLowerCase()), `/?lang=en` and
//   unknown codes fall through, and `?q=` is carried while `lang` is
//   dropped — this file's exact fingerprint, which no _redirects rule
//   can produce (Pages matches _redirects on the path only). What
//   changed between those two dates was never pinned down; what is
//   certain is that Functions execute on production today.
// - CORRECTION (2026-09-14): this banner used to say the
//   `/  /index.html  200` rule in _redirects was a second layer keeping
//   `/` English if Functions ever went inert again. It never was.
//   Cloudflare's parser rejects that rule outright - "Infinite loop
//   detected in this rule and has been ignored", because serving
//   /index.html normalises back to / and re-triggers it - so the rule
//   was dead from the day it was written, and the line has now been
//   removed from _redirects rather than left reading as live. Verified
//   with Cloudflare's own parser (npx wrangler pages dev .), where /
//   still returns 200 with the English homepage and nothing else moved.
//   This file is therefore the ONLY layer owning `/`. If a real fallback
//   is wanted, it has to be built; do not re-add a rule the parser drops.
//
// Legacy ?lang= query-param URLs → path-based locale homepages.
//
// This lives here, not in _redirects, because Cloudflare Pages matches
// _redirects sources on the path only and silently drops the query
// string — `/?lang=fr  /fr/  301` becomes `/  /fr/  301` and 301s the
// English homepage to French for everyone. See the note in _redirects.
import { previewMeta } from "./_og-preview.js";

const LANG_REDIRECTS = {
  fr: "/fr/",
  de: "/de/",
  pt: "/pt/",
  es: "/es/",
  en: "/",
  id: "/id/",
  it: "/it/",
  nl: "/nl/",
  tr: "/tr/",
  pl: "/pl/",
  vi: "/vi/",
  tl: "/tl/",
  sv: "/sv/",
  no: "/no/",
};

export async function onRequest(context) {
  const url = new URL(context.request.url);

  // Only intercept the root homepage — let all other paths pass through.
  if (url.pathname !== "/") {
    return context.next();
  }

  // ── Legacy ?lang=<locale> → /<locale>/ ──────────────────────────────
  // Only fires when the param is actually present and maps to a known
  // locale. `?lang=en` maps to "/" and is skipped so it cannot loop.
  //
  // The value is trimmed and stripped of trailing slashes before the
  // dictionary lookup (added 2026-09-21, found in a GA4 query-path
  // analysis: a live `/?lang=pt/` hit never redirected because
  // LANG_REDIRECTS has no "pt/" key, stranding a Portuguese-seeking
  // visitor on English). This only removes noise around an otherwise
  // exact code — "fr/de" still fails to match anything, same as before.
  const langParam = url.searchParams.get("lang");
  const langKey = langParam ? langParam.trim().toLowerCase().replace(/\/+$/, "") : null;
  const langTarget = langKey ? LANG_REDIRECTS[langKey] : null;
  if (langTarget && langTarget !== "/") {
    const target = new URL(langTarget, url.origin);
    // Carry every other param across (notably ?q=, the shareable-text
    // param) but drop lang= itself, so the destination cannot bounce.
    url.searchParams.forEach((value, key) => {
      if (key !== "lang") target.searchParams.append(key, value);
    });
    return Response.redirect(target.toString(), 301);
  }

  // ── Fetch the English root page from ASSETS ─────────────────────────
  // Cloudflare Pages' ASSETS binding performs implicit i18n content
  // negotiation when locale subdirectories (fr/, de/, …) contain a file
  // with the same name as the requested file.  Requesting /index.html
  // can therefore return fr/index.html transparently.
  //
  // FIX: request _root instead — a build-generated copy of the English
  // index.html that has NO locale variants (no fr/_root.html,
  // de/_root.html, etc.), so i18n content negotiation cannot activate.
  //
  // Request it WITHOUT the .html extension: Pages' asset server strips
  // .html and answers /_root.html with a 308 to /_root, which is not
  // `ok`, so asking for the extension sent us straight into the fallback
  // path below on every request.
  let response = await context.env.ASSETS.fetch(
    new Request(new URL("/_root", url.origin), {
      method: "GET",
    })
  );

  // If _root does not exist (e.g. build step was skipped), fall back to
  // /index.html with Accept-Language: en as a best effort.
  if (!response.ok) {
    response = await context.env.ASSETS.fetch(
      new Request(new URL("/index.html", url.origin), {
        method: "GET",
        headers: new Headers({ "Accept-Language": "en" }),
      })
    );
  }

  // Never hand a redirect back to the client from here: /index.html also
  // 308s to /, which would bounce the browser straight back into this
  // middleware. Let Pages serve the request normally instead.
  if (!response.ok) {
    return context.next();
  }

  // ── Result-specific link preview for shared ?style= URLs ────────────
  // A share link from a result card is /?q=<text>&style=<slug>. Platform
  // scrapers fetch it without running JS, so the preview they see is
  // whatever meta tags this response carries — swap og/twitter image and
  // title to the shared style's pre-generated card (assets/og/style/*,
  // built by scripts/generate-style-og-cards.py) and, for deterministic
  // per-character styles, render the shared text itself into the title.
  // Costs nothing extra: `/` already invokes this Function on every hit.
  // Unknown or absent ?style= leaves the static tags untouched.
  const preview = previewMeta(
    url.searchParams.get("style"),
    url.searchParams.get("q"),
    url.origin
  );
  if (preview) {
    response = new HTMLRewriter()
      .on('meta[property="og:image"]', { element(el) { el.setAttribute("content", preview.image); } })
      .on('meta[name="twitter:image"]', { element(el) { el.setAttribute("content", preview.image); } })
      .on('meta[property="og:title"]', { element(el) { el.setAttribute("content", preview.title); } })
      .on('meta[name="twitter:title"]', { element(el) { el.setAttribute("content", preview.title); } })
      .on('meta[property="og:description"]', { element(el) { el.setAttribute("content", preview.description); } })
      .on('meta[name="twitter:description"]', { element(el) { el.setAttribute("content", preview.description); } })
      .transform(response);
  }

  // ── Build the final response with anti-cache headers ────────────────
  // _root.html is a build-time copy of index.html, so its own title/meta/
  // canonical/OG/Twitter tags are already correct — no rewriting needed
  // beyond the ?style= preview swap above.
  const outHeaders = new Headers(response.headers);
  outHeaders.set("Cache-Control", "no-store");
  outHeaders.set("Vary", "Accept-Language");
  outHeaders.delete("Location");

  return new Response(response.body, {
    status: 200,
    headers: outHeaders,
  });
}
