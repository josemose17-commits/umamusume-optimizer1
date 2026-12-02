// Scenario skills (scenario-skills.js): left out of the deck builder and Parents.
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../scenario-skills.js");
const SV = require("../data/skillvalues/index.js");
const D = require("../deck.js");

test("scenario skills: every scenario's own skills; the few a card also gives stay", () => {
  const name = (id) => (SV.skills[id] || [])[0];
  ["210261", "210262", "210271", "210272", "210281", "210282"].forEach((id) => assert.ok(S.is(id), name(id) + ": a Grand Masters goddess skill"));
  ["210011", "210061", "210091", "407011", "414061"].forEach((id) => assert.ok(S.is(id), name(id)));
  ["200012", "201352", "100011", "900011", "2004902"].forEach((id) => assert.ok(!S.is(id), id + " is not one"));
  const fromCards = new Set(D.DATA.supports.flatMap((c) => [].concat(c.hs || [], c.es || []).map(String)));
  const out = Object.keys(SV.skills).filter((id) => S.is(id, fromCards));
  out.forEach((id) => assert.ok(!fromCards.has(id), name(id) + " comes from a card"));
  assert.ok(out.length >= 80 && out.length < Object.keys(SV.skills).filter(S.group).length, "the 21xxxx and 4xxxxx groups, less the card ones");
  assert.ok(!S.is("210062", fromCards), "Glittering Star: Eishin Flash's card gives it");
  assert.ok(S.is("210261", fromCards), "Wisdom of the Sun: only Grand Masters");
});
