/* VCT MANAGE 2.0 - sim_core.js
   Standalone port of the game's match model, with no browser or game globals.
   Runs in Node 18+ and in browsers (ES2020). Load the JSON files in ../data and pass them to createSim().

   What it does
   - simulateMap(teamA, teamB, opts): one map, round by round, with economy, duels, plant/defuse,
     and a per-player box score: K/D/A, ACS, ADR, KAST, HS%, FK/FD, KPR/APR, rating proxy.
   - simulateSeries(teamA, teamB, {bo}): Bo1/3/5 with summed box scores.
   - simulateLeague(teamKeys, {runs, bo, double}): round robin many times -> expected wins, finish odds.
   - projectPlayer / projectRoster(ids, years): next-season OVR projection from age and potential.

   Where each part comes from in the game (see reference_source.js)
   - duel odds:          mpHostRound (logistic on power gap / 12) + rating() modifiers
   - player power:       mpPow (0.45 OVR + aim/fire/entry/util/cons mix)
   - economy:            mpHostRound buy rules (pistol / eco / half / full) and buy penalties
   - box score:          msKill / msRoundEnd, replaced here by the public combat-score rules
   - upset model:        UPSET / offDay / upsetP (team "form" for the day)
   - aging / potential:  potOf / agePass, made deterministic
*/
(function (root) {
"use strict";

function mulberry32(seed) { let a = seed >>> 0; return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

function createSim(data, cfg) {
  cfg = Object.assign({ seed: Date.now() % 1e9, difficulty: "basic", year: 2026, duelScale: 15, bigK: 0.04, tradeWindow: 4, killBonusScale: 0.72, tradeRate: 0.45,
    dayForm: true, streakBonus: 0.25, defBonus: 1.5, useCoach: true, measure: false, saveRate: 0.6, apK: 0.40, saveGap: 1, t0: 13, gapPre: 13, mapScale: 77,
    tactics: true, kSite: 0, kRot: 0, kUtil: 0, kPat: 0 }, cfg || {});
  /* tactics: site and agent-utility model (needs data.mapProfile); kSite: duel modifier per defender missing from the attacked
     site against an even spread; kRot: per second of rotation above the map mean; kUtil: per utility point; kPat: per unit of the pattern table (CMAT).
     tools/tactics_check.js measures what they do to round win rates; values in tools/engine_cfg.json */
  /* measure: true switches four rules to read players' real records directly (first duel from real FK/FD, HS% from real HS%,
     assists from real APR, and saves when a side is down 2+). Set by the web app; off keeps the original game behaviour. */
  /* measurement mode: dayForm false (no game "off day" upsets), streakBonus 0 (no momentum), useCoach false (no coach bonus) */
  let rnd = mulberry32(cfg.seed);
  const R = () => rnd();
  const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const pick = a => a[Math.floor(R() * a.length)];

  const P = new Map(data.players.map(p => [p.id, p]));
  const TEAMS = new Map();
  (data.teams || []).forEach(t => TEAMS.set(t.key, { key: t.key, name: t.name, region: t.region, tier: 1, roster: t.roster.slice(0, 5) }));
  (data.t2teams || []).forEach(t => { const k = "t2:" + t.n; TEAMS.set(k, { key: k, name: t.n, region: t.r, league: t.lg, tier: 2, roster: t.ros.slice(0, 5) }); });
  const AG = data.agents || [];
  /* ---------- sites and agent utility ----------
     data.mapProfile (tools/build_map_profile.py): sites of each map, attacker approaches (entr), defender rotation seconds
     (rot) and the utility pro teams bring to the map. data.agentSkills (tools/build_agent_skills.py): utility tags of each
     agent from the official ability descriptions. Each round the attackers pick a site and the defenders a setup; the
     round's duels get a modifier from (1) how many defenders stand on the site against an even spread, (2) how long the
     others take to rotate there, (3) the attackers' execute utility against the defenders' hold utility before the plant
     and post-plant against retake utility after it. Utility is scored against the map's pro average, and the site terms
     average to zero with even site picks and the default setup, so default play keeps the measured side balance. */
  const MP = (data.mapProfile && data.mapProfile.maps) || {};
  const UT = AG.map(a => (data.agentSkills && data.agentSkills[a.en] && data.agentSkills[a.en].util) || {});
  const W = {
    exec: { smoke: 1.0, flash: 0.8, nearsight: 0.5, recon: 0.7, cc: 0.5, damage: 0.3, mobility: 0.3 },
    hold: { trap: 1.0, damage: 0.6, cc: 0.6, recon: 0.5, wall: 0.5, smoke: 0.3, flash: 0.3, nearsight: 0.2 },
    pp: { damage: 1.0, cc: 0.6, trap: 0.6, smoke: 0.5, wall: 0.4, nearsight: 0.3 },
    retake: { flash: 0.8, recon: 0.8, smoke: 0.6, cc: 0.5, heal: 0.4, nearsight: 0.4, mobility: 0.3 }
  };
  function utilOf(T, idx) { const u = {}; idx.forEach(i => { const v = UT[T.pl[i].ag] || {}; for (const k in v) u[k] = (u[k] || 0) + v[k]; }); return u; }
  function uScore(u, w, cap, oppCounter) {
    let s = 0;
    for (const k in w) { let v = u[k] || 0; if (k === "smoke" && cap) v = Math.min(v, cap); if (k === "trap") v *= 1 - 0.25 * Math.min(2, oppCounter || 0); s += w[k] * v; }
    return s;
  }
  function siteNames(map) { return MP[map] ? Object.keys(MP[map].sites) : null; }
  /* a team's plan on a map: the map's own settings over the "*" (all maps) settings */
  function tacOf(T, map) { if (!T.tac) return null; return Object.assign({}, T.tac["*"] || {}, T.tac[map] || {}); }
  /* attack and defense patterns and the attacker bonus for each pair: VCT MANAGE 2.0 (the owner's game), in its duel
     units; cfg.kPat scales them to this engine. default x hold = 0, so default play is unchanged. */
  const APAT = ["default", "rush", "tail", "split", "contact", "fake"], DPAT = ["hold", "retake", "push", "stack"];
  const CMAT = { rush: { hold: -0.5, retake: 1.5, push: 2.5, stack: 0 }, default: { hold: 0, retake: 0.5, push: -2.5, stack: 1.5 }, tail: { hold: 1.5, retake: -2, push: -1, stack: 1 },
    split: { hold: 2.5, retake: -1.5, push: 0, stack: 0 }, contact: { hold: 1.5, retake: 0, push: -3, stack: 0.5 }, fake: { hold: 0.5, retake: -1.5, push: -0.5, stack: 2.5 } };

  /* oppObs: what the defenders have shown on this map (auto attack only): sites they stacked get picked less */
  function chooseSite(T, map, names, oppObs) {
    const t = tacOf(T, map), stS = s => oppObs && oppObs.nD ? (oppObs.stack[s] || 0) / oppObs.nD : 0;
    const w = names.map(n => t && t.atk ? Math.max(0, +(t.atk[n] || 0)) : oppObs ? 1 / (1 + 2 * stS(n)) : 1), sum = w.reduce((a, b) => a + b, 0);
    if (!sum) return pick(names);
    let r = R() * sum; for (let i = 0; i < names.length; i++) { r -= w[i]; if (r <= 0) return names[i]; } return names[names.length - 1];
  }
  function defSetup(T, map, names) { const t = tacOf(T, map), d = t && t.def; return d && names.includes(d) ? d : ""; }
  function atkPat(T, map, site) {
    const t = tacOf(T, map), p = t && APAT.includes(t.ap) ? t.ap : "default", M = MP[map];
    /* a split needs a second route into the site: mid on maps that have one (and reach that site), a neighbouring lane on 3-site maps */
    if (p === "split" && M && Object.keys(M.sites).length === 2 && !(M.mid_to || []).includes(site)) return "default";
    return p;
  }
  function defPat(T, map, setup) { if (setup) return "stack"; const t = tacOf(T, map); return t && DPAT.includes(t.dp) && t.dp !== "stack" ? t.dp : "hold"; }
  /* ---------- automatic patterns (ap / dp "auto") ----------
     Each round the team reads what the other side has shown on this map so far (obs, with a small prior of default / hold
     and an even site spread), scores every pattern by its expected value in the pattern table against that mix, adds a
     small lean from the map and its own comp, and picks with a softmax (tau 0.8), so it adapts without becoming fixed.
     Attack: rush leans on long rotations to the site, contact on recon, fake on smokes; a split is left out where the
     site has no second route. Defense: a stack on the site the attackers hit most is valued by the extra defenders it
     puts there against the ones it pulls from the other sites (kSite / kPat converts that into pattern units). */
  const TAU = 0.8;
  function softPick(sc) { const ks = Object.keys(sc), mx = Math.max(...ks.map(k => sc[k])), e = ks.map(k => Math.exp((sc[k] - mx) / TAU)), s = e.reduce((a, b) => a + b, 0); let r = R() * s; for (let i = 0; i < ks.length; i++) { r -= e[i]; if (r <= 0) return ks[i]; } return ks[ks.length - 1]; }
  function share(o) { const s = Object.values(o).reduce((a, b) => a + b, 0) || 1, out = {}; for (const k in o) out[k] = o[k] / s; return out; }
  function newObs() { return { ap: { default: 2 }, dp: { hold: 2 }, site: {}, stack: {}, nD: 0 }; }
  function autoAtk(T, map, site, oppObs) {
    const M = MP[map], names = Object.keys(M.sites), pd = share(oppObs.dp), ua = utilOf(T, [0, 1, 2, 3, 4]), avg = M.util || {};
    const meanRot = names.reduce((a, n) => a + M.sites[n].rot, 0) / names.length, sc = {};
    APAT.forEach(ap => {
      if (ap === "split" && names.length === 2 && !(M.mid_to || []).includes(site)) return;
      let v = 0; for (const d in pd) v += pd[d] * CMAT[ap][d];
      if (ap === "rush") v += 0.15 * (M.sites[site].rot - meanRot);
      if (ap === "contact") v += 0.3 * ((ua.recon || 0) - (avg.recon || 0));
      if (ap === "fake") v += 0.3 * ((ua.smoke || 0) - (avg.smoke || 0));
      sc[ap] = v;
    });
    return softPick(sc);
  }
  function autoDef(T, map, oppObs) {
    const M = MP[map], names = Object.keys(M.sites), n = names.length, pa = share(oppObs.ap), ud = utilOf(T, [0, 1, 2, 3, 4]), avg = M.util || {};
    const ev = d => { let v = 0; for (const a in pa) v -= pa[a] * CMAT[a][d]; return v; }, sc = {};
    ["hold", "retake", "push"].forEach(d => sc[d] = ev(d));
    sc.retake += 0.2 * (uScore(ud, W.retake) - uScore(avg, W.retake));
    sc.push += 0.3 * (((ud.mobility || 0) + (ud.flash || 0)) - ((avg.mobility || 0) + (avg.flash || 0)));
    /* stack: the site hit most so far, with one prior hit per site */
    const hits = names.map(s => 1 + (oppObs.site[s] || 0)), tot = hits.reduce((a, b) => a + b, 0), xi = hits.indexOf(Math.max(...hits)), P = hits[xi] / tot;
    const st = n === 2 ? 3.5 : 3, gain = P * (st - 5 / n) + (1 - P) * ((5 - st) / (n - 1) - 5 / n);
    sc["stack:" + names[xi]] = ev("stack") + (cfg.kPat ? cfg.kSite / cfg.kPat : 0) * gain;
    const k = softPick(sc);
    return k.startsWith("stack:") ? { dp: "stack", setup: k.slice(6) } : { dp: k, setup: "" };
  }
  /* compEdge: the duel modifier a comp gives team X against team Y's comp on a map, worked out from the same terms the
     round engine adds (agent proficiency, utility before and after the plant against the map's pro average, sites
     weighted evenly, default patterns), without playing rounds. Used to rank many candidate comps before scrims decide. */
  function compEdge(X, Y, map, compX) {
    const M = MP[map]; if (!M) return 0;
    const cY = (Y.compMap && Y.compMap[map]) || Y.compBase || {};
    const agX = X.pl.map(p => compX && compX[p.id] != null ? compX[p.id] : p.ag), agY = Y.pl.map(p => cY[p.id] != null ? cY[p.id] : p.ag);
    const uOf = ags => { const u = {}; ags.forEach(a => { const v = UT[a] || {}; for (const k in v) u[k] = (u[k] || 0) + v[k]; }); return u; };
    const am = (T, ags) => T.pl.reduce((s, p, i) => s + ((p.prof[ags[i]] || 50) - 60) / 12, 0) / 5;
    const ux = uOf(agX), uy = uOf(agY), avg = M.util || {}, names = Object.keys(M.sites);
    const pre = (ua, ud) => names.reduce((s, n) => { const cap = M.sites[n].entr + 1; return s + cfg.kUtil * ((uScore(ua, W.exec, cap) - uScore(avg, W.exec, cap)) - (uScore(ud, W.hold, 0, ua.counter) - uScore(avg, W.hold, 0, avg.counter))); }, 0) / names.length;
    const post = (ua, ud) => cfg.kUtil * ((uScore(ua, W.pp, 0, ud.counter) - uScore(avg, W.pp, 0, avg.counter)) - (uScore(ud, W.retake) - uScore(avg, W.retake)));
    const atk = 0.75 * pre(ux, uy) + 0.25 * post(ux, uy), def = -(0.75 * pre(uy, ux) + 0.25 * post(uy, ux));
    return am(X, agX) - am(Y, agY) + (atk + def) / 2;
  }
  /* defenders on the attacked site: even spread by default; a stack puts 3.5 (2 sites) or 3 (3 sites) on one site */
  function presence(setup, site, n) { if (!setup) return 5 / n; const st = n === 2 ? 3.5 : 3; return setup === site ? st : (5 - st) / (n - 1); }
  const UPSET = (data.tactics && data.tactics.UPSET) || { basic: { S: 5.6, sd: 2.4, p: 0.24 } };
  const COACH = new Map(((data.coaches && data.coaches.t1) || []).map(c => [c.team, c]).concat(((data.coaches && data.coaches.t2) || []).map(c => ["t2:" + c.t2n, c])));

  /* ---------- players ---------- */
  const A0 = { aim: 50, fire: 50, frag: 50, surv: 50, entry: 50, util: 50, kast: 50, cons: 50, big: 50, flex: 50, exp: 50 };
  const PRIOR = { r: 0.97, acs: 196, kd: 0.98, kast: 71, adr: 129, kpr: 0.69, apr: 0.28, fkfd: 1.0, hs: 28 };
  function player(id, over) {
    const p = typeof id === "object" ? id : P.get(id); if (!p) throw new Error("unknown player " + id);
    const A = Object.assign({}, A0, p.A || {});
    const s = Object.assign({}, PRIOR, p.s || {});
    return Object.assign({ id: p.id, name: p.name, role: p.role, ovr: p.ovr, A, s, prof: p.prof || [], topag: p.topag || [], mapf: p.mapf || null }, over || {});
  }
  /* pow: the duel strength used by the 1v1 engine, 0.45 x OVR + the attributes (0-100) with weights cfg.powW
     (tools/engine_cfg.json; the attribute part sums to 0.55). Attributes missing from a player count as 50. */
  const POWW = cfg.powW || { aim: 0.2, fire: 0.12, entry: 0.08, util: 0.07, cons: 0.08 }, POWK = Object.keys(POWW);
  const POWO = cfg.powO != null ? cfg.powO : 0.45;
  const pow = p => POWO * p.ovr + POWK.reduce((t, k) => t + POWW[k] * (p.A[k] != null ? p.A[k] : 50), 0);

  /* agent comp: each player's best agent (by proficiency) without duplicates, trying to cover the 4 roles.
     fixed: player id -> agent index chosen by the user (kept as is; -1 or null means pick automatically).
     prio: player id -> agent indexes in the order the user ranked them; a free agent higher on that list is taken first */
  function pickComp(list, fixed, prio) {
    const used = new Set(), roles = {}, out = {};
    list.forEach(p => { const f = fixed && fixed[p.id]; if (f != null && f >= 0 && AG[f] && !used.has(f)) { out[p.id] = f; used.add(f); roles[AG[f].role] = (roles[AG[f].role] || 0) + 1; } });
    const order = list.filter(p => out[p.id] == null).sort((a, b) => (a.role === "flex") - (b.role === "flex"));
    order.forEach(p => {
      let best = -1, bv = -1e9;
      const pr = prio && prio[p.id];
      AG.forEach((a, i) => { if (used.has(i)) return; const r = pr ? pr.indexOf(i) : -1; const v = (r >= 0 ? 300 - 20 * r : (p.prof[i] || 20)) - (roles[a.role] ? 12 * roles[a.role] : 0) + (p.topag[0] === a.en ? 6 : 0); if (v > bv) { bv = v; best = i; } });
      used.add(best); roles[AG[best].role] = (roles[AG[best].role] || 0) + 1; out[p.id] = best;
    });
    return out;
  }

  function team(keyOrIds, opts) {
    opts = opts || {};
    let name = opts.name || "Custom", ids = keyOrIds, key = opts.key || null, region = null;
    if (typeof keyOrIds === "string") { const t = TEAMS.get(keyOrIds); if (!t) throw new Error("unknown team " + keyOrIds); ids = t.roster; name = t.name; key = t.key; region = t.region; }
    const pl = ids.slice(0, 5).map(id => player(id, opts.over && opts.over[typeof id === "object" ? id.id : id]));
    /* rosters with fewer than 5 players get a generic stand-in (OVR 68) so a map can still be played */
    while (pl.length < 5) pl.push(player({ id: "standin" + pl.length + ":" + name, name: "Stand-in " + (pl.length + 1), role: "flex", ovr: 68, A: { aim: 45, fire: 45, frag: 45, surv: 45, entry: 45, util: 45, kast: 45, cons: 45, big: 45, flex: 45, exp: 40 } }));
    /* agent comp: automatic pick, then the user's choices for the team (opts.comp, player id -> agent index) and per map
       (opts.compMap[map]). Applied at the start of each map (applyComp). */
    const base = pickComp(pl, opts.comp || {}, opts.prio), compMap = {};
    Object.entries(opts.compMap || {}).forEach(([m, c]) => { compMap[m] = pickComp(pl, Object.assign({}, opts.comp || {}, c), opts.prio); });
    pl.forEach(p => setAgent(p, base[p.id]));
    const co = opts.coach || (key && COACH.get(key)) || null;
    return { key, name, region, pl, coach: co, mapProf: opts.mapProf || {}, compBase: base, compMap, tac: opts.tac || null, ovr: Math.round(pl.reduce((a, p) => a + p.ovr, 0) / pl.length) };
  }

  function setAgent(p, ag) { p.ag = ag; p.agRole = AG[ag] ? AG[ag].role : p.role; const d = (p.prof[ag] || 50) - 60; p.agMod = (d < 0 ? d * (1.2 - (p.A.flex != null ? p.A.flex : 50) / 250) : d) / 12; }   /* flex: a wide agent pool loses less off his best agents */
  function applyComp(T, map) { const c = (T.compMap && T.compMap[map]) || T.compBase; if (c) T.pl.forEach(p => { if (c[p.id] != null) setAgent(p, c[p.id]); }); }

  /* ---------- team "form" for the day (upset model) ---------- */
  function strength(T) { return T.ovr + (cfg.useCoach && T.coach ? Math.min(2, ((T.coach.y || 0) + (T.coach.intl || 0)) / 8) : 0); }
  function dayForm(A, B) {
    const U = UPSET[cfg.difficulty] || UPSET.basic, g = strength(A) - strength(B);
    const off = gap => gap > 0 && R() < U.p ? -Math.min(7, 2.6 + gap * 0.45) : 0;
    return [gauss() * U.sd * 0.35 + off(g) * 0.5, gauss() * U.sd * 0.35 + off(-g) * 0.5];
  }

  /* ---------- one map ---------- */
  const KB = [0, 150, 130, 110, 90, 70];            // kill bonus by enemies alive at the kill (5..1)
  const MKB = [0, 0, 50, 100, 150, 200];            // multi-kill bonus
  function newLine(p) { return { id: p.id, name: p.name, role: p.role, agent: AG[p.ag] ? AG[p.ag].en : null, rounds: 0, k: 0, d: 0, a: 0, fk: 0, fd: 0, hs: 0, dmg: 0, cs: 0, kast: 0, mk: [0, 0, 0, 0, 0, 0], clutchW: 0 }; }

  /* opts.explore (0 or 1): that team picks its attack site, attack pattern and defence pattern (a stack on a random site)
     uniformly at random each round, whatever its plan says, so the round win rate of each choice can be compared fairly
     (the other team plays its own plan). Used by the web app's tactics analysis. */
  function simulateMap(A, B, opts) {
    opts = Object.assign({ map: "Ascent", startAtk: R() < 0.5 ? 0 : 1, form: null }, opts || {});
    applyComp(A, opts.map); applyComp(B, opts.map);
    const T = [A, B], box = [A.pl.map(newLine), B.pl.map(newLine)];
    const intl = !!(A.region && B.region && A.region !== B.region);   /* teams of two regions: the big-stage attribute counts */
    const form = opts.form || (cfg.dayForm ? dayForm(A, B) : [0, 0]);
    const mapMod = [0, 1].map(i => ((T[i].mapProf[opts.map] != null ? T[i].mapProf[opts.map] : 55) - 55) / 12);
    /* per-map form from real per-map records: rating delta on this map x duel power per rating point (measure mode) */
    const mapPow = [A, B].map(t => t.pl.map(p => cfg.measure && p.mapf && p.mapf[opts.map] ? p.mapf[opts.map] * cfg.mapScale : 0));
    /* defender bonus: per map from real side round win rates when given (cfg.defBonusMap), else one value */
    const defB = cfg.defBonusMap && cfg.defBonusMap[opts.map] != null ? cfg.defBonusMap[opts.map] : cfg.defBonus;
    /* per-map constants (comps are set for the whole map): duel power, who-takes-the-fight weights, damage base, team utility */
    const powC = T.map(t => t.pl.map(pow));
    const wFirst = T.map(t => t.pl.map(p => p.A.entry + (p.agRole === "duelist" ? 25 : 0) + p.s.fkfd * 20));
    const wLater = T.map(t => t.pl.map(p => cfg.pickInv ? Math.pow(p.s.kpr * (1 + 1 / Math.max(0.3, p.s.kd)), cfg.pickInv) : 30 + p.A.aim * 0.3 + p.s.kpr * 60));
    const chipC = T.map(t => t.pl.map(p => Math.max(8, p.s.adr - p.s.kpr * 135 - p.s.apr * 40)));
    const ALL5 = [0, 1, 2, 3, 4], utilC = [utilOf(A, ALL5), utilOf(B, ALL5)], avgC = new Map();
    const avgS = (key, f) => { let v = avgC.get(key); if (v === undefined) { v = f(); avgC.set(key, v); } return v; };
    const score = [0, 0], cash = [800, 800], lossN = [0, 0], streak = [0, 0], rounds = [], obs = [newObs(), newObs()];
    let rn = 0;
    while (true) {
      const half = rn < 12 ? 0 : rn < 24 ? 1 : (rn % 2);
      const atk = half === 0 ? opts.startAtk : 1 - opts.startAtk, def = 1 - atk;
      if (rn === 12 || (rn >= 24 && rn % 2 === 0 && rn === 24)) { cash[0] = cash[1] = 800; lossN[0] = lossN[1] = 0; }
      const buy = [0, 1].map(t => (rn === 0 || rn === 12) ? "pistol" : rn >= 24 ? "full" : cash[t] >= 3400 ? "full" : cash[t] >= 2000 ? "half" : "eco");
      [0, 1].forEach(t => { cash[t] = Math.max(0, cash[t] - (buy[t] === "pistol" ? 800 : buy[t] === "full" ? Math.min(cash[t], 3900) : buy[t] === "half" ? Math.round(cash[t] * 0.8) : Math.min(cash[t], 400))); });
      const bm = t => buy[t] === "eco" ? -10 : buy[t] === "half" ? -3.5 : 0;
      const mod = [0, 1].map(t => bm(t) + form[t] + mapMod[t] + Math.min(1, streak[t] * cfg.streakBonus) + (t === def ? defB : 0) + (opts.mod ? opts.mod[t] || 0 : 0));
      const alive = [[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]], rk = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], ra = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], kastF = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
      /* site and utility modifiers for this round (added to the attackers' duels; pre-plant, then post-plant) */
      const names = cfg.tactics ? siteNames(opts.map) : null;
      let site = null, setup = "", ap = "default", dp = "hold", preM = 0, ppM = 0, ppK = 1;
      if (names) {
        const M = MP[opts.map], nS = names.length, sd = M.sites, ta = tacOf(T[atk], opts.map) || {}, td = tacOf(T[def], opts.map) || {};
        const aAuto = ta.ap === "auto", dAuto = td.dp === "auto" && !td.def;
        site = opts.explore === atk ? pick(names) : chooseSite(T[atk], opts.map, names, aAuto ? obs[def] : null);
        if (opts.explore === def) { dp = pick(DPAT); setup = dp === "stack" ? pick(names) : ""; }
        else if (dAuto) ({ dp, setup } = autoDef(T[def], opts.map, obs[atk]));
        else { setup = defSetup(T[def], opts.map, names); dp = defPat(T[def], opts.map, setup); }
        ap = opts.explore === atk ? pick(APAT.filter(x => x !== "split" || nS !== 2 || (M.mid_to || []).includes(site))) : aAuto ? autoAtk(T[atk], opts.map, site, obs[def]) : atkPat(T[atk], opts.map, site);
        /* both sides see what was played once the round is over */
        obs[atk].ap[ap] = (obs[atk].ap[ap] || 0) + 1; obs[atk].site[site] = (obs[atk].site[site] || 0) + 1;
        obs[def].dp[dp] = (obs[def].dp[dp] || 0) + 1; obs[def].nD++; if (setup) obs[def].stack[setup] = (obs[def].stack[setup] || 0) + 1;
        /* the pattern table (CMAT) carries the pattern-against-pattern balance; on top, patterns change how much the map
           structure and the comps matter (all scaled on deviations from the map's pro average, so they add no fixed
           bonus): a rush leans on the site's rotation time and less on utility, a lurk also stretches rotations, a split
           (second route needed) makes one more smoke useful and the defenders' hold utility count less, contact leans on
           recon, a fake spends some utility, a retake leans on retake utility instead of hold utility */
        const pres = presence(setup, site, nS);
        let exK = 1, hoK = 1, rotK = setup && setup !== site ? 1.5 : 1, capAdd = 0, reconK = 1;
        if (ap === "rush") { exK = 0.5; rotK *= 1.5; }
        if (ap === "split") { hoK = 0.75; capAdd = 1; }
        if (ap === "tail") rotK *= 1.3;
        if (ap === "contact") reconK = 1.4;
        if (ap === "fake") exK = 0.8;
        if (dp === "retake") { hoK *= 0.6; ppK = 1.3; }
        const meanRot = names.reduce((a, n) => a + sd[n].rot, 0) / nS, cap = sd[site].entr + 1;
        const ua = utilC[atk], ud = utilC[def], avg = M.util || {};
        const wx = reconK === 1 ? W.exec : Object.assign({}, W.exec, { recon: W.exec.recon * reconK });
        const ex = exK * (uScore(ua, wx, cap + capAdd) - avgS("x" + reconK + ":" + (cap + capAdd), () => uScore(avg, wx, cap + capAdd))), ho = hoK * (uScore(ud, W.hold, 0, ua.counter) - avgS("h", () => uScore(avg, W.hold, 0, avg.counter)));
        preM = cfg.kSite * (5 / nS - pres) + cfg.kRot * (sd[site].rot - meanRot) * rotK + cfg.kUtil * (ex - ho) + cfg.kPat * CMAT[ap][dp];
      }
      const deaths = []; let t = cfg.measure ? cfg.t0 + R() * 12 : 2 + R() * 4, plant = null, winner = -1, how = "elim", first = true, tradeNext = null;
      const speed = 3, plantAt = [72, 60, 46, 34, 22][speed - 1] + R() * 10;
      /* who takes the next fight: entry-heavy first contact, then players who take more duels in real life. With cfg.pickInv
         the weight is (kills + deaths per round)^pickInv, so a player's share of later duels follows his real involvement */
      const pickW = (tm, isFirst) => { const a = alive[tm], src = isFirst ? wFirst[tm] : wLater[tm]; let s = 0; for (let j = 0; j < a.length; j++) s += src[a[j]]; let r = R() * s; for (let j = 0; j < a.length; j++) { r -= src[a[j]]; if (r <= 0) return a[j]; } return a[a.length - 1]; };
      while (winner < 0) {
        if (!plant && t >= plantAt && alive[atk].length >= Math.max(1, alive[def].length - 1)) {
          plant = { t };
          if (names) {
            const M = MP[opts.map], avg = M.util || {}, fa = alive[atk].length / 5, fd = alive[def].length / 5;
            const ua = utilOf(T[atk], alive[atk]), ud = utilOf(T[def], alive[def]);
            ppM = cfg.kUtil * ((uScore(ua, W.pp, 0, ud.counter) - fa * uScore(avg, W.pp, 0, avg.counter)) - ppK * (uScore(ud, W.retake) - fd * uScore(avg, W.retake)));
          }
        }
        if (!plant && t > 100) { winner = def; how = "time"; break; }
        if (cfg.measure) {
          const na = alive[atk].length, nd = alive[def].length;
          if (!plant && t >= plantAt + 12 && na <= nd - cfg.saveGap) { winner = def; how = "time"; break; }        /* attackers save */
          if (plant && nd <= na - cfg.saveGap && R() < cfg.saveRate) { winner = atk; how = "det"; break; }          /* defenders save */
        }
        if (plant && t > plant.t + 45) { winner = atk; how = "det"; break; }
        /* trade fights: right after a kill the killer is often swung on by a teammate of the victim */
        let ia = pickW(atk, first), id = pickW(def, first);
        if (tradeNext) { if (tradeNext.tm === atk && alive[atk].includes(tradeNext.i)) ia = tradeNext.i; if (tradeNext.tm === def && alive[def].includes(tradeNext.i)) id = tradeNext.i; tradeNext = null; }
        const pa = T[atk].pl[ia], pd = T[def].pl[id];
        const lone = alive[atk].length === 1 && alive[def].length >= 2 ? 1 : alive[def].length === 1 && alive[atk].length >= 2 ? -1 : 0;
        const num = (alive[atk].length - alive[def].length) * (lone ? 0.6 : 1.8);
        /* one player left against 2+: his survival (deaths per round) and his level on the big stage carry the clutch */
        const clu = q => ((q.A.surv != null ? q.A.surv : q.A.cons) + (q.A.big != null ? q.A.big : q.A.cons)) / 2;
        const comp = lone === 1 ? (clu(pa) - 55) / 20 : lone === -1 ? -(clu(pd) - 55) / 20 : 0;
        const bigT = intl ? ((pa.A.big != null ? pa.A.big : 50) - (pd.A.big != null ? pd.A.big : 50)) * cfg.bigK : 0;   /* international match */
        const entry = first ? (pa.A.entry - 50) * 0.05 + (pa.agRole === "duelist" ? 1.5 : 0) : 0;
        const x = cfg.measure && first
          ? Math.log(Math.max(0.3, pa.s.fkfd) / Math.max(0.3, pd.s.fkfd)) + (mod[atk] - mod[def] + (R() - 0.5) * 6) / cfg.duelScale   /* first duel: real FK/FD odds */
          : (powC[atk][ia] - powC[def][id] + mapPow[atk][ia] - mapPow[def][id] + pa.agMod - pd.agMod + mod[atk] - mod[def] + (plant ? ppM : preM) + num + comp + entry + bigT + (plant ? 2.5 : 0) + (R() - 0.5) * 6) / cfg.duelScale;   /* the game uses 12; 15 matches real round-win spreads better */
        const aWin = R() < 1 / (1 + Math.exp(-x)), kt = aWin ? atk : def, vt = 1 - kt, ki = aWin ? ia : id, vi = aWin ? id : ia;
        const enemiesAlive = alive[vt].length;
        alive[vt] = alive[vt].filter(i => i !== vi);
        const K = box[kt][ki], V = box[vt][vi], kp = T[kt].pl[ki];
        K.k++; V.d++; rk[kt][ki]++; kastF[kt][ki] = 1; K.cs += (KB[enemiesAlive] || 70) * cfg.killBonusScale;
        if (R() < Math.max(0.08, Math.min(0.6, kp.s.hs / 100 + (cfg.measure ? 0 : (kp.A.aim - 50) * 0.0015)))) K.hs++;
        if (first) { K.fk++; V.fd++; first = false; }
        deaths.push({ tm: vt, i: vi, by: [kt, ki], t });
        deaths.forEach(d => { if (d.by[0] === vt && d.by[1] === vi && t - d.t <= cfg.tradeWindow) kastF[d.tm][d.i] = 1; });   /* traded */
        const mates = alive[kt].filter(i => i !== ki); let n = 0;
        mates.forEach(m => { if (n >= 2) return; const mp = T[kt].pl[m]; const pr = cfg.measure ? cfg.apK * (0.12 + mp.s.apr) * (0.9 + mp.A.util / 500) : ({ initiator: 0.5, controller: 0.4, sentinel: 0.3, duelist: 0.22 }[mp.agRole] || 0.35) * (0.6 + mp.s.apr) * (0.8 + mp.A.util / 200) * 0.5; if (R() < pr) { box[kt][m].a++; ra[kt][m]++; kastF[kt][m] = 1; n++; } });
        if (!alive[atk].length) { winner = def; how = plant ? "defuse" : "elim"; break; }
        if (!alive[def].length) { winner = atk; how = "elim"; break; }
        if (R() < cfg.tradeRate) { tradeNext = { tm: kt, i: ki }; t += 0.5 + R() * 2.5; } else t += cfg.measure ? 2.5 + R() * (plant ? 6 : cfg.gapPre) : 2.5 + R() * (plant ? 6 : 10);
      }
      /* damage and combat score: kills carry ~140 dmg, assists 30-60, plus chip damage tuned to each player's real ADR */
      [0, 1].forEach(tm => T[tm].pl.forEach((p, i) => {
        const L = box[tm][i], k = rk[tm][i], a = ra[tm][i], survived = alive[tm].includes(i);
        const chipMean = chipC[tm][i];
        const dmg = Math.round(k * (120 + R() * 30) + a * (30 + R() * 30) + chipMean * (0.3 + R() * 1.4));
        L.dmg += dmg; L.cs += dmg + MKB[Math.min(5, k)] + (a && !k ? 25 * a : 0) + csOff(p); L.rounds++; L.mk[Math.min(5, k)]++;
        let kf = survived || kastF[tm][i]; const ko = kastOff(p) / 100;
        if (ko) { const base = Math.min(0.97, Math.max(0.3, p.s.kast / 100 - ko)); if (!kf && ko > 0 && R() < ko / (1 - base)) kf = 1; else if (kf && ko < 0 && R() < -ko / base) kf = 0; }
        if (kf) L.kast++;
      }));
      score[winner]++; streak[winner] = Math.max(0, streak[winner]) + 1; streak[1 - winner] = 0;
      cash[winner] += 3000 + alive[winner].length * 0; lossN[winner] = 0; lossN[1 - winner] = Math.min(3, lossN[1 - winner] + 1);
      cash[1 - winner] += 1900 + 500 * (lossN[1 - winner] - 1);
      [0, 1].forEach(tm => { cash[tm] = Math.min(9000, cash[tm] + rk[tm].reduce((x, y) => x + y, 0) * 200); });
      rounds.push({ rn, atk, winner, how, buy, site, setup, ap, dp, plant: !!plant });
      rn++;
      const [a, b] = score;
      if ((a >= 13 || b >= 13) && Math.abs(a - b) >= 2) break;
      if (rn > 60) break;
    }
    return { map: opts.map, score, winner: score[0] > score[1] ? 0 : 1, rounds, box: box.map(side => side.map(finishLine)) };
  }
  /* cfg.csFit [c0, c1, c2]: the engine's own combat score beyond damage per round, fitted as c0 + c1 KPR + c2 APR over
     simulated players. A player whose real ACS minus ADR is above that line (multi-kills, opening kills worth more) gets the
     difference added each round, so his ACS keeps his real gap to his ADR. */
  function csOff(p) { const C = cfg.csFit, s = p.s; if (!C || !s || s.acs == null) return 0; if (p._cso == null) p._cso = s.acs - s.adr - (C[0] + C[1] * s.kpr + C[2] * s.apr); return p._cso; }
  /* cfg.kastFit [c0, c1, c2, c3]: the engine's own KAST (%) fitted as c0 + c1 KPR + c2 APR + c3 deaths per round over
     simulated players (tools/fit_kast.js). A player's real KAST minus that line is his gap (trades, survival habits the
     duel model does not carry): each round a missing KAST is credited, or a credited one dropped, with the probability
     that moves his rate by that gap. cfg.kastSq [c, m]: the target is his real KAST pulled c of the way to m, the tier-1
     mean, so the simulated spread (real spread plus the sampling noise of the simulated rounds) matches the real one;
     the order of players is unchanged. */
  function kastOff(p) { const C = cfg.kastFit, s = p.s; if (!C || !s || s.kast == null) return 0; if (p._ko == null) { const Q = cfg.kastSq || [0, 71]; p._ko = s.kast - Q[0] * (s.kast - Q[1]) - (C[0] + C[1] * s.kpr + C[2] * s.apr + C[3] * s.kpr / Math.max(0.3, s.kd)); } return p._ko; }
  function finishLine(L) {
    const r = Math.max(1, L.rounds);
    const o = Object.assign({}, L, { acs: Math.round(L.cs / r), adr: Math.round(L.dmg / r), kpr: +(L.k / r).toFixed(3), apr: +(L.a / r).toFixed(3), kd: +(L.d ? L.k / L.d : L.k).toFixed(2),
      kastPct: Math.round(L.kast / r * 100), hsPct: L.k ? Math.round(L.hs / L.k * 100) : 0 });
    /* rating: with cfg.ratingCoef, the linear fit of vlr.gg's rating on KPR, deaths per round, ADR, KAST, APR and FK/FD
       (tools/fit_rating.py); otherwise the original proxy */
    const C = cfg.ratingCoef;
    if (C) { o.rating = +(C[0] + C[1] * o.kpr + C[2] * (L.d / r) + C[3] * o.adr / 100 + C[4] * L.kast / r + C[5] * o.apr + C[6] * Math.log((L.fk + 0.5) / (L.fd + 0.5))).toFixed(2); return o; }
    o.rating = +(0.35 * (o.kpr / 0.72) + 0.2 * ((1 - L.d / r) / 0.28) + 0.2 * (o.adr / 135) + 0.15 * (o.kastPct / 72) + 0.1 * ((o.apr + 0.1) / 0.38)).toFixed(2);
    return o;
  }
  function sumLines(lines) {
    const out = {}; lines.forEach(L => { const o = out[L.id] = out[L.id] || newLine({ id: L.id, name: L.name, role: L.role, ag: -1 }); o.agent = L.agent;
      ["rounds", "k", "d", "a", "fk", "fd", "hs", "dmg", "cs", "kast", "clutchW"].forEach(k => o[k] += L[k]); L.mk.forEach((v, i) => o.mk[i] += v); });
    return Object.values(out).map(finishLine);
  }

  const MAP_POOL = (data.maps && data.maps.pool) || ["Bind", "Haven", "Lotus", "Sunset", "Abyss", "Corrode", "Summit"];
  function simulateSeries(A, B, opts) {
    opts = Object.assign({ bo: 3 }, opts || {});
    const maps = opts.maps || MAP_POOL.slice().sort(() => R() - 0.5).slice(0, opts.bo);
    const form = cfg.dayForm ? dayForm(A, B) : [0, 0], need = Math.ceil(opts.bo / 2), res = []; let w = [0, 0];
    for (const m of maps) { if (w[0] >= need || w[1] >= need) break; const r = simulateMap(A, B, { map: m, form }); res.push(r); w[r.winner]++; }
    return { teams: [A.name, B.name], series: w, winner: w[0] > w[1] ? 0 : 1, maps: res,
      box: [sumLines(res.flatMap(r => r.box[0])), sumLines(res.flatMap(r => r.box[1]))] };
  }

  /* fast series result without box scores (for big season runs): same idea as the game's simAI */
  /* returns the map score [a, b]; quickSeries keeps the original winner-only interface */
  function quickSeriesScore(A, B, bo) {
    const U = UPSET[cfg.difficulty] || UPSET.basic; let ga = strength(A), gb = strength(B); const g = ga - gb;
    ga += gauss() * U.sd + (g > 0 && R() < U.p ? -Math.min(7, 2.6 + g * 0.45) : 0); gb += gauss() * U.sd + (g < 0 && R() < U.p ? -Math.min(7, 2.6 - g * 0.45) : 0);
    const p = 1 / (1 + Math.exp(-(ga - gb) / U.S)), need = Math.ceil(bo / 2); let x = 0, y = 0; while (x < need && y < need) (R() < p ? x++ : y++); return [x, y];
  }
  function quickSeries(A, B, bo) { const s = quickSeriesScore(A, B, bo); return s[0] > s[1] ? 0 : 1; }

  function simulateLeague(teams, opts) {
    opts = Object.assign({ runs: 1000, bo: 3, double: false, detailed: false }, opts || {});
    const T = teams.map(t => typeof t === "string" ? team(t) : t), n = T.length;
    const stat = T.map(t => ({ name: t.name, key: t.key, ovr: t.ovr, wins: 0, place: new Array(n).fill(0) }));
    for (let run = 0; run < opts.runs; run++) {
      const w = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let g = 0; g < (opts.double ? 2 : 1); g++) {
        const r = opts.detailed ? simulateSeries(T[i], T[j], { bo: opts.bo }).winner : quickSeries(T[i], T[j], opts.bo); w[r === 0 ? i : j]++; }
      const order = w.map((v, i) => [v + R() * 0.01, i]).sort((a, b) => b[0] - a[0]);
      order.forEach(([, i], pl) => { stat[i].place[pl]++; stat[i].wins += w[i]; });
    }
    return stat.map(s => ({ name: s.name, key: s.key, ovr: s.ovr, avgWins: +(s.wins / opts.runs).toFixed(2), pFirst: +(s.place[0] / opts.runs).toFixed(3),
      pTop4: +(s.place.slice(0, 4).reduce((a, b) => a + b, 0) / opts.runs).toFixed(3) })).sort((a, b) => b.avgWins - a.avgWins);
  }

  /* ---------- next-season projection (deterministic version of potOf + agePass) ---------- */
  const BIRTH = data.birthdates || {};
  function ageOf(p) { const b = BIRTH[p.id] || BIRTH[p.name] || BIRTH[String(p.name).toLowerCase()]; if (b) return cfg.year - b[0] - ((b[1] > 11 || (b[1] === 11 && b[2] > 19)) ? 1 : 0); const h = hash(p.id); return 19 + h % 7 + (h >> 3) % 5; }
  function potential(p) {
    const grp = p.tier === 2 || p.status === "T2" ? "t2" : p.status === "FA" ? "fa" : "t1";
    const raw = p.potUp != null ? p.potUp : (grp === "t2" ? 5 : 4), perf = p.s ? Math.max(-3, Math.min(grp === "t1" ? 8 : 5, (p.s.r - 1.0) * 45)) : 0;
    const mul = grp === "t1" ? 1 : 0.75, cap = grp === "t2" ? 14 : grp === "fa" ? 11 : 99, b = p.ovr;
    /* young players always keep some room to grow (by age, scaled by ageK), even after a flat season */
    const K = cfg.ageK || 1, a0 = ageOf(p), floor = K * (a0 <= 20 ? 4 : a0 <= 22 ? 3 : a0 <= 24 ? 1.5 : 0);
    const up = Math.max(floor, Math.min(cap * K, Math.round((raw + perf) * mul * (b >= 82 ? 0.45 : b >= 76 ? 0.75 : 1) * K)));
    return Math.min(105, Math.max(Math.min((grp === "t1" ? 99 : grp === "fa" ? 89 : 85) + 4 * (K - 1), b + up), b + floor));
  }
  function projectPlayer(id, years) {
    const p = typeof id === "object" ? id : P.get(id); let ovr = p.ovr, age = ageOf(p); const pot = potential(p), path = [];
    for (let y = 1; y <= (years || 1); y++) {
      age++;
      /* cfg.ageK scales growth, decline and the ceiling allowance together (1 = the original curve) */
      const K = cfg.ageK || 1, grow = K * (age <= 21 ? 4 : age <= 23 ? 3 : age <= 25 ? 2 : age <= 27 ? 1 : 0);
      const decline = K * (age <= 24 ? 0 : age <= 26 ? 0.15 : age <= 28 ? 0.6 : age <= 30 ? 1.3 : 2.0);   /* expected value of agePass */
      ovr = Math.max(35, Math.min(105, ovr + Math.min(grow, Math.max(0, pot - ovr)) - decline));   /* same range as build_regions.py */
      path.push({ year: cfg.year + y, age, ovr: Math.round(ovr * 10) / 10 });
    }
    return { id: p.id, name: p.name, now: p.ovr, pot, path };
  }
  function projectRoster(ids, years) { return ids.map(id => projectPlayer(id, years)); }
  /* a team for a future season: OVR replaced by the projection, attributes scaled with it */
  function futureTeam(ids, years, opts) {
    const over = {}; ids.forEach(id => { const pr = projectPlayer(id, years), d = pr.path[pr.path.length - 1].ovr - pr.now, p = P.get(id);
      over[id] = { ovr: Math.round(pr.path[pr.path.length - 1].ovr), A: Object.fromEntries(Object.entries(p.A || {}).map(([k, v]) => [k, Math.max(0, Math.min(100, v + d * 1.2))])) }; });
    return team(ids, Object.assign({}, opts, { over }));
  }

  return { players: P, teams: TEAMS, agents: AG, player, team, pickComp, pow, simulateMap, simulateSeries, quickSeries, quickSeriesScore, simulateLeague, strength, sumLines,
    compEdge, projectPlayer, projectRoster, futureTeam, potential, ageOf, reseed: s => { rnd = mulberry32(s); } };
}

if (typeof module !== "undefined" && module.exports) module.exports = { createSim };
else root.VCTSim = { createSim };
})(typeof globalThis !== "undefined" ? globalThis : this);
