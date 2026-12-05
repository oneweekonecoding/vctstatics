/* web worker: runs batches of maps (engine/sim_jobs.js) so long runs use every CPU core and the page stays responsive */
const V = self.location.search || "";
importScripts("../engine/sim_core.js" + V, "../engine/sim_jobs.js" + V);
let sim = null;
self.onmessage = e => {
  const m = e.data;
  if (m.init) { sim = VCTSim.createSim(m.init.data, m.init.cfg); self.postMessage({ ready: true }); return; }
  try { self.postMessage({ id: m.id, out: SimJobs.run(sim, m.job) }); }
  catch (err) { self.postMessage({ id: m.id, err: String(err && err.message || err) }); }
};
