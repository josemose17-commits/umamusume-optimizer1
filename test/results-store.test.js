// Saved results (results-store.js): what a stored copy keeps, and the cache's get/put/keys.
const test = require("node:test");
const assert = require("node:assert/strict");
const RS = require("../results-store.js");

test("results: a stored copy keeps shared references, Maps, Sets and a ranking's extra fields; drops functions", () => {
  const pick = { v: { id: 7 }, s: { value: 2.5 } };
  const rows = Object.assign([pick, { v: { id: 8 } }], { hidden: [{ why: "same character as the ace" }] });
  const r = { p1: pick, vets: rows, at: new Date(0), m: new Map([["a", 1]]), set: new Set([3]), fn: () => 1, nested: { compare: () => 2, keep: 1 } };
  r.self = r;
  const c = RS.storable(r);
  assert.ok(c.p1 === c.vets[0], "Parent 1 is still the ranking's first row");
  assert.deepEqual(c.vets.hidden, [{ why: "same character as the ace" }]);
  assert.ok(c.self === c && c.m.get("a") === 1 && c.set.has(3) && c.at instanceof Date);
  assert.ok(!("fn" in c) && !("compare" in c.nested) && c.nested.keep === 1);
  assert.ok(c !== r && c.p1 !== pick, "a copy, not the live result");
  assert.ok(!("ctx" in RS.storable({ ctx: { big: 1 }, x: 1 }, ["ctx"])), "omitted keys are left out");
});

test("results: put, get and keys by prefix; null removes; the oldest go past the limit", async () => {
  await RS.ready;
  RS.put("deck:cm|cm1|1", { optResult: { cards: [1] } });
  RS.put("parents:cm1|1", { x: {}, p1: null });
  assert.deepEqual(RS.get("deck:cm|cm1|1"), { optResult: { cards: [1] } });
  assert.deepEqual(RS.keys("parents:"), ["parents:cm1|1"]);
  assert.ok(RS.savedAt("deck:cm|cm1|1") > 0);
  RS.put("deck:cm|cm1|1", null);
  assert.equal(RS.get("deck:cm|cm1|1"), null);
  for (let i = 0; i < RS.MAX + 5; i++) RS.put("deck:k" + i, { i });
  assert.ok(RS.keys().length <= RS.MAX);
  RS.clear();
  assert.equal(RS.keys().length, 0);
});
