/* node tools/fit_pow.js [iterations]
   Fits the attribute weights of the engine's duel strength (cfg.powW, tools/engine_cfg.json) to real stats: every tier-1
   team plays its own region (as tools/calibrate.js), and the score is the mean correlation of simulated with real
   rating, KPR, ADR, ACS, KAST and K/D over tier-1 players, minus 0.5 x the mean |simulated SD / real SD - 1| of the same
   stats (so the spread of players stays right). Coordinate search: each weight is moved up and down in turn, a move is
   kept when the score improves (the same seeds every time, so differences are not luck). Prints the best weights. */
const fs = require("fs"), path = require("path"); const { createSim } = require(path.join(__dirname, "..", "engine", "sim_core.js"));
const D = f => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", f)));
const data = { players: D("players.json"), teams: D("teams.json"), t2teams: D("t2teams.json"), agents: D("agents.json"), maps: D("maps.json"), birthdates: D("birthdates.json"), mapProfile: D("map_profile.json"), agentSkills: D("agent_skills.json") };
const P = new Map(data.players.map(p => [p.id, p])), C = D("rating_formula.json").coef;
const base = Object.assign({ defBonusMap: D("mapmeta.json").defBonus }, JSON.parse(fs.readFileSync(path.join(__dirname, "engine_cfg.json"))));
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const corr = (x, y) => { const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; x.forEach((v, i) => { a += (v - mx) * (y[i] - my); b += (v - mx) ** 2; c += (y[i] - my) ** 2; }); return a / Math.sqrt(b * c); };
const KS = ["r", "kpr", "adr", "acs", "kast", "kd"];
function evalW(powW, seed) {
  const sim = createSim(data, Object.assign({}, base, { powW, seed: seed || 7, dayForm: false, streakBonus: 0, useCoach: false }));
  const T = data.teams.map(t => sim.team(t.key)), agg = {};
  for (let i = 0; i < T.length; i++) for (let j = 0; j < T.length; j++) {
    if (i === j || data.teams[i].region !== data.teams[j].region) continue;
    for (let m = 0; m < 12; m++) { const r = sim.simulateMap(T[i], T[j], { map: data.maps.pool[(i + j + m) % 7] });
      r.box.flat().forEach(L => { const a = agg[L.id] = agg[L.id] || { r: 0, k: 0, d: 0, a: 0, dmg: 0, cs: 0, kast: 0, fk: 0, fd: 0 }; a.r += L.rounds; for (const k of ["k", "d", "a", "dmg", "cs", "kast", "fk", "fd"]) a[k] += L[k]; }); }
  }
  const rows = Object.entries(agg).filter(([id]) => P.get(id) && P.get(id).s && !P.get(id).est).map(([id, a]) => ({ real: P.get(id).s, sim: { kpr: a.k / a.r, adr: a.dmg / a.r, acs: a.cs / a.r, kast: a.kast / a.r * 100, kd: a.k / a.d, apr: a.a / a.r,
    r: C[0] + C[1] * a.k / a.r + C[2] * a.d / a.r + C[3] * a.dmg / a.r / 100 + C[4] * a.kast / a.r + C[5] * a.a / a.r + C[6] * Math.log((a.fk + 0.5) / (a.fd + 0.5)) } }));
  const st = {}; let rs = 0, sp = 0;
  KS.forEach(k => { const x = rows.map(r => r.real[k]), y = rows.map(r => r.sim[k]), c = corr(x, y), q = sd(y) / sd(x); st[k] = [+c.toFixed(3), +q.toFixed(2)]; rs += c; sp += Math.abs(q - 1); });
  return { score: rs / KS.length - 0.5 * sp / KS.length, st };
}
const score = w => (evalW(w, 7).score + evalW(w, 11).score) / 2;
if (require.main === module) {
  let w = Object.assign({}, base.powW), best = score(w); const it = +(process.argv[2] || 3);
  console.log("start", best.toFixed(4), JSON.stringify(w));
  for (let pass = 0; pass < it; pass++) {
    const step = [0.03, 0.015, 0.008, 0.004][Math.min(pass, 3)];
    for (const k of Object.keys(w)) for (const dir of [1, -1]) {
      const t = Object.assign({}, w, { [k]: Math.max(0, +(w[k] + dir * step).toFixed(3)) }); if (t[k] === w[k]) continue;
      const s = score(t); if (s > best + 1e-4) { best = s; w = t; console.log(pass, k, dir > 0 ? "+" : "-", best.toFixed(4)); }
    }
  }
  console.log("best", best.toFixed(4), JSON.stringify(w)); console.log(JSON.stringify(evalW(w, 7).st));
}
module.exports = { evalW };
