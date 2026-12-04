"""Per-map data for the engine, from vlr.gg team map records (tools/raw/teammaps.json, scrape_teammaps.py).

1. Side balance. League-wide defender round win rate on each map (2025-07 onward), shrunk toward the all-map rate
   with 3000 rounds of prior weight. Turned into the engine's defender bonus with the measured conversion
   (def round win = BASE + SLOPE x bonus, measured by tools/side_conv.js).
2. Team map strength. Round win rate on a map minus the team's round win rate on all maps. Reliability is measured by
   splitting the records into halves of the year and correlating the same team-map across halves; the deviation is
   multiplied by that reliability (empirical Bayes) and turned into duel power. The app scales it by the share of the
   current roster that played those games (roster2026), so a rebuilt team keeps little of its old map pool.
Output data/mapmeta.json"""
import json, os, statistics as S
from collections import defaultdict
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
T = json.load(open(os.path.join(ROOT, "tools", "raw", "teammaps.json"), encoding="utf-8"))
league = json.load(open(os.path.join(ROOT, "data", "league2027.json"), encoding="utf-8"))
old = {t["key"]: t for t in json.load(open(os.path.join(ROOT, "data", "teams.json"), encoding="utf-8"))}
POOL = json.load(open(os.path.join(ROOT, "data", "maps.json")))["pool"]
import subprocess
CONV = json.loads(subprocess.check_output(["node", os.path.join(ROOT, "tools", "side_conv.js")]))
BASE, SLOPE, POW = CONV["base"], CONV["slope"], CONV["pow"]   # measured on the engine with the site settings
def ym(s): y, m, _ = s.split("/"); return int(y) * 100 + int(m)
games = [(k, g) for k, t in T.items() for g in t["games"] if ym(g["date"]) >= 202507]

# 1. side balance
side = defaultdict(lambda: [0, 0])
for k, g in games:
    side[g["map"]][0] += g["def"][0]; side[g["map"]][1] += g["def"][0] + g["def"][1]
allrate = sum(a[0] for a in side.values()) / sum(a[1] for a in side.values())
defrate = {m: (side[m][0] + 3000 * allrate) / (side[m][1] + 3000) for m in side}
defb = {m: round((r - BASE) / SLOPE, 2) for m, r in defrate.items()}

# 2. reliability of team-map deviations across halves
def devs(gs):
    tw = sum(g["rw"] for g in gs); tt = sum(g["rw"] + g["rl"] for g in gs)
    if not tt: return {}
    per = defaultdict(lambda: [0, 0])
    for g in gs: per[g["map"]][0] += g["rw"]; per[g["map"]][1] += g["rw"] + g["rl"]
    return {m: (a[0] / a[1] - tw / tt, a[1]) for m, a in per.items()}
xs, ys = [], []
for k, t in T.items():
    for lo, mid, hi in [(202501, 202507, 202601), (202601, 202604, 202701)]:
        a = devs([g for g in t["games"] if lo <= ym(g["date"]) < mid]); b = devs([g for g in t["games"] if mid <= ym(g["date"]) < hi])
        for m in a:
            if m in b and a[m][1] >= 40 and b[m][1] >= 40: xs.append(a[m][0]); ys.append(b[m][0])
r_half = S.correlation(xs, ys)
rel = max(0.0, 2 * r_half / (1 + r_half))                    # Spearman-Brown: the full span is two halves
teams = {}
for k, t in T.items():
    d = devs([g for g in t["games"] if ym(g["date"]) >= 202507])
    f = {m: round(rel * v / POW * (n / (n + 100)), 2) for m, (v, n) in d.items() if m in POOL}
    base = old.get(k, {}).get("roster") or next((x["roster"] for l in league["leagues"] for x in l["teams"] if x["key"] == k), [])
    teams[k] = {"map": f, "roster2026": base}
vals = [v for t in teams.values() for v in t["map"].values()]
out = {"source": "vlr.gg team stats pages, games from 2025-07", "def_rate": {m: round(v, 4) for m, v in defrate.items()},
       "def_rate_all": round(allrate, 4), "defBonus": defb, "conv": {"base": BASE, "slope": SLOPE, "pow": POW},
       "team_map_split_half_r": round(r_half, 3), "team_map_pairs": len(xs), "team_map_reliability": round(rel, 3),
       "team_map_sd": round(S.pstdev(vals), 3) if vals else 0, "games": len(games), "teams": teams}
json.dump(out, open(os.path.join(ROOT, "data", "mapmeta.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print({k: v for k, v in out.items() if k != "teams"})
