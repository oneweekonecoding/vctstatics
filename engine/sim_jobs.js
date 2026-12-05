/* sim_jobs.js - one batch of maps, run by a web worker (js/simworker.js) or, without workers, on the page.
   A job: { seed, teams: [A, opp1, opp2, ...], maps: [...], k0, n, oppMode: "cycle" | "block", per, explore,
            comp: { map, c } (team A's comp for that map, optional), lines: true (sum both teams' lines),
            det: [true, false] (per player: summed line + per-map samples for each side asked), rs: true (round stats) }
   Game k (k0 <= k < k0 + n) plays maps[k % maps.length], team A starting on attack when k is even, against
   opponent k % (number of opponents) ("cycle") or floor(k / per) ("block"). The result only holds sums, so batches
   of the same run merge by adding them up (merge below). */
(function (root) {
"use strict";
const inc = (o, k, w) => { const c = o[k] || (o[k] = [0, 0]); c[1]++; if (w) c[0]++; };
function run(sim, job) {
  sim.reseed(job.seed);
  const T = job.teams, A = T[0], nO = T.length - 1;
  if (job.comp) A.compMap[job.comp.map] = job.comp.c;
  const out = { n: 0, w: 0, s: [0, 0], byMap: {}, byOpp: Array.from({ length: nO }, () => [0, 0]), cs: [0, 0], rr: [0, 0], lines: job.lines ? [[], []] : null, det: null, rs: null };
  if (job.det) out.det = job.det.map(on => on ? {} : null);
  if (job.rs) out.rs = { atk: [0, 0], def: [0, 0], ap: [{}, {}], dp: [{}, {}], site: [{}, {}], site0: {}, stk0: {} };
  for (let k = job.k0; k < job.k0 + job.n; k++) {
    const oi = job.oppMode === "block" ? Math.min(nO - 1, Math.floor(k / job.per)) : k % nO, map = job.maps[k % job.maps.length];
    const g = sim.simulateMap(A, T[1 + oi], { map, startAtk: k % 2, explore: job.explore });
    const w0 = g.winner === 0;
    out.n++; if (w0) out.w++; out.s[0] += g.score[0]; out.s[1] += g.score[1];
    inc(out.byMap, map, w0); const bo = out.byOpp[oi]; bo[1]++; if (w0) bo[0]++;
    for (let t = 0; t < 2; t++) for (const L of g.box[t]) { out.cs[t] += L.cs; out.rr[t] += L.rounds; }
    if (out.lines) { out.lines[0].push(...g.box[0]); out.lines[1].push(...g.box[1]); if (out.lines[0].length > 300) out.lines = out.lines.map(sim.sumLines); }
    if (out.det) for (let t = 0; t < 2; t++) { const D = out.det[t]; if (!D) continue;
      for (const L of g.box[t]) { const d = D[L.id] || (D[L.id] = { lines: [], n: 0, acs: [], kd: [], r: [], adr: [] });
        d.lines.push(L); d.n++; d.acs.push(L.acs); d.kd.push(L.d ? L.k / L.d : L.k); d.r.push(L.rating); d.adr.push(L.adr);
        if (d.lines.length > 300) d.lines = sim.sumLines(d.lines); } }
    if (out.rs) { const R = out.rs;
      for (const x of g.rounds) {
        if (x.atk === 0) { R.atk[1]++; if (x.winner === 0) R.atk[0]++; } else { R.def[1]++; if (x.winner === 0) R.def[0]++; }
        if (!x.site) continue;
        const aw = x.winner === x.atk;
        inc(R.ap[x.atk], x.ap, aw); inc(R.dp[1 - x.atk], x.dp, !aw);
        inc(R.site[x.atk], x.site + (x.setup ? (x.setup === x.site ? "|stack" : "|other") : "|even"), aw);
        if (x.atk === 0) inc(R.site0, x.site, aw); else if (x.setup) inc(R.stk0, x.setup, !aw);
      } }
  }
  if (out.lines) out.lines = out.lines.map(sim.sumLines);
  if (out.det) out.det.forEach(D => { if (D) for (const id in D) D[id].L = sim.sumLines(D[id].lines)[0], delete D[id].lines; });
  return out;
}
/* add batch results of one run together (det lines are kept as lists; sum them with sim.sumLines) */
function merge(list) {
  const addKV = (a, b) => { for (const k in b) { const c = a[k] || (a[k] = [0, 0]); c[0] += b[k][0]; c[1] += b[k][1]; } };
  const o = { n: 0, w: 0, s: [0, 0], byMap: {}, byOpp: null, cs: [0, 0], rr: [0, 0], lines: null, det: null, rs: null };
  for (const r of list) {
    o.n += r.n; o.w += r.w; o.s[0] += r.s[0]; o.s[1] += r.s[1]; o.cs[0] += r.cs[0]; o.cs[1] += r.cs[1]; o.rr[0] += r.rr[0]; o.rr[1] += r.rr[1];
    addKV(o.byMap, r.byMap);
    if (!o.byOpp) o.byOpp = r.byOpp.map(x => x.slice()); else r.byOpp.forEach((x, i) => { o.byOpp[i][0] += x[0]; o.byOpp[i][1] += x[1]; });
    if (r.lines) { if (!o.lines) o.lines = [[], []]; o.lines[0].push(...r.lines[0]); o.lines[1].push(...r.lines[1]); }
    if (r.det) { if (!o.det) o.det = r.det.map(D => D ? {} : null);
      r.det.forEach((D, t) => { if (!D) return; for (const id in D) { const a = o.det[t][id] || (o.det[t][id] = { lines: [], n: 0, acs: [], kd: [], r: [], adr: [] }), d = D[id];
        a.lines.push(d.L); a.n += d.n; a.acs.push(...d.acs); a.kd.push(...d.kd); a.r.push(...d.r); a.adr.push(...d.adr); } }); }
    if (r.rs) { if (!o.rs) o.rs = { atk: [0, 0], def: [0, 0], ap: [{}, {}], dp: [{}, {}], site: [{}, {}], site0: {}, stk0: {} };
      const R = o.rs; R.atk[0] += r.rs.atk[0]; R.atk[1] += r.rs.atk[1]; R.def[0] += r.rs.def[0]; R.def[1] += r.rs.def[1];
      [0, 1].forEach(t => { addKV(R.ap[t], r.rs.ap[t]); addKV(R.dp[t], r.rs.dp[t]); addKV(R.site[t], r.rs.site[t]); });
      addKV(R.site0, r.rs.site0); addKV(R.stk0, r.rs.stk0); }
  }
  return o;
}
const api = { run, merge };
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SimJobs = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
