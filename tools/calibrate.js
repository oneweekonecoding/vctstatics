/* node tools/calibrate.js [cfg-json] [out.json]   (settings from tools/engine_cfg.json; cfg-json overrides)
   Every tier-1 team plays every other team of its own region on 12 maps (real stats were earned inside one region) with the site engine settings; compares each player's simulated stats
   with their real weighted stats (mean, SD, correlation). Writes data/calibration.json when an output path is given. */
const fs=require("fs");const {createSim}=require(require("path").join(__dirname,"..","engine","sim_core.js"));
const D=f=>JSON.parse(fs.readFileSync(require("path").join(__dirname,"..","data",f)));
const data={players:D("players.json"),teams:D("teams.json"),t2teams:D("t2teams.json"),agents:D("agents.json"),maps:D("maps.json"),birthdates:D("birthdates.json"),mapProfile:D("map_profile.json"),agentSkills:D("agent_skills.json")};
const keys=data.teams.map(t=>t.key);const P=new Map(data.players.map(p=>[p.id,p]));
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length, sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))};
const corr=(x,y)=>{const mx=mean(x),my=mean(y);let a=0,b=0,c=0;x.forEach((v,i)=>{a+=(v-mx)*(y[i]-my);b+=(v-mx)**2;c+=(y[i]-my)**2});return a/Math.sqrt(b*c)};
const cfg=Object.assign({defBonusMap:D("mapmeta.json").defBonus},JSON.parse(fs.readFileSync(require("path").join(__dirname,"engine_cfg.json"))),JSON.parse(process.argv[2]||"{}"));
const sim=createSim(data,Object.assign({seed:7,dayForm:false,streakBonus:0,useCoach:false},cfg));
const T=keys.map(k=>sim.team(k));const agg={};
for(let i=0;i<T.length;i++)for(let j=0;j<T.length;j++){if(i==j||data.teams[i].region!==data.teams[j].region)continue;for(let m=0;m<12;m++){const r=sim.simulateMap(T[i],T[j],{map:data.maps.pool[(i+j+m)%7]});
 r.box.flat().forEach(L=>{const a=agg[L.id]=agg[L.id]||{r:0,k:0,d:0,a:0,dmg:0,cs:0,kast:0,hs:0,fk:0,fd:0};a.r+=L.rounds;for(const k of ["k","d","a","dmg","cs","kast","hs","fk","fd"])a[k]+=L[k]})}}
const C=D("rating_formula.json").coef;
const rows=Object.entries(agg).filter(([id])=>P.get(id)?.s&&!P.get(id).est).map(([id,a])=>({real:P.get(id).s,sim:{kpr:a.k/a.r,apr:a.a/a.r,adr:a.dmg/a.r,acs:a.cs/a.r,kast:a.kast/a.r*100,hs:a.hs/a.k*100,kd:a.k/a.d,fkfd:a.fk/Math.max(1,a.fd),r:C[0]+C[1]*a.k/a.r+C[2]*a.d/a.r+C[3]*a.dmg/a.r/100+C[4]*a.kast/a.r+C[5]*a.a/a.r+C[6]*Math.log((a.fk+0.5)/(a.fd+0.5))}}));
const out={};
for(const k of ["r","kpr","apr","adr","acs","kast","hs","kd","fkfd"]){const x=rows.map(r=>r.real[k]),y=rows.map(r=>r.sim[k]);out[k]=[+mean(x).toFixed(3),+mean(y).toFixed(3),+sd(x).toFixed(3),+sd(y).toFixed(3),+corr(x,y).toFixed(2)];console.log(k.padEnd(5),"mean real/sim",mean(x).toFixed(3),mean(y).toFixed(3)," sd real/sim",sd(x).toFixed(3),sd(y).toFixed(3)," r",corr(x,y).toFixed(2));}
if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify({n:rows.length,cfg,stats:out}));
