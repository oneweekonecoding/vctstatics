/* VCT Statics - UI
   엔진: engine/sim_core.js (VCTSim.createSim), 측정 모드 설정은 ENGINE_CFG 참고. 데이터: data/*.json */
(function () {
"use strict";

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
const fx = (x, d = 1) => (x == null || isNaN(x)) ? "-" : Number(x).toFixed(d);
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const frame = () => new Promise(r => setTimeout(r, 0));
const BASE_YEAR = 2026, LEAGUE_RUNS = 20000, STORE = "vctsim.edits.v2";
/* measurement settings: no day-form upsets, no streak momentum, no coach bonus; duel scale and real-record rules from tools/calibrate.js */
const ENGINE_CFG = { duelScale: 130, measure: true, dayForm: false, streakBonus: 0, useCoach: false, kSite: 22, kRot: 1.5, kUtil: 1.5, kPat: 3, ageK: 2, pickInv: 2, csFit: [-5.5, 95.8, 24.1], bigK: 0.04, kastFit: [77.06,  6.08,  22.28,  -22.35], kastSq: [0.17, 70.85], powO: 0.75, powW: {"aim": 0.031, "frag": 0.165, "fire": 0.026, "surv": 0.017, "entry": 0.025, "util": 0.017, "kast": 0.013, "cons": 0.034, "big": 0.014, "flex": 0}, year: BASE_YEAR };   // same as tools/engine_cfg.json
const REGION = { AM: "아메리카스", EM: "EMEA", PA: "퍼시픽", CN: "중국" };
const ROLE = { duelist: "타격대", initiator: "척후대", controller: "전략가", sentinel: "감시자", flex: "플렉스" };
const STATUS = { VCT: "VCT", T2: "Challengers", FA: "FA" };
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];

let DATA = null, sim = null, P = null, AG = [], LEAGUES = [], TEAM_LEAGUE = new Map(), CAR = null, CAL = null;
let AGS = new Map(), compView = "*", TACS = new Map(), tacView = "*";
let EDITS = new Map(), NAMES = new Map(), HOLDER = new Map(), TEAMDEF = new Map(), curKey = null, LAST = null;

function mulberry32(seed) { let a = seed >>> 0; return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function seedVal() { const v = $("g-seed").value; return v === "" ? Math.floor(Math.random() * 1e9) : Number(v); }

/* ------------------------------------------------------------------ load */
async function load() {
  const files = ["players", "league2027", "teams", "t2teams", "agents", "maps", "birthdates", "calibration", "build_report", "mapmeta", "regions", "rating_formula", "map_profile", "agent_skills", "tactics_check", "meta_comps", "recent_agents", "agent_roles"];
  const got = await Promise.all(files.map(f => fetch("data/" + f + ".json?v=" + (window.VCT_VER || "")).then(r => { if (!r.ok) throw new Error(f + ".json " + r.status); return r.json(); })));
  DATA = {}; files.forEach((f, i) => DATA[f] = got[i]); CAL = DATA.calibration;
  sim = VCTSim.createSim(Object.assign({}, DATA, { teams: [], t2teams: [], mapProfile: DATA.map_profile, agentSkills: DATA.agent_skills }), Object.assign({ seed: 1, defBonusMap: defBonusMap(), ratingCoef: DATA.rating_formula.coef }, ENGINE_CFG));
  P = sim.players; AG = DATA.agents;
  buildLeagues(); loadEdits(); rebuildHolder();
  initUI();
  $("loading").hidden = true; $("app").hidden = false;
}
/* VCT: 2027 Kickoff (12 teams each, TBD slots editable). Challengers: 2026 rosters minus players already on a 2027 VCT roster */
function buildLeagues() {
  const taken = new Set();
  DATA.league2027.leagues.forEach(L => {
    LEAGUES.push({ id: "VCT:" + L.id, name: L.name, keys: L.teams.map(t => t.key), vct: true });
    L.teams.forEach(t => { TEAMDEF.set(t.key, Object.assign({ region: L.id, tier: 1 }, t)); t.roster.concat(t.subs || []).forEach(id => id && taken.add(id)); });
  });
  /* VCT 2026 as it ended (data/teams.json): a separate season, so the same player can be on a 2026 and a 2027 team */
  ["PA", "AM", "EM", "CN"].forEach(rg => {
    const ts = DATA.teams.filter(t => t.region === rg);
    ts.forEach(t => TEAMDEF.set("26:" + t.key, { key: "26:" + t.key, name: t.name + " (2026)", region: rg, tier: 1, roster: [0, 1, 2, 3, 4].map(i => t.roster[i] && P.has(t.roster[i]) ? t.roster[i] : null), subs: [], tbd: false }));
    LEAGUES.push({ id: "V26:" + rg, name: "VCT 2026 " + REGION[rg] + " (2026 실제 로스터)", keys: ts.map(t => "26:" + t.key), vct: true });
  });
  [...new Set(DATA.t2teams.map(t => t.lg))].forEach(l => {
    const ts = DATA.t2teams.filter(t => t.lg === l);
    ts.forEach(t => { const r = t.ros.filter(id => P.has(id) && !taken.has(id)); TEAMDEF.set("t2:" + t.n, { key: "t2:" + t.n, name: t.n, region: t.r, tier: 2, roster: [0, 1, 2, 3, 4].map(i => r[i] || null), subs: [], tbd: false }); });
    LEAGUES.push({ id: "T2:" + l, name: l + " (2026 로스터)", keys: ts.map(t => "t2:" + t.n) });
  });
  LEAGUES.forEach(L => L.keys.forEach(k => TEAM_LEAGUE.set(k, L)));
}
const ALL_KEYS = () => LEAGUES.flatMap(L => L.keys);

/* per-map defender bonus: measured without the site / utility model (tools/side_conv.js on Bind); default play with the model
   moves each map's defense round rate a little (tools/tactics_check.js), so that move, relative to Bind, is taken back here */
function defBonusMap() {
  const out = Object.assign({}, DATA.mapmeta.defBonus), sh = (DATA.tactics_check || {}).def_rate_shift || {}, sl = DATA.mapmeta.conv.slope;
  Object.keys(sh).forEach(m => { if (out[m] != null) out[m] -= (sh[m] - (sh.Bind || 0)) / sl; });
  return out;
}
/* ------------------------------------------------------------------ rosters (editable) */
const baseRoster = key => TEAMDEF.get(key).roster.slice();
const rosterOf = key => EDITS.has(key) ? EDITS.get(key).slice() : baseRoster(key);
const nEdited = () => new Set([...EDITS.keys(), ...NAMES.keys(), ...AGS.keys(), ...TACS.keys()]).size;
const isEdited = key => EDITS.has(key) || NAMES.has(key) || AGS.has(key) || TACS.has(key);
function setRoster(key, arr) {
  const base = baseRoster(key);
  if (arr.every((v, i) => v === base[i])) EDITS.delete(key); else EDITS.set(key, arr.slice());
  saveEdits(); rebuildHolder();
}
/* two seasons: 2026 VCT rosters ("26:" keys) and the 2027 set (2027 Kickoff + Challengers). A player belongs to at most one
   team per season; moves happen inside the season of the team being edited. */
const seasonOf = key => String(key).startsWith("26:") ? "2026" : "2027";
const curSeason = () => curKey ? seasonOf(curKey) : "2027";
function rebuildHolder() { HOLDER = new Map([["2026", new Map()], ["2027", new Map()]]); ALL_KEYS().forEach(k => rosterOf(k).forEach(id => { if (id) HOLDER.get(seasonOf(k)).set(id, k); })); }
const editObj = () => ({ r: Object.fromEntries(EDITS), n: Object.fromEntries(NAMES), a: Object.fromEntries(AGS), t: Object.fromEntries(TACS) });
function saveEdits() { if ($("m-a") && $("m-a").options.length) fillTeamSelects(); try { localStorage.setItem(STORE, JSON.stringify(editObj())); } catch (e) { /* private mode */ } }
function applyEditObj(o) {
  EDITS = new Map(); NAMES = new Map(); AGS = new Map(); TACS = new Map(); o = o || {};
  Object.entries(o.t || {}).forEach(([k, v]) => { if (TEAMDEF.has(k) && v && typeof v === "object") TACS.set(k, v); });
  Object.entries(o.a || {}).forEach(([k, v]) => { if (TEAMDEF.has(k) && v && typeof v === "object") AGS.set(k, v); });
  Object.entries(o.r || {}).forEach(([k, arr]) => { if (TEAMDEF.has(k) && Array.isArray(arr)) EDITS.set(k, [0, 1, 2, 3, 4].map(i => arr[i] && P.has(arr[i]) ? arr[i] : null)); });
  Object.entries(o.n || {}).forEach(([k, v]) => { if (TEAMDEF.has(k) && TEAMDEF.get(k).tbd && typeof v === "string" && v.trim()) NAMES.set(k, v.trim().slice(0, 30)); });
}
function loadEdits() {
  const h = location.hash.match(/[#&]e=([^&]*)/);
  if (h) { try { applyEditObj(JSON.parse(decodeURIComponent(h[1]))); saveEdits(); return; } catch (e) { /* bad link */ } }
  try { applyEditObj(JSON.parse(localStorage.getItem(STORE) || "{}")); } catch (e) { EDITS = new Map(); }
}
const teamName = key => NAMES.get(key) || TEAMDEF.get(key).name;
const curTeamOf = (id, season) => HOLDER.get(season || curSeason()).get(id) || null;

/* ------------------------------------------------------------------ players, projection */
const BIRTH = () => DATA.birthdates;
const hasAge = p => !!(BIRTH()[p.id] || BIRTH()[p.name] || BIRTH()[String(p.name).toLowerCase()]);
const ageOf = p => hasAge(p) ? sim.ageOf(p) : null;
/* rating (vlr.gg scale) shown on the site: p.rt. The engine works on OVR, a linear rescale of the same rating
   (tools/build_players.py), so a change in OVR converts back with RPO rating points per OVR point. */
const RPO = () => DATA.regions.rating_per_ovr;
const STANDIN_RT = () => { const [mr, sdr, bmu, bsd] = DATA.build_report.rating_to_ovr; return mr + (68 - bmu) / bsd * sdr; };
const rtAt = (p, ovr) => p.rt + (ovr - p.ovr) * RPO();
function projRt(p, years) { return rtAt(p, projOvr(p, years)); }
function projOvr(p, years) { if (!years || !hasAge(p)) return p.ovr; const pr = sim.projectPlayer(p.id, years); return pr.path[pr.path.length - 1].ovr; }
function shiftA(A, d) { return Object.fromEntries(Object.entries(A || {}).map(([k, v]) => [k, Math.max(0, Math.min(100, v + d * 1.2))])); }
/* mode (match tab option): "auto" automatic comps and even site picks, "comp" the team's comps, "site" the team's site
   plan, "both" both. The season simulation uses "both". */
function buildTeam(key, years, mode) {
  mode = mode || "both";
  const ids = rosterOf(key).filter(Boolean), over = {};
  ids.forEach(id => { const p = P.get(id), d = projOvr(p, years) - p.ovr; if (d) over[id] = { ovr: p.ovr + d, A: shiftA(p.A, d) }; });
  return sim.team(ids, Object.assign({ name: teamName(key), key, over, mapProf: mapProfOf(key, ids), tac: mode === "site" || mode === "both" ? TACS.get(key) || null : null },
    mode === "comp" || mode === "both" ? compOpts(key) : {}));
}
/* team map strength from the team's real map records (tools/build_mapmeta.py), already shrunk by its measured reliability,
   then scaled by the share of the current roster that played those games. The engine reads mapProf as 55 + 12 x power. */
const mmKey = key => String(key).replace(/^26:/, "");
function continuity(key, ids) { const m = DATA.mapmeta.teams[mmKey(key)]; if (!m) return 0; const base = new Set(m.roster2026); return ids.filter(id => base.has(id)).length / 5; }
function mapProfOf(key, ids) {
  const m = DATA.mapmeta.teams[mmKey(key)], c = continuity(key, ids); if (!m || !c) return {};
  return Object.fromEntries(Object.entries(m.map).map(([k, v]) => [k, 55 + 12 * v * c]));
}
/* SR: stats as recorded (weighted average of vlr.gg events). p.s_raw: tier-1 level and sample-size shrinkage; p.s: also team-adjusted, used by the engine (tools/build_players.py) */
const SR = p => p && p.s && !p.est ? (p.s_rec || p.s_raw || p.s) : null;
const realR = p => SR(p) ? SR(p).r : null;
function teamSummary(key) {
  const ps = rosterOf(key).filter(Boolean).map(id => P.get(id));
  const rt = avg(ps.map(p => p.rt).concat(new Array(5 - ps.length).fill(STANDIN_RT())));
  const rs = ps.map(realR).filter(v => v != null);
  return { rt, r: avg(rs), n: ps.length };
}

/* ------------------------------------------------------------------ UI init */
function initUI() {
  document.querySelectorAll(".tab").forEach(b => b.onclick = () => showTab(b.dataset.tab));
  const regionOpts = Object.entries(REGION).map(([k, v]) => '<option value="' + k + '">' + v + "</option>").join("");
  const roleOpts = Object.entries(ROLE).map(([k, v]) => '<option value="' + k + '">' + v + "</option>").join("");
  ["s-region", "db-region"].forEach(id => $(id).insertAdjacentHTML("beforeend", regionOpts));
  ["s-role", "db-role"].forEach(id => $(id).insertAdjacentHTML("beforeend", roleOpts));
  const lgOpts = LEAGUES.map(L => '<option value="' + esc(L.id) + '">' + esc(L.name) + " (" + L.keys.length + "팀)</option>").join("");
  $("t-league").insertAdjacentHTML("beforeend", lgOpts); $("o-league").innerHTML = lgOpts;

  ["t-q", "t-league", "t-edited"].forEach(id => $(id).addEventListener("input", renderTeamList));
  ["s-q", "s-tier", "s-region", "s-role", "s-status"].forEach(id => $(id).addEventListener("input", renderSearch));
  ["db-q", "db-tier", "db-region", "db-role", "db-status", "db-real"].forEach(id => $(id).addEventListener("input", renderDB));
  $("c-map").onchange = e => { compView = e.target.value; renderComp(); };
  $("c-reset").onclick = () => { const a = AGS.get(curKey); if (!a) return; delete a[compView]; if (!Object.keys(a).length) AGS.delete(curKey); saveEdits(); renderComp(); renderTeamList(); $("e-reset").disabled = !isEdited(curKey); };
  $("db-cmp").onclick = () => openCompare(CMP.slice());
  $("db-cmpclr").onclick = () => { CMP = []; renderDB(); };
  $("e-cmp").onclick = () => openCompare(rosterOf(curKey).filter(Boolean));
  $("e-reset").onclick = () => { if (!curKey) return; resetTeam(curKey); note(teamName(curKey) + "의 로스터, 요원 조합, 전술 설정을 원래대로 되돌렸습니다. 이 팀에서 데려온 선수와 다른 팀으로 보낸 선수도 원래 팀으로 돌아갑니다."); refreshAll(); };
  $("t-resetall").onclick = () => { if (!nEdited() || !confirm("수정한 " + nEdited() + "개 팀의 로스터, 요원 조합, 전술 설정을 모두 원래대로 되돌릴까요?")) return; EDITS = new Map(); NAMES = new Map(); AGS = new Map(); TACS = new Map(); saveEdits(); rebuildHolder(); refreshAll(); };
  $("t-share").onclick = shareLink;
  $("run-season").onclick = runSeason;
  $("sz-focus").onchange = () => renderFocus(+$("sz-focus").value);
  $("m-scrim").onclick = scrimLeague; $("d-scrim").onclick = scrim; $("m-rec").onclick = recommend;
  ["m-a", "m-b", "m-tac"].forEach(id => $(id).addEventListener("change", renderTac));
  $("m-a").addEventListener("change", () => { renderRoleFix(); oppToLeague(); });
  $("m-tmap").innerHTML = '<option value="*">모든 맵 공통</option>' + DATA.maps.pool.map(m => "<option>" + m + "</option>").join("");
  $("m-tmap").onchange = e => { tacView = e.target.value; renderTac(); };
  $("m-reset").onclick = () => {
    const one = oneTeam(), keys = [...new Set(one ? [$("m-a").value] : [$("m-a").value, $("m-b").value])], ed = keys.filter(isEdited);
    if (ed.length && !confirm(ed.map(teamName).join(", ") + "의 로스터, 요원 조합, 공격/수비 설정(모든 맵)을 원래대로 되돌릴까요?")) return;
    keys.forEach(resetTeam);
    $("m-tac").value = "both"; tacView = "*"; $("m-tmap").value = "*";
    $("s-out").innerHTML = ""; $("d-out").innerHTML = ""; refreshAll(); $("s-msg").textContent = $("d-msg").textContent = (one ? "팀을" : "두 팀을") + " 원래 상태로 되돌렸습니다.";
  };
  $("m-ropp").innerHTML = LEAGUES.filter(L => L.vct).map(L => '<option value="' + esc(L.id) + '">권역 전체: ' + esc(L.name) + "</option>").join("") + LEAGUES.filter(L => !L.vct).map(L => '<option value="' + esc(L.id) + '">리그 전체: ' + esc(L.name) + "</option>").join("");
  $("m-sopp").innerHTML = $("m-ropp").innerHTML;   /* one team against a league; team A against team B is the 1대1 스크림 tab */
  $("m-smap").innerHTML = $("d-smap").innerHTML = '<option value="*">맵 풀 전체 (' + DATA.maps.pool.length + '개)</option>' + DATA.maps.all.map(m => "<option>" + m + "</option>").join("");
  $("modal-x").onclick = closeModal; $("modal").onclick = e => { if (e.target.id === "modal") closeModal(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
  document.addEventListener("click", e => {
    const cm = e.target.closest("[data-cmp]"); if (cm) { openCompare(cm.dataset.cmp ? cm.dataset.cmp.split(",") : null); return; }
    const add = e.target.closest("[data-add]"); if (add) { addPlayer(add.dataset.add); return; }
    const rm = e.target.closest("[data-rm]"); if (rm) { removeSlot(+rm.dataset.rm); return; }
    const tk = e.target.closest("[data-team]"); if (tk) { selectTeam(tk.dataset.team); return; }
    if (e.target.closest("[data-dbck]")) return;
    const pn = e.target.closest("[data-pid]"); if (pn) { openPlayer(pn.dataset.pid); return; }
  });
  initTips(); renderCal();
  selectTeam(EDITS.size ? [...EDITS.keys()][0] : "prx"); $("o-league").value = "VCT:PA";
  fillTeamSelects(); $("m-a").value = "prx"; $("m-b").value = "sen"; oppToLeague();
  renderDB(); renderTac(); renderRoleFix(); renderShapes();
}
function showTab(t) {
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
  document.querySelectorAll(".tabpane").forEach(s => s.classList.toggle("active", s.id === "tab-" + t));
  if (t === "season" && curKey) { const L = TEAM_LEAGUE.get(curKey); if (L && !LAST) $("o-league").value = L.id; }
  /* the team pickers (#m-teams) live in whichever of the two scrim tabs is open */
  if (t === "scrim" || t === "duel") { $(t === "duel" ? "d-slot" : "s-slot").appendChild($("m-teams")); $("m-a-l").textContent = t === "duel" ? "팀 A" : "팀"; $("m-reset").title = t === "duel" ? "두 팀의 로스터, 조합, 공수 계획과 결과를 처음 상태로" : "팀의 로스터, 조합, 공수 계획과 결과를 처음 상태로"; fillTeamSelects(); renderTac(); }
  if (t === "db") renderDB();
}
function fillTeamSelects() {
  const h = LEAGUES.map(L => '<optgroup label="' + esc(L.name) + '">' + L.keys.map(k => '<option value="' + esc(k) + '">' + esc(teamName(k)) + (isEdited(k) ? " (수정)" : "") + "</option>").join("") + "</optgroup>").join("");
  ["m-a", "m-b"].forEach(id => { const v = $(id).value; $(id).innerHTML = h; if (v) $(id).value = v; });
}
/* per-player role and agent for the recommendation: the target team's players, each "any", one of the four roles, or one
   agent (the agent list is in the player's pick order; a fixed agent wins over a fixed role) */
function renderRoleFix() {
  const box = $("m-rroles"); if (!box || !DATA) return;
  const key = $("m-a").value, ids = rosterOf(key).filter(Boolean);
  const RO = ["duelist", "initiator", "controller", "sentinel"], RK = { duelist: "타격대", initiator: "척후대", controller: "연막", sentinel: "감시자" };
  box.innerHTML = '<span class="lbl">선수별 역할, 요원 고정</span><div class="chips">' + ids.map(id => { const p = P.get(id), v = ROLEFIX.get(id) || "", ag = AGFIX.has(id) ? AGFIX.get(id) : -1;
    const pp = { id, prof: p.prof || [] }, ord = AG.map((_, i) => i).sort((x, y) => pickKey(pp, y) - pickKey(pp, x));
    return '<label class="rolepick">' + esc(p.name) + '<select data-rfix="' + esc(id) + '"' + (ag >= 0 ? " disabled" : "") + '><option value="">역할 자동</option>' + RO.map(r => '<option value="' + r + '"' + (v === r ? " selected" : "") + ">" + RK[r] + "</option>").join("") + "</select>" +
      '<select data-afix="' + esc(id) + '"><option value="-1">요원 자동</option>' + ord.map(i => '<option value="' + i + '"' + (ag === i ? " selected" : "") + ">" + esc(AG[i].ko) + " " + (p.prof[i] || 0) + "</option>").join("") + "</select></label>"; }).join("") +
    '</div>';
  box.querySelectorAll("select[data-rfix]").forEach(el => el.onchange = () => { if (el.value) ROLEFIX.set(el.dataset.rfix, el.value); else ROLEFIX.delete(el.dataset.rfix); renderRoleFix(); });
  box.querySelectorAll("select[data-afix]").forEach(el => el.onchange = () => { const v = +el.value; if (v >= 0) AGFIX.set(el.dataset.afix, v); else AGFIX.delete(el.dataset.afix); renderRoleFix(); });
}
/* after a reset: every list, badge and team menu that shows "수정" */
function refreshAll() { const a = $("m-a").value, b = $("m-b").value; fillTeamSelects(); $("m-a").value = a; $("m-b").value = b; refreshRoster(); renderTac(); renderRoleFix(); if (curKey) $("e-reset").disabled = !isEdited(curKey); }
function refreshRoster() { renderTeamList(); renderEditor(); renderSearch(); }
function note(msg) { const m = $("e-msg"); m.textContent = msg; m.hidden = false; clearTimeout(note.t); note.t = setTimeout(() => { m.hidden = true; }, 5000); }

/* ------------------------------------------------------------------ roster tab */
function selectTeam(key) { if (!TEAMDEF.has(key)) return; curKey = key; $("e-msg").hidden = true; refreshRoster(); }
function renderTeamList() {
  const q = $("t-q").value.trim().toLowerCase(), lg = $("t-league").value, onlyEd = $("t-edited").checked;
  const keys = (lg ? LEAGUES.find(L => L.id === lg).keys : ALL_KEYS()).filter(k => (!onlyEd || isEdited(k)) &&
    (!q || teamName(k).toLowerCase().includes(q) || rosterOf(k).some(id => id && P.get(id).name.toLowerCase().includes(q))));
  $("t-count").textContent = keys.length + "팀" + (nEdited() ? " / 수정 " + nEdited() : "");
  $("t-list").innerHTML = keys.map(k => {
    const s = teamSummary(k), names = rosterOf(k).map(id => id ? P.get(id).name : "빈 자리").join(", ");
    return '<div class="ti' + (k === curKey ? " sel" : "") + '" data-team="' + esc(k) + '"><span class="tn">' + esc(teamName(k)) + (isEdited(k) ? ' <span class="badge ed">수정</span>' : "") +
      '</span><span class="muted">' + esc(TEAM_LEAGUE.get(k).name) + '</span><span class="tm">' + esc(names) + '</span></div>';
  }).join("") || '<div class="ti muted">검색 결과가 없습니다.</div>';
}
function renderEditor() {
  const key = curKey, ros = rosterOf(key), base = baseRoster(key), s = teamSummary(key);
  const def = TEAMDEF.get(key);
  $("e-title").innerHTML = (def.tbd ? '<input id="e-name" type="text" maxlength="30" placeholder="팀 이름 입력" value="' + esc(NAMES.get(key) || "") + '"> <span class="badge">TBD 슬롯</span>' : esc(teamName(key))) + (isEdited(key) ? ' <span class="badge ed">수정됨</span>' : "");
  if (def.tbd) $("e-name").onchange = e => { const v = e.target.value.trim(); if (v) NAMES.set(key, v.slice(0, 30)); else NAMES.delete(key); saveEdits(); refreshRoster(); };
  const staff = [def.hc ? "감독 " + def.hc : "", def.ac ? "코치 " + def.ac : "", (def.subs || []).length ? "후보 " + def.subs.map(id => P.get(id).name).join(", ") : ""].filter(Boolean).join("  /  ");
  $("e-sub").textContent = TEAM_LEAGUE.get(key).name + (staff ? "  /  " + staff : "") + (EDITS.has(key) ? "  /  원래: " + base.map(id => id ? P.get(id).name : "-").join(", ") : "");
  $("e-reset").disabled = !isEdited(key);
  $("e-table").innerHTML = "<thead><tr><th>#</th><th class=\"l\">선수</th><th class=\"l\">역할</th><th class=\"l\">주 요원</th><th>레이팅</th><th>기록 레이팅</th><th>ACS</th><th>K/D</th><th>KAST</th><th>FK/FD</th><th>나이</th><th></th></tr></thead><tbody>" +
    ros.map((id, i) => {
      if (!id) return "<tr><td>" + (i + 1) + '</td><td class="l" colspan="10"><span class="empty">빈 자리 (평균 기록의 대체 선수로 계산)</span></td><td></td></tr>';
      const p = P.get(id), st = SR(p), ag = (p.topag || []).slice(0, 2).map(en => { const a = AG.find(x => x.en === en); return a ? a.ko : en; }).join(", ");
      return "<tr><td>" + (i + 1) + '</td><td class="l"><span class="pname" data-pid="' + esc(id) + '">' + esc(p.name) + "</span>" + (p.est ? ' <span class="badge">추정</span>' : "") + (base.includes(id) ? "" : ' <span class="badge ed">영입</span>') +
        '</td><td class="l">' + ROLE[p.role] + '</td><td class="l">' + esc(ag || "-") + "</td><td><b>" + fx(p.rt, 2) + "</b></td><td>" + (st ? fx(st.r, 2) : "-") + "</td><td>" + (st ? fx(st.acs, 0) : "-") + "</td><td>" + (st ? fx(st.kd, 2) : "-") +
        "</td><td>" + (st ? fx(st.kast, 0) + "%" : "-") + "</td><td>" + (st ? fx(st.fkfd, 2) : "-") + "</td><td>" + (ageOf(p) || "-") + '</td><td><button class="ghost small" data-rm="' + i + '">빼기</button></td></tr>';
    }).join("") + "</tbody>";
  renderComp();
  $("e-sum").textContent = "평균 레이팅 " + fx(s.rt, 3) + "  /  평균 기록 레이팅 " + fx(s.r, 2) + (s.n < 5 ? "  /  빈 자리 " + (5 - s.n) + "개" : "");
}
/* ------------------------------------------------------------------ agent comps (per team; "*" = all maps, or one map) */
/* AGS.get(key)._p: player id -> agent indexes in the order the user dragged them (priority for automatic picks) */
function compOpts(key) { const a = AGS.get(key) || {}, compMap = {}; Object.entries(a).forEach(([m, c]) => { if (m !== "*" && m !== "_p") compMap[m] = c; }); return { comp: a["*"] || {}, compMap, prio: a._p || null }; }
const PRIO_N = 6;
const autoOrder = p => AG.map((_, i) => i).sort((x, y) => ((p.prof[y] || 20) + ((p.topag || [])[0] === AG[y].en ? 6 : 0)) - ((p.prof[x] || 20) + ((p.topag || [])[0] === AG[x].en ? 6 : 0)));
const prioOf = (key, p) => { const l = ((AGS.get(key) || {})._p || {})[p.id]; return l && l.length ? l.slice(0, PRIO_N) : autoOrder(p).slice(0, PRIO_N); };
function setPrio(key, pid, list) {
  const a = JSON.parse(JSON.stringify(AGS.get(key) || {}));
  if (list) { a._p = a._p || {}; a._p[pid] = list; } else if (a._p) { delete a._p[pid]; if (!Object.keys(a._p).length) delete a._p; }
  if (Object.keys(a).length) AGS.set(key, a); else AGS.delete(key);
  saveEdits();
}
/* drag to reorder: pointer events, so mouse and touch both work */
function dragList(box, onDone) {
  box.querySelectorAll(".pchip").forEach(ch => ch.onpointerdown = e => {
    if (e.button || e.target.closest("input, button, select")) return; e.preventDefault(); ch.classList.add("drag"); let moved = false;
    const mv = ev => {
      const t = document.elementFromPoint(ev.clientX, ev.clientY), o = t && t.closest(".pchip");
      if (!o || o === ch || o.parentNode !== ch.parentNode) return;
      const r = o.getBoundingClientRect(), before = ev.clientX < r.left + r.width / 2;
      if (before ? o.previousSibling === ch : o.nextSibling === ch) return;
      ch.parentNode.insertBefore(ch, before ? o : o.nextSibling); moved = true;
    };
    const up = () => { document.removeEventListener("pointermove", mv); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up); ch.classList.remove("drag"); if (moved) onDone(ch.parentNode); };
    document.addEventListener("pointermove", mv); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
  });
}
function setPick(key, view, pid, val) {
  const a = JSON.parse(JSON.stringify(AGS.get(key) || {})), v = a[view] = a[view] || {}, ids = rosterOf(key).filter(Boolean);
  if (val === "") delete v[pid]; else {
    v[pid] = +val;
    if (+val >= 0) ids.forEach(q => {                      /* the new pick wins: whoever had that agent goes back to automatic */
      if (q === pid) return;
      if (v[q] === +val) { if (view === "*") delete v[q]; else v[q] = -1; }
      else if (view !== "*" && v[q] == null && (a["*"] || {})[q] === +val) v[q] = -1;
    });
  }
  Object.keys(a).forEach(m => { if (!Object.keys(a[m]).length) delete a[m]; });
  if (Object.keys(a).length) AGS.set(key, a); else AGS.delete(key);
  saveEdits();
}
function agentOpts(p, cur, view) {
  const RO = ["duelist", "initiator", "controller", "sentinel"];
  return (view === "*" ? '<option value="">자동 (우선순위 순)</option>' : '<option value="">공통 설정 따름</option><option value="-1"' + (cur === -1 ? " selected" : "") + ">자동 (이 맵만)</option>") +
    RO.map(r => '<optgroup label="' + ROLE[r] + '">' + AG.map((g, i) => [g, i]).filter(([g]) => g.role === r).sort((x, y) => (p.prof[y[1]] || 0) - (p.prof[x[1]] || 0))
      .map(([g, i]) => '<option value="' + i + '"' + (cur === i ? " selected" : "") + ">" + g.ko + " (" + (p.prof[i] || 0) + ")</option>").join("") + "</optgroup>").join("");
}
function renderComp() {
  const key = curKey, ids = rosterOf(key).filter(Boolean), a = AGS.get(key) || {}, maps = DATA.maps.pool;
  $("c-map").innerHTML = '<option value="*">모든 맵 공통</option>' + maps.map(m => '<option value="' + m + '">' + m + (a[m] ? " (설정됨)" : "") + "</option>").join("");
  if (compView !== "*" && !maps.includes(compView)) compView = "*";
  $("c-map").value = compView; $("c-reset").disabled = !a[compView];
  if (!ids.length) { $("c-table").innerHTML = ""; $("c-roles").textContent = ""; return; }
  const T = sim.team(ids, compOpts(key)), eff = (compView !== "*" && T.compMap[compView]) || T.compBase, mine = a[compView] || {};
  const RO = ["duelist", "initiator", "controller", "sentinel"];
  const opts = (p, cur) => agentOpts(p, cur, compView);
  const custom = (a._p || {});
  $("c-table").innerHTML = "<thead><tr><th class='l'>선수</th><th class='l'>지정</th><th class='l'>적용</th><th class='l'>자동 우선순위 <span class='muted'>(드래그)</span></th></tr></thead><tbody>" + ids.map(id => {
    const p = P.get(id), ag = eff[id], g = AG[ag], set = mine[id], pr = prioOf(key, p);
    return "<tr><td class='l'>" + esc(p.name) + " <span class='muted'>" + ROLE[p.role] + "</span></td><td class='l'><select data-cpid=\"" + esc(id) + "\">" + opts(p, set) + "</select></td><td class='l nowrap" + (set == null || set === -1 ? " dim" : "") + "'>" +
      (g ? g.ko : "-") + " <span class='" + ((p.prof[ag] || 0) < 60 ? "warn" : "muted") + "'>" + (p.prof[ag] || 0) + "</span></td><td class='l'><div class='plist' data-ppid=\"" + esc(id) + "\">" +
      pr.map(i => "<span class='pchip" + (i === ag ? " on" : "") + "' data-ag='" + i + "'>" + AG[i].ko + "</span>").join("") + "</div>" + (custom[id] ? " <button class='ghost small' data-pclr=\"" + esc(id) + "\">기본</button>" : "") + "</td></tr>";
  }).join("") + "</tbody>";
  $("c-table").querySelectorAll(".plist").forEach(b => dragList(b, box => { setPrio(key, box.dataset.ppid, [...box.children].map(c => +c.dataset.ag)); renderComp(); renderTeamList(); $("e-reset").disabled = !isEdited(key); }));
  $("c-table").querySelectorAll("[data-pclr]").forEach(b => b.onclick = () => { setPrio(key, b.dataset.pclr, null); renderComp(); renderTeamList(); $("e-reset").disabled = !isEdited(key); });
  const cnt = {}; ids.forEach(id => { const g = AG[eff[id]]; if (g) cnt[g.role] = (cnt[g.role] || 0) + 1; });
  $("c-roles").textContent = RO.map(r => ROLE[r] + " " + (cnt[r] || 0)).join(" / ") + (ids.some(id => { const g = AG[eff[id]], k = g && DATA.agent_skills[g.en]; return k && k.util && k.util.smoke; }) ? "" : "  (연막 없음)");
  $("c-table").querySelectorAll("select[data-cpid]").forEach(el => el.onchange = () => { setPick(key, compView, el.dataset.cpid, el.value); renderComp(); renderTeamList(); $("e-reset").disabled = !isEdited(key); });
}
/* ------------------------------------------------------------------ tactics (match tab): comps and site plan per team and map */
const TAGKO = { smoke: "연막", flash: "섬광", nearsight: "시야 제한", recon: "정찰", damage: "피해", cc: "제압/둔화", wall: "벽", trap: "설치형 감시", heal: "회복/부활", mobility: "이동", buff: "강화", gun: "무기", counter: "장치 파괴" };
const APKO = { default: "디폴트", rush: "러시", tail: "꼬리 운영", split: "양각 진입", contact: "컨택", fake: "페이크" };
const DPKO = { hold: "홀딩", retake: "리테이크", push: "전진 수비", stack: "스택" };
const AUTOKO = "자동";
const patKo = (t, k) => k === "auto" ? AUTOKO : t[k];
const UKEYS = ["smoke", "flash", "recon", "trap", "damage", "cc"];
const mapSites = m => m === "*" ? ["A", "B", "C"] : Object.keys(DATA.map_profile.maps[m].sites);
function compUtil(T) { const u = {}; T.pl.forEach(p => { const g = AG[p.ag], v = g && DATA.agent_skills[g.en] ? DATA.agent_skills[g.en].util : {}; for (const k in v) u[k] = (u[k] || 0) + v[k]; }); return u; }
function setTac(key, view, f) {
  const a = JSON.parse(JSON.stringify(TACS.get(key) || {})), v = a[view] = a[view] || {};
  f(v);
  if (!v.def) delete v.def; if (!v.ap) delete v.ap; if (!v.dp) delete v.dp; if (v.atk && !Object.values(v.atk).some(x => x > 0)) delete v.atk;
  if (!Object.keys(v).length) delete a[view];
  if (Object.keys(a).length) TACS.set(key, a); else TACS.delete(key);
  saveEdits();
}
function mapInfo(m) {
  const M = DATA.map_profile.maps[m]; if (!M) return "";
  const top = Object.entries(M.picks).slice(0, 6).map(([g, x]) => { const a = AG.find(z => z.en === g); return (a ? a.ko : g) + " " + Math.round(x * 100) + "%"; }).join(", ");
  const lanes = M.lanes.map(l => (l.lane === "Mid" ? "미드" : l.lane + " 메인") + " (컨택 " + Math.round(l.contact * 100) + "%)").join(", ");
  const rot = Object.entries(M.sites).map(([x, v]) => x + " " + fx(v.rot, 1) + "초").join(", ");
  return "<b>" + esc(m) + "</b> 지점 " + Object.keys(M.sites).join("/") + (M.games ? " / 공격 승률 " + pct(M.atk) + " / 주요 요원 " + top : "") +
    ' <span class="muted" title="' + esc("공격로: " + lanes + " / 회전 시간: " + rot + " / " + M.mech.join(", ")) + '">(상세)</span>';
}
function renderTac() {
  if (!DATA || !$("m-tac")) return;
  const mode = $("m-tac").value, keys = [$("m-a").value, $("m-b").value], view = tacView;
  const useComp = mode === "comp" || mode === "both", useSite = mode === "site" || mode === "both";
  $("m-mapinfo").innerHTML = view === "*" ? "" : mapInfo(view);
  $("m-tac-note").textContent = "";
  if (mode === "auto") { $("m-tac-body").innerHTML = ""; return; }
  const avg = view !== "*" ? DATA.map_profile.maps[view].util : null;
  $("m-tac-body").innerHTML = keys.map((key, side) => {
    const ids = rosterOf(key).filter(Boolean); if (!ids.length) return '<div class="tac-team"><h4>' + esc(teamName(key)) + '</h4><p class="muted">선수가 없습니다.</p></div>';
    let h = '<div class="tac-team"><h4>' + esc(teamName(key)) + (useSite ? ' <button class="small" data-autok="' + esc(key) + '">공격/수비 모두 자동</button>' : "") + ' <button class="small" data-tresk="' + esc(key) + '" title="이 팀의 ' + (useComp && useSite ? "요원 조합과 공격/수비 설정" : useComp ? "요원 조합" : "공격/수비 설정") + '을 ' + (view === "*" ? "모든 맵에서" : "이 맵에서") + ' 지웁니다">초기화</button></h4>';
    if (useComp) {
      const T = sim.team(ids, compOpts(key)), eff = (view !== "*" && T.compMap[view]) || T.compBase, mine = (AGS.get(key) || {})[view] || {};
      h += '<table class="data compact"><thead><tr><th class="l">선수</th><th class="l">요원</th><th>숙련도</th></tr></thead><tbody>' + ids.map(id => {
        const p = P.get(id), ag = eff[id];
        return '<tr><td class="l">' + esc(p.name) + '</td><td class="l"><select data-tk="' + esc(key) + '" data-tpid="' + esc(id) + '">' + agentOpts(p, mine[id], view) + "</select> <span class='muted'>" + (AG[ag] ? AG[ag].ko : "") + "</span></td><td" + ((p.prof[ag] || 0) < 60 ? " class='warn'" : "") + ">" + (p.prof[ag] || 0) + "</td></tr>";
      }).join("") + "</tbody></table>";
      if (view !== "*") T.pl.forEach(p => p.ag = (T.compMap[view] || T.compBase)[p.id]);
      const u = compUtil(T);
      h += '<div class="muted small">' + UKEYS.map(k => TAGKO[k] + " " + fx(u[k] || 0, 1) + (avg ? "/" + fx(avg[k] || 0, 1) : "")).join("  ") + (avg ? " (조합/프로 평균)" : "") + "</div>";
    }
    if (useSite) {
      const all = (TACS.get(key) || {}), t = all[view] || {}, base = all["*"] || {}, ss = view === "*" ? [] : mapSites(view);
      const apSel = '<select data-apk="' + esc(key) + '">' + (view === "*" ? "" : '<option value="">공통 설정 따름 (' + patKo(APKO, base.ap || "default") + ")</option>") + '<option value="auto"' + (t.ap === "auto" ? " selected" : "") + ">자동</option>" + Object.entries(APKO).map(([k, v]) => '<option value="' + k + '"' + (t.ap === k || (view === "*" && !t.ap && k === "default") ? " selected" : "") + ">" + v + "</option>").join("") + "</select>";
      const dcur = t.def ? "stack:" + t.def : t.dp || "";
      const dpSel = '<select data-dpk="' + esc(key) + '">' + (view === "*" ? "" : '<option value="">공통 설정 따름 (' + patKo(DPKO, base.dp || "hold") + ")</option>") + '<option value="auto"' + (dcur === "auto" ? " selected" : "") + ">자동</option>" +
        Object.entries(DPKO).filter(([k]) => k !== "stack").map(([k, v]) => '<option value="' + k + '"' + (dcur === k || (view === "*" && !dcur && k === "hold") ? " selected" : "") + ">" + v + "</option>").join("") +
        ss.map(x => '<option value="stack:' + x + '"' + (dcur === "stack:" + x ? " selected" : "") + ">스택 (" + x + " 집중)</option>").join("") + "</select>";
      h += '<table class="data compact sitetab"><tbody><tr><td class="l">공격 방식</td><td class="l" colspan="3">' + apSel + "</td></tr>";
      if (ss.length) {
        const share = Math.round(100 / ss.length);
        h += '<tr><td class="l">공격 사이트 비율</td>' + ss.map(x => '<td>' + x + ' <input type="number" min="0" max="100" step="5" data-sk="' + esc(key) + '" data-site="' + x + '" value="' + (t.atk ? (t.atk[x] || 0) : share) + '"></td>').join("") + "</tr>";
      }
      h += '<tr><td class="l">수비 방식</td><td class="l" colspan="3">' + dpSel + "</td></tr></tbody></table>" +
        (view === "*" ? '<div class="muted small">사이트 비율은 맵을 골라서 정합니다.</div>' : "");
    }
    return h + "</div>";
  }).join("");
  const box = $("m-tac-body");
  box.querySelectorAll("select[data-tpid]").forEach(el => el.onchange = () => { setPick(el.dataset.tk, view, el.dataset.tpid, el.value); renderTac(); if (curKey === el.dataset.tk) renderComp(); });
  box.querySelectorAll("input[data-site]").forEach(el => el.onchange = () => {
    const key = el.dataset.sk, ss = mapSites(view);
    setTac(key, view, v => { const cur = {}; box.querySelectorAll('input[data-sk="' + key + '"]').forEach(i => cur[i.dataset.site] = Math.max(0, +i.value || 0)); v.atk = Object.fromEntries(ss.map(x => [x, cur[x]])); });
    renderTac();
  });
  box.querySelectorAll("button[data-tresk]").forEach(el => el.onclick = () => {
    const key = el.dataset.tresk, clr = M => { const a = M.get(key); if (!a) return; if (view === "*") M.delete(key); else { delete a[view]; if (!Object.keys(a).length) M.delete(key); } };
    if (useComp) clr(AGS); if (useSite) clr(TACS); saveEdits(); renderTac(); renderTeamList(); if (curKey === key) { renderComp(); $("e-reset").disabled = !isEdited(key); }
  });
  box.querySelectorAll("button[data-autok]").forEach(el => el.onclick = () => { setTac(el.dataset.autok, view, v => { v.ap = "auto"; v.dp = "auto"; v.def = ""; }); renderTac(); });
  box.querySelectorAll("select[data-apk]").forEach(el => el.onchange = () => { setTac(el.dataset.apk, view, v => { v.ap = el.value === "default" && view === "*" ? "" : el.value; }); renderTac(); });
  box.querySelectorAll("select[data-dpk]").forEach(el => el.onchange = () => {
    setTac(el.dataset.dpk, view, v => { const x = el.value; if (x.startsWith("stack:")) { v.dp = "stack"; v.def = x.slice(6); } else { v.def = ""; v.dp = x === "hold" && view === "*" ? "" : x; } });
    renderTac();
  });
}
/* put one team back as it was: roster (players taken from other teams go back to their slot there if it is empty,
   players of this team who were moved elsewhere come back), name, agent comps and tactics */
function resetTeam(key) {
  const season = seasonOf(key), base = baseRoster(key), cur = rosterOf(key).filter(Boolean);
  const others = ALL_KEYS().filter(k => k !== key && seasonOf(k) === season);
  base.forEach(id => { if (!id || cur.includes(id)) return; others.forEach(k => { const r = rosterOf(k), i = r.indexOf(id); if (i >= 0) { r[i] = null; setRoster(k, r); } }); });
  cur.forEach(id => { if (base.includes(id)) return; const home = others.find(k => baseRoster(k).includes(id)); if (!home) return; const r = rosterOf(home), i = baseRoster(home).indexOf(id); if (!r.includes(id) && !r[i]) { r[i] = id; setRoster(home, r); } });
  NAMES.delete(key); AGS.delete(key); TACS.delete(key); setRoster(key, base);
}
function removeSlot(i) { const r = rosterOf(curKey); const id = r[i]; r[i] = null; setRoster(curKey, r); if (id) note(P.get(id).name + " 선수를 뺐습니다. 이제 소속 없음으로 처리됩니다."); refreshRoster(); }
function addPlayer(id) {
  const key = curKey, r = rosterOf(key);
  if (r.includes(id)) return;
  const slot = r.indexOf(null); if (slot < 0) { note("빈 자리가 없습니다. 먼저 한 명을 빼주세요."); return; }
  const from = curTeamOf(id);
  if (from) { const fr = rosterOf(from); fr[fr.indexOf(id)] = null; setRoster(from, fr); }
  r[slot] = id; setRoster(key, r);
  note(P.get(id).name + " 선수를 " + teamName(key) + "에 넣었습니다." + (from ? " (" + teamName(from) + "에서 이동, 그 팀은 빈 자리 1개)" : ""));
  if (!$("modal").hidden) closeModal();
  refreshRoster();
}
function filterPlayers(pre) {
  const q = $(pre + "-q").value.trim().toLowerCase(), tier = $(pre + "-tier").value, rg = $(pre + "-region").value, role = $(pre + "-role").value, st = $(pre + "-status").value;
  const real = pre === "db" && $("db-real").checked;
  return DATA.players.filter(p => (!tier || String(p.tier) === tier) && (!rg || p.region === rg) && (!role || p.role === role) && (!st || p.status === st) && (!real || !p.est) &&
    (!q || p.name.toLowerCase().includes(q) || String(p.team || "").toLowerCase().includes(q) || String(p.nat || "").includes(q) || (curTeamOf(p.id) && teamName(curTeamOf(p.id)).toLowerCase().includes(q))));
}
function renderSearch() {
  const list = filterPlayers("s").sort((a, b) => (realR(b) || 0) - (realR(a) || 0) || b.rt - a.rt).slice(0, 80);
  const r = rosterOf(curKey), full = !r.includes(null);
  $("s-list").innerHTML = list.length ? list.map(p => {
    const inR = r.includes(p.id), ct = curTeamOf(p.id), st = SR(p);
    return '<div class="li"><div><span class="pname" data-pid="' + esc(p.id) + '">' + esc(p.name) + '</span><span class="pteam">' + esc(ct ? teamName(ct) : "소속 없음") + " / " + (REGION[p.region] || "") + "</span></div>" +
      '<span class="badge">' + ROLE[p.role] + '</span><span class="muted" title="실제 레이팅 / ACS">' + (st ? fx(st.r, 2) + " / " + fx(st.acs, 0) : "기록 없음") + "</span>" +
      '<button class="small" data-add="' + esc(p.id) + '"' + (inR || full ? " disabled" : "") + ">" + (inR ? "포함" : "추가") + "</button></div>";
  }).join("") : '<div class="li muted">검색 결과가 없습니다.</div>';
}
function shareLink() {
  const url = location.href.split("#")[0] + "#e=" + encodeURIComponent(JSON.stringify(editObj()));
  history.replaceState(null, "", url);
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => note("수정 내용이 담긴 링크를 복사했습니다."), () => note("주소창의 링크를 복사하세요."));
}

/* ------------------------------------------------------------------ season */
function seedOrder(size) { let a = [1]; while (a.length < size) { const m = a.length * 2 + 1; a = a.flatMap(x => [x, m - x]); } return a; }
/* series from a map win probability (maps treated as independent) */
function seriesExact(p, bo) { const need = Math.ceil(bo / 2); let s = 0; const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }; for (let l = 0; l < need; l++) s += C(need - 1 + l, l) * Math.pow(p, need) * Math.pow(1 - p, l); return s; }

async function runSeason() {
  const btn = $("run-season"); if (btn.disabled) return;
  btn.disabled = true; const prog = $("season-prog"); prog.hidden = false; const bar = prog.firstElementChild;
  $("season-msg").textContent = "라운드 엔진으로 맵 승률 측정 중...";
  try {
    const seed = seedVal(); sim.reseed(seed); const rnd = mulberry32(seed ^ 0x9e3779b9);
    const L = LEAGUES.find(l => l.id === $("o-league").value), years = +$("o-year").value, bo = +$("o-bo").value, games = $("o-double").value === "1" ? 2 : 1, K = +$("o-po").value, M = +$("o-maps").value;
    const keys = L.keys, T = keys.map(k => buildTeam(k, years)), n = T.length, pool = DATA.maps.pool;
    const mw = T.map(() => ({})), pm = T.map(() => new Array(n).fill(0.5)), acc = T.map(() => []), mapsN = new Array(n).fill(0), rw = new Array(n).fill(0), rt = new Array(n).fill(0);
    let pairs = 0; const totalPairs = n * (n - 1) / 2;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let w = 0; const li = [], lj = [];
      for (let k = 0; k < M; k++) {
        const mp = pool[k % pool.length], r = sim.simulateMap(T[i], T[j], { map: mp, startAtk: k % 2 });
        if (r.winner === 0) w++;
        [i, j].forEach((t, s) => { const c = mw[t][mp] = mw[t][mp] || [0, 0]; c[1]++; if (r.winner === s) c[0]++; }); li.push(...r.box[0]); lj.push(...r.box[1]);
        rw[i] += r.score[0]; rw[j] += r.score[1]; rt[i] += r.score[0] + r.score[1]; rt[j] += r.score[0] + r.score[1];
      }
      pm[i][j] = w / M; pm[j][i] = 1 - w / M; mapsN[i] += M; mapsN[j] += M;
      acc[i] = sim.sumLines(acc[i].concat(li)); acc[j] = sim.sumLines(acc[j].concat(lj));
      pairs++; bar.style.width = (85 * pairs / totalPairs) + "%"; await frame();
    }
    $("season-msg").textContent = "리그 " + LEAGUE_RUNS.toLocaleString() + "회 진행 중...";
    await frame();
    const place = T.map(() => new Array(n).fill(0)), wins = new Array(n).fill(0), po = new Array(n).fill(0), champ = new Array(n).fill(0), fin = new Array(n).fill(0), poK = Math.min(K, n);
    const series = (a, b, b0) => { const need = Math.ceil(b0 / 2), p = pm[a][b]; let x = 0, y = 0; while (x < need && y < need) (rnd() < p ? x++ : y++); return [x, y]; };
    for (let run = 0; run < LEAGUE_RUNS; run++) {
      const w = new Array(n).fill(0), md = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let g = 0; g < games; g++) {
        const [x, y] = series(i, j, bo); w[x > y ? i : j]++; md[i] += x - y; md[j] += y - x;
      }
      const order = w.map((v, i) => [v * 1000 + md[i] + rnd() * 0.1, i]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
      order.forEach((ti, pl) => { place[ti][pl]++; wins[ti] += w[ti]; });
      if (poK >= 2) {
        const seeds = order.slice(0, poK); seeds.forEach(s => po[s]++);
        let size = 1; while (size < poK) size *= 2;
        let round = seedOrder(size).map(s => s <= poK ? seeds[s - 1] : null);
        while (round.length > 1) {
          const last = round.length === 2, next = [];
          if (last) round.forEach(f => { if (f != null) fin[f]++; });
          for (let k = 0; k < round.length; k += 2) { const a = round[k], b = round[k + 1]; if (a == null || b == null) { next.push(a == null ? b : a); continue; } const [x, y] = series(a, b, last ? 5 : 3); next.push(x > y ? a : b); }
          round = next;
        }
        champ[round[0]]++;
      }
      if (run % 2000 === 1999) { bar.style.width = (85 + 15 * run / LEAGUE_RUNS) + "%"; await frame(); }
    }
    LAST = { L, T, keys, n, M, bo, games, poK, years, seed, pm, mw, acc, mapsN, rw, rt, place, wins, po, champ, fin, runs: LEAGUE_RUNS };
    /* the next three seasons: rosters aged 1, 2, 3 more years (same rosters, no transfers), fewer maps per pair */
    const FM = Math.max(50, Math.round(M / 2)), FR = 5000, avgRtOf = (k, y) => { const ps = rosterOf(k).filter(Boolean).map(id => P.get(id)); return avg(ps.map(p => projRt(p, y)).concat(new Array(5 - ps.length).fill(STANDIN_RT()))); };
    const fut = { years: [0, 1, 2, 3].map(d => BASE_YEAR + years + d), M: FM, runs: FR, place: T.map(() => []), rt: T.map(() => []), acs: T.map(() => []) };
    T.forEach((t, i) => { fut.place[i].push(place[i].reduce((a, c, k) => a + c * (k + 1), 0) / LEAGUE_RUNS); fut.rt[i].push(avgRtOf(keys[i], years)); fut.acs[i].push(teamAcs(acc[i])); });
    for (let d = 1; d <= 3; d++) {
      $("season-msg").textContent = fut.years[d] + " 시즌 예상 측정 중..."; bar.style.width = (100 * (d - 1) / 3) + "%"; await frame();
      const TY = keys.map(k => buildTeam(k, years + d)), pmY = TY.map(() => new Array(n).fill(0.5)), cs = new Array(n).fill(0), rr = new Array(n).fill(0);
      for (let i = 0; i < n; i++) { for (let j = i + 1; j < n; j++) {
        let w = 0;
        for (let k = 0; k < FM; k++) { const r = sim.simulateMap(TY[i], TY[j], { map: pool[k % pool.length], startAtk: k % 2 }); if (r.winner === 0) w++;
          r.box[0].forEach(L => { cs[i] += L.cs; rr[i] += L.rounds; }); r.box[1].forEach(L => { cs[j] += L.cs; rr[j] += L.rounds; }); }
        pmY[i][j] = w / FM; pmY[j][i] = 1 - w / FM;
      } if (i % 3 === 2) { bar.style.width = (100 * (d - 1 + i / n) / 3) + "%"; await frame(); } }
      const ap = new Array(n).fill(0), ser = (a, b) => { const need = Math.ceil(bo / 2), p = pmY[a][b]; let x = 0, y = 0; while (x < need && y < need) (rnd() < p ? x++ : y++); return [x, y]; };
      for (let run = 0; run < FR; run++) {
        const w = new Array(n).fill(0), md = new Array(n).fill(0);
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let g = 0; g < games; g++) { const [x, y] = ser(i, j); w[x > y ? i : j]++; md[i] += x - y; md[j] += y - x; }
        w.map((v, i) => [v * 1000 + md[i] + rnd() * 0.1, i]).sort((a, b) => b[0] - a[0]).forEach((x, pl) => ap[x[1]] += pl + 1);
      }
      T.forEach((t, i) => { fut.place[i].push(ap[i] / FR); fut.rt[i].push(avgRtOf(keys[i], years + d)); fut.acs[i].push(rr[i] ? cs[i] / rr[i] : 0); });
    }
    LAST.fut = fut;
    renderSeason();
    $("season-msg").textContent = "시드 " + seed;
  } catch (e) { console.error(e); $("season-msg").textContent = "오류: " + e.message; }
  btn.disabled = false; prog.hidden = true; bar.style.width = "0";
}

function renderSeason() {
  const R = LAST, { T, n, runs, poK, games, keys } = R, per = (n - 1) * games, yr = BASE_YEAR + R.years;
  $("season-out").hidden = false;
  const rows = T.map((t, i) => ({ t, i, ap: R.place[i].reduce((a, c, k) => a + c * (k + 1), 0) / runs, w: R.wins[i] / runs, mp: avg(R.pm[i].filter((_, j) => j !== i)), s: teamSummary(keys[i]) })).sort((a, b) => a.ap - b.ap);
  $("sz-table").innerHTML = "<thead><tr><th>팀</th><th>평균 레이팅</th><th>기록 레이팅</th><th>맵 승률</th><th>라운드 승률</th><th>평균 승</th><th>평균 패</th><th>평균 순위</th><th>정규 1위</th>" + (poK >= 2 ? "<th>PO 진출</th><th>결승</th><th>우승</th>" : "") + "</tr></thead><tbody>" +
    rows.map(r => '<tr class="click" data-focus="' + r.i + '"><td>' + esc(r.t.name) + (isEdited(keys[r.i]) ? ' <span class="badge ed">수정</span>' : "") + "</td><td>" + fx(r.s.rt, 3) + "</td><td>" + fx(r.s.r, 2) + "</td><td>" + pct(r.mp) + "</td><td>" + pct(R.rw[r.i] / R.rt[r.i]) + "</td><td>" + r.w.toFixed(2) + "</td><td>" + (per - r.w).toFixed(2) + "</td><td>" + r.ap.toFixed(2) +
      "</td><td>" + pct(R.place[r.i][0] / runs) + "</td>" + (poK >= 2 ? "<td>" + pct(R.po[r.i] / runs) + "</td><td>" + pct(R.fin[r.i] / runs) + "</td><td>" + pct(R.champ[r.i] / runs) + "</td>" : "") + "</tr>").join("") + "</tbody>";
  $("sz-table").querySelectorAll("[data-focus]").forEach(tr => tr.onclick = () => { $("sz-focus").value = tr.dataset.focus; renderFocus(+tr.dataset.focus); $("sz-focus").scrollIntoView({ behavior: "smooth", block: "start" }); });
  $("sz-table-note").textContent = R.L.name + ", " + yr + " 시즌, " + (games === 2 ? "풀리그 2회" : "풀리그 1회") + " Bo" + R.bo + (poK >= 2 ? ", PO Bo3 / 결승 Bo5" : "") + ", 조합당 " + R.M + "맵, 리그 " + runs.toLocaleString() + "회";
  $("sz-focus").innerHTML = rows.map(r => '<option value="' + r.i + '">' + esc(r.t.name) + "</option>").join("");
  const ed = rows.find(r => isEdited(keys[r.i])), pick = keys.indexOf(curKey) >= 0 ? keys.indexOf(curKey) : ed ? ed.i : rows[0].i;
  $("sz-focus").value = pick; renderFocus(pick);
}
function renderFocus(ci) {
  const R = LAST, { T, n, runs, poK, games } = R, per = (n - 1) * games, yr = BASE_YEAR + R.years;
  const avgPlace = R.place[ci].reduce((a, c, i) => a + c * (i + 1), 0) / runs, mode = R.place[ci].indexOf(Math.max(...R.place[ci])) + 1, aw = R.wins[ci] / runs;
  const tiles = [
    ["예상 순위", avgPlace.toFixed(1) + "위", "가장 많이 나온 순위 " + mode + "위 / " + n + "팀"],
    ["예상 전적", aw.toFixed(1) + " - " + (per - aw).toFixed(1), "시리즈 " + per + "경기 기준"],
    ["정규 시즌 1위", pct(R.place[ci][0] / runs), "상위 4위 이내 " + pct(R.place[ci].slice(0, 4).reduce((a, b) => a + b, 0) / runs)],
  ];
  if (poK >= 2) tiles.push(["플레이오프 진출", pct(R.po[ci] / runs), "상위 " + poK + "팀"], ["리그 우승", pct(R.champ[ci] / runs), "결승 진출 " + pct(R.fin[ci] / runs)]);
  tiles.push(["라운드 승률", pct(R.rw[ci] / R.rt[ci]), R.mapsN[ci].toLocaleString() + "맵 측정"]);
  $("sz-tiles").innerHTML = tiles.map(t => '<div class="tile"><div class="k">' + esc(t[0]) + '</div><div class="v">' + esc(t[1]) + '</div><div class="s">' + esc(t[2]) + "</div></div>").join("");
  placeChart($("sz-place"), R.place[ci].map(c => c / runs), poK);
  const h = T.map((t, j) => ({ t, j, p: R.pm[ci][j] })).filter(x => x.j !== ci).sort((a, b) => a.p - b.p);
  $("sz-h2h").innerHTML = '<div class="h2h">' + h.map(x => {
    const e = 1.96 * Math.sqrt(x.p * (1 - x.p) / R.M), sp = seriesExact(x.p, R.bo), lo = Math.max(0, x.p - e), hi = Math.min(1, x.p + e);
    return "<div>" + esc(x.t.name) + '</div><div class="bar" data-tip="' + esc("vs " + x.t.name + ": 맵 승률 " + pct(x.p) + " (95% 범위 " + pct(lo, 0) + "~" + pct(hi, 0) + "), Bo" + R.bo + " 시리즈 승률 " + pct(sp)) + '"><div style="width:' + (x.p * 100).toFixed(1) + '%"></div><span class="ci" style="left:' + (lo * 100).toFixed(1) + "%;width:" + ((hi - lo) * 100).toFixed(1) + '%"></span><span class="mid"></span></div><div class="num">' + pct(x.p, 0) + "</div>";
  }).join("") + '</div><div class="muted" style="margin-top:8px">세로선은 50%. 막대에 마우스를 올리면 Bo' + R.bo + " 시리즈 승률이 나옵니다.</div>";
  $("sz-box-note").textContent = T[ci].name + ", " + R.mapsN[ci].toLocaleString() + "맵 평균 (" + yr + " 시즌 레이팅 기준)";
  boxTable($("sz-box"), R.acc[ci], T[ci], R.mapsN[ci], true);
  $("sz-coach").innerHTML = seasonCoach(ci);
  projChart($("sz-proj"), rosterOf(R.keys[ci]).filter(Boolean), Math.max(3, R.years));
  renderFuture(ci);
}

/* performance grade from the simulated vlr-scale rating. The spread a rating can have shrinks with the maps behind it:
   measured in the engine (tools: 3,000 maps of tier-1 teams), one map has a per-player SD of 0.272 around the player's
   own level and player levels have an SD of 0.066 (mean 0.995), so sd(n maps) = sqrt(0.066^2 + 0.272^2 / n).
   z >= 1.5 S, 0.75 A, 0 B, -0.75 C, -1.5 D, below F (about 7 / 16 / 27 / 27 / 16 / 7 % of a normal spread). */
const GRADES = [["S", 1.5], ["A", 0.75], ["B", 0], ["C", -0.75], ["D", -1.5], ["F", -Infinity]];
function gradeOf(r, maps) { const sd = Math.sqrt(0.066 * 0.066 + 0.272 * 0.272 / Math.max(1, maps || 1)), z = (r - 0.995) / sd; return GRADES.find(g => z >= g[1])[0]; }
function gradeBadge(r, maps) { const g = gradeOf(r, maps); return '<span class="grade g' + g + '" data-tip="레이팅 ' + fx(r, 2) + ", " + (maps > 1 ? fx(maps, 0) + "맵 평균" : "맵 1판") + " 기준 등급 (S, A, B, C, D, F)\">" + g + "</span>"; }
const teamAcs = lines => { const r = lines.reduce((a, L) => a + L.rounds, 0); return r ? lines.reduce((a, L) => a + L.cs, 0) / r : 0; };
const teamRt = lines => lines.length ? lines.reduce((a, L) => a + L.rating, 0) / lines.length : 0;

/* box score table. lines: finished lines (sumLines); perMap: maps to divide counting stats by */
function boxTable(el, lines, team, perMap, showReal) {
  const ag = new Map(team.pl.map(p => [p.id, p.ag])), order = team.pl.map(p => p.id);
  const rows = lines.slice().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const m = perMap || 1, perM = perMap > 1;
  const real = (id, k, f) => { const p = P.get(id); return showReal && SR(p) ? '<span class="sub-real">실제 ' + f(SR(p)[k]) + "</span>" : ""; };
  el.innerHTML = "<thead><tr><th>선수</th><th class=\"l\">요원</th><th>" + (perM ? "K / D / A (맵당)" : "K / D / A") + "</th><th>K/D</th><th>ACS</th><th>ADR</th><th>KAST</th><th>HS%</th><th>" + (perM ? "FK / FD (맵당)" : "FK / FD") + "</th><th>KPR</th><th>APR</th><th>" + (perM ? "3킬+ (맵당)" : "3킬+") + "</th><th>레이팅*</th><th>등급**</th></tr></thead><tbody>" +
    rows.map(L => {
      const a = AG.find(x => x.en === L.agent) || AG[ag.get(L.id)], pid = P.has(L.id) ? L.id : null, multi = L.mk[3] + L.mk[4] + L.mk[5];
      return "<tr><td>" + (pid ? '<span class="pname" data-pid="' + esc(pid) + '">' + esc(L.name) + "</span>" : esc(L.name)) + '</td><td class="l">' + (a ? esc(a.ko) : "-") + "</td>" +
        "<td>" + (perM ? fx(L.k / m) + " / " + fx(L.d / m) + " / " + fx(L.a / m) : L.k + " / " + L.d + " / " + L.a) + "</td>" +
        "<td>" + fx(L.kd, 2) + real(L.id, "kd", v => fx(v, 2)) + "</td><td>" + L.acs + real(L.id, "acs", v => fx(v, 0)) + "</td><td>" + L.adr + real(L.id, "adr", v => fx(v, 0)) + "</td><td>" + L.kastPct + "%" + real(L.id, "kast", v => fx(v, 0) + "%") +
        "</td><td>" + L.hsPct + "%" + real(L.id, "hs", v => fx(v, 0) + "%") + "</td><td>" + (perM ? fx(L.fk / m, 2) + " / " + fx(L.fd / m, 2) : L.fk + " / " + L.fd) + real(L.id, "fkfd", v => "비율 " + fx(v, 2)) +
        "</td><td>" + fx(L.kpr, 2) + real(L.id, "kpr", v => fx(v, 2)) + "</td><td>" + fx(L.apr, 2) + real(L.id, "apr", v => fx(v, 2)) + "</td><td>" + (perM ? fx(multi / m, 2) : multi) +
        "</td><td><b>" + fx(L.rating, 2) + "</b>" + real(L.id, "r", v => fx(v, 2)) + "</td><td>" + gradeBadge(L.rating, m) + "</td></tr>";
    }).join("") + '<tr class="teamrow"><td>팀 평균</td><td class="l"></td><td></td><td></td><td><b>' + fx(teamAcs(rows), 0) + '</b></td><td colspan="7"></td><td><b>' + fx(teamRt(rows), 2) + "</b></td><td>" + gradeBadge(teamRt(rows), m) + "</td></tr></tbody>" + '<caption style="caption-side:bottom;text-align:left" class="muted"><details class="fn"><summary>* 레이팅, ** 등급 설명</summary>* 레이팅은 vlr.gg 레이팅을 실제 기록으로 맞춘 식(KPR, 데스, ADR, KAST, APR, FK/FD)으로 계산. ' + (showReal ? "회색 숫자는 2023~26 실제 기록 가중 평균. " : "") + "요원은 팀 요원 조합 설정(설정 안 한 선수는 숙련도 순 자동). 여러 맵을 합친 표는 마지막 맵의 요원. ** 등급은 시뮬 레이팅을 같은 맵 수에서 나올 수 있는 분포와 비교한 것(S 상위 약 7%, A 16%, B 27%, C 27%, D 16%, F 하위 7%). 맵 1판은 흔들림이 커서 같은 레이팅이라도 여러 맵 평균보다 낮은 등급이 나옵니다.</details></caption>";
}

/* ------------------------------------------------------------------ charts */
const sgn = (v, d) => (v >= -0.5 * Math.pow(10, -d) ? "+" : "") + (Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v).toFixed(d);
/* axis that fits the data tightly: the smallest round step (0.01, 0.02, 0.05, 0.1, ...) giving at most maxT intervals */
function niceAxis(vals, maxT, minPad) {
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max(minPad || 0.005, (hi - lo) * 0.08); lo -= pad; hi += pad;
  const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100], st = steps.find(x => Math.ceil(hi / x - 1e-9) - Math.floor(lo / x + 1e-9) <= (maxT || 6)) || 100;
  const a = Math.floor(lo / st + 1e-9) * st, b = Math.ceil(hi / st - 1e-9) * st, ticks = [];
  for (let v = a; v <= b + st / 2; v += st) ticks.push(+v.toFixed(4));
  return { lo: a, hi: b, ticks };
}
function barPath(x, y, w, h, r) { r = Math.min(r, w / 2, h); return "M" + x + "," + (y + h) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (y + h) + "Z"; }
function placeChart(el, probs, poK) {
  const W = Math.max(320, el.clientWidth || 560), H = 230, ml = 40, mr = 8, mt = 22, mb = 30, n = probs.length, iw = W - ml - mr, ih = H - mt - mb;
  const top = Math.max(0.1, Math.ceil(Math.max(...probs) * 10) / 10), band = iw / n, bw = Math.max(4, Math.min(36, band - 4));
  const y = v => mt + ih - v / top * ih;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="정규 시즌 순위 확률 분포">';
  [0, 0.5, 1].forEach(f => { const v = top * f; s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--grid)"/><text x="' + (ml - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + Math.round(v * 100) + "%</text>"; });
  const mx = probs.indexOf(Math.max(...probs));
  probs.forEach((p, i) => {
    const cx = ml + band * i + band / 2, h = Math.max(0, y(0) - y(p));
    if (h > 0) s += '<path d="' + barPath(cx - bw / 2, y(p), bw, h, 4) + '" fill="var(--series-1)"/>';
    s += '<text x="' + cx + '" y="' + (H - mb + 16) + '" text-anchor="middle">' + (i + 1) + "</text>";
    if (i === mx) s += '<text class="lbl" x="' + cx + '" y="' + (y(p) - 6) + '" text-anchor="middle">' + pct(p) + "</text>";
    s += '<rect class="hit" x="' + (ml + band * i) + '" y="' + mt + '" width="' + band + '" height="' + ih + '" data-tip="' + (i + 1) + "위: " + pct(p) + '"/>';
  });
  if (poK >= 2 && poK < n) { const x = ml + band * poK; s += '<line x1="' + x + '" x2="' + x + '" y1="' + (mt - 8) + '" y2="' + (mt + ih) + '" stroke="var(--text-secondary)" stroke-dasharray="3 3"/><text x="' + (x - 4) + '" y="' + (mt - 10) + '" text-anchor="end">플레이오프 진출선</text>'; }
  s += '<text x="' + (ml + iw / 2) + '" y="' + (H - 2) + '" text-anchor="middle">정규 시즌 순위</text></svg>';
  el.innerHTML = s;
}
function projChart(el, ids, years) {
  if (!ids.length) { el.innerHTML = ""; return; }
  /* plotted as the change from the 2026 rating, so a few hundredths of a point stay visible */
  const W = Math.max(320, el.clientWidth || 560), H = 260, ml = 54, mr = 16, mt = 14, mb = 28, iw = W - ml - mr, ih = H - mt - mb;
  const series = ids.map(id => { const p = P.get(id), known = hasAge(p); const pts = [{ year: BASE_YEAR, ovr: p.rt, age: ageOf(p) }];
    for (let k = 1; k <= years; k++) { const a = known ? sim.projectPlayer(id, k).path[k - 1] : null; pts.push({ year: BASE_YEAR + k, ovr: a ? rtAt(p, a.ovr) : p.rt, age: a ? a.age : null }); }
    pts.forEach(q => q.d = q.ovr - p.rt); return { p, known, pts }; });
  const ax = niceAxis(series.flatMap(s => s.pts.map(q => q.d)).concat(0), 8, 0.002), lo = ax.lo, hi = ax.hi;
  const x = yv => ml + (yv - BASE_YEAR) / years * iw, y = v => mt + ih - (v - lo) / (hi - lo) * ih;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="선수별 레이팅 변화 예상">';
  ax.ticks.forEach(v => { s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (Math.abs(v) < 1e-9 ? "var(--text-secondary)" : "var(--grid)") + '"/><text x="' + (ml - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + sgn(v, 3) + "</text>"; });
  for (let k = 0; k <= years; k++) s += '<text x="' + x(BASE_YEAR + k) + '" y="' + (H - 8) + '" text-anchor="middle">' + (BASE_YEAR + k) + "</text>";
  series.forEach((se, i) => { s += '<polyline fill="none" stroke="' + SERIES[i] + '" stroke-width="2"' + (se.known ? "" : ' stroke-dasharray="4 4"') + ' points="' + se.pts.map(q => x(q.year) + "," + y(q.d)).join(" ") + '"/>'; });
  series.forEach((se, i) => se.pts.forEach(q => {
    s += '<circle cx="' + x(q.year) + '" cy="' + y(q.d) + '" r="4" fill="' + SERIES[i] + '" stroke="var(--surface-1)" stroke-width="2"/>';
    s += '<circle class="hit" cx="' + x(q.year) + '" cy="' + y(q.d) + '" r="11" data-tip="' + esc(se.p.name + " " + q.year + ": 레이팅 " + q.ovr.toFixed(3) + " (" + sgn(q.d, 3) + ")" + (q.age ? ", 만 " + q.age + "세" : ", 나이 미상이라 변화 없음")) + '"/>';
  }));
  el.innerHTML = s + '</svg><div class="legend">' + series.map((se, i) => { const e = se.pts[se.pts.length - 1]; return '<span><i style="background:' + SERIES[i] + '"></i>' + esc(se.p.name) + " " + se.p.rt.toFixed(3) + " > " + e.ovr.toFixed(3) + (se.known ? "" : ' <span class="muted">나이 미상(점선)</span>') + "</span>"; }).join("") + '<span class="muted">세로축은 ' + BASE_YEAR + " 대비 증감</span></div>";
}
function trendChart(el, names, years, vals0, focus, label, invert, delta, dec) {
  dec = dec || 2;
  const vals = delta ? vals0.map(v => v.map(x => x - v[0])) : vals0;
  const W = Math.max(320, el.clientWidth || 640), H = Math.max(240, 22 * names.length + 40), ml = 58, mr = 124, mt = 12, mb = 26, iw = W - ml - mr, ih = H - mt - mb;
  const ax = niceAxis(vals.flat().concat(delta ? [0] : []), delta ? 8 : 6, delta ? Math.pow(10, -dec) : 0.005); if (invert && ax.lo < 1) { ax.lo = 1; ax.ticks = [1].concat(ax.ticks.filter(t => t > 1)); } const x = k => ml + k / (years.length - 1) * iw, y = v => invert ? mt + (v - ax.lo) / (ax.hi - ax.lo) * ih : mt + ih - (v - ax.lo) / (ax.hi - ax.lo) * ih;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">';
  ax.ticks.forEach(v => { s += '<line x1="' + ml + '" x2="' + (ml + iw) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (delta && Math.abs(v) < 1e-9 ? "var(--text-secondary)" : "var(--grid)") + '"/><text x="' + (ml - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (delta ? sgn(v, dec) : v.toFixed(dec)) + "</text>"; });
  years.forEach((yr, k) => { s += '<text x="' + x(k) + '" y="' + (H - 6) + '" text-anchor="middle">' + yr + "</text>"; });
  const order = names.map((_, i) => i).sort((a, b) => (a === focus) - (b === focus));
  order.forEach(i => { const f = i === focus; s += '<polyline class="tl" data-ti="' + i + '" fill="none" stroke="' + (f ? "var(--series-1)" : "var(--text-3, #777)") + '" stroke-width="' + (f ? 2.5 : 1.25) + '" stroke-opacity="' + (f ? 1 : 0.55) + '" points="' + vals[i].map((v, k) => x(k) + "," + y(v)).join(" ") + '"/>'; });
  order.forEach(i => vals[i].forEach((v, k) => {
    const f = i === focus, d = vals0[i][k] - vals0[i][0];
    if (f) s += '<circle cx="' + x(k) + '" cy="' + y(v) + '" r="4" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/>';
    s += '<circle class="hit" cx="' + x(k) + '" cy="' + y(v) + '" r="8" data-tip="' + esc(names[i] + " " + years[k] + ": " + label + " " + vals0[i][k].toFixed(dec) + (k ? " (" + (d >= 0 ? "+" : "") + d.toFixed(dec) + ")" : "")) + '"/>';
  }));
  /* right-end labels, pushed apart so they do not overlap */
  const lab = names.map((n, i) => ({ i, n, y: y(vals[i][years.length - 1]) })).sort((a, b) => a.y - b.y), gap = 13;
  lab.forEach((l, k) => { if (k && l.y < lab[k - 1].y + gap) l.y = lab[k - 1].y + gap; });
  const over = lab.length ? lab[lab.length - 1].y - (mt + ih + 4) : 0; if (over > 0) lab.forEach(l => l.y -= over);
  lab.forEach(l => { const f = l.i === focus, d = vals0[l.i][years.length - 1] - vals0[l.i][0];
    s += '<text x="' + (ml + iw + 8) + '" y="' + (l.y + 4) + '"' + (f ? ' style="fill:var(--text-primary);font-weight:600"' : "") + ">" + esc(l.n.length > 11 ? l.n.slice(0, 10) + "." : l.n) + " " + (d >= 0 ? "+" : "") + d.toFixed(dec) + "</text>"; });
  el.innerHTML = s + "</svg>";
}
function renderFuture(ci) {
  const F = LAST && LAST.fut; if (!F) { $("sz-future").hidden = true; return; }
  $("sz-future").hidden = false; const names = LAST.T.map(t => t.name);
  $("sz-fut-note").textContent = F.years[0] + "~" + F.years[F.years.length - 1] + ", 팀 조합당 " + F.M + "맵, 리그 " + F.runs.toLocaleString() + "회 / 오른쪽 숫자는 " + F.years[0] + " 대비 증감";
  trendChart($("sz-fut-place"), names, F.years, F.place, ci, "평균 순위", true);
  trendChart($("sz-fut-rt"), names, F.years, F.rt, ci, "평균 레이팅", false, true, 3);
  trendChart($("sz-fut-acs"), names, F.years, F.acs, ci, "평균 ACS", false, true);
}
function initTips() {
  const tip = $("tip");
  document.addEventListener("mousemove", e => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t.dataset.tip; tip.hidden = false;
    const w = tip.offsetWidth; tip.style.left = Math.min(window.innerWidth - w - 8, e.clientX + 12) + "px"; tip.style.top = (e.clientY + 14) + "px";
  });
  /* touch screens have no hover: a tap on an element with a tip shows it under the element for a few seconds */
  let tt = 0;
  document.addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch") return;
    const t = e.target.closest && e.target.closest("[data-tip]"); clearTimeout(tt);
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t.dataset.tip; tip.hidden = false;
    const r = t.getBoundingClientRect(), w = Math.min(tip.offsetWidth, window.innerWidth - 16);
    tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + "px"; tip.style.top = (r.bottom + 6) + "px";
    tt = setTimeout(() => { tip.hidden = true; }, 3500);
  });
  window.addEventListener("scroll", () => { if (!tip.hidden) tip.hidden = true; }, { passive: true });
}
function renderTacAbout() {
  const MP = DATA.map_profile.maps, SK = DATA.agent_skills, tc = DATA.tactics_check || {};
  $("mp-n").textContent = DATA.map_profile.events;
  $("mp-table").innerHTML = "<thead><tr><th class='l'>맵</th><th class='l'>설치 지점</th><th class='l'>공격로 (컨택 위치)</th><th class='l'>미드에서 가는 지점</th><th class='l'>다른 지점 수비가 오는 시간</th><th class='l'>공격 스폰에서 지점까지</th><th class='l'>특수 요소</th><th>VCT 맵 수</th><th>공격 라운드 승률</th><th class='l'>많이 쓴 요원</th>" + UKEYS.map(k => "<th>" + TAGKO[k] + "</th>").join("") + "</tr></thead><tbody>" +
    DATA.maps.all.map(m => { const M = MP[m]; if (!M) return ""; const SS = Object.entries(M.sites);
      return "<tr><td class='l' data-tip=\"" + esc(M.desc || "") + "\">" + m + (DATA.maps.pool.includes(m) ? "" : " <span class='badge'>풀 밖</span>") + "</td><td class='l'>" + SS.length + "곳 (" + SS.map(x => x[0]).join(", ") + ")</td><td class='l'>" +
        M.lanes.map(l => (l.lane === "Mid" ? "미드" : l.lane + " 메인") + " " + Math.round(l.contact * 100) + "%").join(", ") + "</td><td class='l'>" + (M.mid_to.length ? M.mid_to.join(", ") : SS.length === 3 ? "B 메인이 가운데" : "미드 없음") + "</td><td class='l'>" + SS.map(([x, v]) => x + " " + fx(v.rot, 1)).join(", ") + "초</td><td class='l'>" + SS.map(([x, v]) => x + " " + fx(v.atk, 1)).join(", ") + "초</td><td class='l'>" + M.mech.map(esc).join(", ") + "</td><td>" + (M.games || "-") + "</td><td>" + (M.atk != null ? pct(M.atk) : "-") +
        "</td><td class='l'>" + Object.entries(M.picks).slice(0, 5).map(([g, x]) => { const a = AG.find(z => z.en === g); return (a ? a.ko : g) + " " + Math.round(x * 100); }).join(", ") + "</td>" + UKEYS.map(k => "<td>" + fx(M.util[k] || 0, 1) + "</td>").join("") + "</tr>"; }).join("") + "</tbody>";
  const pd = Object.keys(DPKO).concat(tc.pat && tc.pat.default.auto != null ? ["auto"] : []), pa = Object.keys(APKO).concat(tc.pat && tc.pat.auto ? ["auto"] : []);
  if (tc.pat) $("pt-table").innerHTML = "<thead><tr><th class='l'>공격 \\ 수비</th>" + pd.map(k => "<th>" + patKo(DPKO, k) + "</th>").join("") + "</tr></thead><tbody>" +
    pa.map(a => "<tr><td class='l'>" + patKo(APKO, a) + "</td>" + pd.map(d => { const v = tc.pat[a][d]; return "<td" + (v >= 0.02 ? " class='pos'" : v <= -0.02 ? " class='neg'" : "") + ">" + (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + "</td>"; }).join("") + "</tr>").join("") + "</tbody>";
  $("sk-table").innerHTML = "<thead><tr><th class='l'>요원</th><th class='l'>역할</th><th class='l'>스킬과 태그 (마지막이 궁극기)</th><th class='l'>합계</th></tr></thead><tbody>" +
    AG.map(a => { const v = SK[a.en]; if (!v) return ""; return "<tr><td class='l'>" + esc(a.ko) + "</td><td class='l'>" + ROLE[a.role] + "</td><td class='l'>" + v.abilities.map(b => '<span data-tip="' + esc(b.desc) + '">' + (b.key ? b.key + " " : "") + esc(b.name) + "</span>" + (b.tags.length ? " <span class='muted'>[" + b.tags.map(t => TAGKO[t]).join(", ") + "]</span>" : "")).join(" / ") +
      "</td><td class='l muted'>" + Object.entries(v.util).sort((x, y) => y[1] - x[1]).map(([k, x]) => TAGKO[k] + " " + fx(x, 1)).join(", ") + "</td></tr>"; }).join("") + "</tbody>";
  const sg = v => (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + "%p";
  if (tc.stack_hit != null) $("tc-table").innerHTML = "<thead><tr><th class='l'>상황 (같은 로스터끼리, 공격 팀 기준)</th><th>공격 라운드 승률 변화</th></tr></thead><tbody>" +
    [["수비가 집중한 지점을 공격 (Bind)", tc.stack_hit], ["수비가 다른 지점에 집중했을 때 공격 (Bind)", tc.stack_miss], ["회전이 가장 빠른 B만 공격 (Haven)", tc.haven_B], ["타격대 5명 조합으로 공격, 연막 1개 (Bind)", tc.no_smoke], ["감시자 5명 조합으로 공격 (Bind)", tc.trap_comp], ["Bind 프로 대표 조합으로 공격 (선수 숙련도 무시)", tc.pro_comp]]
      .map(([k, v]) => "<tr><td class='l'>" + k + "</td><td><b>" + sg(v) + "</b></td></tr>").join("") + "</tbody>";
  if (tc.def_rate_shift) $("tc-shift").textContent = Object.entries(tc.def_rate_shift).map(([m, v]) => m + " " + sg(v)).join(", ");
}
function renderCal() {
  const mm = DATA.mapmeta, br = DATA.build_report || {}, rg = DATA.regions, rf = DATA.rating_formula;
  $("ev-n").textContent = DATA.build_report.events_n || "-";
  $("rf-n").textContent = rf.n.toLocaleString(); $("rf-r2").textContent = rf.r2.toFixed(3); $("rf-e").textContent = "+/-" + rf.rmse.toFixed(3);
  $("k-maps").textContent = br.shrink_k_maps ? "1부 " + br.shrink_k_maps["1"] + ", 2부 " + br.shrink_k_maps["2"] : "-";
  $("rg-series").textContent = rg.series; $("rg-maps").textContent = rg.maps; $("t2-n").textContent = br.t2_movers;
  const RN = ["AM", "EM", "PA", "CN"], sg = (v, d) => (v >= 0 ? "+" : "-") + Math.abs(v).toFixed(d);
  $("rg-table").innerHTML = "<thead><tr><th class='l'>권역</th><th>국제전 맵 전적</th><th>보정 없이 예상한 승</th><th>보정 (레이팅)</th><th>오차 범위 (레이팅)</th></tr></thead><tbody>" +
    RN.map(r => { const x = rg.region[r]; return "<tr><td class='l'>" + REGNAME[r] + "</td><td>" + x.maps_w + "-" + x.maps_l + "</td><td>" + x.expected_w.toFixed(0) + "</td><td><b>" + sg(x.rating, 3) + "</b></td><td>" + (x.se / 0.45 * RPO()).toFixed(3) + "</td></tr>"; }).join("") + "</tbody>";
  const c = br.t2_conversion;
  $("t2-table").innerHTML = "<thead><tr><th class='l'>2부 기록</th><th>1부 환산</th></tr></thead><tbody>" + [0.9, 1.0, 1.1, 1.2, 1.3].map(x => "<tr><td class='l'>레이팅 " + x.toFixed(2) + "</td><td>" + (c.r[0] + c.r[1] * x).toFixed(3) + "</td></tr>").join("") +
    "</tbody>";
  $("t2-reg").textContent = "2부 출신 권역별 추가 보정(레이팅, 승격 선수 수가 적을수록 0 쪽으로): " + RN.map(r => REGNAME[r] + " " + sg(rg.tier2[r].pow / 0.45 * RPO(), 3) + " (" + rg.tier2[r].n + "명)").join(", ");
  $("mm-games").textContent = mm.games.toLocaleString(); $("mm-r").textContent = mm.team_map_split_half_r.toFixed(3); $("mm-rel").textContent = mm.team_map_reliability.toFixed(2);
  $("mm-pr").textContent = br.player_map_year_to_year_r != null ? br.player_map_year_to_year_r.toFixed(3) : "-"; $("mm-pn").textContent = br.player_map_pairs || "-";
  $("map-table").innerHTML = "<thead><tr><th class='l'>맵</th><th>실제 수비 라운드 승률</th><th>엔진 수비 보정</th></tr></thead><tbody>" +
    DATA.maps.pool.map(m => "<tr><td class='l'>" + m + "</td><td>" + (mm.def_rate[m] * 100).toFixed(1) + "%</td><td>" + mm.defBonus[m].toFixed(1) + "</td></tr>").join("") + "</tbody>";
  renderTacAbout();
  const BR = DATA.build_report;
  if (BR) { const nm = { r: "레이팅", acs: "ACS", kd: "K/D", kast: "KAST", adr: "ADR", kpr: "KPR", apr: "APR", fkfd: "FK/FD" }, sl = BR.within_player_slopes_per_unit_team_map_winrate;
    $("ctx-table").innerHTML = "<thead><tr><th>지표</th><th>팀 맵 승률 +10%p당 변화</th></tr></thead><tbody>" + Object.entries(sl).map(([k, v]) => "<tr><td>" + nm[k] + "</td><td>" + (v >= 0 ? "+" : "") + (v / 10).toFixed(k === "acs" || k === "adr" || k === "kast" ? 2 : 4) + "</td></tr>").join("") +
      '</tbody><caption style="caption-side:bottom;text-align:left" class="muted">대회 기록 ' + BR.event_records_matched.toLocaleString() + "건, 보정한 선수 " + BR.players_team_adjusted + "명</caption>"; }
  if (!CAL) return;
  const name = { r: "레이팅", kpr: "KPR", apr: "APR", adr: "ADR", acs: "ACS", kast: "KAST", hs: "HS%", kd: "K/D", fkfd: "FK/FD" };
  $("cal-table").innerHTML = "<thead><tr><th>지표</th><th>실제 평균</th><th>측정 평균</th><th>실제 편차(SD)</th><th>측정 편차(SD)</th><th>상관계수 r</th></tr></thead><tbody>" +
    Object.entries(CAL.stats).map(([k, v]) => "<tr><td>" + name[k] + "</td><td>" + v[0] + "</td><td>" + v[1] + "</td><td>" + v[2] + "</td><td>" + v[3] + "</td><td><b>" + v[4] + "</b></td></tr>").join("") +
    '</tbody><caption style="caption-side:bottom;text-align:left" class="muted">1부 선수 ' + CAL.n + "명 기준</caption>";
}

/* ------------------------------------------------------------------ match */
/* the scrim tab uses team A alone (against a league); the 1대1 스크림 tab uses both */
const oneTeam = () => $("s-slot").contains($("m-teams"));
/* point the two league pickers of the scrim tab at team A's own league */
function oppToLeague() { const L = TEAM_LEAGUE.get($("m-a").value); if (!L) return; ["m-ropp", "m-sopp"].forEach(id => { if ([...$(id).options].some(o => o.value === L.id)) $(id).value = L.id; }); }
function matchTeams() {
  const a = $("m-a").value, b = $("m-b").value, y = +$("m-year").value;
  const msg = $("s-msg");
  if (a === b) { msg.textContent = "서로 다른 팀을 고르세요."; return null; }
  msg.textContent = "";
  const mode = $("m-tac").value;
  return [buildTeam(a, y, mode), buildTeam(b, y, mode)];
}
function acsTiles(TT, lines, maps) {
  return [0, 1].map(t => '<div class="tile"><div class="k">' + esc(TT[t].name) + ' 예상 평균 ACS</div><div class="v">' + fx(teamAcs(lines[t]), 0) + " " + gradeBadge(teamRt(lines[t]), maps) + '</div><div class="s">팀 평균 레이팅 ' + fx(teamRt(lines[t]), 2) + ", 최고 ACS " +
    (lines[t].length ? (L => esc(L.name) + " " + L.acs)(lines[t].slice().sort((a, b) => b.acs - a.acs)[0]) : "-") + "</div></div>").join("");
}

/* scrim: the same two teams play N maps on each chosen map, alternating the starting side, with each team's comp for that map */
/* tactics analysis: team A plays E extra maps per map with its attack site, attack pattern and defence pattern drawn at
   random each round (engine opts.explore), against each opponent in turn playing its own plan. Every choice then gets
   a fair round win rate: same opponents, same comps, only the choice differs. */
async function tacExplore(A, opps, maps, E, msg) {
  const S = {}, tot = { ap: {}, dp: {}, atk: [0, 0], def: [0, 0] }, inc = (o, k, w) => { const c = o[k] = o[k] || [0, 0]; c[1]++; if (w) c[0]++; };
  let done = 0;
  for (const m of maps) {
    const st = S[m] = { site: {}, ap: {}, dp: {}, stk: {}, atk: [0, 0], def: [0, 0] };
    for (let i = 0; i < E; i++) {
      const g = sim.simulateMap(A, opps[i % opps.length], { map: m, startAtk: i % 2, explore: 0 });
      g.rounds.forEach(x => { if (!x.site) return; const w = x.winner === 0;
        if (x.atk === 0) { inc(st.site, x.site, w); inc(st.ap, x.ap, w); inc(tot.ap, x.ap, w); st.atk[1]++; tot.atk[1]++; if (w) { st.atk[0]++; tot.atk[0]++; } }
        else { inc(st.dp, x.dp, w); inc(tot.dp, x.dp, w); if (x.setup) inc(st.stk, x.setup, w); st.def[1]++; tot.def[1]++; if (w) { st.def[0]++; tot.def[0]++; } } });
      if (++done % 250 === 0) { msg.textContent = "작전 분석 " + m + " " + Math.round(100 * done / (E * maps.length)) + "%"; await frame(); }
    }
  }
  return { S, tot, E, maps };
}
const bestOf = o => Object.entries(o).filter(x => x[1][1] >= 30).map(([k, v]) => ({ k, wr: v[0] / v[1], n: v[1] })).sort((a, b) => b.wr - a.wr);
/* the best attack site, attack pattern and defence pattern of each map (used by the coach notes) */
function tacBest(X) {
  return X.maps.map(m => { const st = X.S[m], s = bestOf(st.site)[0], a = bestOf(st.ap)[0], d = bestOf(st.dp)[0], k = bestOf(st.stk)[0];
    return { map: m, site: s, ap: a, dp: d, stk: k, atk: st.atk[0] / st.atk[1], def: st.def[0] / st.def[1] }; });
}
/* bars centred on the side's average round win rate: right = better than average, whisker = 95% range */
function tacBars(rows, base, ko) {
  const sc = 0.12;
  return '<div class="tbars">' + rows.map(r => {
    const d = r.wr - base, e = 1.96 * Math.sqrt(r.wr * (1 - r.wr) / r.n), x = v => Math.max(0, Math.min(100, 50 + v / sc * 50));
    const l = Math.min(x(0), x(d)), w = Math.abs(x(d) - x(0));
    return '<div class="tl">' + esc(ko(r.k)) + '</div><div class="tb" data-tip="' + esc(ko(r.k) + ": 라운드 승률 " + pct(r.wr) + " (95% 범위 +-" + pct(e) + "), " + r.n.toLocaleString() + "라운드") + '"><span class="mid"></span><div class="' + (d >= 0 ? "up" : "dn") + '" style="left:' + l.toFixed(1) + "%;width:" + w.toFixed(1) + '%"></div><span class="ci" style="left:' + x(d - e).toFixed(1) + "%;width:" + (x(d + e) - x(d - e)).toFixed(1) + '%"></span></div><div class="tv">' + pct(r.wr) + ' <span class="muted">' + sgn(d * 100, 1) + "</span></div>";
  }).join("") + "</div>";
}
/* the analysis card: tiles (best map, site, attack and defence pattern), bars for one map or all maps, a table by map */
function tacPanel(el, X, mapWr, team) {
  const B = tacBest(X), apK = k => APKO[k] || k, dpK = k => DPKO[k] || k;
  const bm = X.maps.slice().sort((a, b) => mapWr[b] - mapWr[a])[0], bs = B.filter(b => b.site).sort((a, b) => (b.site.wr - b.atk) - (a.site.wr - a.atk))[0];
  const LA = bestOf(X.tot.ap), LD = bestOf(X.tot.dp), ta = LA[0], td = LD[0];
  /* is the lead over the 2nd choice bigger than the 95% range of the difference? */
  const sure = L => { if (L.length < 2) return ""; const a = L[0], c = L[1], e = 1.96 * Math.sqrt(a.wr * (1 - a.wr) / a.n + c.wr * (1 - c.wr) / c.n); return (a.wr - c.wr > e ? ", 2위보다 확실히 높음" : ", 2위와 차이가 오차 범위 안") + " (+" + fx((a.wr - c.wr) * 100, 1) + "%p)"; };
  const tile = (k, v, s) => '<div class="tile"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + "</div></div>";
  let h = '<div class="card tacan"><div class="card-h"><h3>작전 분석: 맵, 사이트, 공수 방식</h3><span class="muted">' + esc(team) + " 기준, 라운드마다 사이트와 방식을 무작위로 바꿔 맵마다 " + X.E.toLocaleString() + "판 더 돌린 결과</span></div>" +
    '<div class="tiles">' + tile("가장 강한 맵", esc(bm), "맵 승률 " + pct(mapWr[bm])) +
    (bs ? tile("가장 좋은 공격 사이트", esc(bs.map + " " + bs.site.k), "라운드 승률 " + pct(bs.site.wr) + " (맵 공격 평균 " + pct(bs.atk) + ")") : "") +
    (ta ? tile("가장 좋은 공격 방식", esc(apK(ta.k)), "공격 라운드 승률 " + pct(ta.wr) + sure(LA)) : "") + (td ? tile("가장 좋은 수비 방식", esc(dpK(td.k)), "수비 라운드 승률 " + pct(td.wr) + sure(LD)) : "") + "</div>" +
    '<div class="row wrap gap" style="margin:6px 0"><label>그래프 <select class="tac-sel"><option value="*">모든 맵 합계</option>' + X.maps.map(m => "<option>" + esc(m) + "</option>").join("") + "</select></label></div>" +
    '<div class="grid2"><div><h4>공격 방식</h4><div class="tac-ap"></div></div><div><h4>수비 방식</h4><div class="tac-dp"></div></div></div><div class="tac-site"></div>' +
    '<p class="muted small">막대는 그 진영 평균 라운드 승률에서 얼마나 위(오른쪽)/아래(왼쪽)인지, 가는 선은 95% 범위입니다. 막대에 마우스를 올리면 라운드 수가 나옵니다.</p>' +
    '<div class="scroll"><table class="data compact"><thead><tr><th class="l">맵</th><th>맵 승률</th><th class="l">사이트별 공격 라운드 승률</th><th class="l">최고 공격 방식</th><th class="l">최고 수비 방식</th><th class="l">스택이 잘 먹히는 사이트</th></tr></thead><tbody>' +
    B.map(b => { const st = X.S[b.map];
      return '<tr class="click" data-tm="' + esc(b.map) + '"><td class="l">' + esc(b.map) + "</td><td><b>" + pct(mapWr[b.map]) + '</b></td><td class="l">' +
        Object.keys(st.site).sort().map(k => { const v = st.site[k], wr = v[0] / v[1]; return (b.site && k === b.site.k ? "<b>" + k + " " + pct(wr) + "</b>" : k + " " + pct(wr)); }).join(" &nbsp; ") +
        '</td><td class="l">' + (b.ap ? "<b>" + esc(apK(b.ap.k)) + "</b> " + pct(b.ap.wr) : "-") + '</td><td class="l">' + (b.dp ? "<b>" + esc(dpK(b.dp.k)) + "</b> " + pct(b.dp.wr) : "-") +
        '</td><td class="l">' + (b.stk ? esc(b.stk.k) + " " + pct(b.stk.wr) : "-") + "</td></tr>"; }).join("") + "</tbody></table></div></div>";
  el.innerHTML = h;
  const draw = m => {
    const one = m !== "*", st = one ? X.S[m] : X.tot, ba = st.atk[0] / st.atk[1], bd = st.def[0] / st.def[1];
    el.querySelector(".tac-ap").innerHTML = tacBars(bestOf(st.ap), ba, apK);
    el.querySelector(".tac-dp").innerHTML = tacBars(bestOf(st.dp), bd, dpK);
    el.querySelector(".tac-site").innerHTML = one ? '<h4>' + esc(m) + " 사이트별 공격</h4>" + tacBars(bestOf(st.site).sort((a, b) => a.k < b.k ? -1 : 1), ba, k => k + " 사이트") : "";
  };
  const sel = el.querySelector(".tac-sel"); sel.onchange = () => draw(sel.value);
  el.querySelectorAll("[data-tm]").forEach(tr => tr.onclick = () => { sel.value = tr.dataset.tm; draw(sel.value); sel.scrollIntoView({ behavior: "smooth", block: "center" }); });
  draw(X.maps.length === 1 ? X.maps[0] : "*"); if (X.maps.length === 1) sel.value = X.maps[0];
}
async function scrim() {
  const tm = matchTeams(); if (!tm) return; const [A, B] = tm, N = +$("d-sn").value, sel = $("d-smap").value;
  const maps = sel === "*" ? DATA.maps.pool.slice() : [sel];
  const btn = $("d-scrim"); btn.disabled = true; const seed = seedVal(); sim.reseed(seed);
  const res = maps.map(m => ({ map: m, w: 0, n: 0, ra: 0, rb: 0, atk: [0, 0], def: [0, 0], box: [[], []], comp: [null, null], site: [{}, {}], ap: [{}, {}], dp: [{}, {}] }));
  const D = newDetail();
  for (const r of res) {
    for (let i = 0; i < N; i++) {
      const g = sim.simulateMap(A, B, { map: r.map, startAtk: i % 2 });
      r.n++; if (g.winner === 0) r.w++; r.ra += g.score[0]; r.rb += g.score[1];
      g.rounds.forEach(x => {
        const side = x.atk === 0 ? r.atk : r.def; side[1]++; if (x.winner === 0) side[0]++;
        if (x.site) { const a = r.ap[x.atk][x.ap] = r.ap[x.atk][x.ap] || [0, 0], d = r.dp[1 - x.atk][x.dp] = r.dp[1 - x.atk][x.dp] || [0, 0]; a[1]++; d[1]++; if (x.winner === x.atk) a[0]++; else d[0]++; }
        if (x.site) { const k = x.site + (x.setup ? (x.setup === x.site ? "|stack" : "|other") : "|even"), st = r.site[x.atk][k] = r.site[x.atk][k] || [0, 0]; st[1]++; if (x.winner === x.atk) st[0]++; }
      });
      r.box[0].push(...g.box[0]); r.box[1].push(...g.box[1]);
      [0, 1].forEach(t => g.box[t].forEach(L => D.add(t, { map: r.map }, L)));
      if (i % 50 === 49) { r.box = r.box.map(b => sim.sumLines(b)); }
      if (i % 250 === 249) { $("d-msg").textContent = "스크림 " + r.map + " " + Math.round(100 * (i + 1) / N) + "%"; await frame(); }
    }
    r.box = r.box.map(b => sim.sumLines(b));
    r.comp = [A, B].map(T => T.pl.map(p => (AG[p.ag] || {}).ko || "-").join(", "));
    $("d-msg").textContent = "스크림 " + r.map + " 완료"; await frame();
  }
  const X = await tacExplore(A, [B], maps, N, $("d-msg")), mapWr = Object.fromEntries(res.map(r => [r.map, r.w / r.n]));
  btn.disabled = false; $("d-msg").textContent = "스크림 시드 " + seed;
  const tot = res.reduce((a, r) => ({ w: a.w + r.w, n: a.n + r.n }), { w: 0, n: 0 });
  let h = '<div class="tiles"><div class="tile"><div class="k">' + esc(A.name) + ' 스크림 맵 승률</div><div class="v">' + pct(tot.w / tot.n) + '</div><div class="s">' + tot.n.toLocaleString() + "맵, 95% 범위 +-" + pct(1.96 * Math.sqrt(tot.w / tot.n * (1 - tot.w / tot.n) / tot.n)) + "</div></div>" + acsTiles([A, B], [0, 1].map(t => sim.sumLines(res.flatMap(x => x.box[t]))), tot.n) + "</div>";
  h += '<div class="card"><div class="card-h"><h3>맵별 스크림 결과</h3><span class="muted">' + esc(A.name) + " 기준, 맵마다 " + N + '판</span></div><div class="scroll"><table class="data compact"><thead><tr><th class="l">맵</th><th>맵 승률</th><th>평균 스코어</th><th>공격 라운드 승률</th><th>수비 라운드 승률</th><th class="l">' + esc(A.name) + ' 조합</th><th class="l">' + esc(B.name) + " 조합</th></tr></thead><tbody>" +
    res.map((r, i) => '<tr class="click" data-sv="' + i + '"><td class="l">' + esc(r.map) + "</td><td><b>" + pct(r.w / r.n) + "</b></td><td>" + fx(r.ra / r.n) + " : " + fx(r.rb / r.n) + "</td><td>" + pct(r.atk[0] / r.atk[1]) + "</td><td>" + pct(r.def[0] / r.def[1]) +
      '</td><td class="l">' + esc(r.comp[0]) + '</td><td class="l">' + esc(r.comp[1]) + "</td></tr>").join("") + '</tbody></table></div><p class="muted">맵 행을 누르면 그 맵의 선수 기록을 봅니다.</p></div><div id="sc-tac"></div>';
  h += '<div class="card"><div class="card-h"><h3>사이트별 공격 결과</h3><span class="muted">공격 팀 기준 라운드 승률 (라운드 수). 수비 배치: 고르게 / 그 지점 집중 / 다른 지점 집중</span></div><div class="scroll"><table class="data compact"><thead><tr><th class="l">맵</th><th class="l">공격 팀</th><th class="l">사이트별 라운드 승률</th></tr></thead><tbody>' +
    res.flatMap(r => [0, 1].map(t => '<tr><td class="l">' + esc(r.map) + '</td><td class="l">' + esc([A, B][t].name) + '</td><td class="l">' +
      Object.entries(r.site[t]).sort().map(([k, v]) => { const [st, su] = k.split("|"); return "<b>" + st + "</b>" + { even: "", stack: " (수비 집중)", other: " (수비가 다른 곳 집중)" }[su] + " " + pct(v[0] / v[1]) + " <span class='muted'>(" + v[1] + ")</span>"; }).join(" &nbsp; ") + "</td></tr>")).join("") +
    "</tbody></table></div></div>";
  const pcell = (o, ko) => Object.entries(o).sort((x, y) => y[1][1] - x[1][1]).map(([k, v]) => ko[k] + " " + pct(v[1] / Object.values(o).reduce((s, z) => s + z[1], 0)) + " <span class='muted'>(승률 " + pct(v[0] / v[1]) + ")</span>").join(" &nbsp; ");
  h += '<div class="card"><div class="card-h"><h3>공격/수비 방식 사용</h3><span class="muted">방식별 사용 비율 (그 방식을 쓴 라운드의 승률). 자동이면 상대에 맞춰 바뀐 결과입니다.</span></div><div class="scroll"><table class="data compact"><thead><tr><th class="l">맵</th><th class="l">팀</th><th class="l">공격 방식</th><th class="l">수비 방식</th></tr></thead><tbody>' +
    res.flatMap(r => [0, 1].map(t => '<tr><td class="l">' + esc(r.map) + '</td><td class="l">' + esc([A, B][t].name) + '</td><td class="l">' + pcell(r.ap[t], APKO) + '</td><td class="l">' + pcell(r.dp[t], DPKO) + "</td></tr>")).join("") +
    "</tbody></table></div></div>";
  h += '<div id="sc-box"></div><div id="sc-detail"></div>';
  $("d-out").innerHTML = h; tacPanel($("sc-tac"), X, mapWr, A.name);
  renderDetail($("sc-detail"), D, [A, B], { map: maps }, { kind: "duel", tac: tacBest(X), maps: res.map(r => ({ map: r.map, wr: r.w / r.n, atk: r.atk[0] / r.atk[1], def: r.def[0] / r.def[1] })) });
  const showBox = i => {
    const r = i < 0 ? null : res[i], lines = r ? r.box : [0, 1].map(t => sim.sumLines(res.flatMap(x => x.box[t]))), n = r ? r.n : tot.n;
    $("sc-box").innerHTML = [0, 1].map(t => '<div class="card"><div class="card-h"><h3>' + esc([A, B][t].name) + '</h3><span class="muted">' + (r ? esc(r.map) : "전체 맵") + ", " + n + '맵 평균</span></div><div class="scroll"><table class="data" id="sb' + t + '"></table></div></div>').join("");
    [0, 1].forEach(t => boxTable($("sb" + t), lines[t], [A, B][t], n, true));
  };
  $("d-out").querySelectorAll("[data-sv]").forEach(el => el.onclick = () => showBox(+el.dataset.sv));
  showBox(res.length === 1 ? 0 : -1);
}

/* ------------------------------------------------------------------ DB */
const DBCOL = [
  ["선수", p => p.name, "l"], ["2027 팀", p => curTeamOf(p.id, "2027") ? teamName(curTeamOf(p.id, "2027")) : "소속 없음", "l"], ["2026 팀", p => curTeamOf(p.id, "2026") ? teamName(curTeamOf(p.id, "2026")) : (p.team || "-"), "l"], ["지역", p => REGION[p.region] || "", "l"], ["역할", p => ROLE[p.role], "l"], ["티어", p => p.tier],
  ["나이", p => ageOf(p)], ["레이팅", p => p.rt, 3], ["2027 예상", p => projRt(p, 1), 3], ["기록 레이팅", p => realR(p), 2], ["팀 보정 레이팅", p => SR(p) ? p.s.r : null, 2], ["ACS", p => SR(p) ? SR(p).acs : null, 0],
  ["K/D", p => SR(p) ? SR(p).kd : null, 2], ["KPR", p => SR(p) ? SR(p).kpr : null, 2], ["ADR", p => SR(p) ? SR(p).adr : null, 0], ["KAST", p => SR(p) ? SR(p).kast : null, 0], ["HS%", p => SR(p) ? SR(p).hs : null, 0], ["맵", p => p.maps]
];
let dbSort = { c: 7, dir: -1 };
/* ------------------------------------------------------------------ comp recommendation
   For each map, comps for the target team (5 different agents, at most 2 of a role, one of the four position patterns
   or, outside them, a comp that has smoke, info and entry by roleFit) against the opponent as the match options set it up.
   Ranking adds the meta, recent-use and role-split (roleFit) bonuses to the scrim round share.
   "familiar": every player on one of his 4 best agents by proficiency (all such comps). "new": nNew players on agents
   below 60 proficiency outside their 6 best, the rest on their 4 best (random draws).
   1) rank every candidate by sim.compEdge (the engine's own comp terms without playing rounds; r 0.94-0.97 with scrim
      round share over 2,000 maps), 2) scrim the best few (and, for "familiar", the current comp) on the same seeded maps,
      keep the best, scrim those again, 3) measure the pick and the current comp on a fresh set of seeded maps, the same
      for both, and show that (so the shown gain is not inflated by having picked the luckiest one). */
const REC_Q = [[4, 200, 2, 400, 600], [6, 300, 2, 800, 1200], [8, 500, 3, 1500, 2500]];   /* finalists, maps, kept, maps, check maps */
/* positions: duelist (타격), sentinel (감시, Viper included), controller (연막), initiator (척후); every position 1 or 2
   players, so one position has 2. shape: a list of the allowed count patterns (null = any of the four) */
const POS = ["duelist", "sentinel", "controller", "initiator"], POSKO = { duelist: "타격대", sentinel: "감시자", controller: "전략가", initiator: "척후대" };
const SHAPES = { any: null, duelist: [2, 1, 1, 1], sentinel: [1, 2, 1, 1], controller: [1, 1, 2, 1], initiator: [1, 1, 1, 2] };
const posCount = ags => { const c = { duelist: 0, sentinel: 0, controller: 0, initiator: 0 }; ags.forEach(i => { if (AG[i] && c[AG[i].role] != null) c[AG[i].role]++; }); return c; };
const shapeLabel = ags => { const c = posCount(ags); return POS.map(r => POSKO[r] + " " + c[r]).join(" / ") + (!c.controller && ags.some(i => AG[i] && AG[i].en === "Viper") ? " (연막은 바이퍼)" : ""); };
/* comp roles (data/agent_roles.json, namu.wiki 발로란트/요원): a comp needs info, space and entry; every comp has a smoke
   agent; 3+ agents of one role breaks the balance; one agent carrying two of the jobs alone is fragile.
   info, entry: summed agent weights, capped at 1. space: main smoke 0.6 (sub smoke only 0.35) + pressure/denial agents.
   fit 0..1 = 0.28 x (info + space + entry) + 0.08 (no single-agent dependence) + 0.08 x share of the current patch meta.
   ok: smoke, info >= 0.5 and entry >= 0.5 (the minimum for comps outside the four position patterns). */
const ROLES = () => DATA.agent_roles || { sub: {}, info: {}, space: {}, entry: {}, mainSmoke: [], subSmoke: [], patchMeta: { agents: [] } };
const subOf = a => (AG[a] && ROLES().sub[AG[a].en]) || "";
const RF_CACHE = new Map();
function roleFit(ags) {
  const key = ags.slice().sort((a, b) => a - b).join(","); if (RF_CACHE.has(key)) return RF_CACHE.get(key);
  const R = ROLES(), en = ags.map(i => AG[i] && AG[i].en), sum = t => Math.min(1, en.reduce((s, x) => s + (R[t][x] || 0), 0));
  const main = en.some(x => R.mainSmoke.includes(x)), sub = en.some(x => R.subSmoke.includes(x)), smoke = main ? 0.6 : sub ? 0.35 : 0;
  const info = sum("info"), entry = sum("entry"), space = Math.min(1, smoke + en.reduce((s, x) => s + (R.space[x] || 0), 0));
  const iP = en.filter(x => (R.info[x] || 0) >= 0.5), eP = en.filter(x => (R.entry[x] || 0) >= 0.5);
  const solo = iP.length === 1 && eP.length === 1 && iP[0] === eP[0] ? iP[0] : null;
  const nMeta = en.filter(x => R.patchMeta.agents.includes(x)).length, nm = R.patchMeta.agents.length || 1;
  const o = { info, space, entry, smoke: main ? "main" : sub ? "sub" : "", solo, nMeta, nm, ok: smoke > 0 && info >= 0.5 && entry >= 0.5,
    fit: 0.28 * (info + space + entry) + (solo ? 0 : 0.08) + 0.08 * Math.min(1, nMeta / nm) };
  RF_CACHE.set(key, o); return o;
}
/* shape: { pats: position patterns allowed, other: also any other shape (each role at most 2) that meets roleFit.ok };
   null = all four patterns and other */
/* position-pattern chips (scrim tab, recommendation settings): ticked = allowed, order = priority. A comp's pattern at
   rank r of n chips adds (n - 1 - r) / (n - 1) x SHAPE_PRIO_W (3) %p of round share when comps are ranked (the first chip
   the full amount, the last none). The order is kept in the browser. */
const SHAPE_KEYS = ["duelist", "sentinel", "controller", "initiator", "other"], SHAPE_PRIO_W = 3, SHAPE_STORE = "vct_shape_order";
const SHAPE_NAME = { duelist: "2/1/1/1", sentinel: "1/2/1/1", controller: "1/1/2/1", initiator: "1/1/1/2", other: "그 외" };
const SHAPE_TIP = { duelist: "타격대 2명", sentinel: "감시자 2명", controller: "전략가 2명", initiator: "척후대 2명", other: "위 네 가지와 다른 구성(예: 타격대 없음)도 정보, 진입, 연막을 갖추면 허용" };
let SHAPE_ORDER = (() => { try { const o = JSON.parse(localStorage.getItem(SHAPE_STORE) || "null"); if (Array.isArray(o) && o.length === SHAPE_KEYS.length && SHAPE_KEYS.every(k => o.includes(k))) return o; } catch (e) { /* private mode */ } return SHAPE_KEYS.slice(); })();
const SHAPE_OFF = new Set();
function renderShapes() {
  const box = $("m-rshape"); if (!box) return;
  box.innerHTML = SHAPE_ORDER.map((k, i) => '<span class="pchip' + (SHAPE_OFF.has(k) ? "" : " on") + '" data-sh="' + k + '" data-tip="' + esc((i + 1) + "순위: " + SHAPE_TIP[k]) + '"><input type="checkbox" value="' + k + '"' + (SHAPE_OFF.has(k) ? "" : " checked") + "> " + (i + 1) + ". " + SHAPE_NAME[k] + "</span>").join("");
  box.querySelectorAll("input").forEach(el => el.onchange = () => { if (el.checked) SHAPE_OFF.delete(el.value); else SHAPE_OFF.add(el.value); renderShapes(); });
  dragList(box, b => { SHAPE_ORDER = [...b.children].map(c => c.dataset.sh); try { localStorage.setItem(SHAPE_STORE, JSON.stringify(SHAPE_ORDER)); } catch (e) { /* private mode */ } renderShapes(); });
}
const shapeKeyOf = ags => { const c = posCount(ags); const k = SHAPE_KEYS.find(k => SHAPES[k] && POS.every((r, i) => c[r] === SHAPES[k][i])); return k || "other"; };
const shapePrio = ags => { const n = SHAPE_ORDER.length, r = SHAPE_ORDER.indexOf(shapeKeyOf(ags)); return r < 0 ? 0 : (n - 1 - r) / (n - 1); };
function compOk(ags, shape) {
  if (new Set(ags).size !== ags.length) return false;
  const c = posCount(ags); if (POS.some(r => c[r] > 2)) return false;
  const pats = shape ? shape.pats : Object.values(SHAPES).filter(Boolean), other = shape ? shape.other : true;
  /* a comp with a single duelist must have a 1st-line duelist on it (1선: 네온, 레이즈, 제트, 웨이레이, 허시) */
  if (c.duelist === 1 && subOf(ags.find(i => AG[i] && AG[i].role === "duelist")) !== "1선") return false;
  if (pats.some(sh => POS.every((r, i) => c[r] === sh[i]))) return true;
  return other && roleFit(ags).ok;
}
/* recent use (data/recent_agents.json): maps on each agent at events of the last 365 days of data. An agent's pick
   order for a player is proficiency + 25 x his share of those maps + 10 if he played it on 3+ maps, so agents he has
   been playing come first. ROLEFIX: player id -> role the user fixed for the recommendation ("" = any). */
const ROLEFIX = new Map(), AGFIX = new Map();   /* AGFIX: player id -> agent index fixed for the recommendation */
const recMaps = (p, a) => { const r = DATA.recent_agents && DATA.recent_agents.p[p.id]; if (!r) return 0; const x = r.find(z => z[0] === a); return x ? x[1] : 0; };
const recTot = p => { const r = DATA.recent_agents && DATA.recent_agents.p[p.id]; return r ? r.reduce((t, z) => t + z[1], 0) : 0; };
const recTop = p => { const r = DATA.recent_agents && DATA.recent_agents.p[p.id]; return r && r.length ? r[0][1] : 0; };
let RECPRIO = {};   /* the recommended team's dragged priority lists: rank r adds 30 - 6r */
const pickKey = (p, a) => { const t = recTot(p), m = recMaps(p, a), r = RECPRIO[p.id] ? RECPRIO[p.id].indexOf(a) : -1; return (p.prof[a] || 0) + (t ? 25 * m / t : 0) + (m >= 3 ? 10 : 0) + (r >= 0 ? 30 - 6 * r : 0); };
const roleOk = (p, a) => { if (AGFIX.has(p.id)) return AGFIX.get(p.id) === a; const r = ROLEFIX.get(p.id); return !r || (AG[a] && AG[a].role === r); };
const fixedOf = p => AGFIX.has(p.id) ? AG[AGFIX.get(p.id)].ko : ROLEFIX.get(p.id) ? ROLE[ROLEFIX.get(p.id)] : "";
const profOrder = p => AG.map((_, i) => i).filter(a => roleOk(p, a)).sort((x, y) => pickKey(p, y) - pickKey(p, x));
function famPool(p, k) { return profOrder(p).slice(0, k || 4); }
function newPool(p) { const o = profOrder(p); return o.slice(6).filter(i => (p.prof[i] || 0) < 60 && recMaps(p, i) < 3); }
/* recent-use fit of a comp, 0..1: each player's maps on his agent against his most played agent, averaged */
function recentFit(pl, ags) { return pl.reduce((t, p, i) => { const top = recTop(p); return t + (top ? Math.min(1, recMaps(p, ags[i]) / top) : 0); }, 0) / pl.length; }
/* all comps from each player's k best agents; when a position shape leaves none, k grows to 5 and then 6 */
function famComps(pl, shape) {
  for (let k = 4; k <= 6; k++) {
    const pools = pl.map(p => famPool(p, k)), out = [];
    const rec = (i, cur) => { if (i === pl.length) { if (compOk(cur, shape)) out.push(cur.slice()); return; } pools[i].forEach(a => { cur.push(a); rec(i + 1, cur); cur.pop(); }); };
    rec(0, []); if (out.length) return { list: out, k };
  }
  return { list: [], k: 6 };
}
function newComps(pl, nNew, rnd, n, shape) {
  const fam = pl.map(famPool), nw = pl.map(newPool), seen = new Set(), out = [], pk = a => a[Math.floor(rnd() * a.length)];
  for (let t = 0; t < n * 20 && out.length < n; t++) {
    const idx = pl.map((_, i) => i).sort(() => rnd() - 0.5).slice(0, nNew), ags = pl.map((_, i) => { const q = idx.includes(i) && nw[i].length ? nw[i] : fam[i]; return q.length ? pk(q) : -1; });
    if (ags.includes(-1) || !compOk(ags, shape)) continue; const k = ags.join(","); if (seen.has(k)) continue; seen.add(k); out.push(ags);
  }
  return out;
}
/* map meta (data/meta_comps.json): standard agents per position slot (user's list), must-pick and recommended comp
   (topuplive.com, 2026-07-22). fit 0..1: 60% slots covered, 20% must-pick, 20% share of the article comp. */
const META = () => (DATA.meta_comps && DATA.meta_comps.maps) || {};
function metaFit(map, ags) {
  const m = META()[map]; if (!m) return null;
  const set = new Set(ags.map(i => AG[i] && AG[i].en)), slots = m.slots.filter(g => g.some(x => set.has(x))).length, must = set.has(m.must), comp = m.comp.filter(x => set.has(x)).length;
  return { slots, nSlots: m.slots.length, must, comp, fit: (m.slots.length ? 0.6 * slots / m.slots.length : 0) + (must ? 0.2 : 0) + 0.2 * comp / 5 };
}
const koOf = en => { const g = AG.find(a => a.en === en); return g ? g.ko : en; };
/* the meta weight, in percentage points of round win share for a full fit: added to the scrim result only to rank comps */
const META_W = [0, 0.5, 1.5];
const ROLE_W = [0, 1, 2.5];   /* role-split weight (%p of round share for a full roleFit), same use as META_W */
/* meta comps: one agent from each slot group plus a fifth from the article comp, the must-pick or the other slot options,
   given to the players in the orders with the highest summed proficiency (best 3 orders that fit the position rules) */
function perms(a) { if (a.length <= 1) return [a.slice()]; const out = []; a.forEach((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).forEach(p => out.push([x].concat(p)))); return out; }
function metaComps(pl, map, shape) {
  const m = META()[map]; if (!m || !m.slots.length) return [];
  const idx = en => AG.findIndex(g => g.en === en), sets = new Map(), P5 = perms([0, 1, 2, 3, 4]);
  const rec = (k, cur) => {
    if (k === m.slots.length) {
      const extra = [...new Set(m.comp.concat([m.must], m.slots.flat()))].filter(x => !cur.includes(x));
      extra.forEach(x => { const five = cur.concat([x]).map(idx); if (five.length === 5 && !five.includes(-1)) sets.set(five.slice().sort((a, b) => a - b).join(","), five); });
      return;
    }
    m.slots[k].forEach(x => { if (!cur.includes(x)) rec(k + 1, cur.concat([x])); });
  };
  rec(0, []);
  const out = [];
  sets.forEach(five => {
    if (!compOk(five, shape)) return;
    const asg = P5.map(o => { const ags = o.map(j => five[j]); return { ags, ok: pl.every((p, i) => roleOk(p, ags[i])), s: pl.reduce((t, p, i) => t + pickKey(p, ags[i]), 0) }; }).filter(a => a.ok).sort((a, b) => b.s - a.s).slice(0, 3);
    asg.forEach(a => out.push(a.ags));
  });
  return out;
}
/* one comp of team X on a map against one or more opponents: the maps are split evenly over the opponents */
function playComp(X, Ys, map, comp, n, seed) {
  const old = X.compMap[map]; X.compMap[map] = comp; sim.reseed(seed);
  const m = Math.max(2, 2 * Math.round(n / Ys.length / 2)); let rw = 0, rt = 0, mw = 0, N = 0; const per = [];
  Ys.forEach(Y => { let w = 0; for (let i = 0; i < m; i++) { const g = sim.simulateMap(X, Y, { map, startAtk: i % 2 }); rw += g.score[0]; rt += g.score[0] + g.score[1]; if (g.winner === 0) { mw++; w++; } N++; } per.push({ name: Y.name, mw: w / m }); });
  if (old) X.compMap[map] = old; else delete X.compMap[map];
  return { rs: rw / rt, mw: mw / N, n: N, rt, per };
}
/* rank tabs and swipe on a recommendation card: the track slides to the chosen comp */
function recSwipe(cd) {
  const track = cd.querySelector(".rec-track"), tabs = [...cd.querySelectorAll(".rk")]; if (!track || tabs.length < 2) return;
  let cur = 0; const go = j => { cur = Math.max(0, Math.min(tabs.length - 1, j)); track.style.transform = "translateX(" + (-100 * cur) + "%)"; tabs.forEach((t, x) => t.classList.toggle("on", x === cur)); };
  tabs.forEach((t, j) => t.onclick = () => go(j));
  let x0 = null, y0 = 0;
  track.addEventListener("pointerdown", e => { if (e.target.closest("button")) return; x0 = e.clientX; y0 = e.clientY; });
  track.addEventListener("pointerup", e => { if (x0 == null) return; const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1)); });
  track.addEventListener("pointercancel", () => { x0 = null; });
}
async function recommend() {
  const key = $("m-a").value, X = buildTeam(key, +$("m-year").value, $("m-tac").value);
  RECPRIO = (AGS.get(key) || {})._p || {};
  const oppL = LEAGUES.find(l => l.id === $("m-ropp").value), y = +$("m-year").value, mode = $("m-tac").value;
  /* region: every team of the league with at least 3 real players (fewer would be mostly stand-ins) */
  const nReal = k => rosterOf(k).filter(Boolean).length, skipped = oppL ? oppL.keys.filter(k => k !== key && nReal(k) < 3) : [];
  const Ys = oppL ? oppL.keys.filter(k => k !== key && nReal(k) >= 3).map(k => buildTeam(k, y, mode)) : [];
  const oppName = oppL ? oppL.name + " " + Ys.length + "팀" : Ys[0].name;
  if (!Ys.length) { $("s-msg").textContent = "상대할 팀이 없습니다."; return; }
  const Q = REC_Q[+$("m-rq").value], [nf, n1, nk, n2, nV] = Q, nNew = +$("m-rnew").value, sel = $("m-smap").value, maps = sel === "*" ? DATA.maps.pool.slice() : [sel];
  const mw = META_W[+$("m-rmeta").value], btn = $("m-rec"); btn.disabled = true; const seed = seedVal(), rnd = mulberry32(seed ^ 0x7ec);
  const toC = ags => Object.fromEntries(X.pl.map((p, j) => [p.id, ags[j]])), keyOf = c => X.pl.map(p => c[p.id]).join(","), agsOf = c => X.pl.map(p => c[p.id]);
  const rw = META_W[+$("m-rrecent").value], ow = ROLE_W[+$("m-rrole").value];
  const bonus = (map, c) => { const f = metaFit(map, agsOf(c)); return (f ? mw / 100 * f.fit : 0) + rw / 100 * recentFit(X.pl, agsOf(c)) + ow / 100 * roleFit(agsOf(c)).fit + SHAPE_PRIO_W / 100 * shapePrio(agsOf(c)); };
  const edge = (map, c) => Ys.reduce((t, Y) => t + sim.compEdge(X, Y, map, c), 0) / Ys.length + bonus(map, c) * 200;   /* 1 edge unit is about 0.5%p of round share */
  /* position patterns ticked: all four (or none) = any */
  const shAll = document.querySelectorAll("#m-rshape input").length, shKeys = [...document.querySelectorAll("#m-rshape input:checked")].map(x => x.value),
    shape = shKeys.length && shKeys.length < shAll ? { pats: shKeys.filter(k => SHAPES[k]).map(k => SHAPES[k]), other: shKeys.includes("other") } : null, famR = famComps(X.pl, shape), fams = famR.list, res = [];
  const KN = { fam: "익숙한", new: "새로운", meta: "정석", prio: "우선 구성" }, KINDS = ["prio", "fam", "new", "meta"], TOP = 3;
  /* 우선 구성: the first ticked position pattern in the priority order; its candidates are the familiar, new and meta
     candidates of that pattern */
  const topShape = SHAPE_ORDER.find(k => !SHAPE_OFF.has(k)) || SHAPE_ORDER[0];
  for (const map of maps) {
    const cur = (X.compMap[map] || X.compBase), curC = Object.fromEntries(X.pl.map(p => [p.id, cur[p.id]])), curOk = compOk(agsOf(curC), shape) && X.pl.every(p => roleOk(p, curC[p.id]));
    const base = playComp(X, Ys, map, curC, nV, seed + 3);
    const out = { map, cur: [{ c: curC, r: base }] };
    const pools = { fam: fams, new: newComps(X.pl, nNew, rnd, 600, shape), meta: metaComps(X.pl, map, shape) };
    const seenP = new Set(); pools.prio = pools.fam.concat(pools.new, pools.meta).filter(a => { const k = a.join(","); if (seenP.has(k) || shapeKeyOf(a) !== topShape) return false; seenP.add(k); return true; });
    for (const kind of KINDS) {
      const pool = pools[kind].map(toC);
      let fin = pool.map(c => ({ c, e: edge(map, c) })).sort((a, b) => b.e - a.e).slice(0, Math.max(nf, TOP + 1));
      if ((kind === "fam" || (kind === "prio" && shapeKeyOf(agsOf(curC)) === topShape)) && curOk && !fin.some(x => keyOf(x.c) === keyOf(curC))) fin.push({ c: curC });
      $("s-msg").textContent = map + " " + KN[kind] + " 조합: 후보 " + pool.length + "개 중 " + fin.length + "개 스크림 (상대 " + oppName + ")"; await frame();
      const sc = x => x.r.rs + bonus(map, x.c);
      fin = fin.map(x => Object.assign(x, { r: playComp(X, Ys, map, x.c, n1, seed + 1) })).sort((a, b) => sc(b) - sc(a)).slice(0, Math.max(nk, TOP));
      fin = fin.map(x => Object.assign(x, { r: playComp(X, Ys, map, x.c, n2, seed + 2) })).sort((a, b) => sc(b) - sc(a)).slice(0, TOP);
      /* the kept 3 are measured on the same fresh maps as the current comp and shown by map win rate (gain over current) */
      out[kind] = fin.map(x => { const same = keyOf(x.c) === keyOf(curC); return { c: x.c, same, r: same ? base : playComp(X, Ys, map, x.c, nV, seed + 3) }; })
        .sort((a, b) => (b.r.mw - a.r.mw) || (b.r.rs - a.r.rs));
      out[kind + "N"] = pool.length; await frame();
    }
    res.push(out);
  }
  btn.disabled = false; $("s-msg").textContent = "조합 추천 시드 " + seed + " (" + X.name + " 기준, 상대 " + oppName + ")";
  const KT = { cur: "현재 조합", prio: "우선 구성 최적 (" + SHAPE_NAME[topShape] + ")", fam: "익숙한 최적 조합", new: "새로운 최적 조합 (낯선 요원 " + nNew + "명)", meta: "정석 최적 조합" };
  const fam = new Map(X.pl.map(p => [p.id, new Set(famPool(p))]));
  /* one comp: win rate, gain over the current comp, players by position */
  const slide = (r, i, k, o, j) => {
    const base = k === "cur" ? null : r.cur[0].r, ags = agsOf(o.c);
    const rows = X.pl.map(p => ({ p, a: o.c[p.id] })).sort((x, y) => POS.indexOf((AG[x.a] || {}).role) - POS.indexOf((AG[y.a] || {}).role));
    const list = '<div class="shape">' + shapeLabel(ags) + "</div>" + rows.map(({ p, a }) => { const g = AG[a], pr = p.prof[a] || 0, low = !fam.get(p.id).has(a);
      return '<div class="pa"><span class="pos">' + (g ? POSKO[g.role] || "" : "") + "</span> " + esc(p.name) + ': <b class="' + (low ? "newag" : "") + '" data-tip="' + esc(p.name + "의 숙련도 " + pr + (low ? " (요원 순위 4위 밖)" : "")) + '">' + (g ? esc(g.ko) : "-") + '</b> <span class="muted">' + pr + (k !== "cur" && fixedOf(p) ? ", 고정" : "") + "</span></div>"; }).join("");
    const tip = Ys.length > 1 ? ' data-tip="' + esc("상대별 맵 승률: " + o.r.per.map(x => x.name + " " + pct(x.mw)).join(", ")) + '"' : "";
    let h = '<div class="rec-r"' + tip + '><b class="big">' + pct(o.r.mw) + "</b>";
    if (base && o.same) h += ' <span class="badge">현재 조합 유지</span>';
    else if (base) {
      const d = o.r.mw - base.mw, dr = o.r.rs - base.rs, se = Math.sqrt(2 * 0.25 / o.r.rt), sig = Math.abs(dr) > 1.96 * se;
      h += ' <span class="' + (!sig ? "muted" : d >= 0 ? "up" : "down") + '">(' + (d >= 0 ? "+" : "") + (d * 100).toFixed(1) + "%p)</span>" + (sig ? "" : ' <span class="muted">차이 미미</span>');
    }
    h += "</div>";
    const btn_ = k !== "cur" && !o.same ? '<button class="small" data-rapply="' + i + ":" + k + ":" + j + '">이 조합 적용</button>' : "";
    return '<div class="rec-slide">' + h + list + btn_ + "</div>";
  };
  /* a card: the 1st-3rd comps of one kind, picked with the rank tabs or a sideways swipe (slides with an animation) */
  const card = (r, i, k) => {
    const L = r[k] || [];
    if (!L.length) return '<div class="rec-opt"><div class="rec-h">' + KT[k] + '</div><div class="muted">조건에 맞는 조합 없음</div></div>';
    const base = k === "cur" ? null : r.cur[0].r;
    const tabs = L.length > 1 ? '<div class="rk-tabs">' + L.map((o, j) => '<button class="rk' + (j ? "" : " on") + '" data-rk="' + j + '">' + (j + 1) + "순위" + (base && !o.same ? " " + sgn((o.r.mw - base.mw) * 100, 1) : "") + "</button>").join("") + "</div>" : "";
    return '<div class="rec-opt' + (k === "cur" ? " cur" : "") + '"><div class="rec-h">' + KT[k] + "</div>" + tabs + '<div class="rec-slides"><div class="rec-track">' + L.map((o, j) => slide(r, i, k, o, j)).join("") + "</div></div></div>";
  };
  const metaRef = map => { const m = META()[map]; return m ? '<span class="muted" title="' + esc("정석: " + m.slots.map(g => g.map(koOf).join("/")).join(", ") + (m.why ? " (" + m.why + ")" : "")) + '">필수 ' + koOf(m.must) + " / 기사 조합 " + m.comp.map(koOf).join(", ") + "</span>" : ""; };
  let h = '<div class="card"><div class="card-h"><h3>맵별 추천 조합: ' + esc(X.name) + '</h3><span class="muted">상대 ' + esc(oppName) + ", 검증 " + nV + "판, 괄호는 현재 조합 대비</span></div>" +
    res.map((r, i) => '<div class="rec-map"><div class="rec-mh"><b>' + esc(r.map) + "</b> " + metaRef(r.map) + '</div><div class="rec-grid">' + ["cur"].concat(KINDS).map(k => card(r, i, k)).join("") + "</div></div>").join("") +
    "<p class='muted small'>" + [
      skipped.length ? "제외(선수 3명 미만): " + skipped.map(k => esc(teamName(k))).join(", ") : "",
      shape ? "구성 " + shape.pats.map(sh => sh.join("/")).concat(shape.other ? ["그 외 역할 분담 충족"] : []).join(", ") : "",
      X.pl.some(fixedOf) ? "고정 " + X.pl.filter(fixedOf).map(p => esc(p.name) + " " + esc(fixedOf(p))).join(", ") : "",
      "밑줄: 요원 순위 " + famR.k + "위 밖",
      "적용하면 그 맵 조합으로 저장"].filter(Boolean).join(" / ") + "</p></div>";
  $("s-out").innerHTML = h;
  $("s-out").querySelectorAll(".rec-opt").forEach(recSwipe);
  $("s-out").querySelectorAll("[data-rapply]").forEach(b => b.onclick = () => {
    const [i, k, j] = b.dataset.rapply.split(":"), r = res[+i], c = r[k][+j].c, a = JSON.parse(JSON.stringify(AGS.get(key) || {}));
    a[r.map] = Object.fromEntries(Object.entries(c).filter(([pid]) => P.has(pid)));
    AGS.set(key, a); saveEdits(); b.textContent = "적용됨"; b.disabled = true;
    const sw = $("m-tac").value === "auto" || $("m-tac").value === "site"; if (sw) $("m-tac").value = "both";
    renderTac(); renderTeamList(); if (curKey === key) { renderComp(); $("e-reset").disabled = !isEdited(key); }
    $("s-msg").textContent = r.map + "에 " + KN[k] + " " + (+j + 1) + "순위 조합을 적용했습니다." + (sw ? " 시뮬레이션 옵션을 요원 조합 + 사이트 모두 지정으로 바꿨습니다." : "");
  });
}
/* ------------------------------------------------------------------ player comparison (hexagon)
   Up to 5 players. Three views: the six 0-100 attributes; six real stats; the same six from the last scrim. Stats are
   placed as percentiles among tier-1 players with real records, so every axis runs 0 to 100. */
let CMP = [], CMPMODE = "attr", LASTSCRIM = null, CMPREF = null;
/* the eleven attributes (tools/build_players.py): name, key, the real number behind it */
const ATTRS = [["조준", "aim", "헤드샷 비율"], ["화력", "fire", "라운드당 피해량(ADR)"], ["킬 결정력", "frag", "라운드당 킬(KPR)"], ["생존", "surv", "라운드당 데스, 적을수록 높음"],
  ["진입", "entry", "첫 킬/첫 데스 비율"], ["팀 지원", "util", "라운드당 어시스트(APR)"], ["라운드 기여", "kast", "KAST"], ["안정성", "cons", "대회별 레이팅 기복, 작을수록 높음"],
  ["큰 경기", "big", "국제전 레이팅 - 자기 리그 레이팅 (기록 없으면 50)"], ["요원 폭", "flex", "실제로 쓰는 요원 수(맵 비중 기준)"], ["경험", "exp", "맵 수, 대회 수, 국제전 출전"]];
const CMP_ATTR = ATTRS;
const CMP_STAT = [["ACS", "acs", 0], ["K/D", "kd", 2], ["KAST", "kast", 0], ["FK/FD", "fkfd", 2], ["APR", "apr", 2], ["HS%", "hs", 0]];
function cmpRef() {
  if (!CMPREF) { CMPREF = {}; const t1 = [...P.values()].filter(p => p.tier === 1 && SR(p)); CMP_STAT.forEach(([, k]) => { CMPREF[k] = t1.map(p => SR(p)[k]).filter(v => v != null).sort((a, b) => a - b); }); }
  return CMPREF;
}
const pctOf = (v, arr) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return Math.round(100 * lo / arr.length); };
function scrimStat(id) {
  if (!LASTSCRIM) return null; const t = LASTSCRIM.TT.findIndex(T => T.pl.some(p => p.id === id)); if (t < 0) return null;
  const x = LASTSCRIM.D.total(t, id); if (!x) return null; const L = x.L;
  return { acs: L.acs, kd: L.kd, kast: L.kastPct, fkfd: (L.fk + 0.5) / (L.fd + 0.5), apr: L.apr, hs: L.hsPct, n: x.n };
}
function cmpVals(id) {
  const p = P.get(id);
  if (CMPMODE === "attr") return CMP_ATTR.map(([n, k]) => ({ n, v: p.A[k], raw: String(p.A[k]) }));
  const st = CMPMODE === "real" ? SR(p) : scrimStat(id); if (!st) return null; const R = cmpRef();
  return CMP_STAT.map(([n, k, d]) => ({ n, v: pctOf(st[k], R[k]), raw: fx(st[k], d) + (k === "kast" || k === "hs" ? "%" : "") }));
}
function openCompare(ids) {
  if (ids) CMP = [...new Set(ids.filter(id => P.has(id)))].slice(0, 5);
  if (CMPMODE === "scrim" && !LASTSCRIM) CMPMODE = "attr";
  const axes = (CMPMODE === "attr" ? CMP_ATTR : CMP_STAT).map(a => a[0]), data = CMP.map((id, i) => ({ id, i, p: P.get(id), vals: cmpVals(id) }));
  let h = '<h2>선수 비교</h2><div class="row wrap gap" style="margin:8px 0">' +
    '<div class="chips">' + [["attr", "능력치 (0~100)"], ["real", "실제 기록 (1부 백분위)"], ["scrim", "최근 스크림 (1부 백분위)"]].map(([k, n]) => '<button class="small' + (CMPMODE === k ? " primary" : "") + '" data-cmode="' + k + '"' + (k === "scrim" && !LASTSCRIM ? " disabled" : "") + ">" + n + "</button>").join("") + "</div>" +
    '<input id="cmp-q" type="search" placeholder="선수 추가 (닉네임)" style="min-width:180px"' + (CMP.length >= 5 ? " disabled" : "") + "></div>" +
    '<div id="cmp-sug" class="chips"></div>' +
    '<div class="chips" style="margin:6px 0">' + data.map(d => '<span class="pchip on" style="border-color:' + SERIES[d.i] + '"><i class="dot" style="background:' + SERIES[d.i] + '"></i>' + esc(d.p.name) + ' <button class="ghost small" data-cmprm="' + esc(d.id) + '">x</button></span>').join("") + "</div>";
  h += data.length ? '<div class="cmpgrid"><div id="cmp-radar" class="viz"></div><div class="scroll"><table class="data compact"><thead><tr><th class="l">지표</th>' + data.map(d => '<th style="color:' + SERIES[d.i] + '">' + esc(d.p.name) + "</th>").join("") + "</tr></thead><tbody>" +
    axes.map((a, k) => { const vs = data.map(d => d.vals ? d.vals[k].v : null), best = Math.max(...vs.filter(v => v != null));
      return '<tr><td class="l">' + a + "</td>" + data.map(d => !d.vals ? "<td>-</td>" : "<td" + (d.vals[k].v === best && data.length > 1 ? ' style="font-weight:700"' : "") + ">" + d.vals[k].raw + (CMPMODE === "attr" ? "" : ' <span class="muted">' + d.vals[k].v + "</span>") + "</td>").join("") + "</tr>"; }).join("") +
    '<tr><td class="l">합계</td>' + data.map(d => "<td>" + (d.vals ? d.vals.reduce((t, x) => t + x.v, 0) : "-") + "</td>").join("") + "</tr></tbody></table>" +
    '<div class="muted small">' + (CMPMODE === "attr" ? "능력치는 실제 기록에서 계산한 0~100 점수" : "작은 숫자는 1부 실제 기록 선수 중 백분위(높을수록 좋음)" + (CMPMODE === "scrim" ? ". 최근 스크림에 없던 선수는 비어 있습니다" : "")) + "</div></div></div>"
    : '<p class="muted">비교할 선수를 추가하세요.</p>';
  $("modal-body").innerHTML = h; $("modal").hidden = false;
  if (data.length) radarChart($("cmp-radar"), axes, data.filter(d => d.vals).map(d => ({ name: d.p.name, color: SERIES[d.i], vals: d.vals })));
  $("modal-body").querySelectorAll("[data-cmode]").forEach(b => b.onclick = () => { CMPMODE = b.dataset.cmode; openCompare(); });
  $("modal-body").querySelectorAll("[data-cmprm]").forEach(b => b.onclick = e => { e.stopPropagation(); CMP = CMP.filter(x => x !== b.dataset.cmprm); openCompare(); });
  const q = $("cmp-q"); q.oninput = () => {
    const t = q.value.trim().toLowerCase(); if (!t) { $("cmp-sug").innerHTML = ""; return; }
    const hits = [...P.values()].filter(p => !CMP.includes(p.id) && p.name.toLowerCase().includes(t)).sort((a, b) => (b.tier === 1) - (a.tier === 1) || b.rt - a.rt).slice(0, 8);
    $("cmp-sug").innerHTML = hits.map(p => '<button class="small" data-cmpadd="' + esc(p.id) + '">' + esc(p.name) + ' <span class="muted">' + esc(p.team || "") + "</span></button>").join("");
    $("cmp-sug").querySelectorAll("[data-cmpadd]").forEach(b => b.onclick = e => { e.stopPropagation(); CMP.push(b.dataset.cmpadd); openCompare(); setTimeout(() => $("cmp-q") && $("cmp-q").focus(), 0); });
  };
}
function radarChart(el, axes, series) {
  const W = Math.max(300, Math.min(440, el.clientWidth || 400)), H = W, cx = W / 2, cy = H / 2 + 4, R = W / 2 - 58, n = axes.length;
  const pt = (k, v) => { const a = -Math.PI / 2 + 2 * Math.PI * k / n; return [cx + Math.cos(a) * R * v / 100, cy + Math.sin(a) * R * v / 100]; };
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="선수 비교 육각형">';
  [20, 40, 60, 80, 100].forEach(v => { s += '<polygon fill="none" stroke="var(--grid)" points="' + axes.map((_, k) => pt(k, v).join(",")).join(" ") + '"/>'; });
  axes.forEach((a, k) => { const [x, y] = pt(k, 100), [lx, ly] = pt(k, 118); s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x + '" y2="' + y + '" stroke="var(--grid)"/><text x="' + lx + '" y="' + (ly + 4) + '" text-anchor="middle" style="font-size:12px;fill:var(--text-primary)">' + esc(a) + "</text>"; });
  [50, 100].forEach(v => { const [x, y] = pt(0, v); s += '<text x="' + (x + 4) + '" y="' + (y + 10) + '">' + v + "</text>"; });
  series.forEach(se => { s += '<polygon fill="' + se.color + '" fill-opacity="0.14" stroke="' + se.color + '" stroke-width="2" stroke-linejoin="round" points="' + se.vals.map((x, k) => pt(k, Math.max(0, Math.min(100, x.v))).join(",")).join(" ") + '"/>'; });
  series.forEach(se => se.vals.forEach((x, k) => { const [px, py] = pt(k, Math.max(0, Math.min(100, x.v)));
    s += '<circle cx="' + px + '" cy="' + py + '" r="3.5" fill="' + se.color + '" stroke="var(--surface-1)" stroke-width="1.5"/><circle class="hit" cx="' + px + '" cy="' + py + '" r="9" data-tip="' + esc(se.name + " " + axes[k] + ": " + x.raw + (x.raw !== String(x.v) ? " (백분위 " + x.v + ")" : "")) + '"/>'; }));
  el.innerHTML = s + '</svg><div class="legend">' + series.map(se => '<span><i style="background:' + se.color + '"></i>' + esc(se.name) + "</span>").join("") + "</div>";
}
/* ------------------------------------------------------------------ scrim detail stats
   newDetail: per team t, per grouping (map, opponent) and player, the summed box line and the number of maps; per player
   every map's ACS, K/D, rating and ADR for the spread. renderDetail: a player x map (or opponent) table for one chosen
   metric, coloured against the player's own all-maps value, and the per-map spread of ACS, K/D and rating. */
function newDetail() {
  const G = new Map(), S = new Map();
  return {
    G, S,
    add(t, groups, L) {
      for (const dim in groups) { const k = t + "|" + dim + "|" + groups[dim] + "|" + L.id; let a = G.get(k); if (!a) G.set(k, a = { lines: [], n: 0 }); a.lines.push(L); a.n++; if (a.lines.length > 300) a.lines = sim.sumLines(a.lines); }
      const k = t + "|" + L.id; let a = S.get(k); if (!a) S.set(k, a = { all: [], n: 0, acs: [], kd: [], r: [], adr: [] }); a.all.push(L); a.n++; if (a.all.length > 300) a.all = sim.sumLines(a.all);
      a.acs.push(L.acs); a.kd.push(L.d ? L.k / L.d : L.k); a.r.push(L.rating); a.adr.push(L.adr);
    },
    line(t, dim, g, id) { const a = G.get(t + "|" + dim + "|" + g + "|" + id); return a ? { L: sim.sumLines(a.lines)[0], n: a.n } : null; },
    total(t, id) { const a = S.get(t + "|" + id); return a ? { L: sim.sumLines(a.all)[0], n: a.n, s: a } : null; },
  };
}
const DMET = [
  ["acs", "ACS", L => L.acs, 0], ["kd", "K/D", L => L.kd, 2], ["adr", "ADR", L => L.adr, 0], ["kast", "KAST", L => L.kastPct, 0, "%"], ["kpr", "KPR", L => L.kpr, 2], ["apr", "APR", L => L.apr, 2],
  ["fkfd", "FK/FD", L => (L.fk + 0.5) / (L.fd + 0.5), 2], ["fk", "첫 킬 (맵당)", (L, n) => L.fk / n, 2], ["fd", "첫 데스 (맵당)", (L, n) => L.fd / n, 2], ["hs", "HS%", L => L.hsPct, 0, "%"],
  ["k", "킬 (맵당)", (L, n) => L.k / n, 1], ["d", "데스 (맵당)", (L, n) => L.d / n, 1], ["mk3", "3킬+ (맵당)", (L, n) => (L.mk[3] + L.mk[4] + L.mk[5]) / n, 2], ["cl", "클러치 승 (맵당)", (L, n) => L.clutchW / n, 2], ["r", "레이팅", L => L.rating, 2]];
const qtl = (a, q) => { const b = a.slice().sort((x, y) => x - y), i = (b.length - 1) * q, lo = Math.floor(i); return b.length ? b[lo] + (b[Math.min(b.length - 1, lo + 1)] - b[lo]) * (i - lo) : 0; };
function renderDetail(el, D, TT, dims, ctx) {
  const st = { m: "acs", dim: "map" }; LASTSCRIM = { D, TT };
  const draw = () => {
    const met = DMET.find(x => x[0] === st.m), groups = dims[st.dim].length > 1 ? dims[st.dim] : [], f = (L, n) => met[2](L, n), fmt = v => fx(v, met[3]) + (met[4] || "");
    let h = '<div class="card"><div class="card-h"><h3>세부 지표</h3><div class="row gap"><button class="small" data-cmp="' + esc(TT[0].pl.filter(p => P.has(p.id)).map(p => p.id).join(",")) + '">선수 비교</button><label>지표 <select data-dm>' + DMET.map(x => '<option value="' + x[0] + '"' + (x[0] === st.m ? " selected" : "") + ">" + x[1] + "</option>").join("") + "</select></label>" +
      (dims.opp ? '<label>열 <select data-dd><option value="map"' + (st.dim === "map" ? " selected" : "") + '>맵별</option><option value="opp"' + (st.dim === "opp" ? " selected" : "") + ">상대별</option></select></label>" : "") + "</div></div>";
    TT.forEach((T, t) => {
      h += '<div class="scroll"><table class="data compact dmat"><thead><tr><th class="l">' + esc(T.name) + "</th><th>전체</th>" + groups.map(g => "<th>" + esc(g.length > 10 ? g.slice(0, 9) + "." : g) + "</th>").join("") + "</tr></thead><tbody>" +
        T.pl.map(p => { const tot = D.total(t, p.id); if (!tot) return ""; const base = f(tot.L, tot.n);
          return '<tr><td class="l">' + esc(p.name) + "</td><td><b>" + fmt(base) + "</b></td>" + groups.map(g => { const x = D.line(t, st.dim, g, p.id); if (!x) return "<td>-</td>"; const v = f(x.L, x.n), rel = base ? (v - base) / Math.abs(base) : 0;
            return '<td class="' + (rel >= 0.05 ? "up" : rel <= -0.05 ? "down" : "") + '" data-tip="' + esc(p.name + " " + g + ": " + met[1] + " " + fmt(v) + ", " + x.n + "맵") + '">' + fmt(v) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    });
    h += '<div class="muted small">초록은 그 선수 전체 값보다 5% 이상 높음, 빨강은 5% 이상 낮음</div></div>';
    /* spread over single maps */
    h += '<div class="card"><div class="card-h"><h3>맵 1판 기준 분포</h3><span class="muted">한 판 한 판의 기록이 얼마나 흔들리는지</span></div><div class="viz dspread"></div>';
    TT.forEach((T, t) => {
      h += '<div class="scroll"><table class="data compact"><thead><tr><th class="l">' + esc(T.name) + "</th><th>맵 수</th><th>ACS 평균</th><th>ACS 편차</th><th>하위 10%</th><th>중앙값</th><th>상위 10%</th><th>최고</th><th>ACS 250+</th><th>K/D 1.0+</th><th>레이팅 1.0+</th><th>2킬</th><th>3킬</th><th>4킬</th><th>에이스</th></tr></thead><tbody>" +
        T.pl.map(p => { const tot = D.total(t, p.id); if (!tot) return ""; const a = tot.s, n = tot.n, mean = avg(a.acs), sd = Math.sqrt(avg(a.acs.map(v => (v - mean) ** 2))), share = (arr, th) => pct(arr.filter(v => v >= th).length / arr.length, 0), mk = tot.L.mk;
          return '<tr><td class="l">' + esc(p.name) + "</td><td>" + n.toLocaleString() + "</td><td><b>" + fx(mean, 0) + "</b></td><td>" + fx(sd, 0) + "</td><td>" + fx(qtl(a.acs, 0.1), 0) + "</td><td>" + fx(qtl(a.acs, 0.5), 0) + "</td><td>" + fx(qtl(a.acs, 0.9), 0) + "</td><td>" + fx(Math.max(...a.acs), 0) +
            "</td><td>" + share(a.acs, 250) + "</td><td>" + share(a.kd, 1) + "</td><td>" + share(a.r, 1) + "</td>" + [2, 3, 4, 5].map(k => "<td>" + fx(mk[k] / n, 2) + "</td>").join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    });
    h += '<div class="muted small">ACS 250+, K/D 1.0+, 레이팅 1.0+는 그 기준을 넘긴 맵의 비율. 2킬~에이스는 맵당 그 라운드 수</div></div>';
    if (ctx) h += coachCard(ctx, D, TT);
    el.innerHTML = h;
    spreadChart(el.querySelector(".dspread"), TT.map((T, t) => T.pl.map(p => { const tot = D.total(t, p.id); return tot ? { name: p.name, a: tot.s.acs } : null; }).filter(Boolean)), TT.map(T => T.name));
    el.querySelector("[data-dm]").onchange = e => { st.m = e.target.value; draw(); };
    const dd = el.querySelector("[data-dd]"); if (dd) dd.onchange = e => { st.dim = e.target.value; draw(); };
  };
  draw();
}
/* 종합 요약: scout/coach notes from the scrim that was just played (team A's view). Every note comes from a number
   on this page: map win rates (pick/ban), attack and defence round rates (side choice), the comp of each map (agents
   well below the player's best, missing info/entry/main smoke by the role split, a lone duelist who is not 1st line),
   players' simulated rating against their real rating, single-map ACS swing, the opponent's best player. */
/* season scouting notes for team ci: standing, maps, opponents, comps, players, the next three seasons */
function seasonCoach(ci) {
  const R = LAST, { T, n, runs, poK } = R, A = T[ci], N = [], add = (cls, tag, txt) => N.push({ cls, tag, txt }), b = x => "<b>" + esc(x) + "</b>";
  const ap = R.place[ci].reduce((a, c, k) => a + c * (k + 1), 0) / runs, po = R.po[ci] / runs, ch = R.champ[ci] / runs, mp = avg(R.pm[ci].filter((_, j) => j !== ci));
  add(ap <= n / 3 ? "good" : ap > 2 * n / 3 ? "bad" : "warn", "총평", b(A.name) + ": 예상 순위 " + b(ap.toFixed(1) + "위") + " / " + n + "팀, 맵 승률 " + b(pct(mp)) +
    (poK >= 2 ? ", 플레이오프 진출 " + pct(po) + ", 우승 " + pct(ch) : "") + (ap <= n / 3 ? ". 우승 경쟁권입니다." : ap > 2 * n / 3 ? ". 하위권입니다. 로스터 보강이 필요합니다." : ". 중위권입니다."));
  if (poK >= 2 && poK < n) {
    if (po >= 0.35 && po <= 0.65) add("warn", "플레이오프", "진출 확률 " + b(pct(po)) + "로 경계선에 있습니다. " + poK + "위 근처 팀과의 맞대결이 순위를 가릅니다.");
    else if (po > 0.9 && ch < 0.25) add("info", "플레이오프", "진출은 " + pct(po) + "로 거의 확정이지만 우승은 " + pct(ch) + ". 상위 팀 상대 맵 승률을 올려야 합니다.");
  }
  const M = Object.entries(R.mw[ci] || {}).map(([map, c]) => ({ map, wr: c[0] / c[1] })).sort((x, y) => y.wr - x.wr);
  if (M.length > 1) {
    const picks = M.filter(m => m.wr >= 0.5).slice(0, 2), ban = M[M.length - 1];
    if (picks.length) add("good", "맵 픽", "먼저 고를 맵: " + picks.map(m => b(m.map) + " " + pct(m.wr)).join(", "));
    else add("bad", "맵 픽", "50%를 넘는 맵이 없습니다. 그나마 " + b(M[0].map) + " " + pct(M[0].wr) + "가 가장 낫습니다.");
    if (ban.wr < mp - 0.02 && ban.wr >= 0.5) add("info", "맵 밴", "모든 맵이 50% 이상입니다. 상대적으로 약한 " + b(ban.map) + " " + pct(ban.wr) + "가 밴 1순위입니다.");
    else if (ban.wr < mp - 0.02) add("bad", "맵 밴", "뺄 맵: " + b(ban.map) + " " + pct(ban.wr) + (M.length > 2 && M[M.length - 2].wr < mp - 0.04 ? ", 다음으로 약한 맵 " + b(M[M.length - 2].map) + " " + pct(M[M.length - 2].wr) : ""));
  }
  const o = T.map((t, j) => ({ name: t.name, wr: R.pm[ci][j] })).filter((_, j) => j !== ci).sort((x, y) => x.wr - y.wr);
  if (o.length > 1) {
    add("warn", "상대", "가장 까다로운 상대 " + b(o[0].name) + " " + pct(o[0].wr) + ", 가장 쉬운 상대 " + b(o[o.length - 1].name) + " " + pct(o[o.length - 1].wr) + ".");
    const up = o.filter(x => x.wr < 0.5).length; if (up) add("info", "상대", "맵 승률 50% 아래인 상대 " + b(up + "팀") + ": " + o.filter(x => x.wr < 0.5).slice(0, 4).map(x => esc(x.name)).join(", ") + (up > 4 ? " 외" : "") + ".");
  }
  compNotes(A, M, M, add, b);
  const rows = R.acc[ci].map(L => { const real = SR(P.get(L.id)); return { L, real: real ? real.r : null }; });
  if (rows.length) {
    const mvp = rows.slice().sort((x, y) => y.L.rating - x.L.rating)[0];
    add("star", "에이스", b(mvp.L.name) + " 시즌 평균 레이팅 " + b(fx(mvp.L.rating, 2)) + ", ACS " + mvp.L.acs + ". 이 선수에게 자원과 유리한 각을 몰아 주세요.");
    const low = rows.filter(x => x !== mvp && x.real != null && x.L.rating < x.real - 0.06).sort((x, y) => (x.L.rating - x.real) - (y.L.rating - y.real))[0];
    if (low) add("bad", "부진", b(low.L.name) + " 레이팅 " + fx(low.L.rating, 2) + " (실제 기록 " + fx(low.real, 2) + "). 이 리그 상대들에게 고전합니다. 요원이나 역할 조정을 검토하세요.");
    const hi = rows.filter(x => x !== mvp && x.real != null && x.L.rating > x.real + 0.06).sort((x, y) => (y.L.rating - y.real) - (x.L.rating - x.real))[0];
    if (hi) add("good", "상승세", b(hi.L.name) + " 레이팅 " + fx(hi.L.rating, 2) + " (실제 기록 " + fx(hi.real, 2) + "). 이 리그에서 기록보다 잘 통합니다.");
  }
  const F = R.fut;
  if (F) {
    const pl = F.place[ci], rt = F.rt[ci], dp = pl[pl.length - 1] - pl[0], dr = rt[rt.length - 1] - rt[0], y1 = F.years[F.years.length - 1];
    const ages = rosterOf(R.keys[ci]).filter(Boolean).map(id => P.get(id)).filter(p => hasAge(p)).map(p => ({ p, d: projRt(p, R.years + 3) - projRt(p, R.years) })).sort((x, y) => x.d - y.d);
    add(dp <= -0.5 ? "good" : dp >= 0.5 ? "bad" : "info", "앞으로 3년", y1 + " 시즌 예상 순위 " + b(pl[pl.length - 1].toFixed(1) + "위") + " (" + (dp >= 0 ? "+" : "") + dp.toFixed(1) + "), 평균 레이팅 " + sgn(dr, 3) +
      (dp >= 0.5 ? ". 로스터를 그대로 두면 순위가 내려갑니다." : dp <= -0.5 ? ". 선수들이 성장하면서 순위가 오릅니다." : ". 순위는 지금 수준을 유지합니다."));
    if (ages.length && ages[0].d < -0.02) add("warn", "세대 교체", b(ages[0].p.name) + "(만 " + ageOf(ages[0].p) + "세) 3년 뒤 레이팅 " + sgn(ages[0].d, 3) + ". 대체 선수를 미리 찾아 두세요.");
  }
  return '<div class="card coach"><div class="card-h"><h3>종합 요약</h3><span class="muted">이번 시즌 측정 숫자로 본 스카우팅 노트</span></div>' +
    N.map(x => '<div class="cnote ' + x.cls + '"><span class="ctag">' + esc(x.tag) + "</span><span>" + x.txt + "</span></div>").join("") + "</div>";
}
/* comp notes for team A over its maps: empty roles, a lone duelist who is not a 1st-line one, low-proficiency picks */
function compNotes(A, maps, M, add, b) {
  const seen = new Set(), weak = new Set(M.filter(m => m.wr < 0.5).map(m => m.map));
  let nc = 0; const add0 = add; add = (c, t, x) => { nc++; add0(c, t, x); };
  maps.forEach(m => {
    const c = A.compMap[m.map] || A.compBase, ags = A.pl.map(p => c[p.id]);
    if (ags.some(a => a == null || !AG[a])) return;
    const R = roleFit(ags), miss = [];
    if (R.info < 0.5) miss.push("정보 획득(소바, 페이드, 사이퍼, 킬조이)");
    if (R.entry < 0.5) miss.push("진입(1선 타격대, 브리치, 케이/오)");
    if (R.smoke === "sub") miss.push("메인 연막(오멘, 아스트라, 브림스톤, 클로브, 믹스)");
    if (miss.length && !seen.has("r" + miss.join())) { seen.add("r" + miss.join()); add("comp", "조합", b(m.map) + " 조합의 빈 역할: " + miss.join(", ")); }
    const duel = ags.filter(a => AG[a].role === "duelist");
    if (duel.length === 1 && subOf(duel[0]) !== "1선" && !seen.has("d" + duel[0])) { seen.add("d" + duel[0]); add("comp", "조합", b(m.map) + "의 유일한 타격대: " + b(AG[duel[0]].ko) + "(" + subOf(duel[0]) + "). 1선 타격대(제트, 레이즈, 네온, 웨이레이, 허시)로 진입을 맡기는 편이 낫습니다."); }
    A.pl.forEach(p => {
      const a = c[p.id], pr = p.prof[a] || 0, used = new Set(ags), best = AG.map((_, i) => i).filter(i => !used.has(i)).sort((x, y) => (p.prof[y] || 0) - (p.prof[x] || 0))[0];
      if (pr < 65 && best != null && (p.prof[best] || 0) >= pr + 12 && !seen.has(p.id + ":" + a)) { seen.add(p.id + ":" + a); add("comp", "조합 변경", b(p.name) + ": " + b(AG[a].ko) + " 숙련도 " + pr + ". 비어 있는 요원 중 " + b(AG[best].ko) + "(" + (p.prof[best] || 0) + ") 숙련도가 더 높습니다" + (weak.has(m.map) ? " (" + esc(m.map) + ": 지는 맵이라 바꿔 볼 만함)." : ".")); }
    });
  });
  if (weak.size && !nc) add("comp", "조합", "지는 맵: " + [...weak].map(esc).join(", ") + ". 스크림 탭의 조합 추천으로 대안을 찾아 보세요.");
}
function coachCard(ctx, D, TT) {
  const A = TT[0], N = [], add = (cls, tag, txt) => N.push({ cls, tag, txt }), b = x => "<b>" + esc(x) + "</b>";
  const M = ctx.maps.slice().sort((x, y) => y.wr - x.wr), tw = avg(ctx.maps.map(m => m.wr));
  const vs = ctx.kind === "duel" ? TT[1].name : ctx.league;
  add(tw >= 0.55 ? "good" : tw <= 0.45 ? "bad" : "warn", "총평", b(A.name) + " vs " + esc(vs) + ": 맵 승률 " + b(pct(tw)) + (tw >= 0.55 ? ", 우세한 매치업입니다." : tw <= 0.45 ? ", 열세입니다. 맵과 조합에서 차이를 만들어야 합니다." : ", 박빙입니다. 맵 선택이 승부를 가릅니다."));
  if (M.length > 1) {
    const picks = M.filter(m => m.wr >= 0.5).slice(0, 2), ban = M[M.length - 1];
    if (picks.length) add("good", "맵 픽", "먼저 고를 맵: " + picks.map(m => b(m.map) + " " + pct(m.wr)).join(", "));
    else add("bad", "맵 픽", "50%를 넘는 맵이 없습니다. 그나마 " + b(M[0].map) + " " + pct(M[0].wr) + "가 가장 낫습니다.");
    if (ban.wr < 0.5) add("bad", "맵 밴", "뺄 맵: " + b(ban.map) + " " + pct(ban.wr) + (M.length > 2 && M[M.length - 2].wr < 0.45 ? ", 다음으로 약한 맵 " + b(M[M.length - 2].map) + " " + pct(M[M.length - 2].wr) : ""));
  } else add(M[0].wr >= 0.5 ? "good" : "bad", "맵", b(M[0].map) + " " + pct(M[0].wr) + (M[0].wr >= 0.5 ? ": 이 맵은 들고 가도 됩니다." : ": 이 맵은 상대에게 유리합니다. 밴 후보입니다."));
  if (ctx.kind === "duel") {
    const sd = ctx.maps.filter(m => m.atk != null && Math.abs(m.atk - m.def) >= 0.05).sort((x, y) => Math.abs(y.atk - y.def) - Math.abs(x.atk - x.def)).slice(0, 2);
    sd.forEach(m => add("info", "진영", b(m.map) + "에서 공격 라운드 " + pct(m.atk) + ", 수비 라운드 " + pct(m.def) + ". 진영을 고를 수 있으면 " + b(m.atk > m.def ? "공격" : "수비") + " 시작."));
  } else if (ctx.opps && ctx.opps.length > 1) {
    const o = ctx.opps.slice().sort((x, y) => x.wr - y.wr);
    add("warn", "상대", "가장 까다로운 상대 " + b(o[0].name) + " " + pct(o[0].wr) + ", 가장 쉬운 상대 " + b(o[o.length - 1].name) + " " + pct(o[o.length - 1].wr) + ".");
  }
  compNotes(A, ctx.maps, M, add, b);
  /* tactics from the analysis pass: the best site and patterns of the strongest and the weakest map */
  if (ctx.tac) { const tb = ctx.tac.filter(t => t.site && t.ap && t.dp), wr = m => (ctx.maps.find(x => x.map === m) || {}).wr || 0;
    const pickT = [...new Set([tb.slice().sort((a, b) => wr(b.map) - wr(a.map))[0], tb.slice().sort((a, b) => wr(a.map) - wr(b.map))[0]])].filter(Boolean);
    pickT.forEach(t => add("info", "작전", b(t.map) + ": 공격은 " + b(t.site.k + " 사이트") + " " + pct(t.site.wr) + ", 방식은 " + b(APKO[t.ap.k] || t.ap.k) + " " + pct(t.ap.wr) + ". 수비는 " + b(DPKO[t.dp.k] || t.dp.k) + " " + pct(t.dp.wr) + (t.stk && t.dp.k === "stack" ? " (" + esc(t.stk.k) + " 사이트에 스택)" : "") + ".")); }
  /* players */
  const rows = A.pl.map(p => { const t = D.total(0, p.id); if (!t) return null; const r = avg(t.s.r), acs = avg(t.s.acs), sd = Math.sqrt(avg(t.s.acs.map(v => (v - acs) ** 2))), real = SR(P.get(p.id)); return { p, r, cv: sd / acs, real: real ? real.r : null }; }).filter(Boolean);
  if (rows.length) {
    const mvp = rows.slice().sort((x, y) => y.r - x.r)[0]; add("star", "에이스", b(mvp.p.name) + " 평균 레이팅 " + b(fx(mvp.r, 2)) + ". 이 선수에게 자원과 유리한 각을 몰아 주세요.");
    const low = rows.filter(x => x !== mvp && x.real != null && x.r < x.real - 0.06).sort((x, y) => (x.r - x.real) - (y.r - y.real))[0];
    if (low) add("bad", "부진", b(low.p.name) + " 레이팅 " + fx(low.r, 2) + " (실제 기록 " + fx(low.real, 2) + "). 이 상대, 이 요원에서 고전합니다. 요원이나 역할 조정을 검토하세요.");
    const sw = rows.slice().sort((x, y) => y.cv - x.cv)[0]; if (sw.cv > 0.3) add("warn", "기복", b(sw.p.name) + "의 판별 ACS 흔들림이 가장 큽니다(변동계수 " + fx(sw.cv * 100, 0) + "%). 한 판에서 터지기도, 묻히기도 합니다.");
  }
  if (ctx.kind === "duel" && TT[1]) {
    const opp = TT[1].pl.map(p => { const t = D.total(1, p.id); return t ? { p, r: avg(t.s.r) } : null; }).filter(Boolean).sort((x, y) => y.r - x.r)[0];
    if (opp) add("bad", "경계 대상", b(TT[1].name) + "의 " + b(opp.p.name) + "(" + esc((AG[opp.p.ag] || {}).ko || "") + ") 평균 레이팅 " + fx(opp.r, 2) + ". 첫 교전에서 이 선수를 먼저 확인하세요.");
  }
  return '<div class="card coach"><div class="card-h"><h3>종합 요약</h3><span class="muted">이번 스크림 숫자로 본 스카우팅 노트</span></div>' +
    N.map(n => '<div class="cnote ' + n.cls + '"><span class="ctag">' + esc(n.tag) + "</span><span>" + n.txt + "</span></div>").join("") + "</div>";
}
/* ACS spread per player: bar from the 10th to the 90th percentile of single maps, dot at the median, tick at the mean */
function spreadChart(el, teams, names) {
  const rows = teams.flatMap((ps, t) => ps.map(p => ({ t, name: p.name, lo: qtl(p.a, 0.1), q1: qtl(p.a, 0.25), md: qtl(p.a, 0.5), q3: qtl(p.a, 0.75), hi: qtl(p.a, 0.9), mean: avg(p.a) })));
  if (!rows.length) { el.innerHTML = ""; return; }
  const W = Math.max(320, el.clientWidth || 640), rh = 26, ml = 96, mr = 16, mt = 8, mb = 28, H = mt + mb + rh * rows.length, iw = W - ml - mr;
  const ax = niceAxis(rows.flatMap(r => [r.lo, r.hi]), 6, 5), x = v => ml + (v - ax.lo) / (ax.hi - ax.lo) * iw, col = t => t ? "var(--series-2)" : "var(--series-1)";
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="선수별 맵 1판 ACS 분포">';
  ax.ticks.forEach(v => { s += '<line x1="' + x(v) + '" x2="' + x(v) + '" y1="' + mt + '" y2="' + (H - mb) + '" stroke="var(--grid)"/><text x="' + x(v) + '" y="' + (H - mb + 16) + '" text-anchor="middle">' + v.toFixed(0) + "</text>"; });
  rows.forEach((r, i) => { const cy = mt + rh * i + rh / 2;
    s += '<text x="' + (ml - 8) + '" y="' + (cy + 4) + '" text-anchor="end">' + esc(r.name) + "</text>";
    s += '<line x1="' + x(r.lo) + '" x2="' + x(r.hi) + '" y1="' + cy + '" y2="' + cy + '" stroke="' + col(r.t) + '" stroke-width="2" stroke-opacity="0.6"/>';
    s += '<rect x="' + x(r.q1) + '" y="' + (cy - 6) + '" width="' + Math.max(2, x(r.q3) - x(r.q1)) + '" height="12" rx="4" fill="' + col(r.t) + '" fill-opacity="0.45"/>';
    s += '<circle cx="' + x(r.md) + '" cy="' + cy + '" r="4.5" fill="' + col(r.t) + '" stroke="var(--surface-1)" stroke-width="2"/>';
    s += '<line x1="' + x(r.mean) + '" x2="' + x(r.mean) + '" y1="' + (cy - 8) + '" y2="' + (cy + 8) + '" stroke="var(--text-primary)" stroke-width="2"/>';
    s += '<rect class="hit" x="' + ml + '" y="' + (cy - rh / 2) + '" width="' + iw + '" height="' + rh + '" data-tip="' + esc(r.name + ": ACS 하위 10% " + r.lo.toFixed(0) + ", 25% " + r.q1.toFixed(0) + ", 중앙 " + r.md.toFixed(0) + ", 75% " + r.q3.toFixed(0) + ", 상위 10% " + r.hi.toFixed(0) + ", 평균 " + r.mean.toFixed(0)) + '"/>';
  });
  el.innerHTML = s + '</svg><div class="legend">' + names.map((n, t) => '<span><i style="background:' + col(t) + '"></i>' + esc(n) + "</span>").join("") + '<span class="muted">선: 하위 10%~상위 10%, 막대: 25%~75%, 점: 중앙값, 세로선: 평균</span></div>';
}
/* scrim against a whole league: team A plays every team of it (at least 3 real players) N maps on each chosen map */
async function scrimLeague() {
  const L = LEAGUES.find(l => l.id === $("m-sopp").value), a = $("m-a").value, y = +$("m-year").value, mode = $("m-tac").value, N = +$("m-sn").value, sel = $("m-smap").value;
  const maps = sel === "*" ? DATA.maps.pool.slice() : [sel], nReal = k => rosterOf(k).filter(Boolean).length;
  const okKeys = L.keys.filter(k => k !== a && nReal(k) >= 3), skipped = L.keys.filter(k => k !== a && nReal(k) < 3);
  if (!okKeys.length) { $("s-msg").textContent = "상대할 팀이 없습니다."; return; }
  const btn = $("m-scrim"); btn.disabled = true; const seed = seedVal(); sim.reseed(seed);
  const A = buildTeam(a, y, mode), opp = okKeys.map(k => ({ k, T: buildTeam(k, y, mode), w: {}, n: {}, ra: 0, rb: 0 }));
  const mapW = Object.fromEntries(maps.map(m => [m, [0, 0]])); let lines = [], ra = 0, rt = 0; const D = newDetail();
  for (const o of opp) {
    for (const m of maps) {
      o.w[m] = 0; o.n[m] = 0;
      for (let i = 0; i < N; i++) {
        const g = sim.simulateMap(A, o.T, { map: m, startAtk: i % 2 });
        o.n[m]++; if (g.winner === 0) { o.w[m]++; mapW[m][0]++; } mapW[m][1]++;
        o.ra += g.score[0]; o.rb += g.score[1]; ra += g.score[0]; rt += g.score[0] + g.score[1]; lines.push(...g.box[0]);
        g.box[0].forEach(L => D.add(0, { map: m, opp: o.T.name }, L));
        if (lines.length > 500) lines = sim.sumLines(lines);
        if (i % 250 === 249) { $("s-msg").textContent = "권역 스크림: " + o.T.name + " " + m + " " + Math.round(100 * (i + 1) / N) + "%"; await frame(); }
      }
    }
    $("s-msg").textContent = "권역 스크림: " + o.T.name + " 완료"; await frame();
  }
  lines = sim.sumLines(lines);
  const X = await tacExplore(A, opp.map(o => o.T), maps, N, $("s-msg")), mapWr = Object.fromEntries(maps.map(m => [m, mapW[m][0] / mapW[m][1]]));
  const tw = opp.reduce((t, o) => t + maps.reduce((u, m) => u + o.w[m], 0), 0), tn = opp.length * maps.length * N;
  opp.forEach(o => { o.mw = maps.reduce((u, m) => u + o.w[m], 0) / (maps.length * N); });
  const best = maps.slice().sort((x, z) => mapW[z][0] / mapW[z][1] - mapW[x][0] / mapW[x][1]);
  let h = '<div class="tiles"><div class="tile"><div class="k">' + esc(A.name) + " vs " + esc(L.name) + ' 맵 승률</div><div class="v">' + pct(tw / tn) + '</div><div class="s">' + opp.length + "팀, " + tn.toLocaleString() + "맵</div></div>" +
    '<div class="tile"><div class="k">라운드 승률</div><div class="v">' + pct(ra / rt) + '</div><div class="s">상대 ' + opp.filter(o => o.mw >= 0.5).length + "팀에 우세</div></div>" +
    '<div class="tile"><div class="k">가장 강한 맵</div><div class="v">' + esc(best[0]) + '</div><div class="s">' + pct(mapW[best[0]][0] / mapW[best[0]][1]) + (best.length > 1 ? ", 가장 약한 맵 " + esc(best[best.length - 1]) + " " + pct(mapW[best[best.length - 1]][0] / mapW[best[best.length - 1]][1]) : "") + "</div></div>" +
    '<div class="tile"><div class="k">' + esc(A.name) + ' 예상 평균 ACS</div><div class="v">' + fx(teamAcs(lines), 0) + " " + gradeBadge(teamRt(lines), tn) + '</div><div class="s">팀 평균 레이팅 ' + fx(teamRt(lines), 2) + "</div></div></div>";
  const cell = (w, n) => { const v = w / n; return '<td class="' + (v >= 0.55 ? "up" : v <= 0.45 ? "down" : "") + '">' + pct(v, 0) + "</td>"; };
  h += '<div class="card"><div class="card-h"><h3>상대별 결과</h3><span class="muted">' + esc(A.name) + " 기준 맵 승률, 맵마다 " + N + "판</span></div><div class=\"scroll\"><table class=\"data\"><thead><tr><th class='l'>상대</th><th>맵 승률</th><th>평균 라운드</th>" + (maps.length > 1 ? maps.map(m => "<th>" + esc(m) + "</th>").join("") : "") + "</tr></thead><tbody>" +
    opp.slice().sort((x, z) => x.mw - z.mw).map(o => "<tr><td class='l'>" + esc(o.T.name) + "</td><td><b>" + pct(o.mw) + "</b></td><td>" + fx(o.ra / (maps.length * N)) + " : " + fx(o.rb / (maps.length * N)) + "</td>" + (maps.length > 1 ? maps.map(m => cell(o.w[m], o.n[m])).join("") : "") + "</tr>").join("") +
    (maps.length > 1 ? "<tr class='teamrow'><td class='l'>권역 전체</td><td><b>" + pct(tw / tn) + "</b></td><td></td>" + maps.map(m => cell(mapW[m][0], mapW[m][1])).join("") + "</tr>" : "") + "</tbody></table></div>" +
    (skipped.length ? '<p class="muted small">제외(선수 3명 미만): ' + skipped.map(k => esc(teamName(k))).join(", ") + "</p>" : "") + "</div>";
  h += '<div id="sl-tac"></div>';
  h += '<div class="card"><div class="card-h"><h3>' + esc(A.name) + ' 선수 기록</h3><span class="muted">' + L.name + " 상대 " + tn.toLocaleString() + '맵 평균</span></div><div class="scroll"><table class="data" id="sl-box"></table></div></div>';
  h += '<div id="sl-detail"></div>';
  $("s-out").innerHTML = h; boxTable($("sl-box"), lines, A, tn, true); tacPanel($("sl-tac"), X, mapWr, A.name);
  renderDetail($("sl-detail"), D, [A], { map: maps, opp: opp.map(o => o.T.name) }, { kind: "league", league: L.name, tac: tacBest(X), maps: maps.map(m => ({ map: m, wr: mapW[m][0] / mapW[m][1] })), opps: opp.map(o => ({ name: o.T.name, wr: o.mw })) });
  btn.disabled = false; $("s-msg").textContent = "권역 스크림 시드 " + seed;
}
function updDbCmp() { const b = $("db-cmp"); if (!b) return; b.textContent = "선택한 선수 비교 (" + CMP.length + "/5)"; b.disabled = !CMP.length; $("db-cmpclr").disabled = !CMP.length; }
function renderDB() {
  const list = filterPlayers("db");
  const col = DBCOL[dbSort.c], val = p => { const v = col[1](p); return v == null ? (dbSort.dir < 0 ? -1e9 : 1e9) : v; };
  list.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * dbSort.dir; });
  const show = list.slice(0, 300);
  $("db-count").textContent = list.length.toLocaleString() + "명" + (list.length > 300 ? " (상위 300명 표시)" : "");
  $("db-table").innerHTML = "<thead><tr><th title=\"비교할 선수 선택 (최대 5명)\">비교</th>" + DBCOL.map((c, i) => '<th data-c="' + i + '" class="' + (c[2] === "l" ? "l " : "") + (i === dbSort.c ? "sorted" : "") + '">' + c[0] + (i === dbSort.c ? (dbSort.dir < 0 ? " v" : " ^") : "") + "</th>").join("") + "</tr></thead><tbody>" +
    show.map(p => '<tr class="click" data-pid="' + esc(p.id) + '"><td><input type="checkbox" data-dbck="' + esc(p.id) + '"' + (CMP.includes(p.id) ? " checked" : "") + "></td>" + DBCOL.map(c => { const v = c[1](p); return '<td class="' + (c[2] === "l" ? "l" : "") + '">' + (v == null ? "-" : typeof c[2] === "number" ? fx(v, c[2]) : esc(v)) + (c[0] === "선수" && p.est ? ' <span class="badge">추정</span>' : "") + "</td>"; }).join("") + "</tr>").join("") + "</tbody>";
  $("db-table").querySelectorAll("input[data-dbck]").forEach(el => el.onchange = () => {
    const id = el.dataset.dbck;
    if (el.checked) { if (CMP.length >= 5) { el.checked = false; $("db-cmp").textContent = "최대 5명까지 비교합니다"; setTimeout(updDbCmp, 1500); return; } CMP.push(id); } else CMP = CMP.filter(x => x !== id);
    updDbCmp();
  });
  updDbCmp();
  $("db-table").querySelectorAll("th[data-c]").forEach(th => th.onclick = () => { const c = +th.dataset.c; dbSort = { c, dir: dbSort.c === c ? -dbSort.dir : (DBCOL[c][2] === "l" ? 1 : -1) }; renderDB(); });
}

/* ------------------------------------------------------------------ player modal */
const REGNAME = { AM: "아메리카스", EM: "EMEA", PA: "퍼시픽", CN: "중국" };
async function openPlayer(id) {
  const p = P.get(id); if (!p) return;
  const known = hasAge(p), ct = curTeamOf(id), inCur = rosterOf(curKey).includes(id), full = !rosterOf(curKey).includes(null);
  const attrs = ATTRS;
  let h = "<h2>" + esc(p.name) + ' <span class="ovr" title="vlr.gg 기준 레이팅 (팀 성적, 표본, 2부 환산, 권역 보정 포함)">' + fx(p.rt, 2) + "</span>" + (p.est ? ' <span class="badge">실제 기록 없음, 평균값으로 계산</span>' : "") + "</h2>" +
    '<div class="muted">2027 팀 ' + esc(curTeamOf(id, "2027") ? teamName(curTeamOf(id, "2027")) : "소속 없음") + " / 2026 팀 " + esc(curTeamOf(id, "2026") ? teamName(curTeamOf(id, "2026")) : (p.team || "-")) + " / " + esc(p.league || "") + " / " + esc(p.nat || "") + "</div>" +
    '<div class="kv"><div><span>역할</span>' + ROLE[p.role] + "</div><div><span>나이 (2026.11.19 기준)</span>" + (known ? ageOf(p) + "세" : "미상") + "</div><div><span>주 요원</span>" + esc((p.topag || []).map(en => { const a = AG.find(x => x.en === en); return a ? a.ko : en; }).join(", ") || "-") + "</div><div><span>기록에 쓴 맵 수</span>" + p.maps + "</div><div><span>최근 레이팅 추세</span>" + (p.trend > 0 ? "+" : "") + fx(p.trend, 3) + "</div>" +
    (p.radj != null ? "<div><span>레이팅 구성</span>" + fx(p.rt0, 3) + " " + (p.radj >= 0 ? "+ " : "- ") + fx(Math.abs(p.radj * RPO()), 3) + " (" + REGNAME[p.reg] + (p.tier === 2 ? " 2부" : "") + " 보정)</div>" : "") + "</div>";
  h += '<div class="grid2"><div><h3 style="margin-bottom:8px">세부 지표 <span class="muted">(실제 기록에서 계산, 0~100)</span></h3>' + attrs.map(([k, f, d]) => '<div class="attr"><span>' + k + '</span><div class="bar" data-tip="' + k + " " + p.A[f] + " (" + d + ')"><div style="width:' + p.A[f] + '%"></div></div><span class="num">' + p.A[f] + "</span></div>").join("") + "</div>" +
    '<div><h3 style="margin-bottom:8px">레이팅 변화 예상</h3>' + (known ? '<table class="data compact"><tr><th>시즌</th><th>나이</th><th>레이팅</th><th>증감</th></tr><tr><td>2026</td><td>' + ageOf(p) + "</td><td>" + fx(p.rt, 3) + "</td><td></td></tr>" +
      sim.projectPlayer(id, 3).path.map(q => "<tr><td>" + q.year + "</td><td>" + q.age + "</td><td>" + rtAt(p, q.ovr).toFixed(3) + "</td><td>" + sgn(rtAt(p, q.ovr) - p.rt, 3) + "</td></tr>").join("") + "</table>" : '<div class="muted">생년월일 정보가 없어 변화 없음으로 처리합니다.</div>') + "</div></div>";
  if (SR(p)) {
    const K = [["레이팅", "r", 2], ["ACS", "acs", 0], ["K/D", "kd", 2], ["KAST", "kast", 1], ["ADR", "adr", 0], ["KPR", "kpr", 2], ["APR", "apr", 2], ["FK/FD", "fkfd", 2], ["HS%", "hs", 0]];
    h += '<h3 style="margin-top:14px">기록 (가중 평균)</h3><table class="data compact"><tr><th>구분</th>' + K.map(k => "<th>" + k[0] + "</th>").join("") + "</tr>" +
      "<tr><td>실제 기록</td>" + K.map(([, f, d]) => "<td>" + fx(SR(p)[f], d) + "</td>").join("") + "</tr>" +
      (p.s_raw ? "<tr><td>" + (p.tier === 2 ? "1부 기준 환산, 표본 보정" : "표본 보정") + "</td>" + K.map(([, f, d]) => "<td>" + fx(p.s_raw[f], d) + "</td>").join("") + "</tr>" : "") +
      "<tr><td>팀 성적 보정 후</td>" + K.map(([, f, d]) => "<td>" + fx(p.s[f], d) + "</td>").join("") + "</tr></table>" +
      '<div class="muted">' + (p.ctx != null ? "소속팀 맵 승률이 평균보다 " + (p.ctx >= 0 ? "+" : "") + fx(p.ctx * 100, 1) + "%p였던 대회들 기준으로 보정. 엔진은 보정 후 값을 씁니다." : "대회별 팀 성적을 찾지 못해 보정하지 않았습니다.") + "</div>";
  }
  if (p.mapf) h += '<h3 style="margin-top:14px">맵별 레이팅 차이 <span class="muted">(전체 대비, 표본 적으면 0 쪽으로)</span></h3><div class="kv">' + DATA.maps.pool.map(m => "<div><span>" + m + "</span>" + (p.mapf[m] != null ? (p.mapf[m] >= 0 ? "+" : "") + fx(p.mapf[m], 3) : "-") + "</div>").join("") + "</div>";
  h += '<h3 style="margin-top:14px">경력 <span class="muted">(vlr.gg 선수 페이지, Liquipedia와 교차 확인)</span></h3><div id="pm-car" class="muted">불러오는 중...</div>';
  h += '<h3 style="margin-top:14px">대회별 레이팅 <span class="muted">(vlr.gg 대회 기록, 2023~2026 VCT와 Challengers)</span></h3><div id="pm-chart" class="viz"></div><div id="pm-ev" class="scroll muted">불러오는 중...</div>';
  h += '<div class="row gap" style="margin-top:14px"><button class="primary" data-add="' + esc(id) + '"' + (inCur || full ? " disabled" : "") + ">" + (inCur ? esc(teamName(curKey)) + "에 있음" : esc(teamName(curKey)) + "에 추가" + (full ? " (빈 자리 없음)" : "")) + '</button><button data-cmp="' + esc([...new Set(CMP.concat(id))].slice(-5).join(",")) + '">비교에 추가</button></div>';
  $("modal-body").innerHTML = h; $("modal").hidden = false;
  try {
    if (!CAR) { const [c, e] = await Promise.all([fetch("data/careers.json").then(r => r.json()), fetch("data/events.json").then(r => r.json())]); CAR = { c, e }; }
    if ($("modal").hidden || !$("pm-ev")) return;
    const c = CAR.c[id] || { teams: [], ev: [] };
    $("pm-car").innerHTML = c.teams.length ? careerTable(c) : (p.car && p.car.length ? '<ul class="muted">' + p.car.map(x => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "경력 정보 없음");
    ratingChart($("pm-chart"), c.ev, CAR.e);
    const box = $("pm-ev"); box.classList.remove("muted");
    box.innerHTML = c.ev.length ? '<table class="data compact"><thead><tr><th class="l">대회</th><th>시작</th><th class="l">팀</th><th>맵</th><th>레이팅</th><th>ACS</th><th>K/D</th><th>KAST</th><th>ADR</th><th>KPR</th><th>APR</th><th>FK/FD</th><th>HS%</th></tr></thead><tbody>' +
      c.ev.slice().reverse().map(r => { const ev = CAR.e[r[0]] || [r[0], "", 0, false]; return '<tr><td class="l">' + esc(ev[0]) + (ev[2] === 2 ? ' <span class="badge">2부</span>' : ev[3] ? ' <span class="badge ed">국제전</span>' : "") + "</td><td>" + esc(ev[1]) + '</td><td class="l">' + esc(r[11] || "") + "</td><td>" + r[1] + "</td><td><b>" + fx(r[2], 2) + "</b></td><td>" + fx(r[3], 0) + "</td><td>" + fx(r[4], 2) + "</td><td>" + fx(r[5], 0) + "%</td><td>" + fx(r[6], 0) + "</td><td>" + fx(r[7], 2) + "</td><td>" + fx(r[8], 2) + "</td><td>" + fx(r[9], 2) + "</td><td>" + fx(r[10], 0) + "%</td></tr>"; }).join("") + "</tbody></table>"
      : "vlr.gg 대회 기록 없음";
  } catch (e) { const box = $("pm-ev"); if (box) box.textContent = "대회 기록을 불러오지 못했습니다."; }
}
/* career list: [team, role, start, end, inactive from, current, source, vlr/Liquipedia start dates disagree] */
const ROLE_KO = { "stand-in": "대체 선수", standin: "대체 선수", trial: "트라이얼", loan: "임대", coach: "코치", "head coach": "감독", "assistant coach": "코치",
  manager: "매니저", analyst: "분석가", "performance coach": "퍼포먼스 코치", substitute: "후보", inactive: "비활성" };
const ymd = d => d ? d.replace(/-/g, ".") : "?";
function careerTable(c) {
  const src = { vlr: "vlr.gg", lp: "Liquipedia", "vlr+lp": "vlr.gg + Liquipedia", vctm: "VCT MANAGE (연 단위)" };
  const rows = c.teams.map(t => {
    const per = t[2] || t[3] ? ymd(t[2]) + " ~ " + (t[3] ? ymd(t[3]) : t[5] ? "현재" : "?") : "-";
    return '<tr><td class="l">' + esc(t[0]) + (t[5] ? ' <span class="badge ed">현재</span>' : "") + '</td><td class="l">' + esc(t[1] ? ROLE_KO[t[1]] || t[1] : "선수") + "</td><td>" + per +
      (t[4] ? '<div class="muted">' + ymd(t[4]) + "부터 비활성</div>" : "") + '</td><td class="l muted">' + src[t[6]] + (t[7] ? ' <span class="warn" title="두 출처의 합류 시점이 1개월 넘게 다릅니다. Liquipedia 날짜를 표시합니다.">날짜 불일치</span>' : "") + "</td></tr>";
  }).join("");
  return '<table class="data compact"><thead><tr><th class="l">팀</th><th class="l">역할</th><th>기간</th><th class="l">출처</th></tr></thead><tbody>' + rows + "</tbody></table>" +
    '<div class="muted">' + (c.vlr ? "vlr.gg/player/" + c.vlr : "") + (c.lp ? (c.vlr ? " / " : "") + "Liquipedia: " + esc(c.lp.title) + (c.lp.name ? " (" + esc(c.lp.name) + ")" : "") : "") + "</div>";
}
/* rating by event over time: one series (vlr.gg rating), shape = event level (filled circle VCT league, ring international,
   square Challengers), dashed line at 1.00 = vlr.gg average */
function ratingChart(el, rows, evIdx) {
  rows = rows.filter(r => r[2] != null && evIdx[r[0]]);
  if (rows.length < 2) { el.innerHTML = rows.length ? '<div class="muted">대회 기록이 1개뿐이라 그래프를 그리지 않습니다.</div>' : ""; return; }
  const W = Math.max(320, el.clientWidth || 640), H = 240, ml = 50, mr = 14, mt = 12, mb = 28, iw = W - ml - mr, ih = H - mt - mb;
  const t = r => Date.parse(evIdx[r[0]][1]), t0 = Math.min(...rows.map(t)), t1 = Math.max(...rows.map(t)), span = Math.max(1, t1 - t0);
  const ax = niceAxis(rows.map(r => r[2]).concat(1), 7), lo = ax.lo, hi = ax.hi;
  const x = r => ml + (t(r) - t0) / span * iw, y = v => mt + ih - (v - lo) / (hi - lo) * ih;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="대회별 레이팅 변화">';
  ax.ticks.forEach(v => { s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--grid)"/><text x="' + (ml - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v.toFixed(3) + "</text>"; });
  s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(1) + '" y2="' + y(1) + '" stroke="var(--text-3, #888)" stroke-dasharray="4 4"/>';
  for (let yr = new Date(t0).getUTCFullYear(); yr <= new Date(t1).getUTCFullYear(); yr++) {
    const tt = Date.UTC(yr, 0, 1);
    if (tt <= t0) { s += '<text x="' + ml + '" y="' + (H - 8) + '" text-anchor="start">' + yr + "</text>"; continue; }
    const xx = ml + (tt - t0) / span * iw; s += '<line x1="' + xx + '" x2="' + xx + '" y1="' + mt + '" y2="' + (mt + ih) + '" stroke="var(--grid)"/><text x="' + xx + '" y="' + (H - 8) + '" text-anchor="middle">' + yr + "</text>"; }
  s += '<polyline fill="none" stroke="var(--series-1)" stroke-width="2" points="' + rows.map(r => x(r) + "," + y(r[2])).join(" ") + '"/>';
  rows.forEach(r => { const ev = evIdx[r[0]], cx = x(r), cy = y(r[2]);
    s += ev[2] === 2 ? '<rect x="' + (cx - 4) + '" y="' + (cy - 4) + '" width="8" height="8" rx="1.5" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/>'
      : ev[3] ? '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="var(--surface-1)" stroke="var(--series-1)" stroke-width="2.5"/>'
      : '<circle cx="' + cx + '" cy="' + cy + '" r="4" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/>';
    s += '<circle class="hit" cx="' + cx + '" cy="' + cy + '" r="11" data-tip="' + esc(ev[0] + " (" + ev[1] + ")" + (r[11] ? ", " + r[11] : "") + ": 레이팅 " + fx(r[2], 3) + ", " + r[1] + "맵") + '"/>'; });
  el.innerHTML = s + '</svg><div class="legend"><span><i style="background:var(--series-1);border-radius:50%"></i>VCT 리그</span><span><i style="background:transparent;border:2px solid var(--series-1);border-radius:50%"></i>국제전</span><span><i style="background:var(--series-1);border-radius:2px"></i>Challengers</span><span class="muted">점선 1.000 = vlr.gg 평균</span></div>';
}
function closeModal() { $("modal").hidden = true; }

load().catch(e => { $("loading").textContent = "데이터를 불러오지 못했습니다: " + e.message + " (로컬에서는 파일을 직접 열지 말고 간단한 웹 서버로 실행하세요)"; console.error(e); });
})();
