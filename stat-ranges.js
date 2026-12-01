// Stat target ranges (From–To) for a cup and running style.
//   To:   the stat's target as the site sets it (the build's, after the stamina check and the
//         course thresholds): past it, the coach and the deck search count the stat less.
//   From: below it, she gives up more than LOSS lengths on this course against the target, by
//         the race sim's lengths across each stat (data/stat-curves.js, with the course's
//         300/600/900 threshold steps added back). A stat worth a lot per point gets a tight
//         range (Speed), one worth little a wide one (Guts); never wider than MAX_BAND.
//   Stamina: From a full spurt in 95% of races, To in every race (the stamina check).
// Without curves for the cup, a fixed band below the target (FALLBACK).
(function (root) {
  "use strict";
  const STATS = ["speed", "stamina", "power", "guts", "wit"];
  const LOSS = 0.5, MIN_BAND = 30, MAX_BAND = 300, FALLBACK = 100, ROUND = 10;
  const r10 = (v) => Math.round(v / ROUND) * ROUND;

  // A stat's lengths at x: the curve (straight past its ends) plus the threshold steps it has
  // passed (steps: [[stat, at, L]], only when the curves have them taken out).
  function lengths(curve, steps, j) {
    const mine = (steps || []).filter((s) => s[0] === j);
    return (x) => {
      let i = 1;
      while (i < curve.length - 1 && x > curve[i][0]) i++;
      const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0) + mine.reduce((n, s) => n + (x >= s[1] ? s[2] : 0), 0);
    };
  }
  // The lowest x below t (in steps of ROUND, at most MAX_BAND down) that loses at most LOSS.
  function fromOf(L, t) {
    const top = L(t);
    let x = t;
    while (x - ROUND >= t - MAX_BAND && top - L(x - ROUND) <= LOSS + 1e-9) x -= ROUND;
    return Math.min(x, t - MIN_BAND);
  }

  // o: { v: the cup's style entry in data/stat-curves.js (or null), target: the single targets
  // ({ speed, stamina, power, guts, wit }), caps: { stat: cap }, stamina: { from, to } (the
  // stamina check's two needs) or null }. → { speed: [from, to], …, source: "curves" | "targets" }.
  function ranges(o) {
    const t = o.target || {}, caps = o.caps || {}, v = o.v;
    const cap = (s, x) => (caps[s] > 0 ? Math.min(x, caps[s]) : x);
    const curves = v && v.status === "ok" && Array.isArray(v.curves);
    const out = { source: curves ? "curves" : "targets" };
    STATS.forEach((s, j) => {
      const to = cap(s, +t[s] || 0);
      if (!(to > 0)) { out[s] = null; return; }
      const from = curves && j !== 1 && v.curves[j] && v.curves[j].length > 1 ? fromOf(lengths(v.curves[j], v.pure ? v.steps : null, j), to) : to - FALLBACK;
      out[s] = [Math.max(0, r10(from)), r10(to)];
    });
    const st = o.stamina;
    if (st && st.from > 0) out.stamina = [r10(cap("stamina", st.from)), r10(cap("stamina", Math.max(st.from, st.to || st.from)))];
    return out;
  }
  // A target box's text: "1100-1250" (or "1100–1250", "1100 to 1250") → { from, to }; one
  // number → { from: it, to: it }; blank or unreadable → null.
  function parse(text) {
    const m = String(text == null ? "" : text).trim().match(/^(\d{1,4})\s*(?:-|–|—|to|~)?\s*(\d{1,4})?$/i);
    if (!m) return null;
    const a = +m[1], b = m[2] != null ? +m[2] : a;
    if (!(a > 0) || !(b > 0)) return null;
    return { from: Math.min(a, b), to: Math.max(a, b) };
  }
  const show = (r) => (!r ? "" : r[0] === r[1] ? String(r[0]) : r[0] + "–" + r[1]);

  const api = { ranges, parse, show, lengths, LOSS, MIN_BAND, MAX_BAND, FALLBACK, STATS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.UmaStatRanges = api;
})(typeof window !== "undefined" ? window : globalThis);
