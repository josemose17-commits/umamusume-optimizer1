// Stat target ranges (stat-ranges.js): From–To per stat from the race sim's curves, and typed ranges.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../stat-ranges.js");
const C = require("../data/stat-curves.js");
const E = require("../engine.js");

test("ranges: To is the target; From is where she gives up half a length, tight for Speed and wide for Guts", () => {
  const v = C.cups.cm40.styles.Senkou, T = E.BUILDS.medium.target;
  const caps = { speed: 1600, stamina: 1600, power: 1500, guts: 1500, wit: 1300 };
  const r = R.ranges({ v, target: T, caps, stamina: { from: 1000, to: 1150 } });
  assert.equal(r.source, "curves");
  ["speed", "power", "guts", "wit"].forEach((s) => assert.equal(r[s][1], Math.min(T[s], caps[s]), s + " ends at its target"));
  const width = (s) => r[s][1] - r[s][0];
  assert.ok(width("guts") > width("speed") && width("guts") > width("power"), "a stat worth little per point gets the wider range");
  ["speed", "power", "guts", "wit"].forEach((s) => assert.ok(width(s) >= R.MIN_BAND && width(s) <= R.MAX_BAND, s));
  const L = R.lengths(v.curves[0], v.pure ? v.steps : null, 0);
  assert.ok(L(r.speed[1]) - L(r.speed[0]) <= R.LOSS + 0.05, "Speed's From loses about half a length at most");
  assert.deepEqual(r.stamina, [1000, 1150], "Stamina: 95% of races to every race");
});

test("ranges: a target past the cap is clipped; without curves a fixed band below the target", () => {
  const T = E.BUILDS.medium.target;
  const r = R.ranges({ v: null, target: T, caps: { speed: 1500 } });
  assert.equal(r.source, "targets");
  assert.deepEqual(r.speed, [1500 - R.FALLBACK, 1500]);
  assert.deepEqual(r.guts, [T.guts - R.FALLBACK, T.guts]);
  assert.deepEqual(r.stamina, [T.stamina - R.FALLBACK, T.stamina], "no stamina check: the band too");
});

test("ranges: a threshold step just below the target keeps From at the step", () => {
  // A flat curve with a 2 L step at 601: going under 601 loses the step, so From stays at 610 or above.
  const flat = [[500, 0], [700, 0.05], [900, 0.1], [1200, 0.15]];
  const v = { status: "ok", pure: true, curves: [flat, flat, flat, flat, flat], steps: [[3, 601, 2, 0]] };
  const r = R.ranges({ v, target: { speed: 1200, stamina: 900, power: 1200, guts: 650, wit: 1000 } });
  assert.ok(r.guts[0] >= 601 && r.guts[0] <= 620, "From " + r.guts[0]);
  assert.equal(r.power[0], 1200 - R.MAX_BAND, "a stat worth almost nothing: the widest range");
});

test("ranges: a typed target reads as a range or one number", () => {
  assert.deepEqual(R.parse("1100-1250"), { from: 1100, to: 1250 });
  assert.deepEqual(R.parse(" 1250 – 1100 "), { from: 1100, to: 1250 });
  assert.deepEqual(R.parse("900 to 1000"), { from: 900, to: 1000 });
  assert.deepEqual(R.parse("1200"), { from: 1200, to: 1200 });
  assert.equal(R.parse(""), null);
  assert.equal(R.parse("abc"), null);
  assert.equal(R.show([1100, 1250]), "1100–1250");
  assert.equal(R.show([1200, 1200]), "1200");
});

test("coach: a typed range's bottom, a single typed target its own, else the build's target less the band", () => {
  const target = { speed: 1500, stamina: 1000, power: 1200, guts: 600, wit: 1000 };
  const from = E.targetFromOf({ targets: { speed: 1500, guts: 600 }, targetsFrom: { speed: 1350 } }, target);
  assert.equal(from.speed, 1350, "typed 1350-1500");
  assert.equal(from.guts, 600, "typed 600: both ends");
  assert.equal(from.power, 1200 - E.TARGET_BAND, "the build's, with the band");
  assert.equal(E.targetFromOf({ targets: { wit: 900 }, targetsFrom: { wit: 1100 } }, { wit: 900 }).wit, 900, "never above the target");
});

test("deck search: under From a miss costs as before, between From and To a quarter per point", () => {
  const O = require("../optimizer.js"), S = require("../scenarios.js");
  const sc = S.SCENARIOS.find((x) => x.id === "ura");
  const target = { speed: 1200, stamina: 800, power: 1000, guts: 400, wit: 800 };
  const one = O.buildCtx({ scenario: sc, build: "medium", target });
  const band = O.buildCtx({ scenario: sc, build: "medium", target, targetFrom: { speed: 1100 } });
  assert.equal(band.targetFrom.speed, 1100);
  assert.equal(band.targetFrom.power, 1000, "no From: the target itself");
  const line = [1150, 800, 1000, 400, 800];
  const a = O.targetFit(one, line, 0), b = O.targetFit(band, line, 0);
  assert.equal(a.short, 50, "a single target: 50 short");
  assert.equal(b.short, 0, "in range: not short");
  assert.ok(Math.abs(b.value - (-0.25 * 50)) < 1e-9, "a quarter per point to the top");
  assert.ok(b.value > a.value);
  const same = O.buildCtx({ scenario: sc, build: "medium", target, targetFrom: target });
  assert.deepEqual(O.targetFit(same, line, 0), a, "From = To: exactly as before");
});
