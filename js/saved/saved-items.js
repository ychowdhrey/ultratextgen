/* =====================================================================
   saved-items.js — one "things this device saved" store, for every
   surface that lets a user copy something.

   Why this exists (2026-09-05). Save was written for the generator and
   hard-coded to that page's unit of content: SAVED_KEY held a flat array
   of *style names*, and script.js's toggleSaved() bailed on
   `!stylesRegistry[name]`. A symbol, a kaomoji, a whole collection — none
   of them are styles, so none could be represented at all. That is why
   1,651 library and symbol pages, carrying 34% of every copy on the site,
   shipped with no Save button: not an oversight, a data model that could
   not describe what those pages hold.

   The record is now typed:

       { type: "style" | "symbol" | "collection",
         value: "★",         // what Copy would put on the clipboard
         label: "Black Star",     // human name, for rendering
         href:  "/library/...",   // where it came from (optional)
         t:     1757030400000 }   // saved-at, for newest-first ordering

   `type` + `value` is the identity. Two pages saving the same symbol under
   different labels are one record, which is correct: the user saved the
   glyph, not the page's caption for it.

   MIGRATION. The old flat array under "utg_saved_styles" is read and
   folded in as type:"style" records, and kept in step on every write.
   Keeping it means a user who lands on a page still serving an older
   cached script.js keeps their saved styles instead of watching them
   vanish; the cost is one duplicated key, which is cheaper than the
   alternative.

   FOLLOWS (2026-12-08). A collection the visitor follows is kept here too,
   so it shares the store's persistence, its cross-tab sync and its event:

       { type: "follow",
         value: "c:library/heart-symbols",  // the collection's topic id
         label: "Heart Symbols",            // its heading, at most 80 chars
         href:  "/library/heart-symbols/",  // the page it was followed on
         t:     1796688000000 }

   A follow is not a saved item, and the store keeps the two apart:
     - set()/toggle() of a follow push NO dataLayer row (a follow is
       measured by the return module's own events, not as a save);
     - follows have a cap of their own (MAX): a follow never counts toward
       the saved items' cap, a follow never evicts a saved item, and a
       saved item never evicts a follow;
     - all(), count() and clear() with no type cover the saved items only.
       A follow is read with all("follow") / count("follow") / has("follow",
       id) and cleared with clear("follow"), so no surface that renders
       saved items can ever list one (every renderer today also asks by
       type: style, symbol or printable).
   utg:savedchange fires for a follow like any change, with its own op and
   itemType, and its detail.count is count(): saved items only.

   EVENT. utg:savedchange on document, detail { count, evicted, op,
   itemType }: op is "save", "unsave", "clear" or "sync" (another tab
   changed the store); itemType is the record's type for a save or an
   unsave, undefined otherwise. One event per change, nothing after it.

   A TYPE THIS VERSION DOES NOT KNOW (2026-12-08). The version before
   follows dropped every stored record of a type it did not know, then wrote
   the whole list back on its next write, so a tab still running it, or a
   rollback to it, deletes every follow. This version keeps such a record
   instead (isStored): a record of an unknown type with a non-empty string
   type and a non-empty string value is carried in memory and written back
   untouched, but never listed, counted, evicted or cleared, and set() and
   toggle() still refuse the type. A later version can then add a type
   without this one erasing it. A record of a known type is still checked in
   full, so a later version that needs a new shape adds a type rather than
   widening an old one.

   No dependencies. Safe to load anywhere, before or after its callers.
   ===================================================================== */
(function () {
  "use strict";

  const UTG = (window.UltraTextGen = window.UltraTextGen || {});
  if (UTG.saved) return; // already loaded

  const KEY = "utg_saved_items";
  const LEGACY_STYLE_KEY = "utg_saved_styles";
  // "printable" joins the set on 2026-09-13: a printables sheet is the fourth
  // thing on this site worth keeping (a letter, a name sheet, a preset), and
  // the printables engine already had its own per-page "recent sheets" list
  // that no other surface could see. One store means a teacher's saved sheet
  // sits beside their saved fonts and symbols instead of in a private corner.
  // "follow" joins on 2026-12-08: a followed collection (see FOLLOWS above).
  const TYPES = ["style", "symbol", "collection", "printable", "follow"];
  const MAX = 200; // a saved list is a shortlist; past this it is a junk drawer
  const FOLLOW = "follow";
  const FOLLOW_LABEL_MAX = 80;

  // A type this version knows. A stored record of any other type was written
  // by a later version: it is carried, never read (see isStored).
  function known(type) {
    return TYPES.indexOf(type) !== -1;
  }

  // Follows and saved items are two budgets in one list: each has its own cap
  // of MAX, and a record is only ever evicted to make room in its own budget.
  // A record of a type this version does not know is in neither budget.
  function sameBudget(a, b) {
    return known(a) && known(b) && (a === FOLLOW) === (b === FOLLOW);
  }
  function budgetCount(type) {
    let n = 0;
    for (let i = 0; i < items.length; i++) if (sameBudget(items[i].type, type)) n++;
    return n;
  }
  // The records of one type, or with no type the saved items: never a follow
  // unless follows are asked for by name, and never a record of a type this
  // version does not know. all(), count(), clear() and the event's count all
  // read through here, so they cannot disagree.
  function listed(r, type) {
    return known(r.type) && (type ? r.type === type : r.type !== FOLLOW);
  }
  function listOf(type) {
    return items.filter((r) => listed(r, type));
  }

  function readRaw(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null; // private mode, quota, or corrupt JSON — behave as empty
    }
  }

  function isRecord(r) {
    return !!r && typeof r === "object"
      && TYPES.indexOf(r.type) !== -1
      && typeof r.value === "string" && r.value !== ""
      // A follow's value is a topic id ("c:<collection path>"), never a glyph.
      && (r.type !== FOLLOW || (r.value.indexOf("c:") === 0 && r.value.length > 2));
  }

  /* What load() keeps of the stored list (see A TYPE THIS VERSION DOES NOT
     KNOW): every record isRecord() accepts, and a record of an unknown type
     with a non-empty string type and a non-empty string value. Only reads go
     through here; set() and toggle() hold callers to isRecord(). */
  function isStored(r) {
    if (isRecord(r)) return true;
    return !!r && typeof r === "object"
      && typeof r.type === "string" && r.type !== "" && !known(r.type)
      && typeof r.value === "string" && r.value !== "";
  }

  function load() {
    const list = readRaw(KEY);
    const items = Array.isArray(list) ? list.filter(isStored) : [];

    // Fold the pre-typed store in. Records already present win, so this can
    // never duplicate or overwrite on a re-read. Only a known type counts as
    // present: an unknown type is any string, so a stored "style Ultra" record
    // valued "Bold" would spell the key of the legacy style "Ultra Bold", hide
    // it here, and let the next write drop it from the legacy key for good.
    const legacy = readRaw(LEGACY_STYLE_KEY);
    if (Array.isArray(legacy) && legacy.length) {
      const seen = {};
      items.forEach((r) => { if (known(r.type)) seen[r.type + " " + r.value] = true; });
      legacy.forEach((name) => {
        if (typeof name !== "string" || !name) return;
        if (seen["style " + name]) return;
        items.push({ type: "style", value: name, label: name, href: "", t: 0 });
      });
    }
    return items;
  }

  let items = load();

  /* The stored list as it is now, or null when storage cannot be read (private
     mode, blocked storage). Null keeps the in-memory list, which is then the
     only copy there is; reading "empty" there would drop it. */
  function current() {
    try {
      localStorage.getItem(KEY);
    } catch (err) {
      return null;
    }
    return load();
  }

  // True while the last write was refused (quota, private mode): memory is then
  // AHEAD of storage, and re-reading the stored list would throw the change away.
  let unsaved = false;

  // Re-read before writing so a stale tab does not erase another tab's save,
  // unless storage refused our last write: then memory is the newer truth.
  function refresh() {
    if (unsaved) return;
    items = current() || items;
  }

  function persist() {
    let wrote = true;
    try {
      // No positional slice here: the cap is enforced where a record is
      // added (evictFor), by type. Slicing by array position dropped whatever
      // sat at the end, which after a legacy fold is the visitor's styles.
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch (err) {
      // Storage unavailable — the in-memory list still works for this page.
      wrote = false;
    }
    unsaved = !wrote;
    // Keep the legacy key in step so an older cached script.js in another
    // tab cannot resurrect styles this one just removed.
    try {
      const styles = items.filter((r) => r.type === "style").map((r) => r.value);
      localStorage.setItem(LEGACY_STYLE_KEY, JSON.stringify(styles));
    } catch (err) { /* same */ }
  }

  function indexOf(type, value) {
    for (let i = 0; i < items.length; i++) {
      if (items[i].type === type && items[i].value === value) return i;
    }
    return -1;
  }

  /* op: "save" | "unsave" | "clear" | "sync". itemType: the record's type for
     a save or an unsave, undefined otherwise. Both are fixed vocabulary, so a
     listener (the return module counts a save as a meaningful action) can
     tell a save from an unsave, a clear or another tab, which count alone
     could not: at the cap a save evicts one record and count does not move. */
  function emit(op, itemType, evicted) {
    try {
      // detail.evicted lists the records the cap pushed out to make room
      // (empty when none): enough for a host to say so ("your oldest saved
      // symbol was removed") instead of a record vanishing in silence.
      document.dispatchEvent(new CustomEvent("utg:savedchange", {
        detail: { count: listOf().length, evicted: (evicted || []).slice(), op: op, itemType: itemType }
      }));
    } catch (err) { /* CustomEvent unsupported — callers re-read on next render */ }
  }

  /* The one write path behind toggle() and set(): add a record that is absent
     or remove one that is present (the caller has validated it, re-read the
     store and decided), then persist, record and announce it. Returns the
     resulting state. */
  function apply(rec, save) {
    const i = indexOf(rec.type, rec.value);
    const evicted = [];
    const follow = rec.type === FOLLOW;
    if (save) {
      const label = rec.label || rec.value;
      items.unshift({
        type: rec.type,
        value: rec.value,
        // A follow's label is a collection heading: capped, by code point.
        label: follow ? Array.from(String(label)).slice(0, FOLLOW_LABEL_MAX).join("") : label,
        href: rec.href || "",
        t: Date.now()
      });
      // Usually one record; more only when the stored list was already over
      // the cap (an older script.js, or a legacy fold, wrote past it). The
      // cap is counted, and room is made, in the new record's own budget.
      while (budgetCount(rec.type) > MAX) {
        const gone = evictFor(rec.type);
        if (!gone) break;
        evicted.push(gone);
      }
    } else if (i !== -1) {
      items.splice(i, 1);
    }
    persist();

    // A follow is not a save: no save_style / unsave_style row for it.
    if (!follow) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        // save_style is kept as the event name so the existing GA4 reports and
        // their history stay continuous. item_type is what separates a saved
        // symbol from a saved font from here on.
        event: save ? "save_style" : "unsave_style",
        item_type: rec.type,
        item_label: rec.label || rec.value,
        style_name: rec.type === "style" ? rec.value : undefined
      });
    }
    lastEvicted = evicted;
    emit(save ? "save" : "unsave", rec.type, evicted);
    return save;
  }

  /* The store is one shared list with one cap, so the cap is enforced by
     type. Trimming the list's tail used to evict the oldest record of ANY
     type: saving a 201st symbol silently deleted a saved font style. Now a
     new record of type T pushes out the oldest record of type T (the new
     record itself, at index 0, is never the candidate). Only when T has
     nothing else to give, because other types fill the store, does the
     oldest record overall go. "Oldest" is the smallest saved-at time; on a
     tie, the one later in the list. Removes one record and returns it.
     Only records in T's own budget are candidates: a follow never makes room
     for a saved item, a saved item never makes room for a follow, and a
     record of a type this version does not know is in no budget. */
  function evictFor(type) {
    let pick = -1;
    let pickAny = -1;
    for (let i = 1; i < items.length; i++) {
      if (!sameBudget(items[i].type, type)) continue;
      const t = items[i].t || 0;
      if (pickAny === -1 || t <= (items[pickAny].t || 0)) pickAny = i;
      if (items[i].type === type && (pick === -1 || t <= (items[pick].t || 0))) pick = i;
    }
    const at = pick !== -1 ? pick : pickAny;
    if (at === -1) return null;
    const gone = items.splice(at, 1)[0];
    return { type: gone.type, value: gone.value, label: gone.label || gone.value };
  }

  // The records the most recent change evicted (empty when none). Read it
  // right after toggle() / set() when the event detail is not to hand.
  let lastEvicted = [];

  UTG.saved = {
    /** Every saved record of a type (or all saved items), newest first.
        Returns a copy, so a caller cannot mutate the store by editing the
        result. With no type, follows are left out: read them with
        all("follow"). */
    all(type) {
      return listOf(type).sort((a, b) => (b.t || 0) - (a.t || 0));
    },

    has(type, value) {
      return known(type) && indexOf(type, value) !== -1;
    },

    /** How many records of a type, or with no type how many saved items
        (follows are counted only by count("follow")). */
    count(type) {
      return listOf(type).length;
    },

    /** Add or remove. Returns the resulting state (true = now saved), or
        null when the record was malformed and nothing changed. */
    toggle(rec) {
      if (!isRecord(rec)) return null;
      // Re-read before writing: persist() writes the whole list, so a tab
      // working from the list it loaded would erase anything another tab
      // saved since. Each change is applied to the current stored list.
      refresh();
      return apply(rec, indexOf(rec.type, rec.value) === -1);
    },

    /** Make the record saved (on = true) or not saved (on = false), and do
        nothing when the store already says so. Returns the resulting state,
        or null when the record was malformed.

        A control should call this with the state it SHOWS the visitor, not
        toggle(). toggle() flips whatever the store holds, so a star painted
        before another tab (or another surface on this page) saved the same
        item reads "Save", and pressing it removed the item instead. A press
        is an intent ("save this"), and set() carries the intent; toggle()
        carries only "change something". */
    set(rec, on) {
      if (!isRecord(rec)) return null;
      refresh();
      const want = !!on;
      if ((indexOf(rec.type, rec.value) !== -1) === want) { // already so: no write, no event
        lastEvicted = [];
        return want;
      }
      return apply(rec, want);
    },

    /** The records the last save pushed out to stay under the cap, oldest
        first, as {type, value, label}; empty when it evicted nothing. */
    lastEvicted() {
      return lastEvicted.slice();
    },

    /** True while the last write was refused (blocked site data, private
        mode, a full quota): the records then live in memory for this page
        only, and a host must not tell the visitor they are kept on the
        device. False before any write and once a write lands. */
    unsaved() {
      return unsaved;
    },

    /** Remove every record of a type, or with no type every saved item:
        exactly what all(type) lists. Follows survive clear() and go only
        with clear("follow"): emptying a saved list must never unfollow a
        collection. A record of a type this version does not know is never
        removed. No dataLayer row. */
    clear(type) {
      refresh();
      items = items.filter((r) => !listed(r, type));
      lastEvicted = [];
      persist();
      emit("clear");
    }
  };

  // Another tab saved or removed something: pick it up, so this tab's stars
  // and saved strip reflect the store rather than the list it loaded with.
  // The storage event never fires in the tab that made the change.
  try {
    window.addEventListener("storage", (e) => {
      if (e.key !== KEY && e.key !== LEGACY_STYLE_KEY && e.key !== null) return;
      refresh();
      emit("sync");
    });
  } catch (err) { /* no window events (tests) — nothing to keep in step */ }
})();
