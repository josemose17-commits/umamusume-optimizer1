// Scenario skills: the ones a training scenario gives (its own events, goddess or song skills)
// and no support card does. The deck builder and Parents leave them out: no card can hint them and
// they can't be inherited as sparks. The Skill optimizer keeps them (you can earn them in a run).
//   21xxxx: Unity Cup's Burning Spirit, Grand Live's Radiant Star, Trackblazer's Racing Spirit,
//           Grand Masters' goddess skills (Sun's Blessing / Wisdom of the Sun, …), L'Arc's, …
//   4xxxxx: the newer scenarios' own skills (U.A.F., Great Food Festival, Mecha, Twinkle
//           Legends, Design Your Island, Yukoma Hot Springs, Beyond Dreams, Tracen Ramen).
(function (root) {
  "use strict";
  // cardSkills (optional): ids some support card hints or gives by event; those stay (a few cards
  // give a scenario skill too, e.g. Glittering Star, Sun's Blessing).
  const group = (id) => /^(21\d{4}|4\d{5})$/.test(String(id));
  const is = (id, cardSkills) => group(id) && !(cardSkills && cardSkills.has(String(id)));
  const api = { is, group };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.UmaScenarioSkills = api;
})(typeof window !== "undefined" ? window : globalThis);
