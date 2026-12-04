/* node tools/tactics_check.js [cfg-json]  -> what the site / utility settings do to round win rates (engine_cfg.json kSite,
   kRot, kUtil). Mirror matches (a team against itself) so only the tactic differs; and all same-region pairs with
   default play, tactics on vs off, to check that default play keeps each map's side balance. Writes data/tactics_check.json
   when given an output path as the second argument. */
const fs=require("fs"),path=require("path");const {createSim}=require(path.join(__dirname,"..","engine","sim_core.js"));
const D=f=>JSON.parse(fs.readFileSync(path.join(__dirname,"..","data",f)));
const CFG=Object.assign({defBonusMap:D("mapmeta.json").defBonus},JSON.parse(fs.readFileSync(path.join(__dirname,"engine_cfg.json"))),JSON.parse(process.argv[2]||"{}"));
const data={players:D("players.json"),teams:D("teams.json"),t2teams:[],agents:D("agents.json"),maps:D("maps.json"),birthdates:D("birthdates.json"),mapProfile:D("map_profile.json"),agentSkills:D("agent_skills.json")};
const AGI=Object.fromEntries(data.agents.map((a,i)=>[a.en,i]));
const R=data.teams.map(t=>t.roster);const N=+(process.env.N||600);
function atkRate(map,tacA,tacB,compA,extra){const sim=createSim(data,Object.assign({seed:11},CFG,extra||{}));let w=0,n=0;const pool=data.maps.pool;
 for(let i=0;i<N;i++){const ros=R[i%R.length];if(map==="*"){var mp=pool[i%pool.length];}const A=sim.team(ros,{tac:tacA,comp:compA?Object.fromEntries(ros.map((id,j)=>[id,AGI[compA[j]]])):undefined}),B=sim.team(ros,{tac:tacB});
  const r=sim.simulateMap(A,B,{map:map==="*"?mp:map,startAtk:i%2});r.rounds.forEach(x=>{if(x.atk!==0)return;n++;if(x.winner===0)w++;});}
 return w/n;}
const out={};
const base=atkRate("Bind",null,null);
out.stack_hit=atkRate("Bind",{"*":{atk:{A:1,B:0}}},{"*":{def:"A"}})-base;
out.stack_miss=atkRate("Bind",{"*":{atk:{A:0,B:1}}},{"*":{def:"A"}})-base;
out.haven_B=atkRate("Haven",{"*":{atk:{A:0,B:1,C:0}}},null)-atkRate("Haven",null,null);
out.no_smoke=atkRate("Bind",null,null,["Jett","Raze","Reyna","Neon","Phoenix"])-base;
out.pro_comp=atkRate("Bind",null,null,["Brimstone","Viper","Raze","Fade","Skye"])-base;
out.trap_comp=atkRate("Bind",null,null,["Cypher","Killjoy","Deadlock","Vyse","Chamber"])-base;
/* attack pattern x defense pattern over the map pool (attack round win rate change against default x hold) */
const pbase=atkRate("*",null,null);out.pat={};
/* "auto": the side reads the other side's earlier rounds on the map (engine autoAtk / autoDef) */
for(const ap of ["default","rush","tail","split","contact","fake","auto"]){out.pat[ap]={};
 for(const dp of ["hold","retake","push","stack","auto"]){
  const tb=dp==="stack"?{"*":{def:"A"}}:{"*":{dp}}, ta={"*":{ap}};
  out.pat[ap][dp]=+(atkRate("*",ta,tb)-pbase).toFixed(4);}}
/* default play: same-region pairs, every pool map, tactics on vs off */
const sideOn={},sideOff={};
for(const [flag,store] of [[true,sideOn],[false,sideOff]]){const sim=createSim(data,Object.assign({seed:5},CFG,{tactics:flag}));
 for(const m of data.maps.pool){let w=0,n=0;for(let i=0;i<N;i++){const a=R[i%R.length],b=R[(i*7+3)%R.length];const r=sim.simulateMap(sim.team(a),sim.team(b),{map:m});r.rounds.forEach(x=>{n++;if(x.winner!==x.atk)w++;});}store[m]=w/n;}}
out.def_rate_shift=Object.fromEntries(Object.keys(sideOn).map(m=>[m,+(sideOn[m]-sideOff[m]).toFixed(4)]));
for(const k in out)if(typeof out[k]==="number")out[k]=+out[k].toFixed(4);
out.base_atk_bind=+base.toFixed(4);
console.log(JSON.stringify(out));
if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(Object.assign({n:N,cfg:{kSite:CFG.kSite,kRot:CFG.kRot,kUtil:CFG.kUtil,kPat:CFG.kPat}},out)));
