// The app's shell (ui.js): sidebar groups and the Notes folding's text rules.
const test = require("node:test");
const assert = require("node:assert");
const UI = require("../ui.js");

test("ui: the sidebar groups every page once, in the order you build an ace (your data, plan, train, reference)", () => {
  const ids = UI.NAV.flatMap(([, items]) => items.map(([id]) => id));
  assert.deepStrictEqual(ids, ["data", "veterans", "cards", "trainees", "cm", "parents", "skillopt", "pulls", "coach", "plan", "log", "guide", "all", "tiers"]);
  assert.deepStrictEqual(UI.NAV.map(([g]) => g), ["My Data", "Plan", "Train", "Reference"]);
  const myData = UI.NAV.find(([g]) => g === "My Data")[1].map(([id]) => id);
  assert.deepStrictEqual(myData, ["data", "veterans", "cards", "trainees"]);
  assert.strictEqual(UI.label("data"), "Import & backup");
  ids.forEach((id) => assert.ok(UI.ICON[id], "an icon for " + id));
});

test("ui: navHTML shows only the pages the app has", () => {
  const html = UI.navHTML(["coach", "data"]);
  assert.match(html, /data-tab="coach"/);
  assert.match(html, /data-tab="data"/);
  assert.doesNotMatch(html, /data-tab="cm"/);
  assert.doesNotMatch(html, /Planning/, "a group with no pages is left out");
});

test("ui: (?) help takes long explanations only", () => {
  assert.strictEqual(UI.FOLD_MIN, 120);
  assert.strictEqual(UI.isLong("x".repeat(UI.FOLD_MIN - 1)), false);
  assert.strictEqual(UI.isLong("x".repeat(UI.FOLD_MIN)), true);
  assert.strictEqual(UI.isLong("  short  "), false);
  assert.strictEqual(UI.foldable(null), false);
  assert.ok(UI.ICON.lock && UI.ICON.help, "the lock and (?) icons");
});
