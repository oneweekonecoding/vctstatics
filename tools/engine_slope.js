/* node tools/engine_slope.js  ->  map win logit per unit of team-average duel power (site settings).
   Used by tools/build_regions.py to put international results on the engine's power scale. */
const fs=require("fs"),path=require("path");const {createSim}=require(path.join(__dirname,"..","engine","sim_core.js"));
const D=f=>JSON.parse(fs.readFileSync(path.join(__dirname,"..","data",f)));
const data={players:D("players.json"),teams:D("teams.json"),t2teams:[],agents:D("agents.json"),maps:D("maps.json"),birthdates:D("birthdates.json")};
const CFG=JSON.parse(fs.readFileSync(path.join(__dirname,"engine_cfg.json")));
const sim=createSim(data,Object.assign({seed:11,defBonusMap:D("mapmeta.json").defBonus},CFG));
const PW=CFG.powW;const PO=CFG.powO!=null?CFG.powO:0.45;const pw=p=>PO*p.ovr+Object.keys(PW).reduce((t,k)=>t+PW[k]*(p.A[k]!=null?p.A[k]:50),0);   /* the engine pow() */
const T=data.teams.map(t=>sim.team(t.key)),pool=data.maps.pool,rows=[];
for(let i=0;i<T.length;i++)for(let j=i+1;j<T.length;j++){const d=T[i].pl.reduce((a,p)=>a+pw(p),0)/5-T[j].pl.reduce((a,p)=>a+pw(p),0)/5;let w=0;const n=8;
 for(let k=0;k<n;k++)if(sim.simulateMap(T[i],T[j],{map:pool[k%7],startAtk:k%2}).winner===0)w++;rows.push([d,w,n]);}
let b=0.1;for(let it=0;it<50;it++){let g=0,h=0;rows.forEach(([d,w,n])=>{const p=1/(1+Math.exp(-b*d));g+=d*(w-n*p);h+=d*d*n*p*(1-p);});b+=g/h;}
const sd=Math.sqrt(rows.reduce((a,r)=>a+r[0]*r[0],0)/rows.length);
console.log(JSON.stringify({slope:+b.toFixed(4),pairs:rows.length,sd_diff:+sd.toFixed(2)}));
