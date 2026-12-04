"""Career data for the player page (run after scrape_careers.py and build_players.py).

  data/careers.json  {player id: {"vlr": vlr player id, "lp": {title, name, country} when a verified Liquipedia page exists,
                     "teams": [[team, role, start, end, inactive from, current, source vlr|lp|vlr+lp|vctm, dates disagree]], "ev": [[event id, maps, rating,
                     acs, kd, kast, adr, kpr, apr, fkfd, hs, team], ...]}}   events oldest first
  data/events.json   {event id: [name, first match date (YYYY-MM-DD), tier, international]}

Per-event stats are vlr.gg's event stats pages (tools/raw/events.json, scrape_events.py); team history is the Current /
Past Teams list on each vlr.gg player page (tools/raw/careers.json, scrape_careers.py)."""
import json, os, re, sys
from collections import defaultdict, Counter
from datetime import datetime
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "tools"))
import vlr_fetch as V
RAW = lambda f: os.path.join(ROOT, "tools", "raw", f)
D = lambda f: os.path.join(ROOT, "data", f)
players = json.load(open(D("players.json"), encoding="utf-8"))
E = json.load(open(RAW("events.json"), encoding="utf-8"))
C = json.load(open(RAW("careers.json"), encoding="utf-8")) if os.path.exists(RAW("careers.json")) else {}
EXTRA = json.load(open(RAW("careers_search.json"), encoding="utf-8")) if os.path.exists(RAW("careers_search.json")) else {}
LPP = json.load(open(RAW("lp_parsed.json"), encoding="utf-8")) if os.path.exists(RAW("lp_parsed.json")) else {}   # merge_liquipedia.py
from career_util import from_vlr, merge, order
# VCT MANAGE 2.0 (the owner's game, tools/raw/vctmanage.json): league and team per year 2024-2026; used only for players
# with no vlr.gg team history, matched by player id, or by name when no other player has that name
VM = json.load(open(RAW("vctmanage.json"), encoding="utf-8")).get("stg1", {}) if os.path.exists(RAW("vctmanage.json")) else {}
def from_vm(rows):
    out = []
    for y, lg, team in sorted(rows):
        if out and out[-1]["team"] == team and int(out[-1]["end"]) == y - 1: out[-1]["end"] = str(y); continue
        out.append({"team": team, "role": "", "start": str(y), "end": str(y), "inactive": None, "cur": False, "src": "vctm", "league": lg})
    return out

by = defaultdict(list)
for p in players: by[p["name"].lower()].append(p)
def match(name, tag, tier):
    c = by.get(name.lower(), [])
    if len(c) <= 1: return c[0] if c else None
    t = [p for p in c if "@" in p["id"] and tag and p["id"].split("@")[1].lower() == tag.lower()]
    return t[0] if t else sorted(c, key=lambda p: (p["tier"] != tier, bool(p["est"]), -p["maps"]))[0]

# events: name and start date from the cached match list page
evs = {}
for e in E:
    if e["ev"] in evs: continue
    h = V.get(f"https://www.vlr.gg/event/matches/{e['ev']}/{e['slug']}/?series_id=all")
    name = (re.findall(r"<h1[^>]*>\s*([^<]+?)\s*<", h) or [e["slug"]])[0]
    dates = []
    for d in re.findall(r'<div class="wf-label mod-large">\s*([^<]+?)\s*<', h):
        try: dates.append(datetime.strptime(re.sub(r"^\w+, ", "", d.replace("Today", "").strip()), "%B %d, %Y"))
        except ValueError: pass
    start = min(dates).strftime("%Y-%m-%d") if dates else f"{e['year']}-01-01"
    intl = bool(re.search(r"masters|champions-202|valorant-champions|lock-in", e["slug"])) and e["tier"] == 1
    evs[e["ev"]] = [name, start, e["tier"], intl]

# player rows -> player ids; vlr id -> player id by majority
rows = defaultdict(list); vmap = defaultdict(Counter)
for e in E:
    if not e.get("maps"): continue
    p = match(e["name"], e["tag"], e["tier"])
    if not p: continue
    vmap[e["vid"]][p["id"]] += 1
vid_of = {}
for vid, c in vmap.items():
    pid = c.most_common(1)[0][0]
    vid_of.setdefault(pid, vid)
for e in E:
    if not e.get("maps") or e.get("acs") is None: continue      # rows without stats (showmatches) are left out
    p = match(e["name"], e["tag"], e["tier"])
    if not p or vid_of.get(p["id"]) != e["vid"]: continue
    rows[p["id"]].append([e["ev"], e["maps"], e["rating"], e["acs"], e["kd"], e["kast"], e["adr"], e["kpr"], e["apr"], e["fkfd"], e["hsp"], e.get("team") or e.get("tag")])
for pid, vid in EXTRA.get("_vid", {}).items(): vid_of.setdefault(pid, vid)
vid_rev = {}
for pid, vid in vid_of.items(): vid_rev.setdefault(vid, pid)
byvid = defaultdict(list)
for e in E:
    if e.get("maps") and e.get("acs") is not None: byvid[e["vid"]].append([e["ev"], e["maps"], e["rating"], e["acs"], e["kd"], e["kast"], e["adr"], e["kpr"], e["apr"], e["fkfd"], e["hsp"], e.get("team") or e.get("tag")])

out = {}
for p in players:
    pid = p["id"]; vid = vid_of.get(pid)
    car = C.get(str(vid)) or EXTRA.get(str(vid)) if vid else None
    vt = [from_vlr(t + [1]) for t in car["cur"]] + [from_vlr(t + [0]) for t in car["past"]] if car else []
    if not vt:
        nm = p["name"]; uniq = len(by.get(nm.lower(), [])) == 1
        vmr = VM.get(pid) or (VM.get(nm) if uniq else None)
        if vmr: vt = from_vm(vmr)
    lp = LPP.get(pid) if LPP.get(pid, {}).get("verified") else None
    ent = order(merge(vt, lp["history"]) if lp else vt)
    # [team, role, start, end, inactive from, current, source, vlr/liquipedia start dates disagree]
    teams = [[e["team"], e["role"], e["start"], e["end"], e["inactive"], int(e["cur"]), e["src"], int(bool(e.get("conflict")))] for e in ent]
    ev = sorted(rows.get(pid) or byvid.get(vid, []), key=lambda r: evs[r[0]][1])
    if teams or ev or lp:
        out[pid] = {"vlr": vid, "teams": teams, "ev": ev}
        if lp: out[pid]["lp"] = {"title": lp["title"], "name": lp.get("name"), "country": lp.get("country")}
json.dump(out, open(D("careers.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(evs, open(D("events.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
# recent agent use: maps on each agent (event maps x the event's agent share on vlr.gg) at events that started in the
# 365 days up to the latest event start in the data -> data/recent_agents.json {"from", "to", "p": {player id: [[agent index, maps]]}}
AGI = {a["en"].lower().replace("/", ""): i for i, a in enumerate(json.load(open(D("agents.json"), encoding="utf-8")))}
last = max(datetime.strptime(v[1], "%Y-%m-%d") for v in evs.values())
since = (last.replace(year=last.year - 1)).strftime("%Y-%m-%d")
rec = defaultdict(lambda: defaultdict(float))
for e in E:
    if not e.get("maps") or not e.get("ag") or evs[e["ev"]][1] < since: continue
    pid = vid_rev.get(e["vid"])
    if not pid: continue
    for slug, pc in e["ag"]:
        if slug in AGI: rec[pid][AGI[slug]] += e["maps"] * pc / 100
json.dump({"from": since, "to": last.strftime("%Y-%m-%d"), "p": {pid: sorted([[i, round(m, 1)] for i, m in d.items() if m >= 0.5], key=lambda x: -x[1]) for pid, d in rec.items()}},
          open(D("recent_agents.json"), "w", encoding="utf-8"), separators=(",", ":"))
print("recent agents", since, "to", last.strftime("%Y-%m-%d"), len(rec), "players")
miss = [p["id"] for p in players if p["id"] not in vid_of]
print(json.dumps({"players": len(players), "with_vlr_id": len(vid_of), "with_team_history": sum(1 for v in out.values() if v["teams"]),
                  "with_event_rows": sum(1 for v in out.values() if v["ev"]), "events": len(evs), "no_vlr_id": len(miss)}, ensure_ascii=False))
json.dump(miss, open(RAW("no_vlr_id.json"), "w"), ensure_ascii=False)
