// The CM/LoH planner's logic (cm-tab.js draws it). For one ace on one cup, once her racing deck
// is built (its skill offers make a parent's spark for a skill the deck gives anyway worth only
// its discount, family.js):
//  - Parent 1 from your veterans, each with her own two parents (the ace's grandparents), by the
//    family score, with Parent 2 as the rental character that suits the ace and her best;
//  - a fresh Parent 1 to train, when one would beat your best veteran by MARGIN: one of your
//    umas, one veteran and a rental (or two veterans), the G1s she should win for affinity, and the
//    sparks a parent built for this race should get, in expectation at your own veterans' rates:
//    the relevant whites her parent deck offers, learned (the best first, as many as your
//    veterans learn) and turned into sparks as often as theirs were, at their stars; her
//    inherited unique at 2★; her pink and blue on a random aptitude and stat;
//  - her race plan: her career goals, then the G1s her parents won (each +3 affinity per parent
//    who won it), then the G1s your veterans and their parents won most (a rental likely shares
//    them), as many as keep her at the selected rank: your veterans in the scenario that ran no extra races
//    give the ratings you reach, and the simulation (cm-tab.js) what each race costs;
//  - Parent 2: the uma.moe search (its database filters, in a link): the ace as the affinity
//    target, Parent 1's character and G1 wins as the legacy, a 3★ key-stat blue on the rental,
//    and the race whites the family still lacks as preferred sparks; then the rentals you paste
//    from it, ranked with your Parent 1.
(function (root) {
  "use strict";
  const MARGIN = 0.1, FRESH_STARS = 2, GRAND_SHORT = 6;
  // A fresh parent's white sparks, until your veterans tell (MIN_VETS with their skills): a
  // spark for SPARK_P of the skills she learns, 1★/2★/3★ at STARS, and LEARN_MAX relevant skills
  // learned (else LEARN_SHARE of what your veterans learned, the median).
  // Each parent or grandparent carrying the same white spark multiplies a learned skill's spark
  // chance by LINEAGE (JP table, Pochi 2022: base × 1.1^n, so 20% → 35.4% and gold 40% → 70.9% at 6).
  const SS_STARS = [0.2, 0.7, 0.1], LINEAGE = 1.1;
  // Until your veterans tell, a learned skill's spark chance by its kind (GameTora): 20% for ○ and
  // other whites, 25% for ◎ (a white with a white before it), 40% for gold.
  const SKILLS = (root.UmaSkillPurchases || (typeof require !== "undefined" ? require("./data/skill-purchases.js") : {})).skills || {};
  function kindSpark(id) {
    const m = SKILLS[id];
    if (!m) return 0.2;
    if (m[3] === 2) return 0.4;
    return m[2] && SKILLS[m[2]] && SKILLS[m[2]][3] === 1 ? 0.25 : 0.2;
  }
  const SPARK_P = 0.3, STARS = [0.32, 0.6, 0.08], LEARN_MAX = 12, LEARN_SHARE = 0.75, MIN_VETS = 10, SPARK_RANGE = [0.15, 0.45];
  // Races and SS: your veterans in the scenario with BASE_EXTRA extra races or fewer (BASE_MIN
  // of them at least) give the ratings you reach; the simulation gives what each race costs.
  const BASE_EXTRA = 1, BASE_MIN = 10;
  // A race count keeps her at the selected rank when this share of careers reach it.
  const SS_SHARE = 0.75;
  const UMA_MOE = "https://uma.moe/database";
  // uma.moe's factor ids (the game's factor id without its star digit): blue by stat, pink by
  // family.js's aptitude order (Turf, Dirt, Sprint, Mile, Medium, Long, Front, Pace, Late, End).
  const BLUE_IDS = [10, 20, 30, 40, 50];
  const PINK_IDS = [110, 120, 310, 320, 330, 340, 210, 220, 230, 240];
  const STYLE_INDEX = { Nige: 6, Senkou: 7, Sasi: 8, Oikomi: 9, Oonige: 6 }; // Runaway: her Front Runner grade
  const MOE_STYLES = { 6: "Front Runner", 7: "Pace Chaser", 8: "Late Surger", 9: "End Closer" };
  const b64 = (s) => (typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64"));

  // o: { A (affinity.js), F (family.js), skills (skill-purchases' skills), trainees, chars
  //      (character ids to rent from: Global's), saddles ({ G1 name: saddle id }), SS (rating) }
  function create(o) {
    const { A, F } = o, meta = o.skills;
    if (!o.SS) o = Object.assign({}, o, { SS: 17500 });
    const fam = F.create({ A, skills: meta });
    const Access = root.UmaSkillAccess || (typeof require!=="undefined" ? require("./skill-access.js") : null);
    const access = Access && Access.create(meta);
    const byTid = new Map(o.trainees.map((t) => [t.id, t]));
    const trainee = (id) => byTid.get(+id) || null;
    // Her inherited unique (green spark): the unique's 9… id.
    const inherited = (t) => (t && t.us && t.us.length ? "9" + String(t.us[0]).slice(1) : null);
    const owners = new Map();
    o.trainees.forEach((t) => { const u = inherited(t); if (u) { if (!owners.has(u)) owners.set(u, []); owners.get(u).push(t); } });
    const g1s = A.g1Races(), g1Map = new Map(g1s.map((r) => [r.name, r]));
    const DIST = (d) => (d <= 1400 ? 2 : d <= 1800 ? 3 : d <= 2400 ? 4 : 5); // aptitude index
    const saddleOf = o.saddles || {};

    // ---- the family ----
    const blank = () => ({ cid: null, tid: null, white: [], blue: [0, 0], pink: [0, 0], green: 0, wins: [] });
    // A family member as family.js scores her (her version's inherited unique for the green).
    function member(m, tid) {
      if (!m || !m.cid) return null;
      const t = trainee(tid || m.tid);
      return { cid: m.cid, tid: tid || m.tid || null, white: (m.white || []).map((w) => w.slice()), blue: (m.blue || [0, 0]).slice(), pink: (m.pink || [0, 0]).slice(), green: m.green || 0, wins: (m.wins || []).slice(), unique: inherited(t) };
    }
    // A character standing in for a rental you haven't picked (no sparks or wins known).
    const charMember = (cid) => Object.assign(blank(), { cid, standIn: true });
    const familyOf = (f) => { const out = {}; F.SLOTS.forEach((k) => { out[k] = f[k] || null; }); return out; };

    // The x family.js scores against: the ace ({ cid, tid, apt }), her race ({ preset, style }),
    // rel (her relevant skills with every charted skill's L), offers (her deck's), build, chars.
    function context(c) {
      const t = trainee(c.ace.tid);
      const rel = access ? access.parentRel(c.rel,c.skillPlan) : c.rel;
      const L = (rel && rel.L) || {};
      const uniques = Object.keys(L).filter((id) => /^9\d+$/.test(id) && owners.has(id)).map((id) => ({ id, L: L[id], owners: owners.get(id) }));
      // gaps: the ace's shortfall per stat (CM & decks' prediction against her targets), or null;
      // stats: that predicted stat line, or null.
      return { ace: { cid: c.ace.cid, tid: c.ace.tid, apt: c.ace.apt || (t ? t.apt : null) }, race: c.race, rel, relAll: c.rel || rel, raceL: L, offers: c.skillPlan && c.skillPlan.deckCoverage || c.offers || null, innate: t ? [].concat(t.is || [], t.as || []) : [], build: c.build, gaps: c.gaps || null, stats: c.stats || null, prio: Array.isArray(c.prio) && c.prio.length === 5 ? c.prio.slice() : null, chars: [], mine: [], uniques, fam: {}, skillPlan:c.skillPlan || null };
    }
    const wantMemo = new WeakMap();
    const want = (x) => { if (!wantMemo.has(x)) wantMemo.set(x, fam.lookFor(x)); return wantMemo.get(x); };

    // The rental character (Parent 2, sparks unknown) with the most affinity with the ace and
    // Parent 1: the stand-in until you pick a real rental.
    const rentMemo = new Map();
    function rentalFor(ace, p1) {
      const k = ace + ":" + p1;
      if (!rentMemo.has(k)) {
        let best = null;
        (o.chars || []).forEach((c) => {
          if (+c === +ace || +c === +p1) return;
          const pts = A.together(ace, c) + A.together(p1, c);
          if (!best || pts > best.pts) best = { cid: +c, pts };
        });
        rentMemo.set(k, best);
      }
      return rentMemo.get(k);
    }

    // ---- Parent 2 first: the rental as the uma.moe search asks for her ----
    // The blues to ask for, one per slot, to close the gaps `left` (points per stat): her stat
    // priority's first gap filled first (to the nearest 5 points), then the next; then the fewest
    // lengths short, stars asked and stats used. slots: [{ key, who, scale: "p" | "g" }]. At most
    // 8★ in one stat across Parent 2 and her parents (3★ + 3★ + 2★): a 9★ line is rare on uma.moe.
    // → { picks: [{ i, stars, key, who, add }], after }
    const P2_SLOTS = [{ key: "p2", who: "Parent 2", scale: "p" }, { key: "p2a", who: "Parent 2's parent", scale: "g" }, { key: "p2b", who: "Parent 2's other parent", scale: "g" }];
    function blueSplit(x, left, slots, order) {
      const after = left.slice(), picks = [];
      const stats = left.map((g, i) => [g, i]).filter(([g]) => g > 0).map(([, i]) => i);
      if (!stats.length) return { picks, after };
      const val = { p: [0, 0, F.blueStats(2, 100, 1), F.blueStats(3, 100, 1)], g: [0, 0, F.blueStats(2, 50, F.GRAND), F.blueStats(3, 50, F.GRAND)] };
      const pp = x ? F.statPoints(x) : [1, 1, 1, 1, 1].map(() => 1 / F.STAT_PER_L);
      const ord = order && order.length === 5 ? order : [0, 1, 2, 3, 4];
      const opts = [null].concat(...stats.map((i) => [[i, 2], [i, 3]]));
      const better = (a, b) => { for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return a[n] < b[n]; return false; };
      const twin = slots.length >= 2 && slots[slots.length - 1].key === "p2b";
      let best = null;
      const pick = new Array(slots.length);
      const walk = (k) => {
        if (k === slots.length) {
          const rest = left.slice(); let starsAsked = 0; const used = new Set();
          pick.forEach((o, n) => { if (!o) return; rest[o[0]] -= val[slots[n].scale][o[1]]; starsAsked += o[1]; used.add(o[0]); });
          // Her two parents are interchangeable: count each split once.
          if (twin) {
            const a = pick[slots.length - 2], b = pick[slots.length - 1];
            if (a && b && (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]))) return;
            if (!a && b) return;
          }
          const line = {}; pick.forEach((o, n) => { if (o && slots[n].key.startsWith("p2")) line[o[0]] = (line[o[0]] || 0) + o[1]; });
          if (Object.values(line).some((v) => v > 8)) return;
          const short = rest.reduce((n, v, i) => n + Math.max(0, v) * pp[i], 0);
          const key = ord.map((i) => Math.round(Math.max(0, rest[i]) / 5)).concat([Math.round(short * 100), starsAsked, used.size]);
          if (!best || better(key, best.key)) best = { key, pick: pick.slice() };
          return;
        }
        opts.forEach((o) => { pick[k] = o; walk(k + 1); });
      };
      walk(0);
      best.pick.forEach((o, n) => {
        if (!o) return;
        const add = val[slots[n].scale][o[1]];
        picks.push({ i: o[0], stars: o[1], key: slots[n].key, who: `${slots[n].who} ${o[1]}★`, add });
        after[o[0]] = Math.max(0, Math.round(after[o[0]] - add));
      });
      return { picks, after };
    }
    // What Parent 2 covers before your side is chosen (the rental goes first: uma.moe has
    // thousands, your veterans are the few you have). Her line's blues: the split above on the
    // ace's whole gaps (no gaps known: 3★ on her and 2★ on each parent in the build's key stat).
    // Her pink: an aptitude of the ace's still below A, with the stars that lift it to A at the
    // start (on her up to 3★, the rest on her parents). No whites or unique: a rental's are hit or
    // miss, so they stay your side's to bring. The same as step 4's search asks for.
    const coverMemo = new WeakMap();
    function rentalCover(x) {
      if (coverMemo.has(x)) return coverMemo.get(x);
      const needs = want(x), blue = { p2: null, p2a: null, p2b: null }, pink = { p2: null, p2a: null, p2b: null };
      let picks = [];
      if (x.gaps && x.gaps.some((g) => g > 0)) picks = blueSplit(x, x.gaps.map((g) => Math.max(0, Math.round(g))), P2_SLOTS, x.prio).picks;
      else if (needs.blue[0]) picks = [["p2", 3], ["p2a", 2], ["p2b", 2]].map(([key, stars]) => ({ i: needs.blue[0].i, stars, key }));
      picks.forEach((q) => { blue[q.key] = [q.i, q.stars]; });
      const low = needs.pink.find((q) => q.target === "A" && "GFEDCBAS".indexOf(q.grade) >= 0 && "GFEDCBAS".indexOf(q.grade) < "GFEDCBAS".indexOf("A"));
      let lift = null;
      if (low) {
        const steps = "GFEDCBAS".indexOf("A") - "GFEDCBAS".indexOf(low.grade);
        let n = 1;
        while (F.startSteps(n) < steps && n < 9) n++;
        lift = { i: low.i, label: low.label, grade: low.grade, stars: n };
        let rest = n;
        ["p2", "p2a", "p2b"].forEach((k) => { const st = Math.min(3, rest); if (st > 0) { pink[k] = [low.i, st]; rest -= st; } });
      }
      const out = { blue, pink, picks, lift };
      coverMemo.set(x, out);
      return out;
    }
    // The rental character standing in for Parent 2, with the sparks rentalCover expects of her
    // and her parents (line: her parents' sparks; they have no character yet, so no affinity of
    // their own: family.js fires them at half hers, as a grandparent's typically is).
    function rentalMember(x, cid) {
      const c = rentalCover(x), m = Object.assign(charMember(cid), { assumed: true });
      if (c.blue.p2) m.blue = c.blue.p2.slice();
      if (c.pink.p2) m.pink = c.pink.p2.slice();
      m.line = ["p2a", "p2b"].map((k) => ({ blue: c.blue[k] ? c.blue[k].slice() : [0, 0], pink: c.pink[k] ? c.pink[k].slice() : [0, 0] })).filter((y) => y.blue[1] || y.pink[1]);
      return m;
    }

    // The rentals you pasted, by what each brings the ace on her own (her and her parents'
    // sparks, no Parent 1 yet): the best one goes first, and your veterans are ranked after her.
    function bestRentals(x, rentals) {
      return (rentals || []).filter((r) => r && r.parent && r.parent.cid && +r.parent.cid !== +x.ace.cid).map((r) => {
        const f = { p1: null, g11: null, g12: null, p2: member(r.parent), g21: member(r.parents && r.parents[0]), g22: member(r.parents && r.parents[1]) };
        const sc = fam.score(familyOf(f), x);
        return { r, s: sc, value: sc.value };
      }).filter((y) => !y.s.problems.length).sort((a, b) => b.value - a.value || b.s.total - a.s.total);
    }

    // ---- Parent 1: your veterans ----
    // v as Parent 1 with her two parents; Parent 2 the rental you picked, else the stand-in rental
    // with what the search asks of her (rentalMember), so your veteran counts for what she adds.
    function vetFamily(x, v, rental) {
      const rent = rental ? null : rentalFor(x.ace.cid, v.cid);
      return {
        rent,
        f: { p1: member(v.self, v.tid), g11: member(v.parents[0]), g12: member(v.parents[1]),
          p2: rental ? member(rental.parent) : rent ? rentalMember(x, rent.cid) : null, g21: rental ? member(rental.parents[0]) : null, g22: rental ? member(rental.parents[1]) : null },
      };
    }
    const ACE_TIE = 0.03;
    // Your veterans as Parent 1, best first; hidden: the ones left out, with why.
    // rental: a real rental ({ parent, parents }) in Parent 2's slot, else the stand-in.
    function rankVets(x, vets, rental) {
      const hidden = [];
      const rows = (vets || []).filter((v) => { if (+v.cid === +x.ace.cid) { hidden.push({ v, why: "same character as the ace" }); return false; } return true; }).map((v) => {
        const { f, rent } = vetFamily(x, v, rental || null);
        const s = fam.score(familyOf(f), x);
        return { kind: "vet", v, rent, f, s, value: s.value };
      }).filter((r) => { if (r.s.problems.length) { hidden.push({ v: r.v, why: r.s.problems[0] }); return false; } return true; }).sort((a, b) => b.value - a.value || b.s.total - a.s.total);
      return Object.assign(rows, { hidden });
    }

    // ---- a fresh Parent 1 ----
    const fitsAll = (t) => new Set(g1s.filter((r) => A.fits(t.apt, r, "B")).map((r) => r.name));
    // The spark rates your veterans got: white sparks per skill learned, their stars, and how
    // many skills they learned (the median); the defaults until there are enough to tell.
    function rates(vets) {
      const with_ = (vets || []).filter((v) => v.learned > 0);
      let learned = 0, whites = 0;
      const st = [0, 0, 0];
      with_.forEach((v) => { learned += v.learned; (v.self.white || []).forEach((w) => { whites++; st[Math.max(1, Math.min(3, w[1])) - 1]++; }); });
      const n = st[0] + st[1] + st[2], counts = with_.map((v) => v.learned).sort((a, b) => a - b);
      const enough = with_.length >= MIN_VETS;
      // A learned skill leaves a spark 20% (○) to 40% (gold) of the time (GameTora): a measured
      // rate far outside that is your data, not the game.
      const spark = enough ? Math.max(SPARK_RANGE[0], Math.min(SPARK_RANGE[1], whites / learned)) : SPARK_P;
      // You always train a parent to SS, where white and green sparks come out 1★/2★/3★ 20/70/10%
      // (uma.guide), whatever ranks your veterans reached.
      return { spark, measured: enough, stars: SS_STARS.slice(), learn: enough ? Math.round(counts[counts.length >> 1] * LEARN_SHARE) : LEARN_MAX, vets: enough ? with_.length : 0 };
    }
    // Her white sparks in expectation: she learns the relevant whites her parent deck offers
    // (offers: { id: chance }), the most valuable first, up to r.learn of them; each becomes a
    // spark r.spark of the time, at r.stars, firing at her affinity aff.
    // copies: { family: how many of her parents and grandparents carry that white spark }; each
    // copy multiplies the chance a learned skill leaves its spark by LINEAGE (×1.1 each).
    // cover: how likely the ace already gets each white from the rest of her family
    // (familyCover); a white she'd get anyway is worth that much less on this parent.
    function freshWhites(x, offers, aff, r, copies, cover, learning) {
      const fams = fam.families(x.rel), eff = fam.worthOf(x), cv = (f) => (cover && cover[f]) || 0;
      const fire = r.stars.reduce((n, d, k) => n + d * F.twice(F.WHITE, k + 1, aff), 0);
      // The skill of the family she'd most likely buy (the one most offered): its kind sets the
      // spark chance until your veterans give a measured rate.
      const top = (f) => fams[f].ids.reduce((b, id) => ((offers && offers[id]) || 0) > ((offers && offers[b]) || 0) ? id : b, fams[f].ids[0]);
      const got = Object.keys(fams).map((f) => ({ f, top: top(f), p: learning ? (learning.families[f] || {}).learn || 0 : Math.min(1, Math.max(0, ...fams[f].ids.map((id) => (offers && offers[id]) || 0))) }))
        .filter((a) => a.p > 0).sort((a, b) => eff[b.f] * (1 - cv(b.f)) - eff[a.f] * (1 - cv(a.f)) || b.p - a.p);
      let room = r.learn, value = 0;
      const list = [];
      got.forEach((a) => {
        const p = learning ? a.p : Math.min(a.p, room);
        if (p <= 0) return;
        room -= p;
        const mult = Math.pow(LINEAGE, (copies && copies[a.f]) || 0), chance = Math.min(1, (r.measured === false ? kindSpark(a.top) : r.spark) * mult);
        // row.spark already mixes white (20%), ◎ (25%) and gold (40%) purchases; lineage copies
        // multiply each the same way.
        const row = learning && learning.families[a.f];
        const generated = learning ? Math.min(p, (row.spark || 0) * mult) : p*chance;
        value += generated * fire * eff[a.f] * (1 - cv(a.f));
        list.push({ id: fam.baseWhite(fams[a.f].ids[0]), learn: p, spark: generated, L: eff[a.f], copies: (copies && copies[a.f]) || 0, cover: cv(a.f), budgeted:!!learning });
      });
      return { value, list, fire };
    }
    // The pink the ace needs most with this family (s: her family's score): an aptitude still
    // below A it doesn't lift, else the one your rule takes to S. Same order as the searches.
    function pinkFocus(x, s) {
      const needs = want(x).pink, lifted = (i) => { const q = ((s && s.pink) || []).find((y) => y.i === i); return q ? q.p : 0; };
      // A below-A aptitude her family doesn't lift comes first: the family's pink stars lift it at
      // the start for sure, while reaching S needs a pink to fire at an inspiration. Within each
      // group, the one worth the most lengths on this cup (measured; equal without data).
      const worth = (p) => (1 - lifted(p.i)) * F.aptL(x, p.i, p.grade, p.target);
      const best = (list) => list.slice().sort((a, b) => worth(b) - worth(a))[0];
      return best(needs.filter((p) => p.target === "A" && lifted(p.i) < 0.9)) || best(needs.filter((p) => p.target === "S")) || needs[0] || null;
    }
    // Independent Training's prioritized skills (the game takes up to 10): the race's whites her
    // deck can offer, most valuable as a spark for the ace first (worth × chance the deck offers
    // it). The gold version when her deck offers it (a learned gold doubles the spark chance).
    // Slots left over go to the best whites no card of hers gives, in case a random event does.
    // anyway: skill ids one of her deck's events gives on every choice (most gold-skill events do):
    // they come whatever the AI picks, so they take no slot (listed apart, with .anyway).
    let famMembers = null;
    // Independent Training's prioritized skills: whites only (a parent's white spark is the point;
    // a gold's spark carries its white, but the white is what to prioritize), her purchase plan's
    // first (x.rel), then the race's other relevant whites her deck can hint (x.relAll), each by
    // value × chance, up to n. Random-event gambles only when there's no purchase plan.
    // cup (optional): { own(id) → the skill is for this cup's distance or surface, or a green that
    // fits it; double → use the ◎ of a distance or surface skill (her SS chance is high) }. The
    // cup's own skills come right after the purchase plan's (a CM parent's priorities).
    // src: { event, pool } (Sets of skill ids): her deck's card events, and every Global support
    // card's events (R, SR, SSR). Independent Training's AI can only pick skills that come from
    // events, and events from any card can pop up, so a white no card event gives is left out
    // (listed in noEvent); her deck's event whites come first, the other cards' after.
    // White recoveries aren't aimed for (you asked): left out too (listed in recoveries).
    const KINDS = () => ((root.UmaSkillKinds || (typeof require !== "undefined" ? require("./data/skill-kinds.js") : null)) || {}).skills || {};
    function itSkills(x, offers, n = 10, anyway = new Set(), cover = {}, cup = null, src = null) {
      if (!famMembers) { famMembers = {}; Object.keys(meta).forEach((id) => { (famMembers[meta[id][0]] = famMembers[meta[id][0]] || []).push(id); }); }
      const o2 = offers || {}, rows = [], seen = new Set(), noEvent = [], recoveries = [], K = KINDS();
      const add = (rel, xx, extra) => {
        const fams = fam.families(rel), eff = fam.worthOf(xx);
        Object.keys(fams).forEach((f) => {
          if (seen.has(f) || !(eff[f] > 0)) return;
          if (o.outNow && !fams[f].ids.concat(famMembers[f] || []).some((id) => o.outNow(id))) return; // she can only learn what's out now
          const all = famMembers[f] || fams[f].ids, p = Math.min(1, Math.max(0, ...all.map((id) => o2[id] || 0)));
          // With sources known, a white no card of hers has still fills a slot (a random event can give it).
          if (extra && !(p > 0) && !src) return;
          seen.add(f);
          // The list holds whites, so only an event that gives a white tier (○, ◎) counts, not one
          // that gives the gold.
          const ev = !!src && all.concat(fams[f].ids).some((id) => meta[id] && meta[id][3] === 1 && src.event.has(String(id)));
          const inPool = !!src && (ev || all.concat(fams[f].ids).some((id) => meta[id] && meta[id][3] === 1 && src.pool.has(String(id))));
          const wid = String(fam.baseWhite(fams[f].ids[0]));
          if (K[wid] && K[wid][0] === "recovery") { recoveries.push({ family: f, id: wid, L: eff[f] }); return; }
          if (src && !inPool) { noEvent.push({ family: f, id: String(fam.baseWhite(fams[f].ids[0])), L: eff[f] }); return; }
          const white = String(fam.baseWhite(fams[f].ids[0])), c = cover[f] || 0;
          const golds = all.filter((id) => meta[id] && meta[id][3] === 2).map(String);
          const own = !!(cup && cup.own && (cup.own(white) || all.some((id) => cup.own(String(id))) || fams[f].why === "green"));
          // The ◎ of a cup's own ○ skill when she'll likely hit SS (the video's "double circle").
          const dbl = own && cup.double ? all.map(String).filter((id) => meta[id] && meta[id][3] === 1 && id !== white && meta[id][1] > (meta[white] ? meta[white][1] : 0)).sort((a, b) => meta[b][1] - meta[a][1])[0] : null;
          rows.push({ family: f, id: dbl || white, white, gold: false, double: !!dbl, own, p, L: eff[f], cover: c, extra, score: eff[f] * p * (1 - c), gamble: src ? !ev : !(p > 0), event: ev, anyway: anyway.has(white) || golds.some((g) => anyway.has(g)) });
        });
      };
      add(x.rel, x, false);
      if (x.relAll && x.relAll !== x.rel) add(x.relAll, Object.assign({}, x, { rel: x.relAll }), true);
      const byScore = (a, b) => b.score - a.score || b.L - a.L;
      const live = rows.filter((r) => !r.gamble && !r.anyway);
      const offered = live.filter((r) => !r.extra).sort(byScore).concat(live.filter((r) => r.extra && r.own).sort(byScore), live.filter((r) => r.extra && !r.own).sort(byScore));
      // Whites only a random event can give: after her deck's (with src always; without it only
      // when she has no purchase plan).
      const rest = x.skillPlan && !src ? [] : rows.filter((r) => r.gamble && !r.anyway).sort((a, b) => b.L * (1 - b.cover) - a.L * (1 - a.cover));
      return Object.assign(offered.concat(rest).slice(0, n), { anyway: rows.filter((r) => r.anyway).sort((a, b) => b.L - a.L), noEvent: noEvent.sort((a, b) => b.L - a.L), recoveries: recoveries.sort((a, b) => b.L - a.L) });
    }
    // Her blue spark's stat is random (1 in 5 each); its stars depend on that stat's value in her
    // predicted careers (learning.blueStars, per stat), else 20/70/10% as for a stat over 1100.
    // What it adds over the run where the ace is short (her gaps), else on the key stats.
    function blueExpected(x, aff, learning) {
      const w = want(x), pp = F.statPoints(x), per = (i) => ((learning && learning.blueStars && learning.blueStars[i]) || SS_STARS).reduce((n, d, k) => n + d * F.blueStats(k + 1, aff), 0);
      // With gaps known, any stat counts (past her target at F.PAST_TARGET); else the key stats.
      if (w.gaps) return [0, 1, 2, 3, 4].reduce((n, i) => n + F.blueWorth(per(i), w.gaps[i] || 0, pp[i]), 0) / 5;
      return w.blue.reduce((n, b) => n + per(b.i) * pp[b.i], 0) / 5;
    }
    // Her pink spark lands on one of her A-or-better aptitudes at random, 20/70/10% by stars: the
    // share that's one the ace needs, as the chance it fires and takes that aptitude a grade on.
    function pinkExpected(x, t, aff, s) {
      const good = (t.apt || []).filter((g) => g === "S" || g === "A").length;
      if (!good) return 0;
      const fire = SS_STARS.reduce((n, d, k) => n + d * F.twice(F.PINK, k + 1, aff), 0);
      return want(x).pink.filter((p) => ["S", "A"].indexOf((t.apt || [])[p.i]) !== -1)
        .reduce((n, p) => { const now = s && s.pink ? (s.pink.find((q) => q.i === p.i) || { p: 0 }).p : 0; return n + (1 - now) * fire / good * F.aptL(x, p.i, p.grade, p.target); }, 0);
    }
    // How many of her parents and grandparents carry each relevant white spark.
    function lineageCopies(x, parents) {
      const out = {};
      (parents || []).forEach((v) => [v.self].concat(v.parents || []).forEach((m) => {
        if (!m) return;
        new Set((m.white || []).map((w) => fam.family(w[0]))).forEach((f) => { if (f) out[f] = (out[f] || 0) + 1; });
      }));
      return out;
    }
    // What a parent built for this race carries for sure: her inherited unique (2★); her whites,
    // pink and blue are added in expectation, her wins come from her race plan.
    function freshMember(t) {
      const u = inherited(t);
      return { cid: t.cid, tid: t.id, white: [], blue: [0, 0], pink: [0, 0], green: u ? FRESH_STARS : 0, wins: [], unique: u };
    }
    // The family score's parts for her that it can't count itself, at her own affinity there.
    // How likely the ace already gets each white family's hint from her family without Parent 1
    // (her veteran, the grandparent, Parent 2's side): 1 − Π(1 − each spark's chance).
    function familyCover(s) {
      const miss = {};
      ((s && s.white) || []).forEach((w) => { if (w.slot === "p1") return; const f = fam.family(w.id); if (f == null) return; miss[f] = (miss[f] == null ? 1 : miss[f]) * (1 - w.p); });
      const out = {};
      Object.keys(miss).forEach((f) => { out[f] = 1 - miss[f]; });
      return out;
    }
    function freshExtra(x, t, s, offers, r, parents, learning) {
      if(learning && learning.ssShare < SS_SHARE) return {value:0,whites:{value:0,list:[],fire:0,blocked:true},blue:0,pink:0,unready:true};
      const aff = s.own.p1 || 0, w = freshWhites(x, offers, aff, r, lineageCopies(x, parents), familyCover(s), learning);
      const blue = blueExpected(x, aff, learning), pink = pinkExpected(x, t, aff, s);
      return { value: w.value + blue + pink, whites: w, blue, pink };
    }
    // Her G1 plan with these parents (veterans or a rental) (extra: more G1s after the shared ones).
    function plan(t, parents, extra, priorityWins) {
      return A.planRaces({ self: t.cid, apt: t.apt, minGrade: "B", links: parents.map((v, i) => ({ role: i ? "g12" : "g11", cid: v.cid, wins: v.self.wins })), need: Infinity, extra: extra || [], priorityWins: priorityWins || [] });
    }
    const asVeteran = r => ({ id: "rental:" + r.friend, cid: r.parent.cid, tid: r.parent.tid, self: r.parent, parents: r.parents, rental: r.friend });
    function trainingContext(x, t, offers) {
      // The parent you train looks for the blues that fill the ace's gaps.
      return context({ ace: { cid: t.cid, tid: t.id }, race: x.race, rel: x.rel, offers: offers || {}, build: x.build, gaps: x.gaps });
    }
    function trainingFamily(parents) {
      const v = parents[0], r = parents[1];
      return { p1: v ? member(v.self, v.tid) : null, g11: v ? member(v.parents[0]) : null, g12: v ? member(v.parents[1]) : null,
        p2: r ? member(r.self, r.tid) : null, g21: r ? member(r.parents[0]) : null, g22: r ? member(r.parents[1]) : null };
    }
    // A slot's spark value at its affinity in the complete family. Training counts white
    // hints and key-blue start stats; an ace also benefits from uniques and needed pinks.
    function contribution(f, s, x, slots, training) {
      const whites = s.white.filter(w => slots.includes(w.slot)), w = want(x);
      const white = whites.reduce((n, q) => n + q.p * q.worth, 0), key = new Set(w.blue.map(b => b.i));
      const stats = [0, 0, 0, 0, 0], start = [0, 0, 0, 0, 0], pinks = {};
      slots.forEach(k => { const m = f[k]; if (!m) return;
        if (m.blue && m.blue[1]) { stats[m.blue[0]] += F.blueStats(m.blue[1], s.own[k], F.slotScale(k)); start[m.blue[0]] += F.START_BLUE[m.blue[1] - 1]; }
        if (m.pink && m.pink[1]) (pinks[m.pink[0]] = pinks[m.pink[0]] || []).push({ stars: m.pink[1], aff: s.own[k], scale: F.slotScale(k) });
      });
      // Training a parent: every stat she gains counts. The ace: what fills her gaps (else key stats).
      // Training a parent: her own stats, at the flat rate. For the ace: lengths on her cup.
      const pp = training ? [1, 1, 1, 1, 1].map(() => 1 / F.STAT_PER_L) : F.statPoints(x);
      const blue = stats.reduce((n, v, i) => n + (training ? v * pp[i] : w.gaps ? F.blueWorth(v, w.gaps[i] || 0, pp[i]) : key.has(i) ? v * pp[i] : 0), 0);
      const green = training ? 0 : s.green.filter(q => slots.includes(q.slot)).reduce((n, q) => n + q.p * q.L, 0);
      const pink = training ? 0 : w.pink.reduce((n, p) => n + F.pinkReach(p.grade, p.target, pinks[p.i] || []) * F.aptL(x, p.i, p.grade, p.target), 0);
      return { value: white + blue + green + pink, white, blue, green, pink, start, stats, hints: whites.reduce((n, q) => n + q.p, 0) };
    }
    // Every version in umas (trainee ids) that could be Parent 1 for the ace, trained with a
    // parent deck that offers offers: one veteran plus a rental, or two veterans, sharing
    // their G1s. The veteran is chosen for both the ace and her own career. Each { kind: "fresh", t, parents, f, s, extra, value, plan }.
    // Veterans as a new parent's parent: by what they give the ace; within ACE_TIE of each other
    // (a near-tie), the one that also helps the new parent's own training more.
    function aceFirst(a, b) {
      const d = b.ace - a.ace, scale = Math.max(Math.abs(a.ace), Math.abs(b.ace), 0.1);
      return Math.abs(d) > ACE_TIE * scale ? d : (b.ace + b.train) - (a.ace + a.train);
    }
    function rankFresh(x, vets, umas, offers, opts = {}) {
      const ace = x.ace.cid, out = [], seen = new Set(), r = rates(vets), baseOffers=offers;
      (umas || []).map(trainee).filter(Boolean).forEach((t) => {
        if (+t.cid === +ace || seen.has(t.cid) || (o.chars && o.chars.indexOf(t.cid) === -1)) return;
        seen.add(t.cid);
        const projection=opts.plans && opts.plans[t.id], offers=projection?projection.offers:baseOffers, learning=projection && projection.learning;
        const base = freshMember(t), fit = fitsAll(t);
        const rent = rentalFor(ace, t.cid), p2 = rent ? rentalMember(x, rent.cid) : null;
        const rentalMode = opts.parentMode !== "veterans", pick = (opts.picks || {})[t.id] || {};
        const selectedVet = pick.veteran != null ? pick.veteran : opts.veteran;
        const selectedRental = opts.rental || (opts.rentals || []).find(r => r.friend === pick.rental);
        // Never the ace's own character: as the ace's grandparent she'd have no affinity with her
        // (affinity.js counts a character with herself as 0; Prydwen's legacies guide agrees).
        const eligible = (vets || []).filter(v => +v.cid !== +t.cid && +v.cid !== +ace);
        const chosenVet = rentalMode && selectedVet != null && selectedVet !== "" ? String(selectedVet) : null;
        const pool = eligible;
        const tx = trainingContext(x, t, offers);
        const total = (f, ps) => { const s = fam.score(familyOf(f), x); return { s, extra: freshExtra(x, t, s, offers, r, ps,learning) }; };
        // Each veteran alone as her parent (sharing the G1s she can run), the best per character.
        const solo = new Map();
        pool.forEach((v) => {
          const f = { p1: Object.assign({}, base, { wins: (v.self.wins || []).filter((n) => fit.has(n)) }), g11: member(v.self, v.tid), p2 };
          const y = total(f, [v]), tf = trainingFamily([v]), ts = fam.score(familyOf(tf), tx);
          // The ace first; her help for the new parent's own training only breaks near-ties.
          const ace = y.s.value + y.extra.value, train = rentalMode ? contribution(tf, ts, tx, F.SLOTS, true).value : 0, cur = solo.get(v.cid);
          if (!cur || aceFirst({ ace, train }, cur) < 0) solo.set(v.cid, { v, value: ace, ace, train });
        });
        const top = [...solo.values()].sort((a, b) => b.value - a.value).slice(0, GRAND_SHORT);
        const tryParents = (ps) => {
          const pl = plan(t, ps, [], selectedRental ? selectedRental.parent.wins : []);
          const f = { p1: Object.assign({}, base, { wins: pl.agenda.map((z) => z.name) }), g11: member(ps[0].self, ps[0].tid), g12: ps[1] ? member(ps[1].self, ps[1].tid) : null, p2 };
          const y = total(f, ps);
          const tf = trainingFamily(ps), ts = fam.score(familyOf(tf), tx);
          const training = contribution(tf, ts, tx, F.SLOTS, true);
          return y.s.problems.length || ts.problems.length ? null : { kind: "fresh", t, parents: ps, f, s: y.s, extra: y.extra, value: y.s.value + y.extra.value,
            selectionValue: y.s.value + y.extra.value + training.value, aceValue: y.s.value + y.extra.value, trainValue: training.value, rent, plan: pl, rates: r, offers, learning, parentMode: rentalMode ? "rental" : "veterans", rental: rentalMode ? selectedRental || null : null };
        };
        let best = null;
        if (rentalMode) {
          // Every veteran (the best of each character) as her parent, ranked by what the pair
          // gives the ace and her own career; yours if you picked one, else the top.
          const ranked = [];
          (chosenVet ? pool.filter(v => String(v.id) === chosenVet).map(v => ({ v })) : []).concat([...solo.values()]).forEach(a => {
            if (ranked.some(y => y.v === a.v)) return;
            const rental = selectedRental && +selectedRental.parent.cid !== +t.cid && +selectedRental.parent.cid !== +a.v.cid ? selectedRental : null;
            // A saved rental that cannot join this pair is never silently substituted.
            if (selectedRental && !rental) return;
            const c = tryParents([a.v].concat(rental ? [asVeteran(rental)] : []));
            if (c) ranked.push({ v: a.v, value: c.aceValue, ace: c.aceValue, train: c.trainValue, c });
          });
          ranked.sort(aceFirst);
          const mine = chosenVet && ranked.find(y => String(y.v.id) === chosenVet);
          best = mine ? mine.c : ranked[0] ? ranked[0].c : null;
          if (best) best.vetOptions = ranked.map(y => ({ v: y.v, value: y.value, ace: y.ace, train: y.train, f: y.c.f, s: y.c.s }));
        } else {
          top.forEach((a, i) => top.slice(i + 1).forEach((b) => { const c = tryParents([a.v, b.v]); if (c && (!best || c.value > best.value)) best = c; }));
          if (!best && top.length === 1) best = tryParents([top[0].v]);
        }
        if (best) out.push(best);
      });
      return out.sort((a, b) => (+(b.learning && b.learning.ssShare>=SS_SHARE)-+(a.learning && a.learning.ssShare>=SS_SHARE)) || b.value - a.value);
    }
    // The new parent you planned (plan: { tid, vet: her veteran's character, at: when planned }),
    // once you've trained her and imported her: a veteran of that version made after the plan,
    // or one with that veteran as a parent. The newest such one, or null.
    function trainedParent(plan, vets) {
      // plan: one plan or a list of the plans made for this ace ({ tid, vet: her veteran's
      // character, gp: the borrowed grandparent's character, at, id: a veteran you picked by hand }).
      // A match is any outfit of the planned character, made after that plan, or with her planned
      // veteran or borrowed grandparent as a parent. One with the borrowed grandparent you entered
      // as her parent wins, then the newest.
      const plans = (Array.isArray(plan) ? plan : [plan]).filter((p) => p && (p.tid || p.id != null));
      if (!plans.length) return null;
      const manual = plans.find((p) => p.id != null);
      if (manual) { const v = (vets || []).find((y) => String(y.id) === String(manual.id)); if (v) return v; }
      const when = (v) => Date.parse(String(v.at || "").replace(" ", "T")) || 0;
      // How strongly v matches: 0 no, 1 by date or her planned veteran, 2 her borrowed grandparent.
      const strength = (v) => plans.reduce((best, p) => {
        const t = p.tid ? trainee(p.tid) : null, cid = t ? +t.cid : null;
        if (!(cid != null ? +v.cid === cid : +v.tid === +p.tid)) return best;
        const t0 = Date.parse(p.at || "") || 0, ps = (v.parents || []).filter(Boolean).map((m) => +m.cid);
        const s = p.gp != null && ps.includes(+p.gp) ? 2 : (p.vet != null && ps.includes(+p.vet)) || (t0 && when(v) >= t0) ? 1 : 0;
        return Math.max(best, s);
      }, 0);
      return (vets || []).map((v) => ({ v, s: strength(v) })).filter((m) => m.s > 0)
        .sort((a, b) => b.s - a.s || when(b.v) - when(a.v)).map((m) => m.v)[0] || null;
    }
    // Is your best veteran good enough? A fresh one is worth training when she'd beat it by MARGIN.
    const freshWins = (vet, fresh) => !!fresh && (!vet || fresh.value > vet.value * (1 + MARGIN));

    // ---- the ace's family affinity, before you borrow ----
    // The total the game will show when you pick her parents, with the slots you haven't
    // filled yet (the borrowed grandparent, Parent 2 and her parents) taken by the characters
    // with the most affinity there, as uma.moe's affinity sort finds them. A rental is assumed
    // to have won the G1s rentals most often win (popular(vets)); her own parents share those
    // with her. Known members keep their real wins. { total, symbol, known, filled: [slot] }.
    function outlook(x, f, vets) {
      const ace = +x.ace.cid, pop = popular(vets).slice(0, 12).map((p) => p.name), out = {}, filled = [];
      F.SLOTS.forEach((k) => { out[k] = f[k] && f[k].cid ? { cid: +f[k].cid, wins: (f[k].wins || []).slice(), known: !f[k].standIn } : null; });
      const pick = (others, avoid) => {
        let best = null;
        (o.chars || []).forEach((c) => { if (avoid.includes(+c)) return; const pts = A.together(ace, ...others, +c); if (!best || pts > best.pts) best = { cid: +c, pts }; });
        return best ? best.cid : null;
      };
      const rent = (k, cid) => { if (cid) { out[k] = { cid, wins: pop.slice(), known: false }; filled.push(k); } };
      if (out.p1 && !out.g12) rent("g12", pick([out.p1.cid], [ace, out.p1.cid, out.g11 && out.g11.cid]));
      if (out.p1 && (!out.p2 || !out.p2.known)) {
        let best = null;
        (o.chars || []).forEach((c) => { if ([ace, out.p1.cid].includes(+c)) return; const pts = A.together(ace, +c) + A.together(out.p1.cid, +c); if (!best || pts > best.pts) best = { cid: +c, pts }; });
        rent("p2", best && best.cid);
      }
      if (out.p2 && !out.p2.known) { rent("g21", pick([out.p2.cid], [ace, out.p2.cid])); rent("g22", pick([out.p2.cid], [ace, out.p2.cid, out.g21 && out.g21.cid])); }
      const L = { trainee: ace }, wins = {};
      F.SLOTS.forEach((k) => { L[k] = out[k] ? out[k].cid : null; if (out[k]) wins[k] = out[k].wins; });
      const t = A.total(L, wins), knownL = { trainee: ace }, knownW = {};
      F.SLOTS.forEach((k) => { knownL[k] = out[k] && out[k].known ? out[k].cid : null; if (out[k] && out[k].known) knownW[k] = out[k].wins; });
      return { total: t.total, symbol: t.symbol, known: A.total(knownL, knownW).total, filled, family: out };
    }

    // ---- her races ----
    // The G1s your veterans (and the parents they were trained with, many of them rentals) won,
    // most first: the ones a rental Parent 2 most likely shares.
    function popular(vets) {
      const n = new Map();
      (vets || []).forEach((v) => [v.self].concat(v.parents || []).forEach((m) => { if (m) (m.wins || []).forEach((w) => n.set(w, (n.get(w) || 0) + 1)); }));
      return g1s.map((r) => r.name).filter((name) => n.get(name)).sort((a, b) => n.get(b) - n.get(a) || a.localeCompare(b)).map((name) => ({ name, n: n.get(name) }));
    }
    // A fresh Parent 1's race plan: career goals, the G1s shared with her parents, then the
    // popular ones; agenda races carry rank (extra races only: the first n make a plan of n).
    function racePlan(fresh, vets) {
      const pop = popular(vets), t = fresh.t;
      const pl = plan(t, fresh.parents, pop.map((p) => p.name), fresh.rental ? fresh.rental.parent.wins : []);
      const count = new Map(pop.map((p) => [p.name, p.n]));
      pl.agenda.forEach((r) => { r.pop = count.get(r.name) || 0; });
      // Her other career goal races, for her calendar (the agenda has the ones that add affinity).
      const g = A.careerGoals(t.cid), have = new Set(pl.agenda.filter((r) => r.free).map((r) => r.name + "@" + r.turn));
      const info = (name) => {
        const r = g1Map.get(name);
        return r ? { d: r.d, s: r.s, aptGrades: t.apt ? [t.apt[r.s === 2 ? 1 : 0], t.apt[DIST(r.d)]] : null } : {};
      };
      pl.goals = g.fixed.filter((x) => !have.has(x.name + "@" + x.turn)).map((x) => Object.assign({ name: x.name, turn: x.turn, free: true, goal: "fixed", with: [] }, info(x.name)))
        .concat(g.choices.filter((opts) => !opts.some((x) => have.has(x.name + "@" + x.turn)))
          .map((opts) => Object.assign({ name: opts.map((x) => x.name).join(" or "), turn: opts[0].turn, free: true, goal: "open", with: [], options: opts.map((x) => x.name) }, info(opts[0].name))));
      return pl;
    }
    // The agenda for n extra races (career goals always).
    const upTo = (pl, n) => pl.agenda.filter((r) => r.free || r.rank < n);

    // ---- how many races keep her at the selected rank ----
    // A veteran's extra races: those she ran before the finale beyond her career goals.
    const goalCount = (cid) => { const g = A.careerGoals(cid); return g.fixed.length + g.choices.length; };
    const extraOf = (v) => (v.races == null ? null : v.races - goalCount(v.cid));
    // Your veterans in this scenario that ran next to no extra races (BASE_EXTRA or fewer): the
    // ratings you really reach there. null when there are fewer than BASE_MIN of them.
    function baseline(vets, scenario, minimum = o.SS) {
      const xs = (vets || []).filter((v) => v.scenario === scenario && v.score > 0 && extraOf(v) != null && extraOf(v) <= BASE_EXTRA);
      if (xs.length < BASE_MIN) return null;
      const more = (vets || []).filter((v) => v.scenario === scenario && v.score > 0 && extraOf(v) > BASE_EXTRA);
      return { scores: xs.map((v) => v.score), ss: xs.filter((v) => v.score >= minimum).length, n: xs.length, more: { n: more.length, ss: more.filter((v) => v.score >= minimum).length } };
    }
    // The most extra races that keep SS_SHARE of those runs at minimum (SS by default), each costing perRace
    // rating (the simulation's slope), up to max. { n, ss, of } at that count.
    function ssLimit(base, perRace, max, minimum = o.SS) {
      if (minimum <= 0) return { n: max, ss: base.n, of: base.n };
      const at = (n) => base.scores.filter((s) => s - perRace * n >= minimum).length;
      let n = 0;
      if (at(0) < SS_SHARE * base.n) return { n: 0, ss: at(0), of: base.n, none: true };
      while (n < max && at(n + 1) >= SS_SHARE * base.n) n++;
      return { n, ss: at(n), of: base.n };
    }

    // ---- Parent 2: uma.moe, then the rentals you paste ----
    // The whites still worth a spark from Parent 2: each relevant one by what it's worth to the
    // ace (her deck's offers counted) × the chance her family so far doesn't give its hint.
    function missingWhites(x, s) {
      const have = new Map((s.skills || []).map((k) => [String(k.id), k.p]));
      return want(x).white.map((w) => ({ id: w.id, L: w.L, need: w.priority * (1 - (have.get(String(w.id)) || 0)) }))
        .filter((w) => w.need > 0.01).sort((a, b) => b.need - a.need);
    }
    // Both searches share the same codec and defaults. One stat, on the rental and across
    // her branch; no total-any-stat shortcut, pink requirement, or preferred-white sort by default.
    // q.own: only the rental's own sparks count (the grandparent: her parents would be the ace's
    // great-grandparents), so blue, pink and required whites go on her (mb, mp, mw), not her line.
    function umaMoe(q) {
      const c = { t: [q.ace ? +q.ace : null, null, null, null, null, null, null] }, own = !!q.own;
      if (q.p1 && q.p1.tid) {
        c.p2c = +q.p1.tid;
        if (q.p1.saddles && q.p1.saddles.length) c.p2w = [...new Set(q.p1.saddles.map(Number))];
      }
      const blue = Array.isArray(q.blue) ? q.blue[0] : q.blue, broad = q.quality === "broad";
      // blueRows: a planned split ({ main: [stat, min ★] on her, line: [[stat, min ★ across her and
      // her parents], …] }), else one stat on her and across her line.
      if (q.blueRows) {
        const br = q.blueRows;
        if (br.main && BLUE_IDS[br.main[0]]) c.mb = [[BLUE_IDS[br.main[0]], br.main[1], 3]];
        const line = own ? [] : (br.line || []).filter(([i, n]) => BLUE_IDS[i] && n > 0);
        if (line.length) c.b = line.map(([i, n]) => [BLUE_IDS[i], Math.min(9, n), 9]);
      } else if (BLUE_IDS[blue]) { c.mb = [[BLUE_IDS[blue], broad ? 2 : 3, 3]]; if (!own) c.b = [[BLUE_IDS[blue], broad ? 6 : 7, 9]]; }
      const factor = (id) => meta[id] ? +meta[id][0] * 10 : null;
      const ws = new Map();
      (q.whites || []).forEach((w) => {
        const id = factor(typeof w === "object" ? w.id : w), priority = typeof w === "object" ? Math.max(0, Math.floor(w.priority || 0)) : 0;
        if (id && (!ws.has(id) || priority < ws.get(id))) ws.set(id, priority);
      });
      const required = [...new Set((q.required || []).map(factor).filter(Boolean))];
      required.forEach((id) => ws.delete(id));
      if (q.sort === "whites" && ws.size) {
        if (own) c.omw = [...ws].map(([id, p]) => p ? [id, p] : id);
        else {
          c.ow = [...ws].map(([id, p]) => p ? [id, p] : id);
          const main = [...ws].filter(([, p]) => p === 0).map(([id]) => id);
          if (main.length) c.omw = main;
        }
      }
      if (required.length) c[own ? "mw" : "w"] = required.map((id) => [id, 1, own ? 3 : 9]);
      // Her own pink: 2–3★ (1–3★ wider); across a whole line: 3–9★.
      if (q.pink && PINK_IDS[q.pink.i]) {
        const lift = q.pink.target === "A", m = q.pink.min || 3;
        c[own ? "mp" : "p"] = [[PINK_IDS[q.pink.i], own ? (lift ? Math.min(3, m) : broad ? 1 : 2) : (lift ? m : 3), own ? 3 : 9]];
        if (!own && q.pink2 && PINK_IDS[q.pink2.i]) c.p.push([PINK_IDS[q.pink2.i], q.pink2.min || 3, 9]);
      }
      if (q.green && q.green.length) c.mg = [...new Set(q.green)].map((tid, k) => k ? [+tid * 10, 1, 3, 1] : [+tid * 10, 1, 3]);
      const excluded = [...new Set([q.ace, q.p1 && q.p1.tid].filter(Boolean).map((id) => Math.floor(+id / 100)))];
      if (excluded.length) c.emp = excluded;
      return { url: UMA_MOE + "?filters=" + encodeURIComponent(b64(JSON.stringify(c))), filters: c };
    }
    // opts.pinkFor: whose aptitudes pink is for (the ace, when the target is the parent you train).
    function rentalSearch(x, p1, opts = {}) {
      const needs = want(x), course = x.race.preset.course, px = opts.pinkFor || x, pinks = want(px).pink;
      const indexes = [...new Set([course.surface === "Dirt" ? 1 : 0, DIST(course.distance), STYLE_INDEX[x.race.style]].filter((i) => i != null))];
      const choices = indexes.map((i) => { const n = pinks.find((p) => p.i === i); return { i, label: MOE_STYLES[i] || F.APT_LABELS[i], grade: (px.ace.apt || [])[i] || "?", needed: !!n, target: n ? n.target : null }; });
      // An aptitude still below A that her known family doesn't already lift first (1–3★ of pink
      // anywhere in the family lifts it to A at the start, for sure), then your rule's S (her
      // distance; her surface in a sprint), which only a pink firing at an inspiration gives.
      // Your side's real pinks (not the stand-in rental's): once your Parent 1 already lifts an
      // aptitude, the rental needs fewer stars for it, or none.
      const fam = opts.pinkReach || (!opts.pinkFor && p1.s && (p1.s.pinkKnown || p1.s.pink)) || [];
      const lifted = (i) => { const q = fam.find((y) => y.i === i); return q ? q.p : 0; };
      // Parent 2 is a borrow for her other side: your side fixes her aptitudes (your Parent 1 line,
      // the grandparent you borrow to train her), so Parent 2's search asks for a pink only while
      // an aptitude is still below A after her family. The S pink stays on your side: few rentals
      // are built around your ace, so a pink filter there costs the best whites (LightBirb's
      // Parenting 201). The grandparent search (opts.own) keeps your full rule.
      const auto = choices.find((p) => p.needed && p.target === "A" && lifted(p.i) < 0.9)
        || (opts.own ? choices.find((p) => p.needed && p.target === "S") || choices.find((p) => p.needed) : null) || null;
      const mode = opts.pink == null || opts.pink === "auto" ? "auto" : opts.pink === "none" ? "none" : String(opts.pink);
      const focus = mode === "auto" ? auto : mode === "none" ? null : choices.find((p) => String(p.i) === mode);
      // Below A: the start lift is certain, so ask for just the stars it needs on top of her known
      // family's (1–3★ total lifts one grade, 4–6★ two, 7–9★ three; never past A); more don't
      // help. A to S only comes from a pink firing, so more stars do: 3–9★.
      let min = 3;
      if (focus && focus.target === "A") {
        const grades = "GFEDCBAS", steps = grades.indexOf("A") - grades.indexOf(focus.grade), have = (fam.find((y) => y.i === focus.i) || {}).stars || 0;
        min = 1;
        while (F.startSteps(have + min) < steps && min < 9) min++;
      }
      const pink = focus ? Object.assign({}, focus, { min, main: false }) : null;
      // Each uma carries one pink spark. Parent 2's line is three umas, so with your rule it also
      // asks for the S-distance pink (3–9★) once an aptitude below A takes the first row. The
      // grandparent is one uma: one pink.
      const sNeed = null; // the S pink is your side's (see auto)
      const pink2 = sNeed ? Object.assign({}, sNeed, { min: 3, main: false }) : null;
      // The gap her known family (Parent 1 and her parents, with their real sparks) leaves: the
      // rental's blue goes to the biggest one still open.
      // given: what your side's blues give (shown); Parent 2's own blue is the one step 1 counted
      // on her (rentalCover, on the ace's whole gaps), the grandparent's the biggest gap left.
      const given = opts.given || (p1.s && (p1.s.blueKnown || p1.s.blueStats)), remaining = x.gaps ? x.gaps.map((g, i) => Math.max(0, Math.round(g - ((given && given[i]) || 0)))) : null;
      const cover = opts.own ? null : rentalCover(x);
      const left = cover && cover.blue.p2 ? cover.blue.p2[0] : remaining && remaining.some((v) => v > 0) ? remaining.indexOf(Math.max(...remaining)) : null;
      const blueIndex = opts.blue != null && opts.blue !== "auto" && BLUE_IDS[+opts.blue] ? +opts.blue : left != null ? left : (needs.blue[0] || { i: 0 }).i;
      const blue = [{ i: blueIndex, label: F.STAT_LABELS[blueIndex] }];
      // Only whites out on Global today: no rental can carry the rest yet (uma.moe doesn't know them).
      const whites = (opts.whites || missingWhites(x, p1.s)).filter((w) => !o.outNow || o.outNow(w.id)).slice(0, 12).map((w, i) => Object.assign({}, w, { priority: i < 3 ? 0 : i < 7 ? 1 : 2 }));
      // The whites you ticked (any number, one per family); kept visible after a deck change.
      const families = new Set(), required = [];
      (opts.required || []).map(String).filter(id => meta[id]).forEach(id => { if (!families.has(meta[id][0])) { families.add(meta[id][0]); required.push(id); } });
      required.forEach((id) => { if (!whites.some((w) => meta[w.id][0] === meta[id][0])) whites.push({ id, priority: 0, need: 0, L: 0 }); });
      const green = needs.green.map((g) => Object.assign({}, g, { owners: g.owners.filter((t) => +t.cid !== +x.ace.cid && +t.cid !== +p1.f.p1.cid && (!o.today || t.en && t.en <= o.today)) }))
        .filter((g) => g.owners.length).slice(0, 3);
      const saddles = [...new Set(opts.saddles || saddlesOf(p1))], broad = opts.quality === "broad", sort = opts.sort === "affinity" ? "affinity" : "whites";
      const q = { ace: x.ace.tid, p1: { tid: p1.f.p1.tid, saddles }, blue: blueIndex, blueRows: opts.blueRows || null, pink, pink2, whites, required, sort, quality: broad ? "broad" : "recommended", own: !!opts.own };
      return Object.assign(umaMoe(q), { q, blue, pink, pink2, auto, mode, remaining, given: given || null, choices, whites, required, green, wins: saddles.length, broad, sort,
        focused: green.map((g) => ({ skill: g, search: Object.assign(umaMoe(Object.assign({}, q, { green: g.owners.map((t) => t.id) })), { q: Object.assign({}, q, { green: g.owners.map((t) => t.id) }) }) })) });
    }
    // All fields set by umaMoe, including a unique-focus link's extra requirement.
    function searchSummary(search, skillName = id => String(id)) {
      const q = search.q, c = search.filters, tn = id => { const t = trainee(id); return t ? t.n + " [" + t.t + "]" : "#" + id; };
      const char = cid => { const t = o.trainees.find(t => +t.cid === +cid); return t ? t.n : "#" + cid; };
      const required = new Set((q.required || []).map(id => meta[id] && meta[id][0]));
      const names = (q.whites || []).filter(w => !required.has(meta[w.id] && meta[w.id][0])).map(w => skillName(w.id) + (q.sort === "whites" ? " (P" + w.priority + ")" : ""));
      const lines = ["Affinity target: " + tn(c.t[0]), "Other parent (legacy): " + (c.p2c ? tn(c.p2c) + " · her " + (c.p2w || []).length + " G1 wins" : "none")];
      const aptName = (id) => MOE_STYLES[PINK_IDS.indexOf(id)] || F.APT_LABELS[PINK_IDS.indexOf(id)], toS = q.pink && q.pink.target ? " (to take the ace to " + q.pink.target + ")" : "";
      const statName = (id) => F.STAT_LABELS[BLUE_IDS.indexOf(id)];
      if (c.mb || c.b) lines.push("Blue: " + [c.mb ? statName(c.mb[0][0]) + " " + (c.mb[0][1] === 3 ? "3★" : "2–3★") + " on the rental herself" : ""].concat(c.b ? c.b.map((row) => statName(row[0]) + " " + row[1] + "–9★ across her and her parents") : []).filter(Boolean).join(" · ") + (c.b ? "" : " (her own sparks only: her parents don't reach the ace)"));
      const liftNote = q.pink && q.pink.target === "A" ? ` (enough to lift the ace's ${q.pink.label} ${q.pink.grade} to A at the start; more doesn't help)` : toS;
      lines.push("Pink: " + (c.mp ? aptName(c.mp[0][0]) + " · " + c.mp[0][1] + "–3★ on the rental herself" + liftNote : c.p ? aptName(c.p[0][0]) + " · " + c.p[0][1] + "–9★ across her and her parents; none needed on her" + liftNote + (c.p[1] ? "; and " + aptName(c.p[1][0]) + " · " + c.p[1][1] + "–9★ across her and her parents (to take the ace to " + ((q.pink2 && q.pink2.target) || "S") + "; more stars, more chance it fires)" : "") : "off"));
      lines.push("Required whites: " + (q.required.length ? q.required.map(skillName).join(", ") + (c.mw ? " · on the rental herself, 1–3★ each" : " · 1–9★ each") + "; all required" : "none"));
      lines.push((q.sort === "whites" ? (q.own ? "Her own preferred whites (rank, don't filter): " : "Preferred whites (rank, don't filter): ") : "Whites to look for (not in the link): ") + (names.join(", ") || "none"));
      if (c.omw && c.ow) lines.push("Own preferred whites: " + q.whites.filter(w => w.priority === 0 && !required.has(meta[w.id][0])).map(w => skillName(w.id) + " (P0)").join(", "));
      if (c.mg) lines.push("Own unique: " + q.green.map(tn).join(" or ") + " · 1–3★");
      lines.push("Exclude: " + (c.emp || []).map(char).join(", ") + " (all versions)", "Sort: " + (q.sort === "whites" ? "rentals with P0 whites first, then P1, P2, then affinity" : "affinity only"), "Any rental rank · trainers below 1,000 followers (site default)");
      return lines;
    }
    // X is the target; V is the other parent. X's race whites are the ace's relevant
    // whites, with X's own skills and parent-deck offers supplying their hint-discount value.
    function trainingRentalSearch(x, fresh, opts = {}) {
      const v = fresh.parents[0], tx = trainingContext(x, fresh.t, fresh.offers);
      const f = { p1: member(v.self, v.tid), g11: member(v.parents[0]), g12: member(v.parents[1]) };
      const s = fam.score(familyOf(f), tx);
      // Her grandparent is the ace's grandparent too: pink by the ace's rule, the ace's missing whites.
      // Only her own sparks reach the ace (her parents would be great-grandparents), so the search
      // asks for them on her: own blue, own pink, own required whites.
      return rentalSearch(tx, { kind: "vet", v, f, s }, Object.assign({}, opts, { whites: missingWhites(x, fresh.s), pinkFor: x, own: true, given: fresh.s && fresh.s.blueStats, pinkReach: fresh.s && fresh.s.pink }));
    }
    function raceWins(races, n) {
      return [...new Set(upTo(races, n).map(r => r.name).concat((races.goals || []).filter(r => r.goal === "fixed" && g1Map.has(r.name)).map(r => r.name)))];
    }
    function atRaceCount(x, fresh, races, n) {
      const out = Object.assign({}, fresh, { f: Object.assign({}, fresh.f, { p1: Object.assign({}, fresh.f.p1, { wins: raceWins(races, n) }) }) });
      out.s = fam.score(familyOf(out.f), x);
      out.extra = freshExtra(x, out.t, out.s, out.offers, out.rates, out.parents,out.learning);
      out.value = out.s.value + out.extra.value;
      return out;
    }
    function trainingStart(x, fresh) {
      return fam.score(familyOf(trainingFamily(fresh.parents)), trainingContext(x, fresh.t, fresh.offers)).start;
    }
    function withTrainingRental(x, fresh, rental, vets, maxRaces = Infinity) {
      const parents = [fresh.parents[0], asVeteran(rental)];
      const out = Object.assign({}, fresh, { parents, rental });
      const races = racePlan(out, vets || []), wins = raceWins(races, maxRaces);
      out.f = Object.assign({}, fresh.f, { p1: Object.assign({}, fresh.f.p1, { wins }), g11: member(parents[0].self, parents[0].tid), g12: member(rental.parent) });
      out.s = fam.score(familyOf(out.f), x);
      out.extra = freshExtra(x, out.t, out.s, out.offers, out.rates, out.parents,out.learning);
      out.value = out.s.value + out.extra.value;
      return out;
    }
    function rankTrainingRentals(x, fresh, rentals, opts = {}) {
      const rows = [], hidden = [], v = fresh.parents[0], tx = trainingContext(x, fresh.t, fresh.offers);
      (rentals || []).forEach(r => {
        if (+r.parent.cid === +fresh.t.cid || +r.parent.cid === +v.cid) { hidden.push({ r, why: "same character as the parent you're training or her veteran" }); return; }
        const next = withTrainingRental(x, fresh, r, opts.vets, opts.maxRaces);
        const tf = trainingFamily(next.parents), ts = fam.score(familyOf(tf), tx);
        const problems = next.s.problems.concat(ts.problems);
        if (problems.length) { hidden.push({ r, why: problems[0] }); return; }
        const acePart = contribution(next.f, next.s, x, ["g12"], false);
        const trainingPart = contribution(tf, ts, tx, ["p2", "g21", "g22"], true);
        rows.push({ r, fresh: next, f: next.f, s: next.s, trainingScore: ts, acePart, trainingPart, value: acePart.value + trainingPart.value });
      });
      rows.sort((a, b) => b.value - a.value || b.s.total - a.s.total);
      return Object.assign(rows, { hidden });
    }
    // Parent 1's G1 saddles for uma.moe: a veteran's own, or a fresh one's planned wins.
    const saddlesOf = (p1) => [...new Set((p1.kind === "vet" ? p1.v.saddles || [] : []).concat((p1.f.p1.wins || []).map(n => saddleOf[n]).filter(Boolean)))];
    // Pasted rentals (rentals.js) as Parent 2 with this Parent 1 (her family kept), best first.
    function rankRentals(x, p1, rentals) {
      const rows = [], hidden = [];
      (rentals || []).forEach((r) => {
        if (+r.parent.cid === +x.ace.cid) { hidden.push({ r, why: "same character as the ace" }); return; }
        if (+r.parent.cid === +p1.f.p1.cid) { hidden.push({ r, why: "same character as Parent 1" }); return; }
        const f = Object.assign({}, p1.f, { p2: member(r.parent), g21: member(r.parents[0]), g22: member(r.parents[1]) });
        const s = fam.score(familyOf(f), x);
        // A fresh Parent 1's expected sparks are scored at her affinity with this rental.
        const extra = p1.kind === "fresh" ? freshExtra(x, p1.t, s, p1.offers, p1.rates, p1.parents,p1.learning).value : 0;
        if (s.problems.length) hidden.push({ r, why: s.problems[0] }); else rows.push({ r, f, s, value: s.value + extra });
      });
      rows.sort((a, b) => b.value - a.value || b.s.total - a.s.total);
      return Object.assign(rows, { hidden });
    }

    // ---- Tachyon's lab (Agnes Tachyon's factor research event) ----
    // A Factor Research Report adds 1★ to one of a veteran's own sparks: her blue, her pink or
    // her green, up to 3★ (whites can't be raised). Only her own: copies of her already in your
    // other veterans' lines stay as they were. Two reports can take one spark from 1★ to 3★.
    const LAB_KINDS = ["blue", "pink", "green"];
    const labStars = (self, kind) => (kind === "green" ? +self.green || 0 : ((self[kind] || [])[1]) || 0);
    // Her sparks with the reports in ups ({ blue|pink|green: how many }) applied.
    function labSelf(self, ups) {
      const out = Object.assign({}, self, { blue: (self.blue || [0, 0]).slice(), pink: (self.pink || [0, 0]).slice() });
      if (ups.blue) out.blue[1] = Math.min(3, out.blue[1] + ups.blue);
      if (ups.pink) out.pink[1] = Math.min(3, out.pink[1] + ups.pink);
      if (ups.green) out.green = Math.min(3, (+out.green || 0) + ups.green);
      return out;
    }
    // A spark the lab can raise: she has it (a green only if she has her unique's spark) and it's under 3★.
    const labCan = (self, kind, ups) => { const s = labStars(self, kind); return s > 0 && s + ((ups && ups[kind]) || 0) < 3; };
    // One ace's plan (p1: Find Parent 1's choice; rental: Parent 2 when it went first): what her
    // family is worth now (base), and what it's worth with a veteran's raised sparks in the two
    // places a veteran helps her: as Parent 1 herself, and as the new Parent 1's parent (a
    // grandparent of the ace). → { base, value(v, self) → { y: the best of those, as: "p1" |
    // "gp" }, or null }.
    // gpOnly: only as the new parent's parent (the raised veteran stays a grandparent).
    function labAce(x, p1, rental, gpOnly) {
      if (!x || !p1 || !p1.f) return null;
      const base = p1.value;
      const ace = +x.ace.cid, fresh = p1.kind === "fresh" && p1.t;
      const extra = (s, parents) => (fresh ? freshExtra(x, p1.t, s, p1.offers, p1.rates, parents, p1.learning).value : 0);
      const freshNow = fresh ? (() => { const s = fam.score(familyOf(p1.f), x); return s.value + extra(s, p1.parents || []); })() : 0;
      return {
        base,
        value(v, self) {
          if (+v.cid === ace) return null;
          let best = null;
          const vv = Object.assign({}, v, { self });
          // As Parent 1, with the same Parent 2 as the plan.
          if (!gpOnly) { const { f } = vetFamily(x, vv, rental || null), s = fam.score(familyOf(f), x); if (!s.problems.length) best = { y: s.value, as: "p1" }; }
          // As the new parent's parent (her first parent's place), if the plan trains a new one.
          if (fresh && +v.cid !== +p1.t.cid && !(p1.f.g12 && +p1.f.g12.cid === +v.cid)) {
            const parents = [vv].concat((p1.parents || []).slice(1));
            const f2 = Object.assign({}, p1.f, { g11: member(self, v.tid) }), s2 = fam.score(familyOf(f2), x);
            if (!s2.problems.length) { const y = base + (s2.value + extra(s2, parents)) - freshNow; if (!best || y > best.y) best = { y, as: "gp" }; }
          }
          return best;
        },
      };
    }
    // The best n reports for your aces (aces: [{ x, p1, rental, weight, gpOnly, only: Set of the
    // veteran ids that may count for her (her best general grandparents), or none for all, order:
    // those ids by priority (one ace only) }]). A raise often only
    // pays once it's big enough to beat the family planned now (her pink 1★ → 3★, not → 2★), so
    // each step weighs every set of 1 up to the reports left on one veteran's sparks, and takes
    // the one that adds the most lengths per report over all the aces (weighted), each counted
    // against that ace's best family so far. → { picks: [{ v, add: { blue|pink|green: reports },
    // from, to (stars per kind), size: reports, gain, per: [{ i, gain, as }] }], top: the best
    // raises at the first step, for the table, counted: aces it could check }.
    const LAB_MIN = 0.005;
    function labPlan(aces, vets, n) {
      const evals = (aces || []).map((a) => labAce(a.x, a.p1, a.rental, a.gpOnly));
      const cur = evals.map((e) => (e ? e.base : 0)), w = (aces || []).map((a) => (a.weight == null ? 1 : a.weight));
      const ups = new Map(), picks = [];
      let top = null, left = Math.max(0, Math.floor(n || 0));
      while (left > 0) {
        const rows = [];
        (vets || []).forEach((v) => {
          if (!v || !v.self) return;
          const had = ups.get(v.id) || {};
          const room = LAB_KINDS.map((k) => (labStars(v.self, k) > 0 ? Math.max(0, 3 - labStars(v.self, k) - (had[k] || 0)) : 0));
          for (let b = 0; b <= room[0]; b++) for (let p = 0; p <= room[1]; p++) for (let g = 0; g <= room[2]; g++) {
            const size = b + p + g;
            if (!size || size > left) continue;
            const add = {}, from = {}, to = {}, u = Object.assign({}, had);
            [b, p, g].forEach((k, j) => { if (!k) return; const kind = LAB_KINDS[j]; add[kind] = k; from[kind] = labStars(v.self, kind) + (had[kind] || 0); u[kind] = (had[kind] || 0) + k; to[kind] = from[kind] + k; });
            const self = labSelf(v.self, u);
            let gain = 0;
            const per = [];
            evals.forEach((e, i) => {
              if (!e || (aces[i].only && !aces[i].only.has(v.id))) return;
              const o = e.value(v, self), y = o ? Math.max(0, o.y - cur[i]) : 0;
              if (y > 1e-9) { per.push({ i, gain: y, as: o.as }); gain += y * w[i]; }
            });
            rows.push({ v, add, from, to, u, size, gain, per, rate: gain / size });
          }
        });
        rows.sort((a, b) => b.rate - a.rate || b.gain - a.gain || a.size - b.size || b.per.length - a.per.length);
        if (!top) top = rows.filter((r) => r.rate >= LAB_MIN).slice(0, 10);
        // One ace with an order (her general grandparents, most white sparks first): the first
        // veteran in it with a raise that adds anything gets the report, whatever the others' raises.
        const order = aces && aces.length === 1 && aces[0].order;
        if (order) { const first = order.find((id) => rows.some((r) => r.v.id === id && r.rate >= LAB_MIN)); if (first != null) { const keep = rows.filter((r) => r.v.id === first); rows.length = 0; rows.push(...keep); } }
        const best = rows[0];
        if (!best || best.rate < LAB_MIN) break;
        ups.set(best.v.id, best.u);
        best.per.forEach(({ i, gain }) => { cur[i] += gain; });
        picks.push(best);
        left -= best.size;
      }
      return { picks, top: top || [], counted: evals.filter(Boolean).length, left };
    }

    return { labPlan, labAce, labSelf, labCan, LAB_KINDS, aceFirst, context, outlook, trainedParent, itSkills, familyCover, pinkFocus, rankVets, rankFresh, freshWins, blueSplit, rentalCover, bestRentals, P2_SLOTS, racePlan, upTo, popular, rates, freshWhites, extraOf, baseline, ssLimit, missingWhites, umaMoe, rentalSearch, searchSummary, trainingRentalSearch, rankTrainingRentals, trainingFamily, trainingStart, atRaceCount, raceWins, saddlesOf, rankRentals, want, rentalFor, fam, inherited, trainee };
  }

  const api = { kindSpark, create, MARGIN, FRESH_STARS, SS_SHARE, SPARK_P, STARS, LEARN_MAX, BASE_EXTRA, BASE_MIN, BLUE_IDS, PINK_IDS, UMA_MOE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.UmaCmPlan = api;
})(typeof window !== "undefined" ? window : globalThis);
