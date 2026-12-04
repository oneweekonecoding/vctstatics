"""Map features for the site and agent-utility model.

Inputs
  vlr.gg event agent pages (/event/agents/<id>/), VCT tier-1 events from 2025 on: per map, games, attack/defense round
    win rates and how often each agent was picked
  data/agent_skills.json (build_agent_skills.py): utility of each agent
  tools/map_sites.json: special mechanics of each map
  tools/raw/map_structure.json (map_structure.py, from the VCT MANAGE layout grids): sites, lanes, walking distances,
    rotation, which sites mid reaches, contact points. Grid cells become seconds at SEC_PER_CELL (assumption: one cell
    is about 3 m and agents run about 6.75 m/s).
  playvalorant.com/ko-kr/maps/: official short description of each map

Output data/map_profile.json
  {"util_keys": [...], "maps": {map: {"desc", "sites", "mech", "unverified", "games", "atk", "picks": {agent: share of
   team-maps}, "util": {tag: mean amount per team}}}}
The engine scores a team's comp on a map against "util" (what pro teams brought there), so an average comp scores zero
and the measured side balance of the map is kept."""
import json, os, re, sys
from collections import defaultdict
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "tools"))
import vlr_fetch as V
from scrape_agent_skills import get as pv_get
D = lambda f: os.path.join(ROOT, "data", f)
NAME = {"kayo": "Kayo", "kay/o": "Kayo"}
SEC_PER_CELL = 0.45

def table(h):
    j = h.find("mod-pr-global")
    if j < 0: return []
    t = h[j: h.find("</table>", j)]
    heads = [NAME.get(a, a.capitalize()) for a in re.findall(r"/img/vlr/game/agents/([a-z/]+)\.png", t.split("</tr>")[0])]
    out = []
    for r in re.findall(r"<tr[^>]*>(.*?)</tr>", t, re.S)[1:]:
        cells = [c.strip() for c in re.sub(r"<[^>]+>", "|", r).split("|") if c.strip()]
        if cells and len(cells[0]) == 1: cells = cells[1:]          # the map's letter icon
        if len(cells) < 4 or not cells[1].isdigit(): continue        # the "all maps" row has no name
        name = cells[0]
        try: n = int(cells[1]); atk = float(cells[2].rstrip("%")) / 100
        except ValueError: continue
        pr = [float(x.rstrip("%")) / 100 for x in cells[4: 4 + len(heads)]]
        out.append((name, n, atk, dict(zip(heads, pr))))
    return out

def main():
    E = json.load(open(os.path.join(ROOT, "tools", "raw", "events.json"), encoding="utf-8"))
    evs = sorted({(e["ev"], e["slug"]) for e in E if e["tier"] == 1 and e["year"] >= 2025})
    agg = defaultdict(lambda: {"n": 0, "atk": 0.0, "picks": defaultdict(float)})
    for ev, slug in evs:
        for name, n, atk, pr in table(V.get(f"https://www.vlr.gg/event/agents/{ev}/{slug}")):
            a = agg[name]; a["n"] += n; a["atk"] += atk * n
            for ag, x in pr.items(): a["picks"][ag] += x * n
    SK = json.load(open(D("agent_skills.json"), encoding="utf-8"))
    sites = json.load(open(os.path.join(ROOT, "tools", "map_sites.json"), encoding="utf-8"))
    ST = json.load(open(os.path.join(ROOT, "tools", "raw", "map_structure.json"), encoding="utf-8"))
    h = pv_get("https://playvalorant.com/ko-kr/maps/")
    nd = json.loads(re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', h, re.S).group(1))
    desc = {}
    def walk(o):
        if isinstance(o, dict):
            if o.get("fragmentId") and isinstance(o.get("header"), dict) and o["header"].get("subtitle"): desc[o["fragmentId"]] = o["header"]["subtitle"]
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(nd)
    keys = sorted({k for v in SK.values() for k in v["util"]})
    maps = {}
    for m, s in sites.items():
        if m.startswith("_"): continue
        a = agg.get(m, {"n": 0, "atk": 0, "picks": {}}); n = a["n"]
        picks = {ag: round(x / n, 3) for ag, x in sorted(a["picks"].items(), key=lambda kv: -kv[1]) if n and x / n >= 0.005}
        util = {k: round(sum(p * SK[ag]["util"].get(k, 0) for ag, p in picks.items() if ag in SK), 3) for k in keys} if n else {}
        st = ST[m]; sec = lambda c: round(c * SEC_PER_CELL, 1)
        # entrances = lanes into the site: its main, plus mid when mid reaches it
        site = {x: {"rot": sec(st["rot"][x]), "atk": sec(st["atk"][x]), "def": sec(st["def"][x]), "entr": 1 + (x in st["mid_to"]),
                    "contact": min(1.0, st["contact"].get(x, 1.0))} for x in st["sites"]}
        lanes = [{"lane": k, "site": v["site"], "contact": min(1.0, st["contact"][k])} for k, v in st["lanes"].items()]
        maps[m] = {"desc": desc.get(m.lower()), "sites": site, "lanes": lanes, "mid_to": st["mid_to"], "note": st["note"], "mech": s["mech"],
                   "games": n, "atk": round(a["atk"] / n, 4) if n else None, "picks": picks, "util": util}
    # maps with no recent tier-1 games use the mean profile of the maps that have them
    have = [v for v in maps.values() if v["games"]]
    mean = {k: round(sum(v["util"][k] for v in have) / len(have), 3) for k in keys}
    for v in maps.values():
        if not v["games"]: v["util"] = mean
    json.dump({"source": "vlr.gg event agent pages, VCT tier-1 events 2025-", "events": len(evs), "util_keys": keys, "maps": maps},
              open(D("map_profile.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for m, v in maps.items(): print(m.ljust(9), v["games"], v["atk"], list(v["picks"].items())[:6])

if __name__ == "__main__":
    main()
