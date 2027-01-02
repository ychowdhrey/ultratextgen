(function () {
  "use strict";

  const vibeBanks = {
    aesthetic: {
      prefix: ["soft", "velvet", "luna", "nova", "dream", "aura", "mist", "ivy"],
      suffix: ["vibes", "edit", "verse", "core", "mood", "wave", "glow", "diary"]
    },
    cute: {
      prefix: ["cutie", "tiny", "peach", "boba", "panda", "sweet", "chibi", "candy"],
      suffix: ["buns", "beans", "smile", "puff", "kit", "sprout", "hug", "nest"]
    },
    cool: {
      prefix: ["ace", "blitz", "echo", "onyx", "vibe", "zen", "flux", "apex"],
      suffix: ["era", "club", "wave", "hour", "zone", "code", "lab", "official"]
    },
    tuff: {
      prefix: ["raw", "grim", "iron", "drip", "venom", "storm", "slick", "rage"],
      suffix: ["zone", "mode", "run", "era", "cult", "vault", "gang", "pack"]
    },
    baddie: {
      prefix: ["glam", "posh", "lush", "bossy", "sassy", "foxy", "diva", "vixen"],
      suffix: ["glow", "queen", "aura", "era", "baby", "doll", "luxe", "vibez"]
    },
    funny: {
      prefix: ["notyour", "certified", "average", "local", "chaotic", "sleepy", "broke", "random"],
      suffix: ["enjoyer", "problems", "energy", "moment", "cant", "vibes", "era", "official"]
    },
    gamer: {
      prefix: ["pixel", "lag", "frag", "quest", "combo", "spawn", "aim", "loot"],
      suffix: ["main", "ops", "grind", "squad", "hub", "gg", "run", "x"]
    },
    soft: {
      prefix: ["milk", "cloud", "honey", "petal", "dewy", "hush", "lull", "bloom"],
      suffix: ["whisper", "haze", "drift", "glow", "dust", "lace", "halo", "bloom"]
    },
    emo: {
      prefix: ["void", "ashen", "grey", "faded", "numb", "ghost", "lonely", "dusk"],
      suffix: ["tears", "ache", "ruin", "static", "echo", "decay", "core", "after"]
    },
    grunge: {
      prefix: ["rust", "static", "smoke", "thorn", "grime", "faded", "torn", "acid"],
      suffix: ["y2k", "era", "tape", "noise", "burn", "kid", "wreck", "core"]
    },
    minimal: {
      prefix: ["just", "real", "its", "the", "only", "true", "my", "neo"],
      suffix: ["daily", "studio", "space", "log", "notes", "file", "line", "dot"]
    },
    brandable: {
      prefix: ["neo", "lume", "vera", "kova", "zentra", "atlas", "vael", "oblik"],
      suffix: ["studio", "co", "labs", "media", "works", "house", "group", "dot"]
    }
  };

  let runNonce = 0;

  const el = {
    keyword: document.getElementById("tngKeyword"),
    initials: document.getElementById("tngInitials"),
    vibe: document.getElementById("tngVibe"),
    generate: document.getElementById("tngGenerate"),
    results: document.getElementById("tngResults"),
    check: document.getElementById("tngCheck"),
    checkButton: document.getElementById("tngCheckButton"),
    checkResult: document.getElementById("tngCheckResult")
  };

  function sanitizeToken(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, "")
      .replace(/\.{2,}/g, ".")
      .replace(/^\.+|\.+$/g, "");
  }

  function buildHandle(parts) {
    const handle = sanitizeToken(parts.join(""));
    if (!handle || handle.length < 2 || handle.length > 24) return null;
    return handle;
  }

  function unique(list) {
    return Array.from(new Set(list.filter(Boolean)));
  }

  function validateHandle(raw) {
    // TikTok handles are case-insensitive, so normalization uses lowercase.
    const v = String(raw || "").trim().toLowerCase().replace(/^@/, "");
    const reasons = [];
    if (v.length < 2 || v.length > 24) reasons.push("Must be 2–24 characters.");
    if (!/^[a-z0-9._]+$/.test(v)) reasons.push("Only letters, numbers, _ and . allowed.");
    if (/^\.|\.$/.test(v)) reasons.push("Can't start or end with a period.");
    if (/\.\./.test(v)) reasons.push("No consecutive periods.");
    const valid = reasons.length === 0 && v.length > 0;
    return { valid, normalized: v, reasons: reasons, tiktokUrl: "https://www.tiktok.com/@" + v };
  }

  function generateHandles() {
    const keyword = sanitizeToken(el.keyword.value || "creator").slice(0, 12);
    const initials = sanitizeToken(el.initials.value || "").slice(0, 3);
    const vibe = vibeBanks[el.vibe.value] || vibeBanks.aesthetic;

    const base = keyword || "creator";
    runNonce += 1;
    const seed = Date.now() + runNonce;
    const picks = [];

    for (let i = 0; i < 16; i++) {
      const p = vibe.prefix[(seed + i) % vibe.prefix.length];
      const s = vibe.suffix[(seed + i * 3) % vibe.suffix.length];
      const n = String((seed + i) % 99).padStart(2, "0");

      picks.push(
        buildHandle([p, base]),
        buildHandle([base, s]),
        buildHandle([p, ".", base]),
        buildHandle([base, "_", s]),
        buildHandle([p, base, n]),
        initials ? buildHandle([base, "_", initials]) : null,
        initials ? buildHandle([initials, "_", base]) : null
      );
    }

    return unique(picks).slice(0, 24);
  }

  // Resolves only when the text reached the clipboard, rejects when nothing
  // did: script.js's UltraTextGen.writeClipboard where the page loads it,
  // otherwise the same contract here (writeText, then a textarea fallback that
  // reads execCommand's own answer).
  function writeClipboard(text) {
    const ns = (window.UltraTextGen = window.UltraTextGen || {});
    if (typeof ns.writeClipboard === "function") return ns.writeClipboard(text);
    const legacy = function () {
      const focused = document.activeElement;
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "absolute";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      // The fallback fires a native "copy" event; the flag keeps a manual-copy
      // listener from recording it as a second row.
      ns.programmaticCopy = true;
      try { ok = !!document.execCommand("copy"); } catch (e) { ok = false; }
      ns.programmaticCopy = false;
      document.body.removeChild(ta);
      if (focused && typeof focused.focus === "function") focused.focus();
      return ok ? Promise.resolve() : Promise.reject(new Error("copy refused"));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(legacy);
    return legacy();
  }

  async function copy(value, btn) {
    const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
    try {
      await writeClipboard(value);
      if (window.UltraTextGen && window.UltraTextGen.trackCopy) {
        window.UltraTextGen.trackCopy("button", value);
      }
      clearTimeout(btn._copyTimer);
      btn.classList.remove("copy-error");
      btn.textContent = "Copied";
      if (window.UltraTextGen && window.UltraTextGen.announce) window.UltraTextGen.announce("Copied");
      btn._copyTimer = setTimeout(() => { btn.textContent = "Copy"; }, 900);
    } catch (err) {
      console.error(err);
      clearTimeout(btn._copyTimer);
      btn.classList.add("copy-error");
      btn.textContent = "✗ Failed";
      if (window.UltraTextGen && window.UltraTextGen.announce) window.UltraTextGen.announce("Failed");
      btn._copyTimer = setTimeout(() => { btn.classList.remove("copy-error"); btn.textContent = label; }, 1500);
    }
  }

  function render(handles) {
    if (!el.results) return;
    if (!handles.length) {
      el.results.innerHTML = '<div class="tng-empty">No valid handles generated. Try a shorter keyword.</div>';
      return;
    }

    el.results.innerHTML = handles
      .map((h) => {
        return (
          '<div class="tng-card">' +
            '<div class="tng-handle">@' + h + '</div>' +
            '<div class="tng-meta">ASCII-safe · ' + h.length + '/24 chars</div>' +
            '<button class="copy-btn" type="button" data-handle="' + h + '">Copy</button>' +
          '</div>'
        );
      })
      .join("");
  }

  function run() {
    render(generateHandles());
  }

  function runValidation() {
    if (!el.check || !el.checkResult) return;
    const result = validateHandle(el.check.value);
    el.checkResult.innerHTML = "";

    if (!result.normalized) {
      const empty = document.createElement("div");
      empty.className = "tng-empty";
      empty.textContent = "Enter a handle to check the format.";
      el.checkResult.appendChild(empty);
      return;
    }

    if (!result.valid) {
      const wrap = document.createElement("div");
      wrap.className = "block-example";
      const strong = document.createElement("strong");
      strong.textContent = "Format needs fixes:";
      wrap.appendChild(strong);
      const list = document.createElement("ul");
      result.reasons.forEach(function (reason) {
        const li = document.createElement("li");
        li.textContent = reason;
        list.appendChild(li);
      });
      wrap.appendChild(list);
      el.checkResult.appendChild(wrap);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "block-example";
    const strong = document.createElement("strong");
    strong.textContent = "Format looks valid.";
    wrap.appendChild(strong);
    wrap.appendChild(document.createTextNode(" "));
    const link = document.createElement("a");
    link.href = result.tiktokUrl;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "Check @" + result.normalized + " on TikTok →";
    wrap.appendChild(link);
    const note = document.createElement("p");
    note.textContent = "Availability is checked on TikTok, not here.";
    wrap.appendChild(note);
    el.checkResult.appendChild(wrap);
  }

  function init() {
    if (!el.generate || !el.results) return;
    run();

    el.generate.addEventListener("click", run);
    if (el.checkButton) {
      el.checkButton.addEventListener("click", runValidation);
    }
    if (el.check) {
      el.check.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          runValidation();
        }
      });
    }
    el.results.addEventListener("click", function (e) {
      const btn = e.target.closest("button[data-handle]");
      if (!btn) return;
      copy("@" + btn.dataset.handle, btn);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
