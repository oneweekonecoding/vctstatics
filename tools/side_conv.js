/* node tools/side_conv.js -> how the engine's defender bonus and team map power move round win rates (site settings).
   Used by tools/build_mapmeta.py. Same-region 2026 rosters, one map, defender bonus 4 and 12 (the range real maps need), team power +0 and +10. */
const fs=require("fs"),path=require("path");const {createSim}=require(path.join(__dirname,"..","engine","sim_core.js"));
const D=f=>JSON.parse(fs.readFileSync(path.join(__dirname,"..","data",f)));
const CFG=JSON.parse(fs.readFileSync(path.join(__dirname,"engine_cfg.json")));
const data={players:D("players.json"),teams:D("teams.json"),t2teams:[],agents:D("agents.json"),maps:D("maps.json"),birthdates:D("birthdates.json"),mapProfile:D("map_profile.json"),agentSkills:D("agent_skills.json")};
const R=data.teams.map(t=>t.roster);const N=1500;
function defRate(db){const sim=createSim(data,Object.assign({seed:3,defBonus:db},CFG));let w=0,n=0;
 for(let i=0;i<N;i++){const r=sim.simulateMap(sim.team(R[i%R.length]),sim.team(R[(i*7+3)%R.length]),{map:"Bind"});r.rounds.forEach(x=>{n++;if(x.winner!==x.atk)w++;});}return w/n;}
function powRate(v){const sim=createSim(data,Object.assign({seed:5,defBonus:0},CFG));let w=0,n=0;
 for(let i=0;i<N;i++){const a=R[i%R.length];const r=sim.simulateMap(sim.team(a,{mapProf:{Bind:55+12*v}}),sim.team(a),{map:"Bind"});r.rounds.forEach(x=>{n++;if(x.winner===0)w++;});}return w/n;}
const d4=defRate(4),d12=defRate(12),p0=powRate(0),p10=powRate(10),sl=(d12-d4)/8;
console.log(JSON.stringify({base:+(d4-4*sl).toFixed(4),slope:+sl.toFixed(5),pow:+((p10-p0)/10).toFixed(5)}));
