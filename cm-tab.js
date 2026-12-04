// CM & decks' team and the Parents tab.
// CM & decks: pick the cup and up to three aces (teamHTML); the deck optimizer (app.js) builds
// the selected ace's racing deck and saves her predicted stats against your targets.
// Parents, top to bottom: ① her gaps (target minus predicted) as blue sparks to look for;
// ② Parent 1: a new parent from My umas, trained from one of your veterans and a borrowed
// grandparent (or your veteran as Parent 1), with the uma.moe grandparent search; ③ training
// her (SS, as many G1s as SS allows); ④ the uma.moe Parent 2 search; ⑤ the family check
// (affinity 250+ for the ace). Logic: cm-plan.js; state.cmp keeps the aces and each ace's deck.
(function (root) {
  "use strict";
  const STYLES = [["Nige", "Front"], ["Senkou", "Pace"], ["Sasi", "Late"], ["Oikomi", "End"]];
  const STYLE_LABEL = Object.assign(Object.fromEntries(STYLES), { Oonige: "Runaway" });
  const MAX_ACES = 3;
  // Least training: a new Parent 1 is planned only when she'd add this much more than your best
  // veteran as Parent 1 (cm-plan.js MARGIN).
  const NEW_MARGIN = 0.1;
  // The ace's family must reach this affinity (both parents and their parents, as the game
  // shows it when you pick her parents). Families under it are not suggested.
  const MIN_AFFINITY = 250;
  // A fresh parent's deck is first built for this many G1s (Race Bonus counts for them), before
  // her race plan is known.
  const PLAN_RACES = 10;
  const RANK = "GFEDCBAS";
  const fmt = (v) => v.toFixed(2);
  // family.js's aptitude order: Front, Pace, Late, End are 6–9.
  const STYLE_APT = { Nige: 6, Senkou: 7, Sasi: 8, Oikomi: 9, Oonige: 6 }; // Runaway: her Front Runner grade
  const STYLE_NAME = { Nige: "Front Runner", Senkou: "Pace Chaser", Sasi: "Late Surger", Oikomi: "End Closer", Oonige: "Runaway" };
  const fmtN = (v) => Math.round(v).toLocaleString("en-US");
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

  function create(ctx) {
    const { D, P, A, F, PR, esc } = ctx;
    const CP = root.UmaCmPlan.create({ A, F, skills: ctx.SB.DATA.skills, trainees: D.DATA.trainees, chars: ctx.chars(), saddles: ctx.saddles, SS: PR.SS, today: ctx.today, outNow: ctx.outNow });
    const VT = root.UmaVeterans ? root.UmaVeterans.create(ctx.SB.DATA.skills) : null;
    // A parent's blue spark: the stat is random (1 in 5); its stars by that stat's final value
    // (uma.guide; umareference gives 50/45/6 for the middle band): under 600 90/10/0,
    // 600–1,100 45/50/5, over 1,100 20/70/10. You aim for 2★; 3★ is luck.
    const BLUE_BANDS = [[600, [0.9, 0.1, 0]], [1100, [0.45, 0.5, 0.05]], [Infinity, [0.2, 0.7, 0.1]]];
    const blueOdds = (v) => (BLUE_BANDS.find(([cap]) => v <= cap) || BLUE_BANDS[2])[1];
    const twoPlus = (v) => { const o = blueOdds(v); return o[1] + o[2]; };
    const blue2 = (stats) => stats.reduce((n, v) => n + twoPlus(v), 0) / stats.length;
    // Your own uma.moe API key (uma.moe → Settings → API Keys): kept in this browser only.
    const KEY = "uma-moe-api-key-v1";
    const apiKey = () => { try { return root.localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
    const setKey = (v) => { try { if (v) root.localStorage.setItem(KEY, v); else root.localStorage.removeItem(KEY); } catch (e) { /* private window */ } };
    let job = null;             // a search in progress: { stage, f }
    const views = new Map();    // each ace's deck as it stands, described: { sig, … }
    const found = new Map();    // each ace's parents, with the deck they were found for
    // Saved Find Parent 1 results (results-store.js), per cup and ace: back after a reload.
    const RS = root.UmaResults || null;
    function restore() {
      if (!RS) return 0;
      let n = 0;
      RS.keys("parents:").forEach((k) => { const key = k.slice(8); if (!found.has(key)) { const r = RS.get(k); if (r && r.x) { found.set(key, r); n++; } } });
      return n;
    }
    restore();
    let editAce = null;         // the chip being edited, or the new ace's index
    const opened = {};          // boxes you opened or closed: kept across redraws
    const trainee = (id) => (id ? D.trainee(+id) : null);
    const tName = (t) => (t ? t.n + (t.t && D.DATA.trainees.filter((x) => x.cid === t.cid).length > 1 ? " [" + t.t + "]" : "") : "");
    const cardName = (id) => { const c = D.card(id); return c ? c.n + " [" + c.t + "]" : "#" + id; };
    const tick = () => new Promise((r) => setTimeout(r, 0));

    // ---------- state ----------
    const cups = () => P.list.filter((p) => p.global.end >= ctx.today);
    function st() {
      const s = ctx.state();
      if (!s.cmp) s.cmp = {};
      const c = s.cmp;
      if (!c.byCup) c.byCup = {};
      if (!c.sel) c.sel = {};
      if (!c.decks) c.decks = {};
      // You always train a parent to SS.
      if (c.parentRank !== "SS") ctx.setParentRank("SS");
      delete c.ssMust;
      if (!c.cup || !P.list.some((p) => p.id === c.cup)) c.cup = (cups().find((p) => p.kind === "cm") || cups()[0] || P.list[P.list.length - 1]).id;
      return c;
    }
    const cup = (c) => P.list.find((p) => p.id === c.cup);
    // Her running style: the one she's best at (Pace on ties).
    function bestStyle(t) {
      if (!t) return "Senkou";
      let best = 1;
      [0, 1, 2, 3].forEach((i) => { if (RANK.indexOf(t.apt[6 + i]) > RANK.indexOf(t.apt[6 + best])) best = i; });
      return STYLES[best][0];
    }
    // This cup's aces: yours to pick. A cup you haven't set starts from the team you set for the
    // latest earlier cup of the same kind (CM or LoH) on the same track, else from your Pull
    // planner team for its track; from then on each cup's team is its own.
    function aces(c) {
      if (!c.byCup[c.cup]) {
        const p = cup(c), track = ctx.trackOf ? ctx.trackOf(p) : null, at = (q) => (q.global && q.global.start) || "";
        const prev = track ? P.list.filter((q) => q.id !== p.id && q.kind === p.kind && at(q) && at(q) < at(p) && ctx.trackOf(q) === track && (c.byCup[q.id] || []).length)
          .sort((x, y) => (at(y) > at(x) ? 1 : -1))[0] : null;
        c.byCup[c.cup] = prev ? c.byCup[prev.id].map((a) => ({ tid: +a.tid, style: a.style })).filter((a) => ctx.myUmas().has(+a.tid)).slice(0, MAX_ACES)
          : ctx.pullTeam(p).filter((m) => ctx.myUmas().has(+m.tid)).slice(0, MAX_ACES);
        if (prev) c.teamFrom = Object.assign({}, c.teamFrom, { [c.cup]: prev.id });
      }
      return c.byCup[c.cup];
    }
    // The ace you're working on.
    function current(c) {
      const list = aces(c).filter((a) => trainee(a.tid));
      return list.find((a) => a.tid === c.sel[c.cup]) || list[0] || null;
    }
    const styleOf = (a) => a.style || bestStyle(trainee(a.tid));
    const keyOf = (c, a) => c.cup + "|" + a.tid;
    // Her deck and its settings (CM & decks edits them), her saved prediction, and the
    // uma.moe search settings for Parent 2 (rental) and the grandparent (fresh.rental).
    function deckOf(c, a) {
      const k = keyOf(c, a);
      if (!c.decks[k]) { const d = ctx.deckDefaults(); c.decks[k] = { comp: d.comp, borrow: d.borrow, skillW: d.skillW, must: [], exclude: [], targets: d.targets || {}, rankGoal: d.rankGoal || "", cards: null, searched: null }; }
      const d = c.decks[k], defaults = ctx.deckDefaults();
      Object.entries({ comp: {}, borrow: defaults.borrow, skillW: defaults.skillW, must: [], exclude: [], locked: [], cards: null }).forEach(([k, v]) => { if (d[k] == null) d[k] = v; });
      if (!d.targets) d.targets = {};
      d.rental = prefsOf(d.rental);
      return d;
    }
    // Search settings. v3: pink follows your rule by default (S distance; S surface in a sprint).
    function prefsOf(r) {
      r = r || { pink: "auto", blue: "auto", sort: "whites", quality: "recommended", required: [], version: 4 };
      if ((r.version || 0) < 3) { if (!r.pink || r.pink === "none") r.pink = "auto"; r.required = [...new Set(r.required || [])]; }
      // v4: every listed white goes in as a preferred white by default (it ranks, never filters).
      if ((r.version || 0) < 4) { r.sort = "whites"; r.version = 4; }
      return r;
    }
    const cardsNow = (d) => (d.cards || []).map((x) => Object.assign({}, x, { lb: x.borrowed ? 4 : ctx.owned()[x.id] != null ? +ctx.owned()[x.id] : x.lb }));
    const targetsOf = (d) => { const t = {}; ["speed", "stamina", "power", "guts", "wit"].forEach((x) => { if (d.targets[x] > 0) t[x] = +d.targets[x]; }); return Object.keys(t).length ? t : null; };
    const settings = (d, keep) => ({ comp: d.comp, borrow: d.borrow, skillW: d.skillW, must: d.must, exclude: d.exclude, targets: targetsOf(d), rankGoal: d.rankGoal || "",
      locked: [...new Set((d.locked || []).concat(keep.filter((x) => !x.borrowed).map((x) => x.id)))], friend: (keep.find((x) => x.borrowed) || {}).id || null });
    // The plans to look for a trained parent by: every new parent planned for this ace (the latest
    // last), and the veteran you said you trained, if any.
    const plansOf = (prefs) => [].concat(prefs.plans || [], prefs.plan ? [prefs.plan] : [], prefs.trainedId != null ? [{ id: prefs.trainedId }] : []);
    // How you build Parent 1: "B" a new parent for each ace from your veteran and a borrowed
    // grandparent (the default: you train one Parent 1 per ace), "L" least training (your veteran
    // unless a new parent is NEW_MARGIN better), "A" always your veteran as Parent 1.
    function freshOf(d) {
      if (!d.fresh) d.fresh = { setup: "B", picks: {}, v5: true, v6: true };
      const f = d.fresh;
      f.picks = f.picks || {};
      // B (the default): a new Parent 1 for each ace; L: least training; A: always your veteran.
      // v6: you train one Parent 1 per ace, so least training (v5's default) went back to B once.
      if (!f.v6) { if (f.setup !== "A") f.setup = "B"; f.v5 = f.v6 = true; }
      if (f.setup !== "A" && f.setup !== "L") f.setup = "B";
      f.parentMode = "rental";
      f.rental = prefsOf(f.rental);
      return f;
    }
    // Her gaps from CM & decks' prediction: how far each stat ends short of its target range's
    // bottom (From; the target itself for a prediction saved before ranges), or null.
    function gapsOf(d) {
      const p = d && d.predicted;
      const from = p && Array.isArray(p.from) && p.from.length === 5 ? p.from : p && p.target;
      return p && p.stats && from ? from.map((t, i) => Math.max(0, Math.round(t - p.stats[i]))) : null;
    }
    const inputsKey = (c) => { const a = current(c), d = a && deckOf(c, a), tid = d && d.fresh && d.fresh.plan && d.fresh.plan.tid; return JSON.stringify([ctx.veterans().at, ctx.veterans().list.length, [...ctx.myUmas()].sort(), ctx.family(), d && d.fresh, d && d.predicted, tid ? ctx.parentDeck(tid) : null, ctx.scenario().id]); };

    async function ready(p) {
      for (let i = 0; !ctx.euReady(); i++) { if (i > 600) throw new Error("The card data didn't load. Check your connection."); await new Promise((r) => setTimeout(r, 100)); }
      await ctx.ensureSkills([p.id]);
    }
    const stage = async (text, f) => { job = { stage: text, f }; ctx.rerender(); await tick(); };
    async function busy(first, fn) {
      if (job) return;
      job = { stage: first, f: 0 };
      ctx.rerender();
      try { await fn(); } catch (err) { ctx.flash(err.message || String(err)); }
      job = null;
      // A drawing error must never leave the page on its last step.
      try { ctx.rerender(); } catch (err) { ctx.flash("Couldn't show the result: " + (err.message || String(err))); }
    }

    // Her racing deck as CM & decks left it, described (the race skills it offers), or null.
    function view(c, a) {
      const d = deckOf(c, a);
      if (!d.cards || !d.cards.length) return null;
      const p = cup(c), style = styleOf(a), cards = cardsNow(d);
      const sig = JSON.stringify([p.id, a.tid, style, cards.map((x) => [x.id, x.lb, !!x.borrowed]), d.skillW, d.must, d.comp, d.borrow, d.exclude, d.targets, d.rankGoal,ctx.skillPlan?ctx.skillPlan():null, ctx.scenario().id, ctx.ownedCode()]);
      const k = keyOf(c, a), had = views.get(k);
      if (had && had.sig === sig) return had;
      if (!ctx.euReady() || !ctx.aceSkills({ preset: p, style })) return null;
      const setup = ctx.deckSetup(p, style, a.tid, null, settings(d, cards));
      const v = { sig, cards, offers: ctx.deckOffers(setup.opts, cards) };
      views.set(k, v);
      return v;
    }

    // ---------- Parent 1 ----------
    async function findParents() {
      const c = st(), p = cup(c), a = current(c);
      if (!a) { ctx.flash("Pick an ace in CM & decks first."); return; }
      const d = deckOf(c, a);
      if (!d.cards || !d.cards.length) { ctx.flash("Build her deck in CM & decks first."); return; }
      await busy("Loading the card data…", async () => {
        await ready(p);
        if(ctx.refreshAceSkills) {await stage("Checking the ace's skill sources…",0.05);await ctx.refreshAceSkills();}
        const v = view(c, a);
        if (!v) throw new Error("The race's skill values didn't load. Try again.");
        let r = await planParents(c, p, a, v);
        if(ctx.refreshAceSkills && r.x.skillPlan) {
          await stage("Checking purchases with the chosen family…",0.94);await ctx.refreshAceSkills();
          const next=view(c,a);if(next && next.sig!==v.sig)r=await planParents(c,p,a,next);
          await ctx.refreshAceSkills();r.jointPasses=2;
          const final=ctx.skillPlan();r.jointConverged=!!final && JSON.stringify(final.parentValues)===JSON.stringify(r.x.skillPlan.parentValues);
        }
        const finalView=view(c,a)||v;
        found.set(keyOf(c, a), Object.assign(r, { sig: finalView.sig, inputs: inputsKey(c), at: new Date().toISOString() }));
        d.parentSummary = r.p1 ? { tid: r.useFresh ? r.p1.t.id : r.p1.v.tid, fresh: r.useFresh, total: r.p1.s.total } : null;
        ctx.save();
      });
    }
    // ---------- Plan the whole cup ----------
    // One press: for every ace on this cup's team in turn, Find my best deck (app.js runDeck),
    // then Find Parent 1, each saved as if you'd pressed them. Stops if you switch cups or ace.
    let cupRun = null;   // { cup, list: [tid], i, stage, log: [{ tid, deck, parents, why }], done }
    async function planWholeCup() {
      const c = st(), cupId = c.cup, list = aces(c).filter((a) => trainee(a.tid)).map((a) => a.tid);
      if (!list.length || !ctx.runDeck || cupRun && !cupRun.done) return;
      cupRun = { cup: cupId, list, i: 0, stage: "", log: [] };
      for (let i = 0; i < list.length; i++) {
        const tid = list[i], now = st();
        if (now.cup !== cupId) { cupRun.stopped = "you switched to another cup"; break; }
        now.sel[cupId] = tid; ctx.save(); ctx.sync();
        cupRun.i = i; cupRun.stage = "her best deck"; ctx.rerender();
        const deck = await ctx.runDeck();
        const row = { tid, deck, parents: false };
        cupRun.log.push(row);
        if (!deck) { row.why = "the deck search stopped (a setting changed, or another search was running)"; continue; }
        if (st().cup !== cupId || st().sel[cupId] !== tid) { cupRun.stopped = "you picked another ace"; break; }
        cupRun.stage = "Find Parent 1"; ctx.rerender();
        await findParents();
        const a = current(st());
        row.parents = !!(a && found.get(keyOf(st(), a)) && found.get(keyOf(st(), a)).p1);
        if (!row.parents) row.why = "no Parent 1 found (import your veterans, or tick more umas)";
      }
      cupRun.done = true; cupRun.stage = "";
      ctx.save(); ctx.rerender();
      ctx.flash(`Planned ${cupRun.log.filter((x) => x.deck && x.parents).length} of ${list.length} aces for ${cup(st()).name}.`);
    }
    // The cup at a glance: each ace's deck, Parent 1 and what to do next, with Start her career.
    function cupSummaryHTML(c) {
      const list = aces(c).filter((a) => trainee(a.tid));
      if (!list.length) return "";
      const running = cupRun && !cupRun.done && cupRun.cup === c.cup;
      const rows = list.map((a) => {
        const d = deckOf(c, a), r = found.get(keyOf(c, a)), p1 = r && r.p1, fresh = p1 && p1.kind === "fresh" && !r.trained;
        const deck = d.cards && d.cards.length ? `<span class="pill good">deck</span> <span class="mini">${d.cards.length} cards</span>` : `<span class="pill warn">no deck yet</span>`;
        const parent = !p1 ? `<span class="pill warn">not found</span>` : fresh ? `Train <b>${esc(tName(p1.t))}</b> <span class="mini">(your veteran + a borrowed grandparent)</span>` : `Your <b>${esc(vetName(p1.v))}</b>`;
        const now = running && cupRun.list[cupRun.i] === a.tid ? ` <span class="mini" role="status">· ${esc(cupRun.stage)}…</span>` : "";
        const go = p1 && d.cards && d.cards.length && ctx.startCareer ? `<button type="button" class="btn ghost small" data-cmp-start-ace="${a.tid}">Start her career</button>` : "";
        return `<tr><td><button type="button" class="linkish" data-cmp-sel="${a.tid}">${esc(tName(trainee(a.tid)))}</button><div class="mini">${STYLE_LABEL[styleOf(a)]}</div>${now}</td><td>${deck}</td><td>${parent}</td><td><button type="button" class="linkish" data-cmp-sel-goto="${a.tid}">Her parents →</button> ${go}</td></tr>`;
      }).join("");
      const prog = running ? `<span class="progress"><i style="width:${Math.round(((cupRun.i + (cupRun.stage === "Find Parent 1" ? 0.6 : 0.1)) / cupRun.list.length) * 100)}%"></i></span><span class="mini">Ace ${cupRun.i + 1} of ${cupRun.list.length} · ${esc(cupRun.stage)}</span>` : "";
      const last = cupRun && cupRun.done && cupRun.cup === c.cup ? cupRun.log.filter((x) => x.why).map((x) => `${esc(tName(trainee(x.tid)))}: ${esc(x.why)}`).join(" · ") : "";
      return `<section class="panel cmp-cup-plan"><div class="row-wrap"><h3>This cup's plan</h3><button type="button" class="btn" id="cmpPlanCup"${running ? " disabled" : ""}>${running ? "Planning…" : "Plan the whole cup"}</button>${prog}</div>
        <div class="table-wrap"><table class="plan"><thead><tr><th>Ace</th><th>Deck</th><th>Parent 1</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        ${last ? `<p class="mini warn">${last}${cupRun.stopped ? ` · stopped: ${esc(cupRun.stopped)}` : ""}</p>` : cupRun && cupRun.stopped && cupRun.cup === c.cup ? `<p class="mini warn">Stopped: ${esc(cupRun.stopped)}.</p>` : ""}
        <p class="mini">One press finds each ace's best deck, then her Parent 1 (a new one to train for each ace, from your veteran and a borrowed grandparent, unless you set her to least training or your veteran in Parents), one ace after another; it takes a few minutes per ace. Leave this page open; you can read other pages meanwhile, but don't change the cup or the ace until it's done. Results are saved per ace.</p></section>`;
    }

    // Best first, among families that can reach the affinity minimum (all, when none can).
    // The 250 affinity minimum is a warning, not a filter: the best for the ace comes first even
    // when her family falls short, and the plan says by how much.
    const reaching = (list) => list;
    async function planParents(c, p, a, v) {
      const t = trainee(a.tid), who = tName(t), style = styleOf(a), d = deckOf(c, a), prefs = freshOf(d);
      const rel = ctx.aceSkills({ preset: p, style });
      if (!rel) throw new Error("The race's skill values didn't load. Try again.");
      const vetsAll = ctx.veterans().list, umas = [...ctx.myUmas()];
      const skillPlan=ctx.skillPlan?ctx.skillPlan():null;
      const x = CP.context({ ace: { cid: t.cid, tid: t.id }, race: { preset: p, style }, rel, offers: v.offers, build: ctx.build(p), gaps: gapsOf(d), stats: d && d.predicted && d.predicted.stats || null, prio: prioOf(d, p), skillPlan });
      await stage(`${who}: your veterans as Parent 1…`, 0.2);
      // Parent 2 goes first: the rental in the family table, else the best rental you pasted
      // (by what she brings the ace on her own), else the stand-in the uma.moe search asks for.
      const fam0 = ctx.family(), inTable = fam0 && fam0.p2 && fam0.p2.cid && fam0.p2.rental ? { parent: fam0.p2, parents: [fam0.g21, fam0.g22], friend: fam0.p2.rental } : null;
      const pasted = !inTable && ctx.rentals ? CP.bestRentals(x, ctx.rentals() || []) : [];
      const firstRental = inTable || (pasted[0] ? pasted[0].r : null);
      const rentalFirst = firstRental ? { r: firstRental, from: inTable ? "table" : "pasted", of: pasted.length } : null;
      const vets = CP.rankVets(x, vetsAll, firstRental);
      // The new parent you planned, trained and imported: she's Parent 1 now, with her real sparks.
      const made = prefs.setup !== "A" ? CP.trainedParent(plansOf(prefs), vetsAll) : null;
      const trained = made && prefs.useTrained !== false ? CP.rankVets(x, [made])[0] || null : null;
      let fresh = [];
      if (prefs.setup !== "A" && !trained) {
        await stage(`${who}: the best new Parent 1 from My umas…`, 0.4);
        const pdeck = ctx.deck(p, style, null, PLAN_RACES,{parentTargets:x.rel.targets});
        // The grandparent you borrowed (entered under the grandparent search), per new parent.
        const gps = gpRentals(prefs), picks = {};
        Object.keys(prefs.picks).forEach((k) => { picks[k] = Object.assign({}, prefs.picks[k], gps[k] ? { rental: gps[k].friend } : {}); });
        // Optional: only umas A or better in the ace's running style (her pink can land there).
        const pool = prefs.styleMatch ? umas.filter((id) => { const u = trainee(id); return u && ["S", "A"].includes((u.apt || [])[STYLE_APT[style]]); }) : umas;
        fresh = CP.rankFresh(x, vetsAll, pool, pdeck.offers, { parentMode: "rental", picks, rentals: Object.values(gps) });
        if(skillPlan && ctx.parentLearning) {
          const shortlist=fresh.slice(0,4);const chosen=fresh.find(f=>+f.t.id===+prefs.tid);if(chosen && !shortlist.includes(chosen))shortlist.push(chosen);
          const plans={},checkedPicks=Object.assign({},picks);
          for(const f of shortlist) {
            await stage(`Checking ${tName(f.t)}'s skill budget at SS…`,0.5);
            const deck=ctx.deck(p,style,f.t.id,0,{parentTargets:x.rel.targets}),start=CP.trainingStart(x,f),prediction=ctx.simulate(p,f.t.id,deck.cards,0,start);
            plans[f.t.id]={offers:deck.offers,learning:ctx.parentLearning(p,f.t,deck,0,CP.trainingFamily(f.parents),prediction,x.rel.targets)};
            checkedPicks[f.t.id]=Object.assign({},picks[f.t.id],{veteran:f.parents[0].id});
          }
          fresh=CP.rankFresh(x,vetsAll,shortlist.map(f=>f.t.id),pdeck.offers,{parentMode:"rental",picks:checkedPicks,rentals:Object.values(gps),plans});
        }
      }
      // The ace's family affinity each choice can reach once you borrow (cm-plan.js outlook).
      vets.concat(fresh).forEach((y) => { y.aff = CP.outlook(x, y.f, vetsAll); });
      const family = ctx.family(), selected = family.p1;
      let chosenVet = reaching(vets)[0] || null, chosenFresh = fresh.find((f) => +f.t.id === +prefs.tid) || reaching(fresh)[0] || null;
      // A Parent 1 you chose in the family table wins over the suggestion.
      if (selected && selected.cid && !selected.planned) {
        if (selected.fresh) chosenFresh = fresh.find((z) => z.t.id === selected.tid) || chosenFresh;
        else if (selected.vet != null) chosenVet = vets.find((z) => z.v.id === selected.vet) || chosenVet;
        else if (selected.manual || selected.green || selected.blue[1] || selected.pink[1] || selected.white.length) chosenVet = CP.rankVets(x, [{ id: "manual", cid: selected.cid, tid: selected.tid, self: selected, parents: [family.g11, family.g12] }], firstRental)[0] || chosenVet;
      }
      if (trained) chosenVet = firstRental ? CP.rankVets(x, [made], firstRental)[0] || trained : trained;
      // Least training: a new parent only when she'd beat your best veteran by NEW_MARGIN (or
      // when no veteran can be Parent 1).
      const useFresh = prefs.setup !== "A" && !trained && !!chosenFresh && (prefs.setup === "B" || !chosenVet || chosenFresh.value > chosenVet.value * (1 + NEW_MARGIN));
      if (useFresh && chosenFresh.vetOptions) chosenFresh.vetOptions.forEach((y) => { y.aff = CP.outlook(x, y.f, vetsAll); });
      let train = null;
      if (useFresh) {
        train = await trainPlan(p, style, x, chosenFresh, vetsAll, who, ctx.parentDeck(chosenFresh.t.id));
        chosenFresh = train.f;
        const at = fresh.findIndex((y) => y.t.id === chosenFresh.t.id); if (at !== -1) fresh[at] = chosenFresh;
      }
      const p1 = useFresh ? chosenFresh : chosenVet;
      if (p1 && !p1.aff) p1.aff = CP.outlook(x, p1.f, vetsAll);
      if (p1 && !(p1.kind === "vet" && p1.v.id === "manual")) ctx.planFamily(p1, train, selected && selected.cid && !selected.planned);
      // Remember the parent you'll train (and when), so a later import finds her.
      if (useFresh) {
        const plan = prefs.plan, vet = train.f.parents[0].cid;
        const gpPick = (prefs.picks[train.f.t.id] || {}).gp, gp = gpPick && trainee(gpPick.tid) ? trainee(gpPick.tid).cid : null;
        prefs.plan = { tid: train.f.t.id, vet, gp, at: plan && +plan.tid === +train.f.t.id && +plan.vet === +vet && plan.at ? plan.at : new Date().toISOString() };
        // Every plan made for her stays recognisable: training an earlier one still counts.
        prefs.plans = (prefs.plans || []).filter((q) => !(+q.tid === +prefs.plan.tid && +q.vet === +prefs.plan.vet)).concat(prefs.plan).slice(-8);
      }
      // Your own pick (the family table) when your best veteran beats her by 3% or more.
      const bestVet = vets[0] || null, userPick = !!(selected && selected.cid && !selected.planned);
      const beaten = !useFresh && !trained && userPick && p1 && p1.kind === "vet" && bestVet && bestVet !== p1 && bestVet.v.id !== p1.v.id && bestVet.value > p1.value * 1.03 + 1e-9 ? { best: bestVet, by: bestVet.value - p1.value } : null;
      const kept = prefs.setup === "L" && !useFresh && !trained && chosenFresh && chosenVet ? { t: chosenFresh.t, by: chosenFresh.value / Math.max(1e-9, chosenVet.value) - 1 } : null;
      return { a, style, t, x, gaps: x.gaps, setup: prefs.setup, kept, rentalFirst, vets: vets.slice(0, 6), prio: prioOf(d, p), fresh: fresh.slice(0, 6), allVets: vets.slice(0, 8), vetsHidden: vets.hidden || [], beaten, useFresh, train, p1, trained: !!trained, made, userChoice: !!(selected && selected.cid && !selected.planned) };
    }

    // Her part of the plan, for the new parent f0 and a deck: in the order it depends on, her
    // races → her deck (mine: yours from ③, else the quick build) → how many races keep SS with
    // that deck → (the quick build only) the deck again for the races she keeps, and the count
    // again → Training Focus. train.base keeps f0, so the plan can be redone with another deck.
    async function trainPlan(p, style, x, f0, vetsAll, who, mine) {
      let f = f0;
      const races = CP.racePlan(f, vetsAll);
      let her = mine ? Object.assign(ctx.deckWith(p, style, f.t.id, races.extraRaces, mine), { source: "yours" }) : Object.assign(ctx.deck(p, style, f.t.id, races.extraRaces,{parentTargets:x.rel.targets}), { source: "quick" });
      f = Object.assign({}, f, { offers: her.offers });
      await stage(`${who}: ${tName(f.t)}'s races at SS…`, 0.7);
      const blueStart = CP.trainingStart(x, f);
      let ss = await ssCut(p, style, f.t, her.cards, races.extraRaces, "SS", vetsAll, blueStart,x.skillPlan?{x,f,deck:her}:null);
      if (!mine && ss.n < races.extraRaces) {
        await stage(`${who}: her deck for the ${plural(ss.n, "race")} she keeps…`, 0.8);
        const kept = Object.assign(ctx.deck(p, style, f.t.id, ss.n,{parentTargets:x.rel.targets}), { source: "quick" });
        if (kept.cards.map((y) => y.id).join() !== her.cards.map((y) => y.id).join()) {
          her = kept; f = Object.assign({}, f, { offers: her.offers });
          ss = await ssCut(p, style, f.t, her.cards, races.extraRaces, "SS", vetsAll, blueStart,x.skillPlan?{x,f,deck:her}:null);
        }
      }
      const checked=ss.rows.find(row=>row.n===ss.n);if(checked && checked.learning)f=Object.assign({},f,{learning:checked.learning});
      f = CP.atRaceCount(x, f, races, ss.n);
      f.aff = CP.outlook(x, f.f, vetsAll);
      // The chosen veteran's line shows the same number as the headline: with her race plan at SS.
      (f.vetOptions || []).forEach((y) => { if (y.v === f.parents[0]) y.aff = f.aff; });
      await stage(`${who}: Training Focus for ${tName(f.t)}…`, 0.9);
      // Do the ace's gaps close without her blue (step 1's whole plan)? Then her blue is a bonus
      // and Training Focus goes for SS and her skills; else for her blue's stars too.
      const covered = blueCovered({ p1: f, gaps: x.gaps, useFresh: true, train: { f } });
      const focus=await focusPick(p, style, f.t, her.cards, ss.n, ss.blueStart, covered,x.skillPlan?{x,f,deck:her}:null);
      if(focus.best.learning){f=CP.atRaceCount(x,Object.assign({},f,{learning:focus.best.learning}),races,ss.n);ss.none=f.learning.ssShare<root.UmaCmPlan.SS_SHARE;const row=ss.rows.find(y=>y.n===ss.n);if(row)Object.assign(row,{learning:f.learning,rating:f.learning.rating,hit:f.learning.ss,of:f.learning.of,stats:focus.best.stats,sp:focus.best.sp});}
      return { f, base: f0, races, deck: her, ss, agenda: CP.upTo(races, ss.n), focus };
    }

    const sameCards = (a, b) => JSON.stringify((a || []).map((y) => [+y.id, !!y.borrowed]).sort()) === JSON.stringify((b || []).map((y) => [+y.id, !!y.borrowed]).sort());
    // The deck in ③ (Find my best deck) for the parent the plan trains, when the plan doesn't use it yet.
    function otherDeck(r) {
      if (!r || !r.useFresh || !r.train || r.trained) return null;
      const mine = ctx.parentDeck(r.train.f.t.id);
      return mine && !(r.train.deck.source === "yours" && sameCards(mine, r.train.deck.cards)) ? mine : null;
    }
    // Step 3 follows ③: redo her part of the plan with ③'s deck (her G1s at SS, Training Focus,
    // the 10 skills, the sparks), without searching Parent 1 again. Her races in ② and the skills
    // in ④ follow when she's set up below.
    async function followDeck() {
      const c = st(), a = current(c);
      if (!a || job) return;
      const r = found.get(keyOf(c, a)), mine = otherDeck(r);
      if (!mine) return;
      const wasSent = sentThere(r), p = cup(c);
      await busy(`${tName(r.train.f.t)}: her plan with your deck…`, async () => {
        await ready(p);
        r.train = await trainPlan(p, r.style, r.x, r.train.base, ctx.veterans().list, tName(r.t), mine);
        r.p1 = r.train.f;
        const at = r.fresh.findIndex((y) => y.t.id === r.p1.t.id); if (at !== -1) r.fresh[at] = r.p1;
        ctx.planFamily(r.p1, r.train, r.userChoice);
        r.inputs = inputsKey(c);
        ctx.save();
      });
      if (wasSent) { sendTraining(r, null, true); ctx.keepDeckResult(); ctx.rerender(); }
    }

    // The most extra races (her plan's order) that keep her at SS. Your veterans in the scenario
    // you train in that ran next to no extra races give the ratings you really reach; the
    // simulation (her deck, Independent Training, 16 careers) gives what each race costs her; a
    // count keeps her at SS when SS_SHARE of those ratings, less that cost, still reach it.
    // Too few such veterans: the simulation alone (it leaves out inheritance, so it runs low).
    async function ssCut(p, style, t, cards, max, rank, vets, blueStart, access) {
      const rate = ctx.spRate(p, style, t.apt), uniq = PR.uniqueBonus(t.r, t.r), share = root.UmaCmPlan.SS_SHARE;
      const minimum = PR.rankThreshold(rank);
      const rating = (x) => PR.statsScore(x.stats) + Math.round((x.sp || 0) * rate) + uniq;
      const memo = new Map();
      const sim = async (k) => {
        if (!memo.has(k)) {
          await tick();
          const x = ctx.simulate(p, t.id, cards, k, blueStart), fin = x.finals || [];
          const learning=access?ctx.parentLearning(p,t,access.deck,k,CP.trainingFamily(access.f.parents),x,access.x.rel.targets):null;
          memo.set(k, { n: k, stats: x.stats, sp: x.sp, rating: learning?learning.rating:rating(x), hit: learning?learning.ss:fin.filter((y) => rating(y) >= minimum).length, of: learning?learning.of:fin.length,learning });
        }
        return memo.get(k);
      };
      const zero = await sim(0), top = await sim(max);
      const perRace = max > 0 ? Math.max(0, (zero.rating - top.rating) / max) : 0;
      const sc = ctx.scenario();
      let scen = sc, base = CP.baseline(vets, sc.id, minimum);
      if (!base) {
        // Not enough of your veterans in the coach's scenario: the one you trained in last.
        const last = (vets || []).filter((v) => v.scenario).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
        if (last && last.scenario !== sc.id) { base = CP.baseline(vets, last.scenario, minimum); if (base) scen = { id: last.scenario, name: ctx.scenarioName(last.scenario) }; }
      }
      let cut;
      if (base && !access) cut = Object.assign(CP.ssLimit(base, perRace, max, minimum), { from: "veterans", base, scen });
      else {
        const ok = (y) => (y.of ? y.hit / y.of >= share : y.rating >= minimum);
        if (ok(top)) cut = { n: max };
        else if (!ok(zero)) cut = { n: 0, none: true };
        else {
          let lo = 0, hi = max;
          while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(await sim(mid))) lo = mid; else hi = mid; }
          cut = { n: lo };
        }
        cut.from = "simulation";
      }
      await sim(cut.n);
      return Object.assign(cut, { rank, perRace, rows: [...memo.values()].sort((a, b) => a.n - b.n), simScen: sc, blueStart });
    }

    // Independent Training's Training Focus: her run (her deck, her extra G1s) simulated with each,
    // 16 careers; the one with the most runs at SS, then the higher average rating (the simulation
    // leaves out inheritance, so it often reaches SS in none: rating is the closest measure), then
    // the better chance her blue spark comes out 2★ or more.
    const FOCUS = [["balanced", "Balanced"], ["stamina", "Stamina"], ["sprint", "Sprint"]];
    async function focusPick(p, style, t, cards, n, blueStart, covered = true,access) {
      const rate = ctx.spRate(p, style, t.apt), uniq = PR.uniqueBonus(t.r, t.r), minimum = PR.rankThreshold("SS");
      const rating = (x) => PR.statsScore(x.stats) + Math.round((x.sp || 0) * rate) + uniq;
      const rows = [];
      for (const [k, label] of FOCUS) {
        await tick();
        const x = ctx.simulate(p, t.id, cards, n, blueStart, k), fin = x.finals || [];
        // Her blue's chance of 2★ or better (the stat is random; stars by that stat's value).
        const over = fin.length ? fin.reduce((m, y) => m + blue2(y.stats), 0) / fin.length : blue2(x.stats);
        const learning=access?ctx.parentLearning(p,t,access.deck,n,CP.trainingFamily(access.f.parents),x,access.x.rel.targets):null;
        rows.push({ k, label, stats: x.stats, sp: x.sp, rating: learning?learning.rating:rating(x), hit: learning?learning.ss:fin.filter((y) => rating(y) >= minimum).length, of: learning?learning.of:fin.length, over,learning });
      }
      // Gaps covered: the most SS runs, then the highest rating (skills). A gap left: her blue's
      // 2★+ chance comes before rating, since it's the only part of her that could still help it.
      const best = rows.slice().sort((a, b) => b.hit - a.hit || (covered ? b.rating - a.rating || b.over - a.over : b.over - a.over || b.rating - a.rating))[0];
      return { rows, best, covered };
    }

    // The uma.moe search for the ace's Parent 2, with this Parent 1 (her G1s as the legacy).
    // Her blue goes to the biggest gap left after her family and the grandparent you'll borrow
    // (bluePlan), so the two searches don't chase the same stat when one 3★ would close it.
    // Her blues follow the plan (bluePlan) unless you pick a stat yourself.
    function parent2Search(r, prefs) {
      const saddles = CP.saddlesOf(r.useFresh ? r.train.f : r.p1), plan = planFor(r);
      const auto = !prefs || prefs.blue == null || prefs.blue === "auto";
      const rows = auto && plan && plan.picks.some((p) => p.key.startsWith("p2")) ? blueRows(plan, ["p2", "p2a", "p2b"]) : null;
      return CP.rentalSearch(r.x, r.p1, Object.assign({}, prefs || {}, { saddles, blueRows: rows }));
    }
    // The uma.moe search for the grandparent: the new parent is the target, your veteran the legacy.
    const grandparentSearch = (r, prefs) => {
      const plan = planFor(r), gp = plan && plan.picks.find((p) => p.key === "gp");
      const auto = !prefs || prefs.blue == null || prefs.blue === "auto";
      return CP.trainingRentalSearch(r.x, r.train.f, Object.assign({}, prefs || {}, auto && gp ? { blueRows: { main: [gp.i, gp.stars], line: [] } } : {}));
    };

    // ---------- CM & decks: the cup and your team ----------
    // Her stamina need for this track and style (the debuff skills you pick, none on Sprint), from the race
    // simulator; redrawn once it's worked out.
    let staminaWait = null;
    function staminaLine() {
      const html = ctx.staminaSummary(() => { if (staminaWait) { staminaWait = null; ctx.rerender(); } });
      if (!html) return "";
      staminaWait = /Calculating/.test(html) ? true : null;
      return `<p class="mini cmp-stamina" role="status">Her stamina check: ${html}</p>`;
    }
    // The bar's pieces: the cup picker, your aces as chips, the ace picker when open, and her
    // stamina check.
    function teamParts() {
      const c = st();
      aces(c);
      ctx.sync();
      const p = cup(c), list = aces(c), selected = current(c);
      const mine = [...ctx.myUmas()].map(trainee).filter(Boolean).sort((a, b) => a.n.localeCompare(b.n) || a.t.localeCompare(b.t));
      const groups = [["Now and next on Global", P.list.filter(x => x.kind === "cm" && x.global.end >= ctx.today && !x.global.est)], ["Later Champions Meetings (Global dates estimated)", P.list.filter(x => x.kind === "cm" && x.global.est)], ["League of Heroes (JP so far, Global dates estimated)", P.list.filter(x => x.kind === "loh")], ["Past Global Champions Meetings", P.list.filter(x => x.kind === "cm" && x.global.end < ctx.today).reverse()]];
      const cupOpts = groups.filter(([, xs]) => xs.length).map(([label, xs]) => `<optgroup label="${esc(label)}">${xs.map(x => `<option value="${x.id}"${x.id === c.cup ? " selected" : ""}>${esc(ctx.cupLabel(x))}</option>`).join("")}</optgroup>`).join("");
      const chips = list.map((a, i) => `<div class="chip cmp-ace-chip${selected && a.tid === selected.tid ? " active" : ""}">
        <button type="button" class="linkish cmp-ace-name" data-cmp-sel="${a.tid}" aria-pressed="${!!selected && a.tid === selected.tid}">${esc(tName(trainee(a.tid)))}<span class="cmp-ace-style">${STYLE_LABEL[styleOf(a)]}</span></button>
        <button type="button" class="linkish icon-btn" data-cmp-edit="${i}" aria-label="Change ${esc(tName(trainee(a.tid)))}" title="Change" aria-expanded="${editAce === i}">✎</button>
        <button type="button" class="linkish icon-btn" data-cmp-ace-remove="${i}" aria-label="Remove ${esc(tName(trainee(a.tid)))}" title="Remove">✕</button></div>`).join("");
      let editor = "";
      if (editAce != null && editAce <= list.length) {
        const a = list[editAce], t = trainee(a && a.tid);
        editor = `<div class="row-wrap cmp-ace-pick"><label class="field grow"><span>${t ? "Ace" : "Add an ace"}</span><select data-cmp-ace="${editAce}"><option value="">Pick an uma…</option>${mine.map((m) => `<option value="${m.id}"${t && m.id === t.id ? " selected" : ""}>${esc(m.n + " [" + m.t + "]")}</option>`).join("")}</select></label>
          <button type="button" class="btn ghost small" id="cmpAceDone">Done</button></div>`;
      }
      const team = ctx.pullTeam(p).filter((m) => ctx.myUmas().has(+m.tid));
      return {
        cup: `<select id="cmpCup" aria-label="Champions Meeting or League of Heroes">${cupOpts}</select>`,
        chips: `<div class="row-wrap cmp-chips" aria-label="Your team"><span class="cm-bar-label" title="Up to ${MAX_ACES}. Pick one: the deck, skills and parents are for her.">Team</span>${chips}${list.length < MAX_ACES ? `<button type="button" class="btn ghost small" id="cmpAddAce"${mine.length ? "" : " disabled"}>+ Add an ace</button>` : ""}${team.length ? `<button type="button" class="linkish" id="cmpTeam">Use my Pull planner team</button>` : ""}</div>`,
        editor,
        extra: `${c.teamFrom && c.teamFrom[c.cup] && P.list.find((q) => q.id === c.teamFrom[c.cup]) ? `<p class="mini">This cup's team started as ${esc(P.list.find((q) => q.id === c.teamFrom[c.cup]).name)}'s (the last cup on this track). Changes here stay with this cup.</p>` : ""}${selected && ctx.staminaSummary ? staminaLine() : ""}
        ${!mine.length ? `<p class="mini">Your team comes from My umas: tick them in the Trainees tab, or import your umaextractor export in <button type="button" class="linkish" data-goto-tab="data">Import &amp; backup</button>.</p>` : ""}`,
      };
    }
    // The Team maker sub-tab.
    function makerPaneHTML() {
      const c = st();
      return TM ? makerHTML(c, cup(c)) : `<section class="panel"><p class="mini">The team maker didn't load. Refresh the page.</p></section>`;
    }

    // ---------- Team maker: the best team for this cup from umas you list ----------
    // c.maker: { pool: [{ tid, styles: [style], fixed }], open: { key: bool } }. Styles left
    // empty mean her A/S styles (team-maker.js).
    const TM = root.UmaTeamMaker;
    function maker(c) {
      if (!c.maker) c.maker = { pool: [], open: {} };
      if (!Array.isArray(c.maker.pool)) c.maker.pool = [];
      if (!c.maker.open) c.maker.open = {};
      c.maker.pool = c.maker.pool.filter((m) => trainee(m.tid));
      return c.maker;
    }
    const makerOpts = () => ({ D, UV: root.UmaUmaValues || null, k: MAX_ACES });
    const HOW = { measured: "her unique raced here in this style", estimated: "unique from her other styles' runs here", aptitude: "not raced here: aptitudes only", grades: "no values for this cup: aptitude grades" };
    const fmtL = (v) => (v >= 0 ? "+" : "") + v.toFixed(2);
    function makerHTML(c, p) {
      if (!TM) return "";
      const m = maker(c), open = (k) => (m.open[k] ? " open" : "");
      const mineIds = ctx.myUmas(), glob = new Set(ctx.chars());
      const all = D.DATA.trainees.filter((t) => glob.has(t.cid) && (D.onGlobal ? D.onGlobal(t) : !!t.en)).sort((a, b) => a.n.localeCompare(b.n) || a.t.localeCompare(b.t));
      const inPool = new Set(m.pool.map((x) => +x.tid));
      const opt = (t) => `<option value="${t.id}">${esc(tName(t))}</option>`;
      const yours = all.filter((t) => mineIds.has(t.id) && !inPool.has(t.id)), others = all.filter((t) => !mineIds.has(t.id) && !inPool.has(t.id));
      const rows = m.pool.map((x, i) => {
        const t = trainee(x.tid), def = TM.goodStyles(t), on = x.styles && x.styles.length ? x.styles : def;
        return `<tr><td>${esc(tName(t))}${mineIds.has(t.id) ? "" : ' <span class="mini">(not in My umas)</span>'}</td>
          <td><div class="row-wrap">${TM.stylesOf(t).map((st) => `<label class="chip-toggle" title="${STYLE_LABEL[st]}: ${t.apt[STYLE_APT[st]]}${st === "Oonige" ? " (her Front Runner grade; she needs the Runaway skill)" : ""}"><input type="checkbox" data-tm-style="${i},${st}"${on.includes(st) ? " checked" : ""}> ${STYLE_LABEL[st]} <span class="mini">${t.apt[STYLE_APT[st]]}</span></label>`).join("")}</div></td>
          <td><label class="chip-toggle"><input type="checkbox" data-tm-fixed="${i}"${x.fixed ? " checked" : ""}> Fixed</label></td>
          <td><button type="button" class="linkish" data-tm-del="${i}" aria-label="Remove ${esc(tName(t))}">✕</button></td></tr>`;
      }).join("");
      const r = m.pool.length ? TM.best(p, m.pool, makerOpts()) : null;
      const pick = (x) => `${esc(tName(trainee(x.tid)))} · ${STYLE_LABEL[x.style]}`;
      const result = r && r.team.length ? `<div class="table-wrap"><table class="plan"><thead><tr><th>Pick</th><th class="num">L</th><th>Value from</th></tr></thead><tbody>${r.team.map((x) => `<tr><td><b>${pick(x)}</b>${x.fixed ? ' <span class="mini">fixed</span>' : ""}</td><td class="num">${fmtL(x.v)}</td><td class="mini">${HOW[x.how]}${x.asFront ? " (Front Runner's: the one-runner simulator can't value a Runaway)" : ""}</td></tr>`).join("")}</tbody></table></div>
          <p class="mini">Team total <b>${fmtL(r.total)} L</b>${r.repeats ? ` · <span class="warn">${r.repeats === 1 ? "two run one style" : "repeated styles"}: no other pick fits, and they'll fight for one spot</span>` : " · every pick in its own style"}.${r.alts.length ? ` Next best for each slot: ${r.alts.map((a) => `${pick(a)} for ${esc(tName(trainee(a.out)))} (${fmtL(-a.loss)} L)`).join("; ")}.` : ""}</p>
          <div class="row-wrap"><button type="button" class="btn small" id="tmUse">Use this team</button>${r.team.some((x) => !mineIds.has(+x.tid)) ? '<span class="mini warn">Not all are in My umas yet.</span>' : ""}</div>` : "";
      return `<section class="panel cmp-maker" id="cm-maker"><h3>Team maker <span class="mini">· the best ${MAX_ACES} for ${esc(p.name)} from umas you list${m.pool.length ? ` (${m.pool.length} in the pool)` : ""}</span></h3>
        <p class="mini">List umas, tick the styles each may run (her A/S styles to start) and pin any as <b>Fixed</b>. For ${esc(p.name)} it keeps every fixed uma and fills the rest with the most lengths in all, no two in one style unless nothing else fits, and never two outfits of one character. Runaway (for the umas who can learn it) counts as its own style: she runs ahead of the Front Runners instead of fighting them for one spot. Worth is what she brings herself: her own unique raced on this cup in that style plus her surface, distance and style aptitudes against A (as the Pull planner's teams use it). Her deck, stats and skills aren't in it: those come from her deck below.</p>
        <div class="row-wrap"><label class="field grow"><span>Add an uma</span><select id="tmAdd"><option value="">Pick an uma…</option>${yours.length ? `<optgroup label="My umas">${yours.map(opt).join("")}</optgroup>` : ""}<optgroup label="Others on Global">${others.map(opt).join("")}</optgroup></select></label>
          ${yours.length ? `<button type="button" class="btn ghost small" id="tmAddMine">Add all My umas (${yours.length})</button>` : ""}${m.pool.length ? '<button type="button" class="btn ghost small" id="tmClear">Clear the pool</button>' : ""}</div>
        ${rows ? `<div class="table-wrap"><table class="plan"><thead><tr><th>Uma</th><th>Styles she may run</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
        ${r && r.problems.length ? `<p class="mini warn">${r.problems.map(esc).join(" ")}</p>` : ""}
        ${result}
        ${m.pool.length ? everyCupHTML(c, m) : ""}
      </section>`;
    }
    // Step 2: the best team for every cup ahead from the same pool.
    function everyCupHTML(c, m) {
      const list = P.list.filter((x) => x.global.end >= ctx.today).sort((a, b) => a.global.start.localeCompare(b.global.start));
      if (!m.open.every) return `<details data-tm-open="every"><summary><b>Every cup ahead</b> from this pool (${list.length})</summary></details>`;
      const e = TM.everyCup(list, m.pool, makerOpts());
      const counts = Object.entries(e.count).sort((a, b) => b[1] - a[1]);
      return `<details data-tm-open="every" open><summary><b>Every cup ahead</b> from this pool (${list.length})</summary>
        <p class="mini">In the most teams: ${counts.map(([tid, n]) => `${esc(tName(trainee(tid)))} ${n}`).join(" · ")}${m.pool.filter((x) => !e.count[x.tid]).length ? ` · never picked: ${m.pool.filter((x) => !e.count[x.tid]).map((x) => esc(tName(trainee(x.tid)))).join(", ")}` : ""}.</p>
        <div class="table-wrap"><table class="plan"><thead><tr><th>Cup</th><th>Best team</th><th class="num">L</th><th></th></tr></thead><tbody>${e.rows.map(({ cup: q, r }) => `<tr${q.id === c.cup ? ' class="cur"' : ""}><td>${esc(ctx.cupLabel(q))}<div class="mini">${esc(q.course.track)} ${q.course.distance}m ${esc(q.course.surface)}</div></td><td class="mini">${r.team.map((x) => `${esc(tName(trainee(x.tid)))} · ${STYLE_LABEL[x.style]}`).join("<br>")}${r.repeats ? ' <span class="warn">(style repeated)</span>' : ""}</td><td class="num">${r.team.length ? fmtL(r.total) : ""}</td><td>${r.team.length ? `<button type="button" class="linkish" data-tm-use="${q.id}">Use</button>` : ""}</td></tr>`).join("")}</tbody></table></div>
        <p class="mini"><b>Use</b> sets that cup's team (and opens it).</p></details>`;
    }

    // ---------- Parents ----------
    function renderParents(body) {
      const c = st();
      aces(c);
      ctx.sync();
      const a = current(c), p = cup(c), d = a ? deckOf(c, a) : null;
      const r = a ? found.get(keyOf(c, a)) : null;
      const prog = job ? `<div class="row-wrap" role="status"><span class="progress"><i style="width:${Math.round(job.f * 100)}%"></i></span><span class="mini">${esc(job.stage)}</span></div>` : "";
      const panel = (key, title, html) => `<section class="panel cmp-step" id="cm-${key}"><h3>${title}</h3>${html}</section>`;
      // Parents are planned for your full team's track (Medium & Long); a meta-uma track still
      // shows the spark guide and stepper with a non-blocking note.
      if (!c.parentsAnyway) c.parentsAnyway = {};
      const planned = !ctx.parentsPlanned || ctx.parentsPlanned(p) || c.parentsAnyway[p.id];
      const skipped = !planned ? `<p class="mini">Note: Pull planner treats ${esc(ctx.trackLabel ? ctx.trackLabel(p) : "this track")} as one meta uma, so parent planning is optional — you can still use the spark guide and steps below.</p>` : "";
      // The six steps as a stepper: one showing; the ones that need Parent 1 first are locked
      // until she's found (their reason on the chip). Every step is drawn, so links into one work.
      // The ace's pipeline, in order; your veterans' tools (Tachyon's lab, grades, cleanout, general
      // grandparents) are their own page (Veterans, under My Data).
      const STEPS = [["gaps", "Targets & gaps", () => gapsHTML(c, a, d, r)], ["p1", "Parent 1", () => rentalFirstNote() + p1HTML(c, a, d, r) + prog],
        ["training", "Train Parent 1", () => trainHTML(c, a, d, r), "Find Parent 1 first"], ["p2", "Parent 2 (rental)", () => p2HTML(c, a, d, r), "Find Parent 1 first"],
        ["check", "Final family", () => checkHTML(r) + startHTML(c, a, d, r), "Find Parent 1 first"]];
      const locked = (s) => !!(s[3] && !(r && r.p1));
      // A step is done once what it makes exists: her prediction, Parent 1, Parent 1 trained,
      // a real Parent 2, the family at the affinity minimum.
      const fam0 = ctx.family() || {};
      const done = { gaps: !!(d && d.predicted), p1: !!(r && r.p1), training: !!(r && r.trained), p2: !!(fam0.p2 && fam0.p2.cid && !fam0.p2.standIn), check: !!(r && r.p1 && r.p1.aff && r.p1.aff.total >= MIN_AFFINITY) };
      const LOCK = (root.UmaUI && root.UmaUI.ICON.lock) || "&#128274;";
      const saved = ctx.parentsStep && ctx.parentsStep(), on = STEPS.find((s) => s[0] === saved && !locked(s)) ? saved : "gaps";
      const steps = a ? `<nav class="stepper" aria-label="Parent steps">${STEPS.map((s, i) => `<button type="button" class="step${locked(s) ? " locked" : ""}${done[s[0]] ? " done" : ""}" data-step-go="${s[0]}" aria-current="${s[0] === on ? "step" : "false"}"${locked(s) ? ` aria-disabled="true" data-tip="${s[3]}" aria-label="${s[1]}: ${s[3].toLowerCase()}"` : done[s[0]] ? ` aria-label="${s[1]}: done"` : ""}><span class="step-n">${done[s[0]] ? "✓" : i + 1}</span><span class="step-l">${s[1]}</span>${locked(s) ? `<span class="step-lock">${LOCK}</span>` : ""}</button>`).join("")}</nav>`
        + STEPS.map((s, i) => `<section class="panel cmp-step" id="cm-${s[0]}" data-step-pane="${s[0]}"${s[0] === on ? "" : " hidden"}><h3>${i + 1} · ${s[1]}</h3>${locked(s) ? `<p class="mini">${s[3]}.</p>` : s[2]()}</section>`).join("") : "";
      body.innerHTML = `<div class="cm cmp">
        <section class="panel"><h2>Parents${a ? " for " + esc(tName(trainee(a.tid))) : ""}</h2>
          <p class="mini">${esc(p.name)} · ${a ? STYLE_LABEL[styleOf(a)] : "no ace yet"}. Fill her gaps with blue sparks, make Parent 1 with a borrowed grandparent, borrow Parent 2, reach ${MIN_AFFINITY}+ affinity.</p>
          <p class="mini">${r && r.x.skillPlan ? `White targets follow the ace's source-checked purchases · ${r.x.skillPlan.model}${r.jointPasses ? ` · ${r.jointPasses} planning passes` : ""}. ${r.jointConverged===false ? "Targets shifted in the final check; find them again to compare another pass." : ""}` : "Find parents checks the ace's skill sources, then plans the white hints her purchases need."}</p>
          ${skipped}
          ${labOn() && a && !c.labNoteOff ? `<p class="mini cmp-lab-note"><b>${LAB.name}:</b> ${esc(labWhen())}. <button type="button" class="linkish" data-goto-tab="veterans">Where your reports go →</button> <button type="button" class="linkish" data-cmp-labnote-off aria-label="Hide this note">✕</button></p>` : ""}
          <div class="row-wrap cmp-chips" aria-label="Your team">${aces(c).filter((x) => trainee(x.tid)).map((x) => `<button type="button" class="chip${a && x.tid === a.tid ? " active" : ""}" data-cmp-sel="${x.tid}" aria-pressed="${!!a && x.tid === a.tid}">${esc(tName(trainee(x.tid)))}</button>`).join("")}<button type="button" class="linkish" data-goto-tab="cm">${a ? "Team and decks in CM & decks" : "Pick your team in CM & decks"} →</button></div>
        </section>
        ${steps}
        <details class="panel" id="cm-family" data-cmp-open="family-tools"${opened["family-tools"] ? " open" : ""}><summary><b>Family table</b> · enter and compare a family by hand</summary>${ctx.familyHTML()}</details>
        ${howHTML()}
      </div>`;
      if (job) body.querySelectorAll("button, select, input, textarea").forEach((el) => { el.disabled = true; });
      body.querySelectorAll("details[data-cmp-open]").forEach((el) => {
        if (opened[el.dataset.cmpOpen] != null) el.open = opened[el.dataset.cmpOpen];
        el.addEventListener("toggle", () => { if (el.isConnected) opened[el.dataset.cmpOpen] = el.open; });
      });
    }

    // ① The blue sparks that fill her gaps, and roughly how many stars cover each.
    // A 3★ blue on a parent gives about 50 over the run, on a grandparent about as much at typical affinity (family.js:
    // the start bonus plus both inspirations at a typical affinity).

    // Her gaps, what her family's blues already give against them (her veteran, the grandparent
    // once you enter her, Parent 1 once she's trained), and the blue still to find.
    function gapsHTML(c, a, d, r) {
      const pred = d.predicted;
      const guide = sparksGuideHTML(c, a, d, r);
      if (!pred) return `${guide}<p class="mini">CM &amp; decks hasn't predicted her deck yet — build it to see exact stat gaps and filter out white skills your deck already gives. <button type="button" class="btn small" data-goto-tab="cm">Build her deck in CM &amp; decks</button></p>`;
      const gaps = gapsOf(d), give = r && r.p1 && r.p1.s ? r.p1.s.blueKnown || r.p1.s.blueStats || null : null;
      const fromOf = (i) => (Array.isArray(pred.from) && pred.from[i] != null ? pred.from[i] : pred.target[i]);
      const left = gaps.map((g, i) => Math.max(0, Math.round(g - (give ? give[i] || 0 : 0))));
      const plan = r && r.p1 ? bluePlan(Object.assign({}, r, { gaps })) : { picks: [], after: left, text: "", closed: !left.some(Boolean) }, after = plan.after;
      const rows = F.STAT_LABELS.map((l, i) => {
        const g = gaps[i], picks = plan.picks.filter((p) => p.i === i);
        return `<tr${left[i] ? "" : ' class="cmp-cut"'}><td>${l}</td><td class="num">${fromOf(i) < pred.target[i] ? fromOf(i) + "–" + pred.target[i] : pred.target[i]}</td><td class="num">${pred.stats[i]}</td><td class="num"><span class="gap-pill ${g ? (g > 50 ? "bad" : "warn") : "good"}">${g ? "−" + g : pred.stats[i] < pred.target[i] ? "in range" : "+" + (pred.stats[i] - pred.target[i])}</span></td>${give ? `<td class="num">${give[i] >= 1 ? "+" + fmtN(give[i]) : "—"}</td>` : ""}<td>${picks.length ? picks.map((p) => `${esc(p.who)} ~+${fmtN(p.add)}`).join("<br>") : "—"}</td><td class="num ${after[i] > ROLL ? "short" : ""}">${after[i] > ROLL ? "−" + after[i] : after[i] ? `≈ ✓ <span class="mini">(−${after[i]})</span>` : g ? "✓" : "—"}</td></tr>`;
      }).join("");
      const who = r && r.p1 ? familyWho(r) : "";
      const bonus = ctx.courseBonus ? ctx.courseBonus(cup(c), styleOf(a), Object.fromEntries(F.STAT_LABELS.map((l, i) => [["speed", "stamina", "power", "guts", "wit"][i], pred.target[i]]))) : "";
      return (ctx.staminaSummary ? staminaLine() : "") + bonus + `<div class="table-wrap"><table class="plan cmp-gaps"><thead><tr><th>Stat</th><th class="num">Target</th><th class="num">Predicted</th><th class="num">Gap</th>${give ? '<th class="num">Her family gives</th>' : ""}<th>Blue you can still pick</th><th class="num">Still short</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="mini">${plan.picks.length ? `<b>${plan.exact ? "✓ These close every gap" : plan.closed ? "✓ These close every gap (≈: within one inspiration roll)" : "Closes the most it can"}:</b> ${plan.text}.${plan.closed ? "" : ` Still short after them: ${after.map((v, i) => v > ROLL ? F.STAT_LABELS[i] + " −" + v : "").filter(Boolean).join(", ")}; a stronger deck in CM &amp; decks or lower targets would close the rest.`}` : gaps.some(Boolean) && after.some((v) => v > ROLL) ? "<b>No blue left to pick</b>: every borrowed slot is filled." : gaps.some(Boolean) ? "<b>✓ Her family closes every gap.</b>" : "<b>No gaps</b>: blues go to her key stats."} ${give ? `Her family: ${esc(who)}. ` : "Find Parent 1 to see what her family covers. "}Only the umas you borrow have a blue you choose (one each); the parent you train gets a random stat.</p>${guide}`;
    }
    let skillFetchCup = null;
    function aceSparkContext(c, a, d, r) {
      if (r && r.x) return r.x;
      const p = cup(c), t = trainee(a.tid), style = styleOf(a);
      if (!p || !t) return null;
      const rel = ctx.aceSkills ? ctx.aceSkills({ preset: p, style }) : null;
      if (!rel) {
        if (ctx.ensureSkills && skillFetchCup !== p.id) {
          skillFetchCup = p.id;
          ctx.ensureSkills([p.id]).then(() => { if (skillFetchCup === p.id) ctx.rerender(); }, () => {});
        }
        return null;
      }
      const v = view(c, a);
      return CP.context({
        ace: { cid: t.cid, tid: t.id, apt: t.apt },
        race: { preset: p, style },
        rel,
        offers: v ? v.offers : null,
        build: ctx.build(p),
        gaps: gapsOf(d),
        stats: d && d.predicted && d.predicted.stats || null,
        prio: prioOf(d, p),
        skillPlan: ctx.skillPlan ? ctx.skillPlan() : null,
      });
    }
    // Clear spark targets for the ace in this CM (Blue, Pink, Green, White), available immediately
    // before Find Parent 1 or even before her racing deck is built.
    function sparksGuideHTML(c, a, d, r) {
      const p = cup(c), t = trainee(a.tid), style = styleOf(a);
      if (!p || !t) return "";
      const x = aceSparkContext(c, a, d, r);
      const w = x ? CP.want(x) : null;
      const gaps = gapsOf(d);
      const plan = r && r.p1 ? planFor(r) : null;
      let blueText;
      if (plan && plan.picks.length) {
        blueText = `<b>Borrow ${esc(plan.text)}</b>${plan.closed ? " (covers her gaps)" : ""}. The parent you train gets a random stat (1 in 5), so aim for <b>600+</b> (55% 2★+) or <b>1100+</b> (80% 2★+, 10% 3★).`;
      } else if (gaps && gaps.some(Boolean)) {
        const ord = prioOf(d, p), top = gaps.map((g, i) => [g, i]).filter(([g]) => g > 0).sort((a, b) => ord.indexOf(a[1]) - ord.indexOf(b[1])).map(([g, i]) => `<b>${F.STAT_LABELS[i]}</b> (−${g})`);
        blueText = `Borrow blues for her gaps, in her stat priority: ${top.join(", ")}. On a parent you train, the stat rolls randomly (1 in 5) — push stats to <b>600+</b> / <b>1100+</b> for 2★–3★ odds.`;
      } else if (w && w.blue.length) {
        blueText = `<b>${w.blue.map((b) => esc(b.label)).join(" or ")}</b> (her build's key stats${d.predicted ? ", no stat gaps left" : "; build her racing deck in CM & decks for exact gaps"}). A trained parent's blue stat rolls randomly (1 in 5).`;
      } else {
        blueText = `Build her racing deck in CM &amp; decks to see exact stat gaps; trained parents roll a random stat (aim for <b>600+</b> / <b>1100+</b> for 2★–3★).`;
      }
      const apt = t.apt || [];
      const pinks = w ? w.pink : F.aptTargets(p.course, style).filter((n) => apt[n.i] && "GFEDCBAS".indexOf(apt[n.i]) < "GFEDCBAS".indexOf(n.target)).map((n) => Object.assign(n, { label: F.APT_LABELS[n.i], grade: apt[n.i] }));
      const pinkText = pinks.length
        ? pinks.map((pk) => `<b>${esc(pk.label)}</b> (${pk.grade} → ${pk.target}${pk.target === "A" ? ": lifts at start with 1–9★" : ": needs inspiration proc, more ★ helps"})`).join("; ")
        : "none needed (her surface, distance and running style are already A/S).";
      let greenText = "Loading race skill values…";
      let whiteText = "Loading race skill values…";
      if (w) {
        const greens = (w.green || []).map((g) => Object.assign({}, g, { owners: g.owners.filter((u) => +u.cid !== +t.cid && (!ctx.today || (u.en && u.en <= ctx.today))) })).filter((g) => g.owners.length).slice(0, 4);
        const must = F.mustUniques(greens);
        greenText = greens.length
          ? greens.map((g) => `${must.has(String(g.id)) ? '<span class="pill good" title="Must-have: worth 1 L or more and at least 1.5× the next unique on this race">★ must-have</span> ' : ""}<b>${esc(ctx.skillName(g.id))}</b> (+${g.L.toFixed(2)} L · ${esc([...new Set(g.owners.map((u) => u.n))].slice(0, 2).join(", "))})`).join("; ")
            + (must.size ? `<div class="mini">★ must-have: worth 1 L or more and at least 1.5× the next unique here${must.size > 1 ? "; any one of them does" : ""}. Get it from a parent (or her parents) whose character carries it.</div>` : `<div class="mini">No must-have here: the top uniques are close, so any of them is fine.</div>`)
          : "no inherited unique adds more than 0.10 L here.";
        const whites = w.white.filter((q) => q.L >= 0.05 && (!ctx.outNow || ctx.outNow(q.id)));
        const hasDeck = whites.some((q) => q.deck != null);
        const carry = (hasDeck ? whites.filter((q) => !(q.deck >= 0.5)) : whites).sort((a, b) => b.priority - a.priority || b.L - a.L).slice(0, 8);
        const covered = hasDeck ? whites.filter((q) => q.deck >= 0.5).sort((a, b) => b.L - a.L).slice(0, 6) : [];
        const fmtW = (q) => `<b>${esc(ctx.skillName(q.id))}</b> <span class="mini">(${q.L.toFixed(2)} L${q.deck != null ? `, deck ${Math.round(q.deck * 100)}%` : ""})</span>`;
        const field = x.skillPlan ? " Values from her purchase plan's race check." : ctx.fieldValues && ctx.fieldValues(p.id, style) ? " Values from full-field races." : "";
        whiteText = (carry.length ? carry.map(fmtW).join(", ") : "none left outside her deck")
          + (covered.length ? `<div class="mini">Already covered by her racing deck (hint discount only): ${covered.map(fmtW).join(", ")}.</div>` : "")
          + (hasDeck ? "" : ` <span class="mini">(Build her deck in CM &amp; decks to filter out skills your cards already give.)</span>`)
          + ` <span class="mini">Learn these on your parent (or their gold version: 40% vs 20% spark chance) and aim for SS rating (17,500+).${field}</span>`;
      }
      return `<div class="cmp-aim"><h4>Sparks to go for for ${esc(tName(t))} <span class="mini">· ${esc(p.name)} (${STYLE_LABEL[style]})</span></h4><ul class="mini">
        <li><b>Blue (stats):</b> ${blueText}</li>
        <li><b>Pink (aptitudes):</b> ${pinkText}</li>
        <li><b>Green (inherited uniques):</b> ${greenText}</li>
        <li><b>White (skills):</b> ${whiteText}</li>
      </ul></div>`;
    }
    // The blue sparks you still choose, split to leave the least short: the grandparent's own
    // (if not borrowed yet), Parent 2's own, and her two parents', each in any gap stat at 2★ or
    // 3★. Every split is tried (least short, then fewest stars asked = more rentals, then fewer
    // stats). The searches ask for exactly that split. Typical affinity: a parent's 3★ blue adds
    // about 50 over the run, a grandparent's about the same at typical affinity (2★: about 29).
    const ROLL = 20;
    // Her stat priority (CM & decks), most important first, as stat indexes.
    const STAT_KEYS = ["speed", "stamina", "power", "guts", "wit"];
    const prioOf = (d, p) => (ctx.acePriority ? ctx.acePriority(d, p) : STAT_KEYS).map((k) => STAT_KEYS.indexOf(k)).filter((i) => i >= 0);
    // The blues to borrow, Parent 2 first: her line's on the ace's whole gaps (the same split
    // step 1 counted on her, CP.rentalCover), then the grandparent you borrow (a new Parent 1) on
    // what's left after Parent 2's line and your side's real blues. → { picks, after, text, closed }
    function bluePlan(r) {
      const picks = [];
      if (!r || !r.p1 || !r.gaps) return { picks, after: r && r.gaps ? r.gaps.slice() : [0, 0, 0, 0, 0], text: "", closed: false };
      const raw = r.gaps.map((g) => Math.max(0, Math.round(g)));
      if (!raw.some(Boolean)) return { picks, after: raw, text: "", closed: true, exact: true };
      const order = r.prio && r.prio.length === 5 ? r.prio : [0, 1, 2, 3, 4];
      const s = r.p1.s || {}, known = s.blueKnown || s.blueStats || [0, 0, 0, 0, 0];
      // A real rental (yours, from the table or pasted) is in the known blues: nothing to ask her.
      // Without any Parent 2 counted, her line goes to what your side leaves.
      const real = !s.assumed && r.rentalFirst;
      let after;
      if (real) after = raw.map((v, i) => Math.max(0, Math.round(v - (known[i] || 0))));
      else if (s.assumed) {
        const rental = CP.blueSplit(r.x, raw, CP.P2_SLOTS, order);
        picks.push(...rental.picks);
        after = rental.after.map((v, i) => Math.max(0, Math.round(v - (known[i] || 0))));
      } else {
        const rental = CP.blueSplit(r.x, raw.map((v, i) => Math.max(0, Math.round(v - (known[i] || 0)))), CP.P2_SLOTS, order);
        picks.push(...rental.picks); after = rental.after;
      }
      if (r.useFresh && !(r.train && r.train.f.rental)) {
        const gp = CP.blueSplit(r.x, after, [{ key: "gp", who: "Grandparent", scale: "g" }], order);
        picks.push(...gp.picks); after = gp.after;
      }
      const by = {}; picks.forEach((p) => { (by[p.i] = by[p.i] || []).push(p.who); });
      const text = Object.keys(by).map((i) => `${F.STAT_LABELS[i]} from ${by[i].join(", ")}`).join("; ");
      // Within one inspiration roll (a 3★ blue firing adds a random 1–28) counts as closed: these
      // are averages, and a real run lands a few dozen points either way.
      return { picks, after, text, closed: after.every((v) => v <= ROLL), exact: after.every((v) => v <= 0) };
    }
    // The planned split as uma.moe rows: Parent 2's own blue, and per stat the stars across her
    // and her parents (hers included); the grandparent's own blue for her search.
    function blueRows(plan, keys) {
      const own = plan.picks.find((p) => p.key === keys[0]);
      const line = {};
      plan.picks.filter((p) => keys.includes(p.key)).forEach((p) => { line[p.i] = (line[p.i] || 0) + p.stars; });
      return { main: own ? [own.i, own.stars] : null, line: Object.keys(line).map((i) => [+i, line[i]]) };
    }
    function planFor(r) {
      return r.gaps ? bluePlan(r) : null;
    }
    // True when the ace's gaps close without Parent 1's own (random) blue: her family's blues
    // plus the ones step 1 plans for the grandparent and Parent 2's line, within one roll.
    function blueCovered(r) {
      if (!r.gaps || !r.gaps.some(Boolean)) return true;
      const plan = planFor(r);
      return !!(plan && plan.closed);
    }

    // The members whose sparks are known (or planned), in words.
    function familyWho(r) {
      const fam = (r.p1.aff && r.p1.aff.family) || {}, label = { p1: "Parent 1", g11: "her veteran", g12: "the grandparent", p2: "Parent 2", g21: "Parent 2's parent", g22: "Parent 2's parent" };
      const known = ["p1", "g11", "g12", "p2", "g21", "g22"].filter((k) => fam[k] && fam[k].known && !(k === "p1" && r.useFresh)).map((k) => `${ctx.charName(fam[k].cid)} (${label[k]})`);
      return (known.join(", ") || "none known yet") + (r.useFresh ? `; ${tName(r.train.f.t)}'s own blue is random, so it isn't counted` : "");
    }

    const sparks = (m) => [m.blue && m.blue[1] ? `${F.STAT_LABELS[m.blue[0]]} ${m.blue[1]}★` : "", m.pink && m.pink[1] ? `${F.APT_LABELS[m.pink[0]]} ${m.pink[1]}★` : "", m.green ? `green ${m.green}★` : "", m.white && m.white.length ? plural(m.white.length, "white") : "", m.wins && m.wins.length ? `${m.wins.length} G1` : ""].filter(Boolean).join(" · ");
    const vetName = (v) => tName(trainee(v.tid)) || ctx.charName(v.cid);
    // A white spark's family → its skill's name (the family's base white: the one with no
    // prerequisite), so a reason never shows a bare family number.
    let famIds = null;
    function familyName(f) {
      if (!famIds) {
        famIds = {};
        const meta = ctx.SB.DATA.skills;
        Object.keys(meta).forEach((id) => { const k = String(meta[id][0]), had = famIds[k]; if (!had || (meta[had][2] && !meta[id][2])) famIds[k] = id; });
      }
      const id = famIds[String(f)] || f, n = ctx.skillName(id);
      return n && !/^#/.test(n) ? n : "#" + f;
    }
    // A grade's reason as a short pill (the full sentence on hover).
    const WHY_SHORT = [[/^no blue spark/, "No blue"], [/isn't short in/, "Blue not needed"], [/only 1★ blue/, "1★ blue"], [/no pink for an aptitude/, "No pink she needs"],
      [/second gap/, "Blue: 2nd gap"], [/2★ blue, not 3★/, "2★ blue"], [/^1★ pink/, "1★ pink"], [/only 1 target white/, "1 target white"], [/no target whites/, "No target whites"]];
    const whyPill = (t) => { const hit = WHY_SHORT.find(([re]) => re.test(t)); return `<span class="why-pill" title="${esc(t)}">${esc(hit ? hit[1] : t)}</span>`; };
    // Affinity once you borrow (the best characters for the open slots), and what's known now.
    const affText = (y) => `~${y.aff.total} ${y.aff.symbol}${y.aff.total >= MIN_AFFINITY ? "" : " · under " + MIN_AFFINITY}`;

    // ② The new parent and her veteran (or your veteran as Parent 1), and the grandparent search.
    function p1HTML(c, a, d, r) {
      if (r && r.allVets) lastVets = r.allVets;
      const prefs = freshOf(d), v = view(c, a), has = d.cards && d.cards.length;
      const stale = r && ((v && r.sig !== v.sig) || r.inputs !== inputsKey(c));
      const setup = `<div class="row-wrap"><label class="field"><span>Parent 1</span><select data-cmp-setup><option value="B"${prefs.setup === "B" ? " selected" : ""}>Train a new one: my veteran + a borrowed grandparent</option><option value="L"${prefs.setup === "L" ? " selected" : ""}>Least training: my veteran, unless a new one is ${Math.round(NEW_MARGIN * 100)}%+ better</option><option value="A"${prefs.setup === "A" ? " selected" : ""}>My veteran is Parent 1</option></select></label>
        ${prefs.setup !== "A" ? `<label class="chip-toggle" title="Only suggest new parents with A or better in the ace's running style. Off: any of your umas, ranked by what she gives the ace."><input type="checkbox" data-cmp-stylematch${prefs.styleMatch ? " checked" : ""}> Only ${STYLE_NAME[styleOf(a)]}s (A or better)</label>` : ""}
        <button type="button" class="btn" id="cmpParents"${job || !has ? " disabled" : ""}>${r ? "Find again" : "Find Parent 1"}</button>${!has ? `<span class="mini">Build her deck in <button type="button" class="linkish" data-goto-tab="cm">CM &amp; decks</button> first.</span>` : ""}${stale ? `<span class="mini warn">Something changed; find again.</span>` : r && r.at ? `<span class="mini">Found ${esc(when(r.at))} · saved for this ace</span>` : ""}</div>`;
      if (!r) return setup;
      const pick = r.p1;
      if (!pick) return setup + `<p class="mini">${r.setup !== "A" ? "No uma in My umas fits. Tick more in the Trainees tab." : "Import your veterans below."}</p>`;
      let out;
      const keptNote = r.kept ? `<p class="mini cmp-lab-out"><b>Least training:</b> your veteran is Parent 1, no new parent to train. The best new one (${esc(tName(r.kept.t))}) would add ${r.kept.by > 0 ? Math.round(r.kept.by * 100) + "% more" : "nothing more"}, under ${Math.round(NEW_MARGIN * 100)}%.</p>` : "";
      const made = prefs.setup !== "A" && !r.trained ? CP.trainedParent(plansOf(prefs), ctx.veterans().list) : null;
      if (r.trained) {
        const v = pick.v, ps = (v.parents || []).filter(Boolean).map((m) => esc(ctx.charName(m.cid)));
        out = `<p class="ok"><b>✓ Parent 1 is trained:</b> your veteran <b>${esc(vetName(v))}</b>${v.at ? ` (imported, made ${esc(String(v.at).slice(0, 10))})` : ""}${ps.length ? `, her parents ${ps.join(" + ")}` : ""}.</p>
          <p>${sparks(v.self)}${v.score ? ` · rating ${fmtN(v.score)}` : ""} · for the ace: score <b>${fmt(pick.s.value)}</b> · affinity <b>${affText(pick)}</b>. The Parent 2 search below now uses her real sparks and G1s.</p>
          <button type="button" class="linkish" data-cmp-trained="no">Plan a new parent instead</button>`;
        return setup + out;
      }
      if (made && prefs.useTrained === false) out = `<p class="mini">You trained ${esc(vetName(made))}. <button type="button" class="linkish" data-cmp-trained="yes">Use her as Parent 1</button></p>`;
      else if (made) out = `<p class="mini warn">Your trained ${esc(vetName(made))} is imported: press Find again to use her.</p>`;
      else out = "";
      // A backstop: you trained her but the site didn't spot her. Your newest veterans first (not
      // the ace's character).
      if (!made && prefs.setup !== "A") {
        const when = (v) => Date.parse(String(v.at || "").replace(" ", "T")) || 0;
        const recent = ctx.veterans().list.filter((v) => +v.cid !== +r.t.cid).sort((x, y) => when(y) - when(x)).slice(0, 30);
        if (recent.length) out += `<div class="row-wrap"><label class="field grow"><span>Already trained her Parent 1?</span><select data-cmp-trained-pick><option value="">Pick her from your veterans…</option>${recent.map((v) => `<option value="${esc(String(v.id))}">${esc(vetName(v))}${v.at ? " · " + esc(String(v.at).slice(0, 10)) : ""}</option>`).join("")}</select></label></div>`;
      }
      if (r.useFresh) {
        // Your veterans for her, best first (never her character or the ace's); the ones the
        // ranking skipped (a weaker one of the same character) follow by name.
        const chosen = prefs.picks[pick.t.id] || {}, ranked = pick.vetOptions || [], seen = new Set(ranked.map((o) => o.v.id));
        const rest = ctx.veterans().list.filter((x) => !seen.has(x.id) && +x.cid !== +pick.t.cid && +x.cid !== +r.t.cid).sort((a, b) => vetName(a).localeCompare(vetName(b)));
        const top = ranked[0];
        out += `<p><b>Train ${esc(tName(pick.t))}</b> with your veteran <b>${esc(vetName(pick.parents[0]))}</b> (${sparks(pick.parents[0].self) || "no sparks listed"}) and ${pick.rental ? `your borrowed grandparent <b>${esc(pick.rental.names[0])}</b> (${sparks(pick.rental.parent) || "no sparks entered"})` : "a borrowed grandparent"} · for the ace: score <b>${fmt(pick.value)}</b> · affinity <b>${affText(pick)}</b>.</p>
          ${pick.aff && pick.aff.total < MIN_AFFINITY ? `<p class="mini warn">Her family reaches about ${pick.aff.total} affinity, ${MIN_AFFINITY - pick.aff.total} short of ${MIN_AFFINITY}: sparks fire less often. A veteran or rental with more affinity closes it; she's still first for what her sparks give the ace.</p>` : ""}
          ${r.train ? `<section class="cmp-aim-box">${aimHTML(r)}<p class="mini">Her full plan (deck, races, Training Focus) is in <b>step 3 · Train her</b>.</p></section>` : ""}
          ${whyHTML(r, pick)}
          <label class="field"><span>Her veteran parent</span><select data-cmp-training-vet="${pick.t.id}"><option value="">Best for her${top ? " (" + esc(vetName(top.v)) + ")" : ""}</option>${ranked.map((o, i) => `<option value="${o.v.id}"${String(chosen.veteran) === String(o.v.id) ? " selected" : ""}>${i + 1}. ${esc(vetName(o.v))} · for the ace ${fmt(o.ace != null ? o.ace : o.value)}${o.aff ? " · ~" + o.aff.total + " " + o.aff.symbol : ""} · ${sparks(o.v.self)}</option>`).join("")}${rest.length ? `<optgroup label="Not ranked (a stronger one of the same character is above)">${rest.map((x) => `<option value="${x.id}"${String(chosen.veteran) === String(x.id) ? " selected" : ""}>${esc(vetName(x))} · ${sparks(x.self)}</option>`).join("")}</optgroup>` : ""}</select></label>
          ${vetWhyHTML(ranked)}
          <p class="mini">Ranked by what she gives the ace (her sparks for the ace's race, each firing more with more affinity); when two are within 3%, the one that also helps the new parent's own training more comes first. A family under ${MIN_AFFINITY} affinity stays in the ranking, flagged. The ace's own character isn't offered: as the ace's grandparent she'd have 0 affinity with her.</p>
          ${searchHTML("Grandparent search", grandparentSearch(r, prefs.rental), "training", prefs.rental, `the grandparent you borrow for ${tName(pick.t)}`)}
          ${gpHTML(r, prefs, grandparentSearch(r, prefs.rental))}`;
      } else {
        out += `<p><b>${pick.v.id === "manual" ? "Your parent" : "Your veteran"} ${esc(vetName(pick.v))}</b>${pick.v.score ? ` · rating ${fmtN(pick.v.score)}` : ""} · ${sparks(pick.v.self)} · score <b>${fmt(pick.s.value)}</b> · affinity <b>${affText(pick)}</b>.</p>`;
        if (r.beaten) out += `<p class="warn"><b>${esc(vetName(r.beaten.best.v))} beats your pick by ${fmt(r.beaten.by)}</b> (${fmt(r.beaten.best.value)} vs ${fmt(pick.value)}, ${Math.round(r.beaten.by / Math.max(0.01, pick.value) * 100)}% more for the ace). You chose ${esc(vetName(pick.v))} in the family table, so she stays until you switch. <button type="button" class="linkish" data-cmp-use-vet="${esc(String(r.beaten.best.v.id))}">Use ${esc(vetName(r.beaten.best.v))}</button></p>`;
        out += `<section class="cmp-aim-box">${vetAimHTML(r, pick)}</section>` + p1WhyHTML(r, pick);
      }
      const other = (r.useFresh ? r.fresh : r.vets).filter((x) => x !== pick);
      if (other.length) out += `<details data-cmp-open="p1-other"><summary class="mini">Other choices (${other.length})</summary><div class="table-wrap"><table class="plan"><thead><tr><th>Parent 1</th><th class="num">For the ace</th><th class="num">Affinity</th><th></th></tr></thead><tbody>${other.map((x) => {
        const fresh = x.kind === "fresh";
        const ps = fresh ? x.parents.map(vetName).concat(["a borrowed grandparent"]) : x.v.parents.filter(Boolean).map((m) => ctx.charName(m.cid));
        return `<tr${x.aff.total >= MIN_AFFINITY ? "" : ' class="cmp-cut"'}><td>${fresh ? "Train " : "Veteran: "}<b>${esc(fresh ? tName(x.t) : vetName(x.v))}</b>${ps.length ? `<div class="mini">Parents: ${ps.map(esc).join(" + ")}</div>` : ""}</td><td class="num">${fresh ? "~" : ""}${fmt(x.value)}</td><td class="num">${affText(x)}</td><td><button type="button" class="linkish" data-cmp-p1="${fresh ? "fresh|" + x.t.id : "vet|" + x.v.id}">Use</button></td></tr>`;
      }).join("")}</tbody></table></div><p class="mini">Ranked by what she gives the ace: her expected sparks (whites boosted by copies her parents carry), the G1s she can share, and affinity. Faded: under ${MIN_AFFINITY}.</p></details>`;
      return setup + keptNote + out;
    }

    // "Nov 28, 14:05": when a saved result was found.
    const when = (iso) => { const d = new Date(iso); return isNaN(d) ? String(iso).slice(0, 10) : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); };
    let lastVets = null;
    const rentalName = (r) => (r.names && r.names[0]) || ctx.charName(r.parent.cid);
    // What step 1 counted on Parent 2 before ranking your side (CP.rentalCover), in words.
    function coverText(r) {
      if (!r || !r.x) return "";
      const c = CP.rentalCover(r.x), parts = [];
      const line = {}; c.picks.forEach((q) => { (line[q.i] = line[q.i] || []).push(q); });
      Object.keys(line).forEach((i) => {
        const own = line[i].find((q) => q.key === "p2"), rest = line[i].filter((q) => q.key !== "p2");
        parts.push(`${F.STAT_LABELS[i]} ${[own ? own.stars + "★ on her" : "", rest.length ? rest.map((q) => q.stars + "★").join(" + ") + " on her parents" : ""].filter(Boolean).join(", ")}`);
      });
      if (c.lift) parts.push(`${c.lift.label} pink ${c.lift.stars}★ across her line (lifts the ace's ${c.lift.grade} to A)`);
      return parts.join("; ");
    }
    // The must-have unique for this race (★ in Sparks to go for): whether her family carries it.
    function mustLine(r, s) {
      const w = r.x ? CP.want(r.x) : null, list = w ? (w.green || []).filter((g) => (g.owners || []).some((u) => +u.cid !== +r.t.cid && (!ctx.today || (u.en && u.en <= ctx.today)))) : [];
      const must = F.mustUniques(list);
      if (!must.size) return "";
      const have = (s.green || []).filter((g) => must.has(String(g.id))).sort((a, b) => b.p - a.p)[0];
      const names = [...must].map((id) => esc(ctx.skillName(id))).join(" or ");
      if (have) return `<li><b>★ Must-have unique:</b> ${esc(ctx.skillName(have.id))} is in her family (${have.stars}★, about ${Math.round(have.p * 100)}% to fire).</li>`;
      const owners = list.filter((g) => must.has(String(g.id))).flatMap((g) => g.owners.filter((u) => +u.cid !== +r.t.cid)).map((u) => u.n);
      return `<li class="warn"><b>★ Must-have unique missing:</b> ${names}. Get it on Parent 2's side: a rental of ${esc([...new Set(owners)].slice(0, 3).join(", "))} (the "Search for an inherited unique" links in step 4).</li>`;
    }
    // Your veteran as Parent 1 is already made: what her family brings the ace, and what's still
    // to find on Parent 2's side (blues in her stat priority, the pink, the whites).
    function vetAimHTML(r, pick) {
      const s = pick.s, L = (v) => (Math.round((v || 0) * 100) / 100).toFixed(2);
      const wl = (s.white || []).filter((w) => ["p1", "g11", "g12"].includes(w.slot) && w.p * w.L >= 0.01).sort((a, b) => b.p * b.L - a.p * a.L);
      const seen = new Set(), whites = wl.filter((w) => !seen.has(w.id) && seen.add(w.id)).slice(0, 5).map((w) => `${esc(ctx.skillName(w.id))} (${Math.round(w.p * 100)}%)`);
      const plan = planFor(r), need = CP.pinkFocus(r.x, s), miss = CP.missingWhites(r.x, s).filter((w) => !ctx.outNow || ctx.outNow(w.id)).slice(0, 5).map((w) => esc(ctx.skillName(w.id)));
      const fp = need && s.pink ? s.pink.find((q) => q.i === need.i) : null;
      const cover = s.assumed ? coverText(r) : "";
      return `<div class="cmp-aim"><h4>What ${esc(vetName(pick.v))} brings, and what's left to find</h4><ul class="mini">
        ${cover ? `<li><b>Parent 2 from uma.moe covers first:</b> ${esc(cover)} (what the step 4 search asks for) · about ${L(s.rentalL)} L.</li>` : r.rentalFirst ? `<li><b>Parent 2 first: your rental ${esc(rentalName(r.rentalFirst.r))}</b> (${r.rentalFirst.from === "table" ? "picked in the family table" : `the best of the ${plural(r.rentalFirst.of, "rental")} you pasted, for this ace`}): ${esc(sparks(r.rentalFirst.r.parent) || "no sparks entered")}. Your veterans are ranked on what they add to her.</li>` : ""}
        <li><b>She ${cover ? "adds" : "brings"}:</b> ${esc(sparks(pick.v.self) || "no sparks listed")}${whites.length ? `; whites the ace can get from her family: ${whites.join(", ")}` : ""} · worth ${L(cover ? s.adds : s.value)} L for the ace${cover ? ` on top of Parent 2 (${L(s.value)} L together)` : ""}.</li>
        <li><b>Blue still to borrow</b> (her stat priority first): ${plan && plan.picks.length ? esc(plan.text) + (plan.closed ? " (covers her gaps)" : "") : plan && plan.closed ? "none: her gaps are covered" : "build her racing deck in CM &amp; decks for exact gaps"}.</li>
        <li><b>Pink:</b> ${need ? `<b>${esc(need.label)}</b> (${need.grade} → ${need.target})${fp && fp.stars ? `: her family brings ${fp.stars}★, about ${Math.round(fp.p * 100)}% to reach it; a rental with more helps` : ": none in her family yet, so look for it on Parent 2's side"}` : "the ace needs none for this race"}.</li>
        ${mustLine(r, s)}
        <li><b>Whites still missing</b> (look for them on the rental): ${miss.length ? miss.join(", ") : "none worth much"}.</li>
      </ul></div>`;
    }
    // Why this veteran as Parent 1: your best 8, each split into what her family gives the ace
    // (her and her parents' sparks, in L), then the veterans left out and why.
    function p1WhyHTML(r, pick) {
      const rows = r.allVets || [];
      if (!rows.length) return "";
      const L = (v) => (Math.round((v || 0) * 100) / 100).toFixed(2), top = rows[0].value;
      const pinkL = (s) => (s.pink || []).reduce((n, q) => n + q.p * q.L, 0), cover = rows[0].s.assumed ? coverText(r) : "";
      const parents = (v) => (v.parents || []).filter(Boolean).map((m) => ctx.charName(m.cid)).join(" + ");
      return `<details data-cmp-open="p1-vet-why"${opened["p1-vet-why"] ? " open" : ""}><summary class="mini">Why this order (your ${rows.length} best veteran${rows.length === 1 ? "" : "s"} as Parent 1)</summary><div class="table-wrap"><table class="plan"><thead><tr><th>#</th><th>Veteran (and her parents)</th><th class="num">Whites</th><th class="num">Unique</th><th class="num">Pink</th><th class="num">Blue</th><th class="num">Affinity</th><th class="num">She adds</th><th class="num">With Parent 2</th><th class="num">Behind #1</th></tr></thead><tbody>${rows.map((o, i) => `<tr${o.v.id === pick.v.id ? ' class="cmp-pick"' : ""}><td class="num">${i + 1}</td><td><b>${esc(vetName(o.v))}</b>${parents(o.v) ? `<div class="mini">+ ${esc(parents(o.v))}</div>` : `<div class="mini warn">no parents recorded</div>`}<div class="mini">${esc(sparks(o.v.self) || "no sparks listed")}</div></td><td class="num">${L(o.s.whiteL)}</td><td class="num">${L(o.s.greenL)}</td><td class="num">${L(pinkL(o.s) - (o.s.rentalPinkL || 0))}</td><td class="num">${L(o.s.blueL - (o.s.rentalBlueL || 0))}</td><td class="num">${o.s.total} ${o.s.symbol || ""}</td><td class="num"><b>${L(o.s.adds != null ? o.s.adds : o.value)}</b></td><td class="num">${L(o.value)}</td><td class="num">${i ? "−" + L(top - o.value) : "–"}</td></tr>`).join("")}</tbody></table></div>
        <p class="mini">${cover ? `<b>Parent 2 goes first:</b> each row counts a rental with what the step 4 search asks for (${esc(cover)}), so a veteran's blue or pink that only doubles hers adds little, and one that fills another gap adds more. ` : ""}Each part is what her family (she and her two parents) adds for the ace on this race, in L: whites by race value × chance to fire (deck-hinted ones only for the extra discount), her family's uniques, pinks toward the aptitudes the ace needs, blues for the stats the ace's predicted line still falls short on after Parent 2. With Parent 2: the family's total, the order it's ranked in (her affinity also makes Parent 2's sparks fire more). Her rating and her own stats don't count: only sparks are inherited.</p>
        ${(r.vetsHidden || []).length ? `<p class="mini">Left out: ${r.vetsHidden.map((h) => `${esc(vetName(h.v))} (${esc(h.why)})`).join("; ")}.</p>` : ""}</details>`;
    }
    // Why this new parent: what each part of her gives the ace (in L, expected), next to the
    // runners-up. Her own running style only counts through her pink (it lands on one of her A/S
    // aptitudes), her unique, and the rating the ace's skills give her (her SS race count).
    function whyHTML(r, pick) {
      const style = r.style, i = STYLE_APT[style], apt = (t) => t.apt || [];
      const parts = (y) => {
        const green = (y.s.green || []).filter((g) => g.slot === "p1").reduce((n, g) => n + g.p * g.L, 0);
        return { white: y.extra.whites.value, green, pink: y.extra.pink, blue: y.extra.blue, family: y.s.value - green };
      };
      const list = [pick].concat((r.fresh || []).filter((y) => y !== pick).sort((a, b) => b.value - a.value).slice(0, 3));
      const tops = (t) => F.APT_LABELS.filter((_, k) => ["S", "A"].includes(apt(t)[k]));
      const rows = list.map((y) => {
        const q = parts(y), g = apt(y.t)[i] || "?";
        return `<tr${y === pick ? ' class="cmp-pick"' : ""}><td><b>${esc(tName(y.t))}</b><div class="mini">${STYLE_NAME[style]} ${g} · pink lands on ${esc(tops(y.t).join(", ") || "none")}</div></td><td class="num">~${y.aff.total} ${y.aff.symbol}</td>${[q.white, q.green, q.pink, q.blue, q.family].map((v) => `<td class="num">${fmt(v)}</td>`).join("")}<td class="num"><b>${fmt(y.value)}</b></td></tr>`;
      }).join("");
      const off = !["S", "A"].includes(apt(pick.t)[i]);
      return `<details data-cmp-open="p1-why"><summary class="mini">Why ${esc(tName(pick.t))}${off ? ` (she's ${apt(pick.t)[i] || "?"} as a ${STYLE_NAME[style]})` : ""}</summary>
        <div class="table-wrap"><table class="plan"><thead><tr><th>Parent 1</th><th class="num">Affinity</th><th class="num">Her whites</th><th class="num">Her unique</th><th class="num">Her pink</th><th class="num">Her blue</th><th class="num">Her family's sparks</th><th class="num">For the ace</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="mini">Each part is what the ace can expect from it, in L. Her whites: the ace's ${STYLE_NAME[style]} skills her deck can hint, which she learns and passes on whatever her own style. Her family's sparks: her veteran parent, the grandparent and Parent 2's side, through her. Affinity raises every chance. Her own running style only counts in three places: her pink (it lands on one of her A/S aptitudes, so a ${STYLE_NAME[style]} pink needs her A there), her unique (one built for another style is worth little to the ace), and reaching SS (the ace's skills rate lower on her if her ${STYLE_NAME[style]} is low, which can cost extra G1s).</p></details>`;
    }

    // ---------- the grandparent you borrowed ----------
    // What you read off her uma.moe card: her version, her own sparks (her parents never reach
    // the ace) and the G1s she won. Saved per new parent: prefs.picks[tid].gp.
    const g1Names = () => A.g1Races().map((r) => r.name);
    function gpRentals(prefs) {
      const out = {};
      Object.keys(prefs.picks || {}).forEach((k) => {
        const g = prefs.picks[k].gp, t = g && trainee(g.tid);
        if (!t) return;
        out[k] = { friend: "gp-" + k, trainer: "you", names: [tName(t)], parents: [null, null], unknown: [],
          parent: { cid: t.cid, tid: t.id, white: (g.white || []).map((w) => w.slice()), blue: (g.blue || [0, 0]).slice(), pink: (g.pink || [0, 0]).slice(), green: +g.green || 0, wins: (g.wins || []).slice() } };
      });
      return out;
    }
    function gpHTML(r, prefs, search) {
      const f = r.train.f, tid = f.t.id, pick = prefs.picks[tid] || {}, g = pick.gp || null, attr = `data-cmp-gp="${tid}"`;
      const using = f.rental && f.rental.friend === "gp-" + tid;
      const avoid = new Set([+f.t.cid, +f.parents[0].cid]);
      const glob = new Set(ctx.chars()), list = D.DATA.trainees.filter((t) => glob.has(t.cid) && !avoid.has(+t.cid)).sort((a, b) => a.n.localeCompare(b.n) || a.t.localeCompare(b.t));
      const opt = (rows, v) => rows.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? " selected" : ""}>${esc(l)}</option>`).join("");
      const stars = (v, zero) => opt((zero ? [[0, zero]] : []).concat([[1, "1★"], [2, "2★"], [3, "3★"]]), v);
      const whites = CP.want(r.x).white.map((w) => w.id), have = new Set((g && g.white || []).map((w) => String(w[0])));
      const body = g ? `<div class="row-wrap">
          <label class="field"><span>Blue</span><select data-cmp-gp-field="blue0" ${attr}>${opt(F.STAT_LABELS.map((l, i) => [i, l]), g.blue[0])}</select></label>
          <label class="field"><span>Stars</span><select data-cmp-gp-field="blue1" ${attr}>${stars(g.blue[1], "none")}</select></label>
          <label class="field"><span>Pink</span><select data-cmp-gp-field="pink0" ${attr}>${opt(F.APT_LABELS.map((l, i) => [i, l]), g.pink[0])}</select></label>
          <label class="field"><span>Stars</span><select data-cmp-gp-field="pink1" ${attr}>${stars(g.pink[1], "none")}</select></label>
          <label class="field"><span>Green (her unique)</span><select data-cmp-gp-field="green" ${attr}>${stars(g.green, "none")}</select></label></div>
        <div class="row-wrap"><label class="field grow"><span>Her whites that matter here</span><select data-cmp-gp-white ${attr}><option value="">Add a white…</option>${whites.filter((id) => !have.has(String(id))).map((id) => `<option value="${id}">${esc(ctx.skillName(id))}</option>`).join("")}</select></label>
          <label class="field"><span>Stars</span><select data-cmp-gp-white-stars ${attr}>${stars(g.whiteStars || 1)}</select></label></div>
        ${(g.white || []).length ? `<div class="row-wrap">${g.white.map((w) => `<span class="chip">${esc(ctx.skillName(w[0]))} ${w[1]}★ <button type="button" class="linkish" data-cmp-gp-white-del="${w[0]}" ${attr} aria-label="Remove">✕</button></span>`).join("")}</div>` : ""}
        <details data-cmp-open="gp-wins"><summary class="mini">G1s she won (${(g.wins || []).length}): her shared ones go first in ${esc(f.t.n)}'s races</summary><div class="row-wrap">${g1Names().map((n) => `<label class="chip-toggle small"><input type="checkbox" data-cmp-gp-win="${esc(n)}" ${attr}${(g.wins || []).includes(n) ? " checked" : ""}>${esc(n)}</label>`).join("")}</div></details>
        <div class="row-wrap"><button type="button" class="btn small" data-cmp-gp-use ${attr}>${using ? "Plan again with her" : "Plan with her"}</button><button type="button" class="linkish" data-cmp-gp-clear ${attr}>Remove her</button>${using ? '<span class="mini ok">✓ In the plan</span>' : '<span class="mini">Not in the plan yet.</span>'}</div>` : "";
      const key = apiKey();
      const look = `<div class="row-wrap"><label class="field"><span>Her trainer ID</span><input inputmode="numeric" data-cmp-gp-trainer="${tid}" value="${esc(g && g.trainer || "")}" placeholder="9–12 digits" autocomplete="off"></label>
          <button type="button" class="btn small" data-cmp-gp-lookup ${attr}${key ? "" : " disabled"}>Fill from uma.moe</button>${g && g.filled ? `<span class="mini">${esc(g.filled)}</span>` : ""}</div>
        ${key ? `<p class="mini">Uses your uma.moe API key (kept in this browser). <button type="button" class="linkish" data-cmp-key-forget>Forget the key</button></p>`
          : `<div class="row-wrap"><label class="field grow"><span>Your uma.moe API key (needed once)</span><input type="password" data-cmp-key autocomplete="off" placeholder="uma.moe → Settings → API Keys"></label><button type="button" class="btn ghost small" data-cmp-key-save>Save in this browser</button></div>
          <p class="mini">uma.moe only answers lookups made with a key: sign in at <a href="https://uma.moe/settings" target="_blank" rel="noopener">uma.moe/settings</a> and create one under API Keys. It stays in this browser; the app sends it only to uma.moe.</p>`}`;
      return `<div class="cmp-gp"><h4>The grandparent you borrowed</h4>${look}
        <label class="field"><span>Her uma (from the uma.moe card)</span><select data-cmp-gp-field="tid" ${attr}><option value="">Pick her…</option>${list.map((t) => `<option value="${t.id}"${g && +g.tid === +t.id ? " selected" : ""}>${esc(t.n + " [" + t.t + "]")}</option>`).join("")}</select></label>
        ${ownGpHTML(r, prefs, search, g, pick.noMatch)}
        ${body}${g ? '<p class="mini">Only her own sparks: her parents never reach the ace. Whites not listed here don\'t count for this race.</p>' : ""}</div>`;
    }

    // ---------- When no good grandparent can be borrowed ----------
    // A borrowed grandparent is "tailored" when her own sparks carry GP_TOP_NEED of the search's
    // top 3 whites (by family) and the pink it asks for. → { ok, missing: [white id], pink: label | null }.
    const GP_TOP_NEED = 2;
    function gpTailored(search, m) {
      const meta = ctx.SB.DATA.skills, fam = (id) => String(meta[id] ? meta[id][0] : id);
      const top = (search.whites || []).filter((w) => w.priority === 0);
      const have = new Set(((m && m.white) || []).map((w) => fam(String(w[0]))));
      const missing = top.filter((w) => !have.has(fam(String(w.id)))).map((w) => w.id);
      const need = Math.min(GP_TOP_NEED, top.length);
      const pinkOk = !search.pink || (((m && m.pink) || [])[0] === search.pink.i && ((m && m.pink) || [])[1] >= 1);
      return { ok: top.length - missing.length >= need && pinkOk, missing, top, pink: pinkOk ? null : search.pink.label };
    }
    // Your own grandparent, when the one you borrowed falls short or nobody matched on uma.moe:
    // one of your veterans who already carries it first, else a career to train: the uma with the
    // most affinity with the new parent and the ace who can carry the pink, with a deck built to
    // hint the whites.
    const gpDeckCache = new Map();
    function ownGpHTML(r, prefs, search, g, noMatch) {
      const f = r.train.f, tid = f.t.id, attr = `data-cmp-gp="${tid}"`;
      const check = g && g.tid ? gpTailored(search, g) : null;
      const none = `<div class="row-wrap"><button type="button" class="linkish" data-cmp-gp-none ${attr}>${noMatch ? "Search uma.moe again (undo: nobody matched)" : "Nobody on uma.moe matched"}</button></div>`;
      if (!(check && !check.ok) && !noMatch) return (check && check.ok ? `<p class="mini ok">✓ She carries what the search asks for.</p>` : "") + none;
      const names = (ids) => ids.map((id) => esc(ctx.skillName(id))).join(", ");
      const why = check && !check.ok ? `She doesn't carry ${[check.missing.length ? names(check.missing.slice(0, 3)) : "", check.pink ? `the ${esc(check.pink)} pink` : ""].filter(Boolean).join(" or ")}` : "Nobody matched on uma.moe";
      const avoid = new Set([+r.x.ace.cid, +f.t.cid, +f.parents[0].cid]);
      // A veteran of yours who already carries it.
      const vet = ctx.veterans().list.filter((v) => v && v.self && !avoid.has(+v.cid)).map((v) => ({ v, c: gpTailored(search, v.self) }))
        .filter((y) => y.c.ok).sort((a, b) => a.c.missing.length - b.c.missing.length)[0];
      if (vet) return `<div class="cmp-own-gp"><p class="mini"><b>${why}: use your own grandparent instead.</b> Your <b>${esc(vetName(vet.v))}</b> already carries it (${esc(sparks(vet.v.self) || "")}).</p>
        <div class="row-wrap"><button type="button" class="btn small" data-cmp-gp-vet="${vet.v.id}" ${attr}>Plan with ${esc(vetName(vet.v))} as the grandparent</button></div>${none}</div>`;
      // A career to train: affinity with the new parent and the ace, her pink aptitude at A or S.
      const pinkI = search.pink ? search.pink.i : null;
      const cands = [...ctx.myUmas()].map(trainee).filter((t) => t && !avoid.has(+t.cid) && (pinkI == null || ["S", "A"].includes((t.apt || [])[pinkI])))
        .map((t) => ({ t, aff: A.together(+r.x.ace.cid, +f.t.cid, +t.cid) })).sort((a, b) => b.aff - a.aff);
      if (!cands.length) return `<div class="cmp-own-gp"><p class="mini"><b>${why}: train your own grandparent.</b> None of your umas can carry ${search.pink ? `the ${esc(search.pink.label)} pink (A or S)` : "it"}: tick more in the Trainees tab.</p>${none}</div>`;
      const best = cands[0], p = cup(st()), style = r.style, ids = (search.whites || []).filter((w) => w.priority === 0).map((w) => w.id);
      const key = [p.id, best.t.id, ids.join(",")].join("|");
      let deck = gpDeckCache.get(key);
      if (deck === undefined) {
        try { deck = ctx.deck(p, style, best.t.id, PLAN_RACES, { parentTargets: Object.fromEntries(ids.map((id) => [id, 1])) }); } catch (e) { deck = null; }
        gpDeckCache.set(key, deck);
      }
      const offered = deck && deck.offers ? ids.map((id) => `${esc(ctx.skillName(id))} <span class="mini">${Math.round(Math.min(1, deck.offers[id] || 0) * 100)}% hinted</span>`).join(" · ") : names(ids);
      const cards = deck && deck.cards ? deck.cards.map((x) => esc(cardName(x.id))).join(", ") : "";
      return `<div class="cmp-own-gp"><p class="mini"><b>${why}: train your own grandparent.</b> Train <b>${esc(tName(best.t))}</b> (most affinity with ${esc(tName(f.t))} and the ace${search.pink ? `, ${esc(search.pink.label)} ${esc((best.t.apt || [])[pinkI])}` : ""}) and have her learn ${names(ids)}.${cands[1] ? ` Next best: ${cands.slice(1, 3).map((y) => esc(tName(y.t))).join(", ")}.` : ""}</p>
        ${cards ? `<p class="mini"><b>Her deck:</b> ${cards}. <b>Hints:</b> ${offered}.</p>` : ""}
        <p class="mini">Each white she learns leaves a white spark about 20 to 40% of the time (gold skills more), so it can take a run or two. Once she's trained, import your veterans again: she's offered here as your own grandparent.</p>${none}</div>`;
    }

    // Her trainer ID → her uma.moe profile → the form (still yours to check and change).
    async function lookupGp(c, a, tid, trainer) {
      const id = String(trainer || "").replace(/\D/g, "");
      if (!/^\d{9,12}$/.test(id)) { ctx.flash("A trainer ID has 9 to 12 digits."); return; }
      if (!apiKey() || !VT) { ctx.flash("Save your uma.moe API key first."); return; }
      let res;
      try { res = await root.fetch("https://uma.moe/api/v4/user/profile/" + id, { headers: { "X-API-Key": apiKey() } }); }
      catch (e) { ctx.flash("Couldn't reach uma.moe. Check your connection."); return; }
      const why = { 401: "uma.moe didn't accept the API key. Create a new one in uma.moe's settings.", 403: "That trainer's profile is hidden on uma.moe.", 404: "No trainer with that ID on uma.moe.", 429: "uma.moe says too many lookups: wait a minute." }[res.status];
      if (!res.ok) { ctx.flash(why || "uma.moe answered " + res.status + "."); return; }
      let got;
      try { got = VT.fromUmaMoe(await res.json()); } catch (e) { ctx.flash(e.message || "Couldn't read her uma.moe profile."); return; }
      const prefs = freshOf(deckOf(c, a)), pick = prefs.picks[tid] = prefs.picks[tid] || {};
      const versions = D.DATA.trainees.filter((t) => +t.cid === +got.cid);
      const version = got.tid && trainee(got.tid) ? +got.tid : versions.length === 1 ? versions[0].id : null;
      const m = got.self;
      pick.gp = { tid: version, blue: m.blue.slice(), pink: m.pink.slice(), green: m.green || 0, white: m.white.map((w) => w.slice()), wins: m.wins.slice(), trainer: id,
        filled: got.source === "veteran" ? "Filled from her veteran record on uma.moe: check it, then Plan with her." : `Filled from her uma.moe listing${version ? "" : " (pick her version)"}: tick her G1s, then Plan with her.` };
      if (!version) pick.gp.tid = null;
      // The game's rules: she can't be the same character as the new parent or your veteran;
      // as the ace's own character she'd have 0 affinity with the ace.
      const r = found.get(keyOf(c, a)), f = r && r.train && r.train.f;
      const clash = f && [f.t, f.parents[0]].find((u) => +u.cid === +got.cid);
      if (clash) { delete pick.gp; ctx.flash(`She's ${ctx.charName(got.cid)}, the same character as ${tName(trainee(clash.tid || clash.id)) || ctx.charName(clash.cid)}: she can't be her parent.`); }
      else if (+got.cid === +(trainee(a.tid) || {}).cid) pick.gp.filled += " She's the ace's own character: 0 affinity with the ace.";
      ctx.save(); ctx.rerender();
    }

    // A search link, exactly what it sets in plain words, and its settings.
    function searchHTML(title, l, scope, prefs, who) {
      return `<div class="cmp-search"><h4>${title}</h4><p><a class="btn small" href="${esc(l.url)}" target="_blank" rel="noopener" data-cmp-link="${scope}">Open the ${title.toLowerCase()} on uma.moe</a> <span class="mini">for ${esc(who)}</span></p>
        <ul class="mini cmp-filters">${CP.searchSummary(l, ctx.skillName).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        ${settingsHTML(l, prefs, scope)}</div>`;
    }
    function settingsHTML(l, prefs, scope) {
      const attr = `data-cmp-rental-scope="${scope}"`, key = "rental-settings-" + scope, selected = new Set(l.required);
      const options = (rows, value) => rows.map(([v, label]) => `<option value="${v}"${String(v) === String(value) ? " selected" : ""}>${esc(label)}</option>`).join("");
      return `<details class="cmp-rental-settings" data-cmp-open="${key}"${opened[key] ? " open" : ""}><summary class="mini">Change the search</summary>
        <div class="row-wrap">
          <label class="field"><span>Blue stat</span><select data-cmp-rental="blue" ${attr}>${options([["auto", "Her biggest gap (" + l.blue[0].label + ")"], ...F.STAT_LABELS.map((v, i) => [i, v])], prefs.blue == null ? "auto" : prefs.blue)}</select></label>
          <label class="field"><span>Blue stars</span><select data-cmp-rental="quality" ${attr}>${options([["recommended", "Own 3★ · lineage 7–9★"], ["broad", "Wider: own 2–3★ · lineage 6–9★"]], l.broad ? "broad" : "recommended")}</select></label>
          <label class="field"><span>Pink</span><select data-cmp-rental="pink" ${attr}>${options([["auto", "Your rule" + (l.auto ? " (" + l.auto.label + " → " + l.auto.target + (l.pink2 ? ", " + l.pink2.label + " → " + l.pink2.target : "") + ")" : ": none (your side fixes her aptitudes)")], ["none", "Off"], ...l.choices.map(p => [p.i, p.label + " · lineage 3★+"])], l.mode)}</select></label>
          <label class="field"><span>Whites</span><select data-cmp-rental="sort" ${attr}>${options([["whites", "In the link as preferred (P0/P1/P2), then affinity"], ["affinity", "Not in the link: affinity only"]], l.sort)}</select></label>
        </div>
        <fieldset class="cmp-required"><legend class="mini">Require whites (each one you tick must be ${scope === "training" ? "on her" : "in her line"}; every tick cuts the results)</legend>${l.whites.length ? `<div class="row-wrap"><button type="button" class="btn ghost small" data-cmp-require="all" ${attr}>Require all</button><button type="button" class="btn ghost small" data-cmp-require="none" ${attr}>Clear</button></div>` : ""}<div class="row-wrap">${l.whites.map(w => `<label class="chip-toggle small"><input type="checkbox" data-cmp-rental-white="${w.id}" ${attr}${selected.has(w.id) ? " checked" : ""}>${esc(ctx.skillName(w.id))}</label>`).join("") || '<span class="mini">No race whites missing.</span>'}</div></fieldset>
        ${l.focused.length ? `<details${F.mustUniques(l.green || []).size ? " open" : ""}><summary class="mini">Search for an inherited unique${F.mustUniques(l.green || []).size ? " (★ a must-have)" : ""}</summary>${l.focused.map(g => `<p>${F.mustUniques(l.green || []).has(String(g.skill.id)) ? '<span class="pill good">★ must-have</span> ' : ""}<a href="${esc(g.search.url)}" target="_blank" rel="noopener">${esc(ctx.skillName(g.skill.id))} · ${g.skill.owners.map(t => esc(tName(t))).join(" / ")}</a></p><ul class="mini cmp-filters">${CP.searchSummary(g.search, ctx.skillName).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`).join("")}</details>` : ""}
      </details>`;
    }

    // Where her race count comes from, in words.
    function ssText(ss) {
      const pct = Math.round(root.UmaCmPlan.SS_SHARE * 100);
      if (ss.from === "veterans") return `${ss.n} extra G1s keep ${ss.ss} of ${ss.of} reference runs at SS (${pct}% needed, ${esc(ss.scen.name)})${ss.none ? `; even none falls short of ${pct}%` : ""}.`;
      const row = ss.rows.find((x) => x.n === ss.n);
      return `Simulation: SS in ${row.hit} of ${row.of} with ${ss.n} extra G1s (${pct}% needed)${ss.none ? "; short even with none" : ""}.`;
    }
    // ③ SS, as many G1s as SS allows (her veteran's first), her Ace-parent deck and skills, then ① to ④.
    function trainHTML(c, a, d, r) {
      if (!r) return `<p class="mini">Find Parent 1 first.</p>`;
      if (r.trained) return `<p class="ok">✓ Done: ${esc(vetName(r.p1.v))} is trained and imported.</p>`;
      if (!r.useFresh) return `<p class="mini">Your veteran is Parent 1: nothing to train. ${r.setup === "A" ? "Switch step 2 to a new parent to train one." : ""}</p>`;
      const tr = r.train, ss = tr.ss, f = tr.f;
      const keep = tr.agenda.filter((x) => !x.free);
      const rows = tr.races.agenda.concat(tr.races.goals || []).sort((x, y) => x.turn - y.turn).map(x => {
        const on = x.free || x.rank < ss.n;
        const why = x.free ? "Career goal" : x.with && x.with.length ? `Shared +${3 * x.with.length}` : `Rentals often won it (${x.pop || 0})`;
        return `<tr${on ? "" : ' class="cmp-cut"'}><td>${x.turn}<div class="mini">${esc(ctx.turnText(x.turn))}</div></td><td>${esc(x.name)}</td><td class="mini">${why}${on ? "" : " · skip: keeps SS"}</td></tr>`;
      }).join("");
      const sims = ss.rows.map(x => `<tr><td>${x.n}</td>${x.stats.map(v => `<td>${v}</td>`).join("")}<td>${x.sp}</td><td>${fmtN(x.rating)}</td><td>${x.hit}/${x.of}</td></tr>`).join("");
      // Top to bottom in the order it's worked out: her deck → her races at SS → what to set in
      // Independent Training → the sparks to aim for → set her up.
      return `<ol class="cmp-order">
        <li>${deckHTML(r)}</li>
        <li><b>${esc(tName(f.t))}${f.learning && f.learning.ssShare < root.UmaCmPlan.SS_SHARE ? " · SS not yet supported by this shop" : " at SS"} with ${plural(keep.length, "extra G1")}</b> with that deck: as many as keep her at SS, your veteran's G1s first (each one shared adds affinity). <span class="mini">${ssText(ss)}</span>
          <details data-cmp-open="races"><summary class="mini">Her race plan and the SS check</summary>
          <div class="table-wrap"><table class="plan cmp-races"><thead><tr><th>Turn</th><th>Race</th><th>Why</th></tr></thead><tbody>${rows}</tbody></table></div>
          <div class="table-wrap"><table class="plan pp-cost"><thead><tr><th>Extra</th>${F.STAT_LABELS.map(l => `<th>${l.slice(0, 3)}</th>`).join("")}<th>SP</th><th>Rating</th><th>SS</th></tr></thead><tbody>${sims}</tbody></table></div>
          <p class="mini">16 careers each, with known blue start bonuses${f.learning ? "; the kept count uses the chosen Training Focus" : ""} · about ${fmtN(ss.perRace)} rating per extra race.</p></details></li>
        <li>${itHTML(r)}</li>
        <li>${aimHTML(r)}</li>
      </ol>
        ${stepsHTML(r)}
        ${sentThere(r) ? ctx.trainingHTML() : ""}`;
    }
    const fLearningHTML = learning => learning ? `<p class="mini${learning.ssShare < root.UmaCmPlan.SS_SHARE ? " warn" : ""}">Learnable-shop estimate: SS in ${learning.ss}/${learning.of} careers; mean ${fmtN(learning.spent)} SP spent, rating ${fmtN(learning.rating)}. ${learning.ssShare < root.UmaCmPlan.SS_SHARE ? "Improve the parent deck or enter actual stats before treating this as an SS plan." : "White projections count only affordable purchases."}</p>` : "";

    // Her Ace-parent deck: which one the plan uses (the quick pick or the deck optimizer's), a
    // different one waiting in ③, and Improve this deck (③'s optimizer, then the plan follows).
    function deckHTML(r) {
      const tr = r.train, yours = tr.deck.source === "yours", other = otherDeck(r), run = ctx.deckRun();
      const cards = (list) => list.map((x) => esc(cardName(x.id)) + (x.borrowed ? " (borrow)" : "")).join(", ");
      const how = yours ? "from the deck optimizer (③ Find my best deck)" : "quick pick: chosen fast from your cards, without simulating careers";
      const btn = `<button type="button" class="btn small" data-cmp-improve="1"${job || run != null ? " disabled" : ""}>${yours ? "Search again" : "Improve this deck"}</button>`;
      const status = run != null ? `<span class="progress" id="cmpImproveProg"><i style="width:${Math.round(run * 100)}%"></i></span><span class="mini">Simulating careers for her best deck; the plan below updates when it's done.</span>`
        : `<span class="mini">${yours ? "Runs ③'s deck optimizer again with its settings." : "Runs the deck optimizer (③ below, with its settings) from this deck; the plan below then updates to the deck it finds."}</span>`;
      return `${fLearningHTML(tr.f.learning)}<b>Her Ace-parent deck</b> <span class="mini">(${how})</span>: ${cards(tr.deck.cards)}.
        ${other && run == null ? `<p class="mini warn">③ has a different deck from Find my best deck: ${cards(other)}. <button type="button" class="linkish" data-cmp-follow="1"${job ? " disabled" : ""}>Plan with it</button></p>` : ""}
        <div class="row-wrap">${btn}${status}</div>`;
    }

    // The skills her deck's events give on every choice (umamusu.wiki's event data): they come
    // whatever is picked, in Independent Training too, so they need no priority slot.
    function eventsAnyway(cards) {
      const E = root.UmaCardEvents, out = new Set();
      if (!E) return out;
      const ids = (o, acc = new Set()) => { if (Array.isArray(o)) o.forEach((y) => ids(y, acc)); else if (o && typeof o === "object") { ["h", "k"].forEach((k) => (Array.isArray(o[k]) ? o[k] : []).forEach((h) => acc.add(String(Array.isArray(h) ? h[0] : h)))); Object.values(o).forEach((v) => { if (v && typeof v === "object") ids(v, acc); }); } return acc; };
      cards.forEach((x) => {
        const c = E.cards[x.id] || {};
        (c.chain || []).concat(c.other || []).forEach((eid) => {
          const ev = E.events[eid];
          if (!ev || !ev.c || !ev.c.length) return;
          const per = ev.c.map((ch) => ids(ch));
          per[0].forEach((id) => { if (per.every((set) => set.has(id))) out.add(id); });
        });
      });
      return out;
    }
    // What to set in Independent Training: Training Focus, the 10 prioritized skills, the agenda.
    // Every Global support card's event skills (R, SR, SSR): Independent Training's pool.
    let eventPool = null;
    function itHTML(r) {
      const tr = r.train, f = tr.f, fo = tr.focus;
      const cards = tr.deck.cards.map((x) => D.card(x.id)).filter(Boolean);
      const from = (id) => cards.map((cd) => (cd.es || []).map(String).includes(id) ? cd.n + " (event)" : (cd.hs || []).map(String).includes(id) ? cd.n + " (hint)" : "").filter(Boolean);
      // The cup's own skills (its distance, its surface; greens that fit it) come right after her
      // purchase plan's, at ◎ when her SS chance is high (LightBirb's Parenting 201).
      const course = r.x.race && r.x.race.preset && r.x.race.preset.course, scope = (root.UmaSkillStyles && root.UmaSkillStyles.scope) || {};
      const cupOwn = course ? (id) => { const sc = scope[id]; return !!sc && (sc.dist == null || sc.dist === { Sprint: 1, Mile: 2, Medium: 3, Long: 4 }[course.dist]) && (sc.surface == null || sc.surface === (course.surface === "Dirt" ? 2 : 1)); } : null;
      const ssLikely = !!(f.learning && f.learning.ssShare >= root.UmaCmPlan.SS_SHARE);
      // Her deck's skills by source: the priorities only steer event choices, so hint-only whites are left out.
      if (!eventPool) eventPool = new Set(D.DATA.supports.filter((cd) => D.onGlobal(cd, ctx.today)).flatMap((cd) => (cd.es || []).map(String)));
      const srcSets = { event: new Set(cards.flatMap((cd) => (cd.es || []).map(String))), pool: eventPool };
      const list = CP.itSkills(r.x, f.learning ? f.learning.skills : f.offers || tr.deck.offers, 10, eventsAnyway(tr.deck.cards), CP.familyCover(f.s), cupOwn ? { own: cupOwn, double: ssLikely } : null, srcSets);
      const skills = list.map((k) => {
        const src = from(k.id).concat(k.gold && k.id !== k.white ? from(k.white) : []);
        return `<li><b>${esc(ctx.skillName(k.id))}</b>${k.gold ? " (gold)" : ""}${k.own && !k.double ? ' <span class="mini">· this cup</span>' : ""}${k.double ? ' <span class="mini">· this cup, ◎ (her SS chance is high)</span>' : ""} <span class="mini">${k.gamble ? "· another card's event: only if it pops up" : `· ${Math.round(k.p * 100)}% ${f.learning ? "estimated learned within SP" : "offered"} · ${esc([...new Set(src)].join(", ") || (f.learning ? "trainee, deck or inherited hint" : "her deck"))}${k.cover >= 0.1 ? ` · her family already gives it ~${Math.round(k.cover * 100)}%` : ""}`}</span></li>`;
      }).join("");
      const races = tr.agenda.filter((x) => !x.free).map((x) => x.name);
      const anySS = fo && fo.rows.some((y) => y.hit > 0);
      const focus = fo ? `<p><b>Training Focus: ${fo.best.label}</b> <span class="mini">· ${fo.rows.map((y) => `${y.label} ${anySS ? `SS ${y.hit}/${y.of}, ` : ""}rating ~${fmtN(y.rating)}, ${Math.round(y.over * 100)}% blue 2★+`).join(" · ")} (16 careers each, before inheritance). ${fo.covered === false ? "A gap is left, so her blue's 2★ chance comes before rating." : "The ace's gaps are covered, so the most SS runs and the highest rating (her skills) decide, not her blue."} Stamina and Sprint lean slightly to Stamina and to Power; how much is an estimate, so a close call can go either way.</span></p>` : "";
      return `<div class="cmp-it"><h4>Independent Training settings</h4><p class="mini">For this deck and these ${plural(races.length, "extra G1")}.</p>${focus}
        <p class="mini"><b>Prioritized skills</b>, in this order (the game takes 10; it picks the event choice that gives them). Whites only, for her white sparks, and only ones a support card's event gives, since the Independent Training AI only picks skills that come from events, and events from any R, SR or SSR card can pop up: her deck's card events first, then other cards'. In order: the skills her purchase plan buys first, then this cup's own (its distance and surface skills, at ◎ when her SS chance is high, and the greens that fit it), then the race's other whites, by value × chance. No white recoveries.</p><ol class="mini">${skills || "<li>None of the race's whites come from an event.</li>"}</ol>
        ${list.noEvent.length || list.recoveries.length ? `<p class="mini"><b>Left out:</b> ${list.noEvent.length ? `no card event gives ${list.noEvent.slice(0, 6).map((k) => esc(ctx.skillName(k.id))).join(", ")} (the AI only picks skills events give)` : ""}${list.noEvent.length && list.recoveries.length ? "; " : ""}${list.recoveries.length ? `white recoveries (${list.recoveries.slice(0, 4).map((k) => esc(ctx.skillName(k.id))).join(", ")}): not aimed for` : ""}.</p>` : ""}
        ${list.anyway.length ? `<p class="mini"><b>Come anyway, no slot needed</b> (every choice of the event gives them, when it happens): ${list.anyway.map((k) => esc(ctx.skillName(k.id)) + (k.gold ? " (gold)" : "")).join(", ")}.</p>` : ""}
        <p class="mini"><b>Agenda:</b> ${races.length ? races.map(esc).join(", ") : "her career goals only"}.</p></div>`;
    }

    // The sparks to aim for on the parent you train. Blue's stat and pink's aptitude are picked at
    // random (blue: any stat; pink: one of her A/S aptitudes, equal chances), so only whites,
    // her unique and the stars can be steered (uma.guide, Prydwen, GameTora).
    function aimHTML(r) {
      const f = r.train.f, t = f.t, ss = r.train.ss, row = ss.rows.find((y) => y.n === ss.n) || ss.rows[0];
      const apt = t.apt || [], good = (g) => g === "A" || g === "S";
      const tops = F.APT_LABELS.filter((_, i) => good(apt[i]));
      const need = CP.pinkFocus(r.x, f.s);
      let pink;
      if (!need) pink = "the ace needs none for this race.";
      else if (good(apt[need.i])) pink = `<b>${need.label}</b> for the ace (${need.grade} → ${need.target}${need.target === "A" ? ": any pink there lifts it at the start" : ""}). Hers lands on one of her A/S aptitudes at random (${tops.join(", ")}): about 1 in ${tops.length} for ${need.label}. Inherited pinks that lift another aptitude to A lower that.`;
      else pink = `<b>${need.label}</b> for the ace, but she has ${need.label} ${apt[need.i] || "?"}: her pink can only land there if her parents' pinks lift it to A (it picks among her A/S aptitudes).`;
      const stats = row ? F.STAT_LABELS.map((l, i) => `${l} ${row.stats[i]} (${Math.round(twoPlus(row.stats[i]) * 100)}%)`).join(", ") : "";
      const uid = CP.inherited(t), uL = uid && r.x.raceL ? r.x.raceL[uid] || 0 : 0;
      // Whites her family already gives the ace count for less on her (they're ranked lower);
      // her family's copies still raise her chance of sparking them.
      const wl = f.extra && f.extra.whites ? f.extra.whites.list : [];
      const whites = wl.filter((w) => !ctx.outNow || ctx.outNow(w.id)).slice(0, 8).map((w) => esc(ctx.skillName(w.id))).join(", ");
      const had = wl.filter((w) => (w.cover || 0) >= 0.1).slice(0, 6).map((w) => `${esc(ctx.skillName(w.id))} (~${Math.round(w.cover * 100)}%)`).join(", ");
      const fp = need && f.s && f.s.pink ? f.s.pink.find((q) => q.i === need.i) : null;
      const famPink = fp && fp.stars ? ` Her family already brings ${fp.stars}★ ${need.label} pink: about ${Math.round(fp.p * 100)}% for the ace to reach ${need.target}; hers adds to it.` : need ? ` Her family has no ${need.label} pink yet, so hers matters more.` : "";
      return `<div class="cmp-aim"><h4>Sparks to aim for on ${esc(tName(t))}</h4><ul class="mini">
        <li><b>Whites</b> (the ones you control): learn ${whites || "the race's skills"}. A learned skill becomes a spark about 20% of the time, 40% if you learn its gold version; at SS they come out 2★ 70% of the time (3★ 10%, luck).${had ? ` Her family already gives the ace ${had} (the chance one of their sparks fires for her), so those rank a little lower on her; their copies do raise her chance to spark them.` : ""}</li>
        <li><b>Green:</b> her unique ${uL >= 0.1 ? `is worth about ${uL.toFixed(2)} L here, so it counts for the ace` : "is weak on this race; it won't count much"}.</li>
        <li><b>Pink:</b> ${pink}${famPink}</li>
        <li><b>Blue:</b> ${blueAim(r, stats, row)}</li>
      </ul></div>`;
    }

    // Parent 1's blue: its stat is random, so the advice is whether the ace needs it at all. Step
    // 1's whole plan (her family's blues and the ones you choose for the grandparent and Parent
    // 2's line) either closes the gaps, and her blue is a bonus, or leaves some short.
    function blueAim(r, stats, row) {
      const odds = `Her predicted run, chance of 2★+ if it lands there: ${stats}; about ${row ? Math.round(blue2(row.stats) * 100) : "?"}% overall.`;
      if (!r.gaps) return `the stat is random (1 in 5), so you can't pick it; its stars depend on that stat (2★+ about 55% from 600, 80% over 1,100). ${odds} Build her racing deck in CM &amp; decks to see whether the ace needs it.`;
      if (!r.gaps.some(Boolean)) return `<b>✓ Not needed:</b> the ace has no stat gaps. Her blue (a random stat) is a bonus, so put her career into the white skills and SS.`;
      const plan = planFor(r);
      const chosen = plan && plan.picks.length ? ` and the ones step 1 plans for the umas you borrow (${plan.text})` : "";
      if (plan && plan.closed) return `<b>✓ Covered:</b> her family's blues${chosen} close the ace's gaps${plan.exact ? "" : " (≈: within one inspiration roll)"}. Her blue (a random stat) is a bonus, so put her career into the white skills and SS; Training Focus is picked that way.`;
      const left = plan ? plan.after.map((v, i) => [v, i]).filter(([v]) => v > ROLL).sort((a, b) => b[0] - a[0]).map(([v, i]) => `${F.STAT_LABELS[i]} −${v}`).join(", ") : "";
      return `<b>Still short in ${left}</b> even with her family's blues${chosen}. Hers lands on a random stat (1 in 5 for any one), so she can't be counted on for it: a stronger racing deck in CM &amp; decks or lower targets close the rest. If her blue does land there, 2★+ helps: get every stat past 600 (2★+ about 55% from 600, 80% over 1,100), and Training Focus leans to that. ${odds}`;
    }

    // Is she set up below (for this ace and cup)?
    function sentThere(r) {
      const f = ctx.training(), c = st();
      return !!(f && f.cup === c.cup && +f.tid === +r.t.id && +f.parent === +r.train.f.t.id && f.setup === trainingKey(r));
    }
    const trainingKey = r => JSON.stringify([r.train.f.t.id, r.train.f.parents.map(v => [v.id, v.rental || null]), "SS", r.train.agenda.map(x => x.name)]);
    function stepsHTML(r) {
      const ready = sentThere(r);
      return `<div class="row-wrap cmp-steps"><button type="button" class="btn small" data-cmp-send="who">${ready ? "Set her up again" : "Set her up to train"}</button><span class="mini">${ready ? "She's set up below: ① her, ② her races, ③ her deck, ④ the skills to buy, and the coach." : "Sets her up below: ① her, ② her races, ③ her deck, ④ the skills to buy."}</span></div>`;
    }

    // ④ The Parent 2 search for the ace.
    function p2HTML(c, a, d, r) {
      if (!r || !r.p1) return `<p class="mini">Find Parent 1 first.</p>`;
      const p1 = r.useFresh ? r.train.f.t : trainee(r.p1.v.tid), l = parent2Search(r, d.rental);
      const given = l.given ? l.given.map((v, i) => v >= 1 && r.gaps && r.gaps[i] ? `${F.STAT_LABELS[i]} ~+${fmtN(v)}` : "").filter(Boolean) : [];
      const plan = planFor(r), mine = plan ? plan.picks.filter((p) => p.key.startsWith("p2")) : [];
      const cover = r.p1.s && r.p1.s.assumed ? coverText(r) : "";
      const note = r.gaps ? `<p class="mini">${cover ? `<b>Parent 2 first:</b> step 1 ranked your side after a rental with ${esc(cover)}; this search asks for her. ` : ""}${given.length ? `${r.trained ? "Her real family" : "Her family so far"} covers ${given.join(", ")} of the gaps. ` : ""}${mine.length ? `Parent 2's blues (step 1's plan): ${mine.map((p) => `${p.who} ${F.STAT_LABELS[p.i]}`).join(", ")}${plan.closed ? ", which closes every gap" : ""}.` : "No gap left for Parent 2: blue goes to her key stat."}</p>` : "";
      return note + searchHTML("Parent 2 search", l, "ace", d.rental, tName(trainee(a.tid)) + ", with " + (p1 ? tName(p1) : "Parent 1") + " as Parent 1");
    }

    // Step 2's reminder: Find Parent 1 ranks around your rental when she's already in the family
    // table (Parent 2), so put her in first if you have one.
    const rentalFirstNote = () => `<p class="mini cmp-lab-out">Already have a rental for Parent 2? Put her in the family table (below the steps) first: Find Parent 1 ranks around her. Without one it plans for what the uma.moe search will ask of her.</p>`;
    // Step 5's way out: start the ace's career in the turn coach with this family.
    function startHTML(c, a, d, r) {
      if (!a || !r || !r.p1 || !ctx.startCareer) return "";
      return `<div class="row-wrap cmp-start"><button type="button" class="btn" data-cmp-start>Start ${esc(tName(trainee(a.tid)))}'s career</button><span class="mini">Opens the turn coach with ${esc(cup(c).name)}'s scenario and build, her deck from CM &amp; decks, her target ranges and the blue sparks of the family members you have.</span></div>`;
    }
    // The Veterans page (My Data): Tachyon's lab, your veterans graded for the ace you picked,
    // exit points, the cleanout and General grandparents.
    function renderVeterans(body) {
      const c = st();
      aces(c);
      ctx.sync();
      const a = current(c), p = cup(c), r = a ? found.get(keyOf(c, a)) : null;
      body.innerHTML = `<div class="cm cmp">
        <section class="panel"><h2>Veterans</h2>
          <p class="mini">${ctx.veterans().list.length} imported · graded for ${a ? esc(tName(trainee(a.tid))) + " · " + esc(p.name) : "no ace yet"}.</p>
          <div class="row-wrap cmp-chips" aria-label="Your team">${aces(c).filter((x) => trainee(x.tid)).map((x) => `<button type="button" class="chip${a && x.tid === a.tid ? " active" : ""}" data-cmp-sel="${x.tid}" aria-pressed="${!!a && x.tid === a.tid}">${esc(tName(trainee(x.tid)))}</button>`).join("")}<button type="button" class="linkish" data-goto-tab="parents">Her parents →</button></div>
        </section>
        <section class="panel">${vetsHTML(r)}</section>
        ${favouritesHTML(c)}
        ${ctx.generalHTML ? ctx.generalHTML() : ""}
      </div>`;
      body.querySelectorAll("details[data-cmp-open]").forEach((el) => {
        if (opened[el.dataset.cmpOpen] != null) el.open = opened[el.dataset.cmpOpen];
        el.addEventListener("toggle", () => { if (el.isConnected) opened[el.dataset.cmpOpen] = el.open; });
      });
    }

    // ---------- Characters you like ----------
    // For each character you starred: her best running style, and whether one of your veterans
    // already covers it as a general grandparent (uma.guide's general parent skills for it, as in
    // General grandparents), or a generalist career of her is worth it when you have time.
    const FAV_COVERED = 1.5; // general-white score (a first-4 skill at 3★ is 1) that covers a style
    function favouritesHTML(c) {
      const GP = root.UmaGeneralParents;
      if (!GP) return "";
      const favs = (c.favs = c.favs || []).filter((tid) => trainee(tid));
      const meta = ctx.SB.DATA.skills, family = (id) => (meta[id] ? meta[id][0] : id), vets = ctx.veterans().list;
      const whites = (f) => f.self.reduce((n, w) => n + GP.WEIGHT[w.tier] * w.stars / 3, 0) + f.line.reduce((n, w) => n + GP.WEIGHT[w.tier] * w.stars / 6, 0);
      const mine = [...ctx.myUmas()].map(trainee).filter(Boolean).filter((t) => !favs.includes(t.id)).sort((x, y) => x.n.localeCompare(y.n));
      const rows = favs.map((tid) => {
        const t = trainee(tid), style = bestStyle(t), st0 = style === "Oonige" ? "Nige" : style;
        const best = vets.filter((v) => +v.cid !== +t.cid).map((v) => { const f = GP.vetFit(v, st0, family); return { v, f, w: whites(f) }; }).sort((x, y) => y.w - x.w)[0];
        const covered = best && best.w >= FAV_COVERED;
        const verdict = covered ? `<span class="pill good">covered</span> by ${esc(vetName(best.v))} <span class="mini">(${best.f.self.length}${best.f.line.length ? "+" + best.f.line.length : ""} general whites)</span>`
          : `<span class="pill warn">worth one generalist career</span> <span class="mini">${best && best.w > 0 ? `your best: ${esc(vetName(best.v))}, ${best.f.self.length} general white${best.f.self.length === 1 ? "" : "s"}` : "no veteran has this style's general skills yet"}</span>`;
        return `<tr><td>${esc(tName(t))}</td><td>${esc(STYLE_NAME[style] || style)}</td><td>${verdict}</td><td><button type="button" class="linkish" data-cmp-fav-del="${tid}" aria-label="Remove ${esc(tName(t))}">✕</button></td></tr>`;
      }).join("");
      return `<section class="panel"><h3>Characters you like</h3>
        <div class="row-wrap"><label class="field grow"><span>Add a character</span><select data-cmp-fav-add><option value="">Pick an uma…</option>${mine.map((x) => `<option value="${x.id}">${esc(tName(x))}</option>`).join("")}</select></label></div>
        ${favs.length ? `<div class="table-wrap"><table class="plan"><thead><tr><th>Character</th><th>Her style</th><th>A generalist parent for her</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="mini cmp-lab-out">Star the characters you like: each one shows whether a veteran of yours already covers her running style as a general grandparent, or one generalist career is worth it when you have time.</p>`}
        <p class="mini">Covered: one of your veterans has a good share of uma.guide's general parent skills for her best style (her own whites, her parents' at half). Otherwise one generalist career is worth it: plan it in General grandparents below.</p></section>`;
    }

    // ---------- Tachyon's lab ----------
    // Agnes Tachyon's factor research event (Global: "Agnes Tachyon's Sparks for Science"). Its
    // dates aren't in GameTora's or the calculator's data: these are Game8's December schedule.
    // Its reports: up to 3 from the event's gauge (careers, Team Trials, daily races).
    const LAB = { name: "Tachyon's lab", full: "Agnes Tachyon's Sparks for Science", start: "2026-12-20", end: "2026-12-29", reports: 3, ahead: 21 };
    const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
    const labOn = () => ctx.today <= LAB.end && dayDiff(LAB.start, ctx.today) <= LAB.ahead;
    const labWhen = () => ctx.today < LAB.start ? `${LAB.full} runs Dec 20–29 (in ${plural(dayDiff(LAB.start, ctx.today), "day")})` : `${LAB.full} is on until Dec 29`;
    const labReports = (c) => { const n = c.labReports === "" || c.labReports == null ? LAB.reports : +c.labReports; return Number.isFinite(n) && n >= 0 && n <= 9 ? Math.round(n) : LAB.reports; };
    // Every ace of the Champions Meetings ahead with a Find Parent 1 result (saved ones too): her
    // family as planned, and the aces of those cups' teams who have none yet.
    function labAces(c) {
      const ahead = new Map(cups().filter((q) => q.kind === "cm").map((q) => [q.id, q])), list = [], missing = [];
      // Grandparents only: a raised veteran is the new Parent 1's parent. An ace whose plan has
      // your veteran as Parent 1 uses her best new-parent plan from the same search, if it found one.
      found.forEach((r, k) => {
        const [cupId, tid] = k.split("|"), q = ahead.get(cupId);
        if (!q || !r || !r.x || !trainee(tid)) return;
        const p1 = r.p1 && r.p1.kind === "fresh" ? r.p1 : (r.fresh || [])[0] || null;
        if (!p1) { missing.push({ q, t: trainee(tid), why: "no new-parent plan (Make Parent 1: a new parent from your veteran)" }); return; }
        const style = r.x.race && r.x.race.style, pool = generalPool(style, r.x.ace.cid);
        list.push({ key: k, q, t: trainee(tid), x: r.x, p1, rental: r.rentalFirst ? r.rentalFirst.r : null, weight: 1, gpOnly: true, style, pool, only: pool ? new Set(pool.map((y) => y.v.id)) : null });
      });
      ahead.forEach((q) => (c.byCup[q.id] || []).forEach((a) => { if (trainee(a.tid) && !found.has(q.id + "|" + a.tid)) missing.push({ q, t: trainee(a.tid) }); }));
      const at = (q) => (q.global && q.global.start) || "";
      list.sort((a, b) => at(a.q).localeCompare(at(b.q)));
      return { list, missing };
    }
    // Your best general grandparents for a running style (general-parents.js): her white sparks of
    // uma.guide's general parent skills for it first (her parents' at half), her blue and pink only
    // on a tie; the only ones the lab raises for an ace of that style, in that order.
    const GENERAL_POOL = 5;
    function generalPool(style, aceCid) {
      const GP = root.UmaGeneralParents;
      if (!GP || !style) return null;
      const meta = ctx.SB.DATA.skills, family = (id) => (meta[id] ? meta[id][0] : id), st = style === "Oonige" ? "Nige" : style;
      const whites = (f) => f.self.reduce((n, w) => n + GP.WEIGHT[w.tier] * w.stars / 3, 0) + f.line.reduce((n, w) => n + GP.WEIGHT[w.tier] * w.stars / 6, 0);
      return ctx.veterans().list.filter((v) => v && v.self && +v.cid !== +aceCid).map((v) => { const fit = GP.vetFit(v, st, family); return { v, fit, whites: whites(fit) }; })
        .filter((y) => y.whites > 0).sort((a, b) => b.whites - a.whites || b.fit.score - a.fit.score).slice(0, GENERAL_POOL);
    }
    let labMemo = null;
    function labResult(c) {
      const vets = ctx.veterans().list, n = labReports(c), { list, missing } = labAces(c);
      const key = JSON.stringify([ctx.veterans().at, vets.length, n, list.map((a) => a.key + ":" + (found.get(a.key).at || ""))]);
      if (labMemo && labMemo.key === key) return labMemo;
      const plan = list.length && vets.length ? CP.labPlan(list, vets, n) : { picks: [], top: [], counted: 0 };
      // Each ace on her own: all the reports spent on her family.
      const each = list.map((a) => CP.labPlan([Object.assign({}, a, { order: a.pool ? a.pool.map((y) => y.v.id) : null })], vets, n));
      labMemo = { key, n, list, missing, plan, each };
      return labMemo;
    }
    const labSpark = (v, kind) => kind === "blue" ? F.STAT_LABELS[v.self.blue[0]] + " blue" : kind === "pink" ? F.APT_LABELS[v.self.pink[0]] + " pink" : "green (her unique)";
    const aceLabel = (a) => `${tName(a.t)} · ${ctx.cupLabel(a.q)}`;
    function labHTML(c) {
      const vets = ctx.veterans().list;
      const head = `<h4>${LAB.name}: where your reports go</h4>
        <p class="mini">${esc(labWhen())}. Each Factor Research Report adds 1★ to one of a veteran's own sparks: her <b>blue</b>, <b>pink</b> or <b>green</b>, up to 3★ (whites can't be raised; two reports can take one spark from 1★ to 3★). It changes her own sparks only: copies of her already in your other veterans' lines stay as they were. Reports you don't use are lost when it ends.</p>
        <div class="row-wrap"><label class="field"><span>Reports you have</span><input type="number" inputmode="numeric" min="0" max="9" step="1" id="cmpLabN" value="${labReports(c)}"></label><span class="mini">The event's gauge gives up to 3; add any you bought.</span></div>`;
      if (!vets.length) return head + `<p class="mini cmp-lab-out">Import your veterans first.</p>`;
      const L = labResult(c), fmtG = (g) => "+" + (Math.round(g * 100) / 100).toFixed(2) + " L";
      const as = { p1: "as Parent 1", gp: "as the new parent's parent" };
      const helps = (row) => row.per.map((q) => `${esc(aceLabel(L.list[q.i]))} <span class="mini">${as[q.as]} ${fmtG(q.gain)}</span>`).join("<br>");
      const raise = (p) => Object.keys(p.add).map((k) => `${esc(labSpark(p.v, k))} ${p.from[k]}★ → ${p.to[k]}★`).join(" + ") + (p.size > 1 ? ` <span class="mini">(${p.size} reports)</span>` : "");
      const reportNos = (list, i) => { const from = list.slice(0, i).reduce((n, p) => n + p.size, 0) + 1, to = from + list[i].size - 1; return from === to ? String(from) : from + "–" + to; };
      const advice = "The guides' advice for spare reports: a distance pink to 3★, or the blue of a grandparent with great whites.";
      const table = (plan, withFor) => `<div class="table-wrap"><table class="plan"><thead><tr><th>Reports</th><th>Veteran</th><th>Raise</th><th class="num">Adds</th>${withFor ? "<th>For</th>" : "<th>As</th>"}</tr></thead><tbody>${plan.picks.map((p, i) => `<tr><td class="num">${reportNos(plan.picks, i)}</td><td>${esc(vetName(p.v))}<div class="mini">${esc(sparks(p.v.self) || "")}</div></td><td>${raise(p)}</td><td class="num">${fmtG(p.gain)}</td><td class="mini">${withFor ? helps(p) : p.per.map((q) => as[q.as]).join(", ")}</td></tr>`).join("")}</tbody></table></div>`;
      // Each ace of your coming CMs on her own: all your reports on her family. The character
      // you picked above (her cup) shows; the others fold away below.
      const section = (a, i) => {
        const plan = L.each[i];
        const body = plan.picks.length ? table(plan, false) + (plan.left > 0 ? `<p class="mini cmp-lab-out">${plural(plan.left, "report")} left over: no other raise adds to her family.</p>` : "")
          : `<p class="mini cmp-lab-out">No raise changes her best family.</p>`;
        const pool = a.pool ? `<p class="mini cmp-lab-out"><b>Her general grandparents (${esc(STYLE_NAME[a.style] || a.style)}):</b> ${a.pool.length ? a.pool.map((y) => `${esc(vetName(y.v))} <span class="mini">(${y.fit.self.length}${y.fit.line.length ? "+" + y.fit.line.length : ""} general whites)</span>`).join(", ") : "none of your veterans has this style's general skills yet"}.</p>` : "";
        return `<h4>${esc(tName(a.t))} <span class="mini">· ${esc(ctx.cupLabel(a.q))}</span></h4>${pool}${body}`;
      };
      const sel = current(c), selKey = sel ? keyOf(c, sel) : null, at = L.list.findIndex((a) => a.key === selKey);
      const miss = sel && at === -1 ? L.missing.find((m) => m.q.id === c.cup && +m.t.id === +sel.tid) : null;
      const mine = at !== -1 ? section(L.list[at], at)
        : sel ? `<h4>${esc(tName(trainee(sel.tid)))} <span class="mini">· ${esc(ctx.cupLabel(cup(c)))}</span></h4><p class="mini cmp-lab-out">${cup(c).kind !== "cm" ? "The lab plans for your coming Champions Meetings: pick a CM cup in CM &amp; decks." : miss && miss.why ? "Not in yet: " + esc(miss.why) + "." : "Not in yet: run Find Parent 1 for her (step 2), then come back."}</p>` : "";
      const rest = L.list.map((a, i) => (i === at ? "" : section(a, i))).filter(Boolean);
      const each = mine + (rest.length ? `<details data-cmp-open="lab-others"${opened["lab-others"] ? " open" : ""}><summary class="mini">Your other aces of the coming CMs (${rest.length})</summary>${rest.join("")}</details>` : "");
      const team = L.list.length > 1 ? `<details data-cmp-open="lab-team"${opened["lab-team"] ? " open" : ""}><summary class="mini">Spread over the whole team</summary>${L.plan.picks.length ? table(L.plan, true) : `<p class="mini">No raise changes these aces' best families.</p>`}<p class="mini">The reports that add the most over every ace together (each ace counts the same).</p></details>` : "";
      return head + each + (L.list.length ? `<p class="mini cmp-lab-out">${advice}</p>` : "") + team
        + `<p class="mini cmp-lab-out"><b>Your coming CMs:</b> each ace's family as Find Parent 1 planned it (Parent 1, her parents, Parent 2). Grandparents only: a report counts what it adds to her family with the raised veteran as the new Parent 1's parent (the ace's grandparent), and only your ${GENERAL_POOL} best general grandparents for her running style can get one, most white sparks first (uma.guide's general parent skills for it, as in General grandparents): the one with the most gets the reports, on the raises that cup needs most, before the next one gets any; two or three reports on one veteran count together when one alone can't beat the plan.${L.missing.length ? ` Not in yet: ${L.missing.map((m) => esc(tName(m.t) + " · " + ctx.cupLabel(m.q) + " (" + (m.why || "no Find Parent 1") + ")")).join(", ")}.` : ""} After the event, import your veterans again so the site sees the new stars.</p>`;
    }

    // ⑤ The ace's family affinity: the minimum, or what's missing.
    // Your veterans for this cup (LightBirb's Parenting 201): where to branch off your core loop
    // (exit points) and which ones you can transfer (cleanout). Marks only; nothing is removed.
    function vetsHTML(r) {
      const VP = root.UmaVetPlan, vets = ctx.veterans().list;
      const lab = labOn() ? labHTML(st()) : "";
      if (!VP || !vets.length) return lab + `<p class="mini">Import your veterans (Parent 1, below the ranking) to see exit points and the cleanout.</p>`;
      const meta = ctx.SB.DATA.skills, family = (id) => (meta[id] ? meta[id][0] : id);
      const apt = (i) => F.APT_LABELS[i], stat = (i) => F.STAT_LABELS[i];
      let exits = "";
      if (r && r.x) {
        const course = r.x.race.preset.course, w = CP.want(r.x), gl = ctx.scenario().id === "grandlive";
        const list = VP.exitPoints(vets, { pinks: F.aptTargets(course, r.x.race.style).map((n) => n.i), blues: w.blue.map((b) => b.i), grandLive: gl, family, useful: new Set(Object.keys(CP.fam.families(r.x.rel))) });
        exits = `<h4>Exit points for this cup</h4><p class="mini">Veterans to branch off your core loop: a good blue (${gl ? "Grand Live: 2★+ stamina or 3★ guts or wit" : "2★+ in " + w.blue.map((b) => b.label).join(" or ")}) and a 2★+ pink of the cup (${F.aptTargets(course, r.x.race.style).map((n) => apt(n.i)).join(", ")}), most useful whites first.</p>`
          + (list.length ? `<div class="table-wrap"><table class="plan"><thead><tr><th>Veteran</th><th>Blue · pink</th><th class="num">Whites for her</th><th class="num">On her parents</th></tr></thead><tbody>${list.slice(0, 8).map((e) => `<tr><td>${esc(vetName(e.v))}</td><td>${stat(e.blue[0])} ${e.blue[1]}★ · ${apt(e.pink[0])} ${e.pink[1]}★${e.green ? ` · green ${e.green}★` : ""}</td><td class="num">${e.whites}</td><td class="num">${e.lineWhites}</td></tr>`).join("")}</tbody></table></div>`
            : `<p class="mini">None yet: no veteran has both. Your next loop run that rolls one is the exit point.</p>`);
      }
      // Each veteran as a parent for this ace: Keep / Usable / Retrain (vet-plan.js grade).
      if (r && r.x && VP.grade) {
        const w = CP.want(r.x), ace = r.x.ace && r.x.ace.cid;
        const o = { blue: w.blue.map((b) => b.i), pinks: w.pink.map((n) => n.i), whites: w.white.map((x) => x.family), family };
        const rows = vets.filter((v) => +v.cid !== +ace).map((v) => ({ v, g: VP.grade(v, o) }));
        const order = { keep: 0, usable: 1, retrain: 2 }, label = { keep: "Keep", usable: "Usable", retrain: "Retrain" }, cls = { keep: "good", usable: "warn", retrain: "bad" };
        rows.sort((a, b) => order[a.g.mark] - order[b.g.mark] || vetName(a.v).localeCompare(vetName(b.v)));
        const n = (k) => rows.filter((x) => x.g.mark === k).length;
        const UI = root.UmaUI, bar = UI && UI.filterHTML ? UI.filterHTML("vet-grade", [["keep", "Keep", n("keep")], ["usable", "Usable", n("usable")], ["retrain", "Retrain", n("retrain")]], { on: ["keep", "usable"], search: "Find a veteran" }) : "";
        exits = `<h4>Your veterans as her parent</h4>
          <p class="mini">Graded for this ace: <b>Keep</b> 3★ blue in her biggest gap (${esc(w.blue[0] ? w.blue[0].label : "–")}), 2★+ pink in ${w.pink.length ? w.pink.map((x) => esc(x.label)).join(" or ") : "no aptitude (none needed)"}, and 2+ of her top white targets; <b>Usable</b> 2★+ blue in a gap stat (${w.blue.map((b) => esc(b.label)).join(", ")}) and the right pink; <b>Retrain</b> otherwise. The family should also reach ${MIN_AFFINITY} affinity.</p>
          <p class="mini">${n("keep")} keep · ${n("usable")} usable · ${n("retrain")} retrain</p>
          ${bar}<div class="table-wrap"><table class="plan"><thead><tr><th>Veteran</th><th>Sparks</th><th>Grade</th><th>Why</th></tr></thead><tbody>${rows.map(({ v, g }) => `<tr data-tag="${g.mark}" data-text="${esc(vetName(v))}"><td>${esc(vetName(v))}</td><td class="mini">${esc(sparks(v.self) || "")}</td><td><span class="pill ${cls[g.mark]}">${label[g.mark]}</span></td><td>${g.why.length ? g.why.map(whyPill).join("") : g.mark === "keep" ? `<span class="mini">${g.whites.length} target white${g.whites.length === 1 ? "" : "s"}</span>` : ""}</td></tr>`).join("")}</tbody></table></div>` + exits;
      }
      const GP = root.UmaGeneralParents;
      const marks = VP.cleanout(vets, { family, aptName: apt, whiteName: (f) => familyName(f), general: GP ? (v, style) => GP.vetFit(v, style, family).score : null, generalStyles: ctx.parentStyles ? ctx.parentStyles() : null, styleName: (st) => GP ? GP.STYLE_LABEL[st] : st });
      const keep = vets.filter((v) => marks.get(v.id).keep), go = vets.filter((v) => !marks.get(v.id).keep);
      const cbar = root.UmaUI && root.UmaUI.filterHTML ? root.UmaUI.filterHTML("vet-cleanout", [["keep", "Keep", keep.length], ["transfer", "Safe to transfer", go.length]], { on: ["keep"], search: "Find a veteran" }) : "";
      return lab + exits + `<details data-cmp-open="cleanout"><summary class="mini">Veteran cleanout: ${keep.length} to keep, ${go.length} safe to transfer</summary>
        <p class="mini">Keeps the best blue + pink for each pink, your best of each character (her green), the only veteran with a 2★+ white, and your best general grandparent for each of your Medium &amp; Long team's styles (General grandparents). The rest are safe to transfer; the app removes nothing.</p>
        ${cbar}<div class="table-wrap"><table class="plan"><thead><tr><th>Veteran</th><th>Sparks</th><th>Mark</th></tr></thead><tbody>${keep.concat(go).map((v) => { const m = marks.get(v.id); return `<tr data-tag="${m.keep ? "keep" : "transfer"}" data-text="${esc(vetName(v))}"${m.keep ? "" : ' class="cmp-cut"'}><td>${esc(vetName(v))}</td><td class="mini">${sparks(v.self)}</td><td>${m.keep ? "Keep <span class=\"mini\">· " + esc(m.why.join("; ")) + "</span>" : "Safe to transfer"}</td></tr>`; }).join("")}</tbody></table></div></details>`;
    }
    // Two grandparent rules side by side (shown only): which one is right changes how much her
    // grandparents' whites count. Practice runs with a known family would settle it.
    function grandHTML(r) {
      const g = root.UmaVetPlan && r.p1 && r.p1.s ? root.UmaVetPlan.grandCheck(r.p1.s, F) : null;
      if (!g || !g.slots) return "";
      const n = (v) => (Math.round(v * 10) / 10).toFixed(1);
      return `<p class="mini"><b>Grandparent rule check:</b> her grandparents' ${g.slots} white spark${g.slots === 1 ? "" : "s"} give about <b>${n(g.app)}</b> hints with the app's rule (each grandparent's own affinity) and <b>${n(g.video)}</b> with LightBirb's (half her parent's bonus). ${Math.abs(g.app - g.video) < 0.15 ? "Same either way for this family." : "The app keeps its rule for now."}</p>`;
    }
    function checkHTML(r) {
      if (!r || !r.p1) return `<p class="mini">Find Parent 1 first.</p>`;
      const y = r.p1.aff, miss = MIN_AFFINITY - y.total, fam = y.family;
      const label = { p1: "Parent 1", g11: "her parent", g12: "her other parent", p2: "Parent 2", g21: "Parent 2's parent", g22: "Parent 2's other parent" };
      const rows = ["p1", "g11", "g12", "p2", "g21", "g22"].filter((k) => fam[k]).map((k) => `<tr><td>${label[k]}</td><td>${esc(ctx.charName(fam[k].cid))}${fam[k].known ? "" : ' <span class="mini">(to borrow: best affinity)</span>'}</td><td class="num">${fam[k].wins.length}</td></tr>`).join("");
      const head = miss <= 0 ? `<p class="ok"><b>✓ About ${y.total} ${y.symbol}</b>: ${MIN_AFFINITY}+ for the ace's family once you borrow.</p>`
        : `<p class="warn"><b>About ${y.total} ${y.symbol}: ${miss} short of ${MIN_AFFINITY}.</b> About ${Math.ceil(miss / 3)} more shared G1 wins (+3 for each pair that both won one), or rentals with more affinity with her.</p>`;
      return head + `<p class="mini">${y.filled.length ? `Known now: ${y.known}. The rest assumes the best-affinity characters for the slots you borrow, each with the G1s rentals most often win; uma.moe's affinity sort shows the real number.` : "Every member is known."}</p>
        ${grandHTML(r)}
        <details data-cmp-open="check"><summary class="mini">The family it counts</summary><div class="table-wrap"><table class="plan"><thead><tr><th>Slot</th><th>Character</th><th class="num">G1 wins</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
    }

    // The umaextractor import: its own panel on My Data → Import & backup; elsewhere a status
    // line that links there.
    // Why your veterans rank as they do, as the new parent's parent: what she gives the ace, her
    // help for the new parent's own training, and the family's affinity (250 or short).
    function vetWhyHTML(ranked) {
      if (!ranked.length) return "";
      const L = (v) => (v == null ? "–" : (Math.round(v * 100) / 100).toFixed(2));
      return `<details data-cmp-open="vet-why"${opened["vet-why"] ? " open" : ""}><summary class="mini">Why this order (${ranked.length} veteran${ranked.length === 1 ? "" : "s"})</summary><div class="table-wrap"><table class="plan"><thead><tr><th>#</th><th>Veteran</th><th class="num">For the ace</th><th class="num">Training help</th><th class="num">Family affinity</th><th>Sparks</th></tr></thead><tbody>${ranked.map((o, i) => `<tr${o.aff && o.aff.total < MIN_AFFINITY ? ' class="cmp-cut"' : ""}><td class="num">${i + 1}</td><td>${esc(vetName(o.v))}</td><td class="num">${L(o.ace != null ? o.ace : o.value)}</td><td class="num">${L(o.train)}</td><td class="num">${o.aff ? `~${o.aff.total}${o.aff.total < MIN_AFFINITY ? ` <span class="warn">(${MIN_AFFINITY - o.aff.total} short)</span>` : ""}` : "–"}</td><td class="mini">${esc(sparks(o.v.self) || "")}</td></tr>`).join("")}</tbody></table></div>
        <p class="mini">For the ace: her sparks' worth on the ace's race (whites by L × chance to fire, blues filling the ace's gaps, pinks, her unique), with each spark's chance raised by her affinity. Training help: what her blues add to the new parent's own stats; it only breaks near-ties (within 3%). Faded: the family can't reach ${MIN_AFFINITY} affinity even with the borrowed members.</p></details>`;
    }
    function importHTML(o) {
      const v = ctx.veterans(), n = v.list.length, owned = Object.keys(ctx.owned()).length;
      const status = `${n ? `${plural(n, "veteran")} imported ${esc(v.at || "")}` : "not imported yet"} · ${plural(owned, "card")} in My cards · ${plural(ctx.myUmas().size, "uma")} in My umas`;
      if (!(o && o.page)) return `<p class="mini cmp-import-line"><b>Umaextractor:</b> ${status} · <button type="button" class="linkish" data-goto-tab="data">${n ? "Import again" : "Import"}</button></p>`;
      return `<section class="panel cmp-import" id="cm-import">
        <h3>Umaextractor import</h3>
        <div class="row-wrap import-stats">
          <span class="pill ${n ? "good" : "warn"}"><b class="num">${n}</b> veteran${n === 1 ? "" : "s"}</span>
          <span class="pill"><b class="num">${ctx.myUmas().size}</b> in My umas</span>
          <span class="pill"><b class="num">${owned}</b> card${owned === 1 ? "" : "s"} in My cards</span>
          <span class="mini">${n ? `Imported ${esc(v.at || "")}` : "Not imported yet"}</span>
        </div>
        <p class="mini">Paste or pick umaextractor's JSON export: your veterans (for Parents), the umas you own (My umas) and your support cards (My cards). Import again any time; your cards' limit breaks never go down.</p>
        <textarea class="fp-vets" id="cmpVetsText" rows="4" placeholder="Paste the umaextractor JSON here"></textarea>
        <div class="row-wrap"><button type="button" class="btn small" id="cmpImport">Import</button><label class="btn ghost small">Pick the file<input type="file" accept=".json,application/json" id="cmpVetsFile" hidden></label></div>
      </section>`;
    }

    function howHTML() {
      const pct = Math.round(root.UmaCmPlan.SS_SHARE * 100);
      return `<details class="panel"><summary><b>How this works</b></summary><ul class="mini">
        <li><b>Gaps:</b> CM &amp; decks' prediction (16 careers, before inheritance) against your targets, or the race build's where you left one blank.</li>
        <li><b>Blue sparks:</b> each of the 6 family members gives +5/+12/+21 (1★/2★/3★) at the start, and each blue can fire at both inspirations (early April, Classic and Senior) at 70/80/90% × (1 + that uma's affinity/100) for +1–10/1–16/1–28. Grandparents use the same base chances: their own affinity is lower, which already makes them fire less (JP tests measured grandparent blues at about 90%/80% for 3★/2★ with no affinity).</li>
        <li><b>Pink:</b> the family's stars raise an aptitude at the start (1–3★ +1 grade, 4–6★ +2, 7–9★ +3, 10+ +4), never past A. A to S only happens when a pink fires at an inspiration (1/3/5% × affinity). Your rule: S distance; S surface for a sprint; style up to A.</li>
        <li><b>Whites:</b> the race's skills her deck doesn't already give. A parent you train turns a learned skill into a spark about 20% of the time (40% with its gold), +2.5% per copy her parents and grandparents carry; at SS, sparks come out 1★/2★/3★ 20/70/10%.</li>
        <li><b>Parent 1:</b> any of My umas, trained from your best veteran for her and a borrowed grandparent, ranked by what she gives the ace. A family under ${MIN_AFFINITY} affinity isn't skipped: it stays in the ranking with a warning saying how far short it is. Each G1 two family members both won adds +3.</li>
        <li><b>Her races:</b> career goals, then G1s her veteran won, then G1s rentals often won, at B aptitude or better, as many as keep ${pct}% of runs at SS: from your veterans' ratings in the scenario you train in (or the simulation when you have too few).</li>
        <li><b>uma.moe searches:</b> the affinity target and the other parent (her G1 wins) make uma.moe's affinity sort count the whole family. Blue asks for one stat, her biggest gap: 3★ on the rental and 7–9★ across her and her parents. Pink follows your rule, 3★+ across her line. Every listed white goes in as a preferred white (P0 first), which ranks rentals without removing any; the ones you tick are required (any number). Both parents' characters are left out.</li>
      </ul></details>`;
    }

    // After an import: if the parent you planned is in it, plan again with her as Parent 1.
    function afterImport() {
      const c = st(), a = current(c), d = a && deckOf(c, a), prefs = d && freshOf(d);
      const r = a && found.get(keyOf(c, a));
      if (prefs && prefs.setup !== "A" && prefs.useTrained !== false && d.cards && d.cards.length && !(r && r.trained) && CP.trainedParent(plansOf(prefs), ctx.veterans().list)) { ctx.gotoParents("p1"); findParents(); }
      else ctx.rerender();
    }

    // ---------- events ----------
    function jump(key) {
      if (["who", "races", "parent-deck", "rating"].includes(key)) { ctx.gotoParents(key === "parent-deck" ? "deck" : key); return; }
      ctx.gotoParents(key === "cup" ? "import" : key);
    }
    function click(e) {
      const t = e.target, c = st(), a = current(c);
      const jumpTo = t.closest("[data-cmp-jump]");
      if (jumpTo) { jump(jumpTo.dataset.cmpJump); return true; }
      if (t.closest("#cmpParents")) { findParents(); return true; }
      const tr = t.closest("[data-cmp-trained]");
      if (tr && a) { const pr = freshOf(deckOf(c, a)); pr.useTrained = tr.dataset.cmpTrained === "yes"; if (!pr.useTrained) delete pr.trainedId; ctx.save(); findParents(); return true; }
      const choose = t.closest("[data-cmp-p1]");
      if (choose && a) {
        const r = found.get(keyOf(c, a)), [kind, id] = choose.dataset.cmpP1.split("|");
        if (r) { const p1 = kind === "fresh" ? r.fresh.find(x => +x.t.id === +id) : r.vets.find(x => String(x.v.id) === id); if (p1) { if (kind === "fresh") freshOf(deckOf(c, a)).tid = p1.t.id; ctx.planFamily(p1, null, true); findParents(); } }
        return true;
      }
      if (t.closest("#cmpImport")) {
        const ta = document.getElementById("cmpVetsText");
        if (!ta || !ta.value.trim()) { ctx.flash("Paste the JSON first."); return true; }
        ctx.importVeterans(ta.value);
        afterImport();
        return true;
      }
      const useVet = t.closest("[data-cmp-use-vet]");
      if (useVet) {
        const r = lastVets && lastVets.find((o) => String(o.v.id) === useVet.dataset.cmpUseVet);
        if (r) { ctx.planFamily(r, null, true); ctx.save(); ctx.flash(`Parent 1 is now ${vetName(r.v)}. Press Find again to plan around her.`); ctx.rerender(); }
        return true;
      }
      const anyway = t.closest("[data-cmp-anyway]");
      if (anyway) { if (!c.parentsAnyway) c.parentsAnyway = {}; c.parentsAnyway[anyway.dataset.cmpAnyway] = true; ctx.save(); ctx.rerender(); return true; }
      const tmSum = t.closest("[data-tm-open] > summary");
      if (tmSum) { const d = tmSum.parentElement, k = d.dataset.tmOpen; maker(c).open[k] = !d.open; ctx.save(); if (k === "every" && !d.open) { e.preventDefault(); ctx.rerender(); return true; } return false; }
      if (t.closest("#tmAddMine")) { const m = maker(c), have = new Set(m.pool.map((x) => +x.tid)); [...ctx.myUmas()].filter((id) => trainee(id) && !have.has(+id)).forEach((id) => m.pool.push({ tid: +id, styles: [], fixed: false })); ctx.save(); ctx.rerender(); return true; }
      if (t.closest("#tmClear")) { maker(c).pool = []; ctx.save(); ctx.rerender(); return true; }
      const tmDel = t.closest("[data-tm-del]");
      if (tmDel) { maker(c).pool.splice(+tmDel.dataset.tmDel, 1); ctx.save(); ctx.rerender(); return true; }
      if (t.closest("#tmUse") || t.closest("[data-tm-use]")) {
        const id = t.closest("[data-tm-use]") ? t.closest("[data-tm-use]").dataset.tmUse : c.cup, q = P.list.find((x) => x.id === id);
        const r = q ? TM.best(q, maker(c).pool, makerOpts()) : null;
        if (!r || !r.team.length) return true;
        c.byCup[id] = r.team.map((x) => ({ tid: +x.tid, style: x.style }));
        c.sel[id] = r.team[0].tid; c.cup = id; editAce = null;
        ctx.flash(`${q.name}: your team is ${r.team.map((x) => tName(trainee(x.tid)) + " (" + STYLE_LABEL[x.style] + ")").join(", ")}.`);
        ctx.save(); ctx.rerender(); return true;
      }
      if (t.closest("#cmpTeam")) { if (c.teamFrom) delete c.teamFrom[c.cup]; c.byCup[c.cup] = ctx.pullTeam(cup(c)).filter((m) => ctx.myUmas().has(+m.tid)).slice(0, MAX_ACES); editAce = null; ctx.save(); ctx.rerender(); return true; }
      if (t.closest("#cmpAddAce")) { editAce = aces(c).length; ctx.rerender(); return true; }
      if (t.closest("#cmpAceDone")) { editAce = null; ctx.rerender(); return true; }
      let el;
      if ((el = t.closest("[data-cmp-edit]"))) { editAce = editAce === +el.dataset.cmpEdit ? null : +el.dataset.cmpEdit; ctx.rerender(); return true; }
      if ((el = t.closest("[data-cmp-ace-remove]"))) { aces(c).splice(+el.dataset.cmpAceRemove, 1); editAce = null; ctx.save(); ctx.rerender(); return true; }
      if ((el = t.closest("[data-cmp-sel]"))) { c.sel[c.cup] = +el.dataset.cmpSel; ctx.save(); ctx.rerender(); return true; }
      if (t.closest("#cmpPlanCup")) { planWholeCup(); return true; }
      if ((el = t.closest("[data-cmp-fav-del]"))) { c.favs = (c.favs || []).filter((x) => +x !== +el.dataset.cmpFavDel); ctx.save(); ctx.rerender(); return true; }
      if ((el = t.closest("[data-cmp-sel-goto]"))) { c.sel[c.cup] = +el.dataset.cmpSelGoto; ctx.save(); if (ctx.gotoParents) ctx.gotoParents("p1"); else ctx.rerender(); return true; }
      if ((el = t.closest("[data-cmp-start-ace]"))) {
        const x = aces(c).find((y) => +y.tid === +el.dataset.cmpStartAce), r = x && found.get(keyOf(c, x)), d = x && deckOf(c, x);
        if (r && r.p1 && ctx.startCareer) ctx.startCareer({ cup: c.cup, tid: x.tid, style: styleOf(x), cards: cardsNow(d), family: r.p1.f });
        return true;
      }
      if (t.closest("[data-cmp-labnote-off]")) { c.labNoteOff = true; ctx.save(); ctx.rerender(); return true; }
      if (t.closest("[data-cmp-start]") && a) {
        const r = found.get(keyOf(c, a)), d = deckOf(c, a);
        if (r && r.p1 && ctx.startCareer) ctx.startCareer({ cup: c.cup, tid: a.tid, style: styleOf(a), cards: cardsNow(d), family: r.p1.f });
        return true;
      }
      if (t.closest("[data-cmp-key-save]")) { const k = document.querySelector("[data-cmp-key]"); if (k && k.value.trim()) { setKey(k.value.trim()); ctx.flash("Key saved in this browser."); } ctx.rerender(); return true; }
      if (t.closest("[data-cmp-key-forget]")) { setKey(""); ctx.rerender(); return true; }
      const lk = t.closest("[data-cmp-gp-lookup]");
      if (lk && a) { const box = document.querySelector(`[data-cmp-gp-trainer="${lk.dataset.cmpGp}"]`); lookupGp(c, a, lk.dataset.cmpGp, box && box.value); return true; }
      const gpNone = t.closest("[data-cmp-gp-none]");
      if (gpNone && a) { const pr = freshOf(deckOf(c, a)), k = gpNone.dataset.cmpGp; pr.picks[k] = pr.picks[k] || {}; pr.picks[k].noMatch = !pr.picks[k].noMatch; ctx.save(); ctx.rerender(); return true; }
      const gpVet = t.closest("[data-cmp-gp-vet]");
      if (gpVet && a) {
        const pr = freshOf(deckOf(c, a)), k = gpVet.dataset.cmpGp, v = ctx.veterans().list.find((y) => String(y.id) === gpVet.dataset.cmpGpVet);
        if (v) { pr.picks[k] = Object.assign(pr.picks[k] || {}, { gp: { tid: v.tid, white: (v.self.white || []).map((w) => w.slice()), blue: (v.self.blue || [0, 0]).slice(), pink: (v.self.pink || [0, 0]).slice(), green: +v.self.green || 0, wins: (v.self.wins || []).slice(), own: v.id } }); pr.tid = +k; ctx.save(); findParents(); }
        return true;
      }
      const gpEl = t.closest("[data-cmp-gp]");
      if (gpEl && a && (t.closest("[data-cmp-gp-use]") || t.closest("[data-cmp-gp-clear]") || t.closest("[data-cmp-gp-white-del]"))) {
        const prefs = freshOf(deckOf(c, a)), tid = gpEl.dataset.cmpGp, pick = prefs.picks[tid] = prefs.picks[tid] || {};
        if (t.closest("[data-cmp-gp-white-del]") && pick.gp) { const id = t.closest("[data-cmp-gp-white-del]").dataset.cmpGpWhiteDel; pick.gp.white = pick.gp.white.filter((w) => String(w[0]) !== id); ctx.save(); ctx.rerender(); return true; }
        if (t.closest("[data-cmp-gp-clear]")) delete pick.gp;
        prefs.tid = +tid; ctx.save(); findParents(); return true;
      }
      const req = t.closest("[data-cmp-require]");
      if (req && a) {
        const prefs = req.dataset.cmpRentalScope === "training" ? freshOf(deckOf(c, a)).rental : deckOf(c, a).rental;
        const box = req.closest("fieldset");
        prefs.required = req.dataset.cmpRequire === "all" ? [...box.querySelectorAll("[data-cmp-rental-white]")].map((x) => x.dataset.cmpRentalWhite) : [];
        ctx.save(); ctx.rerender(); return true;
      }
      if (t.closest("[data-cmp-follow]")) { followDeck(); return true; }
      if (t.closest("[data-cmp-improve]") && a) {
        const r = found.get(keyOf(c, a));
        if (!r || !r.train || job || ctx.deckRun() != null) return true;
        // ③ has to hold her (her races, this deck) before its optimizer can run for her.
        if (!sentThere(r)) sendTraining(r, null, true);
        ctx.improveDeck();
        ctx.rerender();
        return true;
      }
      const send = t.closest("[data-cmp-send]");
      if (send && a) {
        const r = found.get(keyOf(c, a));
        if (!r || !r.train) return true;
        sendTraining(r, send.dataset.cmpSend);
        return true;
      }
      return false;
    }
    // Set her up below (① her, ② her races, ③ her deck, ④ the skills to buy) from the plan.
    function sendTraining(r, section, quiet) {
      const c = st(), f = r.train.f;
      ctx.trainParent({ setup: trainingKey(r), cup: c.cup, style: r.style, rank: "SS", ace: { cid: r.t.cid, tid: r.t.id }, p1: { cid: f.t.cid, tid: f.t.id }, parents: f.parents, cards: r.train.deck.cards, cardsFrom: r.train.deck.source === "yours" ? "optimizer" : "planner", races: r.train.agenda.filter((x) => !x.free).map((x) => x.name), wins: f.f.p1.wins.slice(), must: f.extra.whites.list.slice(0, 5).map((x) => x.id), quiet }, section);
      // Setting her up changes the family it was planned from: still the same plan, not a stale one.
      r.inputs = inputsKey(c);
      ctx.rerender();
    }
    function change(e) {
      const t = e.target, c = st(), ds = t.dataset, a = current(c);
      if (t.id === "tmAdd") { if (t.value && trainee(t.value)) { const m = maker(c); if (!m.pool.some((x) => +x.tid === +t.value)) m.pool.push({ tid: +t.value, styles: [], fixed: false }); ctx.save(); ctx.rerender(); } return true; }
      if (ds.tmStyle != null) {
        const [i, sty] = ds.tmStyle.split(","), x = maker(c).pool[+i];
        if (x) { const tr = trainee(x.tid), cur = x.styles && x.styles.length ? x.styles.slice() : TM.goodStyles(tr); const next = t.checked ? [...new Set(cur.concat(sty))] : cur.filter((y) => y !== sty); if (!next.length) { ctx.flash("Leave at least one style ticked."); ctx.rerender(); return true; } x.styles = TM.stylesOf(tr).filter((y) => next.includes(y)); }
        ctx.save(); ctx.rerender(); return true;
      }
      if (ds.tmFixed != null) { const x = maker(c).pool[+ds.tmFixed]; if (x) x.fixed = t.checked; ctx.save(); ctx.rerender(); return true; }
      if (t.id === "cmpCup") { c.cup = t.value; editAce = null; ctx.save(); ctx.rerender(); return true; }
      if (ds.cmpTrainedPick != null && a) { if (t.value) { const pr = freshOf(deckOf(c, a)); pr.trainedId = t.value; pr.useTrained = true; ctx.save(); findParents(); } return true; }
      if (ds.cmpFavAdd != null) { if (t.value) { c.favs = [...new Set((c.favs || []).concat(+t.value))]; ctx.save(); ctx.rerender(); } return true; }
      if (t.id === "cmpLabN") { c.labReports = t.value === "" ? "" : Math.max(0, Math.min(9, Math.round(+t.value) || 0)); ctx.save(); ctx.rerender(); return true; }
      if (t.id === "cmpVetsFile") {
        const file = t.files && t.files[0];
        if (file) { const fr = new root.FileReader(); fr.onload = () => { ctx.importVeterans(String(fr.result)); afterImport(); }; fr.readAsText(file); }
        return true;
      }
      if (ds.cmpAce != null) {
        const list = aces(c), i = +ds.cmpAce, tid = t.value ? +t.value : null;
        if (!tid) list.splice(i, 1);
        else if (list.some((x, j) => j !== i && trainee(x.tid).cid === trainee(tid).cid)) { ctx.flash("She's already on the team."); ctx.rerender(); return true; }
        else {
          // The style worth most on this track, not one teammates already run (the team's rule).
          const pick = ctx.styleFor && ctx.styleFor(cup(c), tid, list.filter((x, j) => x && j !== i).map(styleOf));
          list[i] = { tid, style: (pick && pick.style) || bestStyle(trainee(tid)) }; c.sel[c.cup] = tid; editAce = null;
        }
        c.byCup[c.cup] = list.filter(Boolean);
        ctx.save(); ctx.rerender();
        return true;
      }
      if (a && ds.cmpStylematch != null) { freshOf(deckOf(c, a)).styleMatch = t.checked; ctx.save(); findParents(); return true; }
      if (a && ds.cmpSetup != null) { freshOf(deckOf(c, a)).setup = t.value; ctx.save(); findParents(); return true; }
      if (a && ds.cmpGp != null && (ds.cmpGpField != null || ds.cmpGpWhite != null || ds.cmpGpWhiteStars != null || ds.cmpGpWin != null)) {
        const prefs = freshOf(deckOf(c, a)), pick = prefs.picks[ds.cmpGp] = prefs.picks[ds.cmpGp] || {};
        if (ds.cmpGpField === "tid") { if (!t.value) delete pick.gp; else pick.gp = Object.assign({ blue: [0, 0], pink: [0, 0], green: 0, white: [], wins: [] }, pick.gp || {}, { tid: +t.value }); }
        else if (pick.gp) {
          const gp = pick.gp, v = +t.value;
          if (ds.cmpGpField === "blue0") gp.blue[0] = v; else if (ds.cmpGpField === "blue1") gp.blue[1] = v;
          else if (ds.cmpGpField === "pink0") gp.pink[0] = v; else if (ds.cmpGpField === "pink1") gp.pink[1] = v;
          else if (ds.cmpGpField === "green") gp.green = v;
          else if (ds.cmpGpWhiteStars != null) gp.whiteStars = v;
          else if (ds.cmpGpWhite != null && t.value) gp.white = gp.white.filter((w) => String(w[0]) !== t.value).concat([[+t.value, gp.whiteStars || 1]]);
          else if (ds.cmpGpWin != null) gp.wins = t.checked ? [...new Set(gp.wins.concat(ds.cmpGpWin))] : gp.wins.filter((n) => n !== ds.cmpGpWin);
        }
        ctx.save(); ctx.rerender(); return true;
      }
      if (a && ds.cmpTrainingVet != null) {
        const prefs = freshOf(deckOf(c, a)), tid = ds.cmpTrainingVet;
        prefs.tid = +tid; prefs.picks[tid] = prefs.picks[tid] || {};
        prefs.picks[tid].veteran = t.value;
        ctx.save(); findParents(); return true;
      }
      if (a && ds.cmpRental != null) { (ds.cmpRentalScope === "training" ? freshOf(deckOf(c, a)).rental : deckOf(c, a).rental)[ds.cmpRental] = t.value; ctx.save(); ctx.rerender(); return true; }
      if (a && ds.cmpRentalWhite != null) {
        const prefs = ds.cmpRentalScope === "training" ? freshOf(deckOf(c, a)).rental : deckOf(c, a).rental, have = new Set(prefs.required || []);
        if (t.checked) have.add(ds.cmpRentalWhite); else have.delete(ds.cmpRentalWhite);
        prefs.required = [...have]; ctx.save(); ctx.rerender(); return true;
      }
      if (t.id === "cmpVetsText" || ds.cmpKey != null || ds.cmpGpTrainer != null) return true;
      return false;
    }

    return { teamParts, makerPaneHTML, renderParents, renderVeterans, cupSummaryHTML: () => cupSummaryHTML(st()), click, change, st, followDeck, refreshStatus: () => {}, importHTML,
      // Saving and restoring each ace's Find Parent 1 result (results-store.js).
      results: () => [...found.entries()], restore,
      // The uma.moe link builder and its settings list (General grandparents' borrow search).
      umaMoe: (q) => CP.umaMoe(q), searchSummary: (x) => CP.searchSummary(x, ctx.skillName) };
  }

  const api = { create, PLAN_RACES, MIN_AFFINITY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.UmaCmTab = api;
})(typeof window !== "undefined" ? window : globalThis);
