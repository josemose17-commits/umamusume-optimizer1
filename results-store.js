// Saved results, per ace: CM & decks' Find my best deck and skill comparison, and Parents'
// Find Parent 1 (and her parent's deck in step 3), so a reload or a new visit brings them back
// instead of running them again. They're too big for the app's localStorage save, so they live
// in IndexedDB in this browser; without it (a private window), only for this visit.
// Each result keeps its own check of what it was made for (a deck's settings key, Parents' deck
// signature and inputs), so a saved one that no longer fits says so, as a fresh one does.
(function (root) {
  "use strict";
  const DB = "uma-results", STORE = "results", MAX = 120;
  const cache = new Map();   // key → { at, value }
  let db = null;

  // A copy IndexedDB can store: functions dropped (and keys listed in omit, at any depth), shared
  // references and cycles kept as they are, Sets, Maps, Dates and arrays' own extra properties
  // (a ranking's .hidden) kept.
  function storable(value, omit) {
    const skip = new Set(omit || []), seen = new Map();
    const walk = (v) => {
      if (v === null || typeof v !== "object") return typeof v === "function" || typeof v === "symbol" ? undefined : v;
      if (seen.has(v)) return seen.get(v);
      if (v instanceof Date) return new Date(v.getTime());
      if (typeof Element !== "undefined" && v instanceof Element) return undefined;
      if (v instanceof Map) { const m = new Map(); seen.set(v, m); v.forEach((x, k) => { const y = walk(x); if (y !== undefined) m.set(walk(k), y); }); return m; }
      if (v instanceof Set) { const s = new Set(); seen.set(v, s); v.forEach((x) => { const y = walk(x); if (y !== undefined) s.add(y); }); return s; }
      if (ArrayBuffer.isView(v)) return v.slice();
      const out = Array.isArray(v) ? [] : {};
      seen.set(v, out);
      Object.keys(v).forEach((k) => {
        if (skip.has(k)) return;
        const y = walk(v[k]);
        if (y !== undefined) out[k] = y;
        else if (Array.isArray(v) && /^\d+$/.test(k)) out[k] = null;
      });
      return out;
    };
    return walk(value);
  }

  function open() {
    return new Promise((resolve) => {
      let req;
      try { req = root.indexedDB && root.indexedDB.open(DB, 1); } catch (e) { req = null; }
      if (!req) { resolve(null); return; }
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  }
  // Everything saved, into the cache (a few dozen entries at most).
  const ready = open().then((d) => {
    db = d;
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly"), st = tx.objectStore(STORE), req = st.openCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) { resolve(); return; }
          if (!cache.has(cur.key) && cur.value && cur.value.at) cache.set(cur.key, cur.value);
          cur.continue();
        };
        req.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }).catch(() => {});

  function write(key, entry) {
    if (!db) return;
    try {
      const tx = db.transaction(STORE, "readwrite");
      if (entry) tx.objectStore(STORE).put(entry, key); else tx.objectStore(STORE).delete(key);
    } catch (e) { /* too big or not storable: it stays for this visit */ }
  }
  // The oldest go once there are more than MAX (old cups' results).
  function prune() {
    if (cache.size <= MAX) return;
    [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, cache.size - MAX).forEach(([k]) => { cache.delete(k); write(k, null); });
  }

  // put(key, value, omit): saves a copy (null or undefined removes it); get(key): the copy saved,
  // or null. keys(prefix): the saved keys starting with it.
  function put(key, value, omit) {
    if (value == null) { if (cache.has(key)) { cache.delete(key); write(key, null); } return; }
    let entry;
    try { entry = { at: Date.now(), value: storable(value, omit) }; } catch (e) { return; }
    cache.set(key, entry);
    write(key, entry);
    prune();
  }
  const get = (key) => (cache.has(key) ? cache.get(key).value : null);
  const savedAt = (key) => (cache.has(key) ? cache.get(key).at : null);
  const keys = (prefix) => [...cache.keys()].filter((k) => !prefix || k.indexOf(prefix) === 0);
  function clear() { [...cache.keys()].forEach((k) => write(k, null)); cache.clear(); }

  const api = { ready, put, get, savedAt, keys, clear, storable, MAX };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.UmaResults = api;
})(typeof window !== "undefined" ? window : globalThis);
