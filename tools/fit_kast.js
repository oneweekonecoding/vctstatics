/* node tools/fit_kast.js  ->  prints cfg.kastFit [c0, c1, c2, c3]
   Plays the calibration schedule (every tier-1 team against its own region, 12 maps, tools/engine_cfg.json settings)
   with the KAST gap switched off, then fits each player's simulated KAST (%) as c0 + c1 KPR + c2 APR + c3 DPR on his
   real KPR, APR and deaths per round (least squares, tier-1 players with records). The engine adds each player's real
   KAST minus that line (see kastOff in engine/sim_core.js). */
const fs = require("fs"), path = require("path"); const { createSim } = require(path.join(__dirname, "..", "engine", "sim_core.js"));
const D = f => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", f)));
const data = { players: D("players.json"), teams: D("teams.json"), t2teams: D("t2teams.json"), agents: D("agents.json"), maps: D("maps.json"), birthdates: D("birthdates.json"), mapProfile: D("map_profile.json"), agentSkills: D("agent_skills.json") };
const P = new Map(data.players.map(p => [p.id, p]));
const cfg = Object.assign({ defBonusMap: D("mapmeta.json").defBonus }, JSON.parse(fs.readFileSync(path.join(__dirname, "engine_cfg.json"))), { kastFit: null });
const X = [], Y = [];
for (const seed of [7, 11, 13]) {
  const sim = createSim(data, Object.assign({}, cfg, { seed, dayForm: false, streakBonus: 0, useCoach: false }));
  const T = data.teams.map(t => sim.team(t.key)), agg = {};
  for (let i = 0; i < T.length; i++) for (let j = 0; j < T.length; j++) {
    if (i === j || data.teams[i].region !== data.teams[j].region) continue;
    for (let m = 0; m < 12; m++) sim.simulateMap(T[i], T[j], { map: data.maps.pool[(i + j + m) % 7] }).box.flat().forEach(L => { const a = agg[L.id] = agg[L.id] || { r: 0, kast: 0 }; a.r += L.rounds; a.kast += L.kast; });
  }
  Object.entries(agg).forEach(([id, a]) => { const p = P.get(id); if (!p || !p.s || p.est || p.tier !== 1) return; const s = p.s; X.push([1, s.kpr, s.apr, s.kpr / Math.max(0.3, s.kd)]); Y.push(a.kast / a.r * 100); });
}
/* normal equations, 4 x 4 */
const n = 4, A = Array.from({ length: n }, () => Array(n + 1).fill(0));
X.forEach((x, k) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j]; A[i][n] += x[i] * Y[k]; } });
for (let i = 0; i < n; i++) { let piv = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r; [A[i], A[piv]] = [A[piv], A[i]];
  for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c]; } }
console.log(JSON.stringify(A.map((r, i) => +(r[n] / r[i]).toFixed(2))));
