"""Rebuild player ratings for the measurement site.

Inputs
  data/players.json            base metadata and weighted real stats (s) from the original pipeline (kept as s_raw)
  data/raw_event_stats.json    per-event records (trend, last active year)
  data/birthdates.json         ages for potential
  tools/raw/events.json        vlr.gg per-event player stats with the team's map record at that event (scrape_events.py)
  tools/raw/mapstats.json      vlr.gg per-map player stats, 2025 and 2026 (scrape_mapstats.py)
Output
  data/players.json            s (team-adjusted, used by the engine), s_raw (as recorded), A, ovr, potUp, trend, mapf, ctx
  data/build_report.json       slopes and coverage, shown on the site's method tab

1. Team context. For every player-event the team's map win rate at that event is known. The within-player slope
   (how much the same player's stat moves when his team does better or worse) is estimated for each stat, and each
   player's stats are shifted by slope x (his weighted team win rate - 0.5). Players carried by strong teams come down,
   players on weak teams go up.
2. Ratings. The original formulas (attrs, role weights, OVR z-score) without the game-only parts: no team pedigree
   bonus and no international-appearance bonus in the score.
3. Map factors. Rating on each map minus overall rating, shrunk by the measured year-to-year correlation of those
   deltas (empirical Bayes). Team map strength and map side balance are built separately in build_mapmeta.py.
"""
import json, os, math, re
from collections import defaultdict
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
D = lambda f: os.path.join(ROOT, "data", f)
players = json.load(open(D("players.json"), encoding="utf-8"))
raw = json.load(open(D("raw_event_stats.json"), encoding="utf-8"))
births = json.load(open(D("birthdates.json"), encoding="utf-8"))
events = json.load(open(os.path.join(ROOT, "tools", "raw", "events.json")))
maprows = json.load(open(os.path.join(ROOT, "tools", "raw", "mapstats.json")))
STATS = ["r", "acs", "kd", "kast", "adr", "kpr", "apr", "fkfd"]
VLRK = {"r": "rating", "acs": "acs", "kd": "kd", "kast": "kast", "adr": "adr", "kpr": "kpr", "apr": "apr", "fkfd": "fkfd", "hs": "hsp"}
YW = {2026: 1.0, 2025: 0.7, 2024: 0.5, 2023: 0.35}
report = {}

# ---------- name matching: vlr rows -> our player ids ----------
by = defaultdict(list)
for p in players: by[p["name"].lower()].append(p)
def match(name, tag, tier):
    c = by.get(name.lower(), [])
    if not c: return None
    if len(c) == 1: return c[0]
    if tag:
        t = [p for p in c if "@" in p["id"] and p["id"].split("@")[1].lower() == tag.lower()]
        if t: return t[0]
    c = sorted(c, key=lambda p: (p["tier"] != tier, bool(p["est"]), -p["maps"]))
    return c[0]

# ---------- 1. team context ----------
ev = []
for r in events:
    if r.get("tw") is None or not r.get("maps") or r["rating"] is None: continue
    p = match(r["name"], r["tag"], r["tier"])
    if not p: continue
    g = r["tw"] + r["tl"]
    if g < 2: continue
    ev.append(dict(pid=p["id"], year=r["year"], tier=r["tier"], maps=r["maps"], tw=(r["tw"] + 1) / (g + 2), s={k: r[VLRK[k]] for k in STATS}))
report["event_records_matched"] = len(ev)
per = defaultdict(list)
for e in ev: per[e["pid"]].append(e)
slopes = {}
for k in STATS:
    num = den = 0.0
    for pid, es in per.items():
        es = [e for e in es if e["s"][k] is not None]
        if len(es) < 2: continue
        w = [e["maps"] for e in es]; W = sum(w)
        mx = sum(e["tw"] * wi for e, wi in zip(es, w)) / W; my = sum(e["s"][k] * wi for e, wi in zip(es, w)) / W
        for e, wi in zip(es, w):
            num += wi * (e["tw"] - mx) * (e["s"][k] - my); den += wi * (e["tw"] - mx) ** 2
    slopes[k] = num / den if den else 0.0
report["within_player_slopes_per_unit_team_map_winrate"] = {k: round(v, 4) for k, v in slopes.items()}
ctx = {}
for pid, es in per.items():
    w = [e["maps"] * YW.get(e["year"], 0.3) for e in es]; W = sum(w)
    ctx[pid] = (sum((e["tw"] - 0.5) * wi for e, wi in zip(es, w)) / W, sum(e["maps"] for e in es))

# ---------- 2. ratings ----------
PRIOR = dict(r=0.97, acs=196, kd=0.98, kast=71, adr=129, kpr=0.69, apr=0.28, fkfd=1.0, hs=28)
T2F = dict(r=0.70, acs=0.72, adr=0.72, kd=0.70, kpr=0.72, kast=0.75, fkfd=0.6, apr=0.95)   # t2_discount slopes
def z(v, lo, hi): return max(0.0, min(1.0, (v - lo) / (hi - lo)))
def attrs(s, maps, nev, intl):
    return dict(aim=100 * (0.45 * z(s["hs"], 16, 40) + 0.35 * z(s["kpr"], 0.5, 0.92) + 0.2 * z(s["kd"], 0.7, 1.35)),
                fire=100 * (0.55 * z(s["acs"], 140, 255) + 0.45 * z(s["adr"], 95, 165)),
                entry=100 * (0.6 * z(s["fkfd"], 0.45, 1.8) + 0.4 * z(s["kpr"], 0.5, 0.92)),
                util=100 * (0.65 * z(s["apr"], 0.1, 0.48) + 0.35 * z(s["kast"], 62, 80)),
                cons=100 * (0.5 * z(s["kast"], 62, 80) + 0.5 * z(s["r"], 0.75, 1.25)),
                exp=100 * min(1, 0.15 + 0.007 * maps + 0.05 * nev + 0.1 * intl))
ROLEW = {"duelist": dict(aim=.22, fire=.28, entry=.25, util=.03, cons=.14, exp=.08),
         "initiator": dict(aim=.16, fire=.16, entry=.10, util=.28, cons=.20, exp=.10),
         "controller": dict(aim=.14, fire=.16, entry=.06, util=.30, cons=.22, exp=.12),
         "sentinel": dict(aim=.20, fire=.22, entry=.10, util=.14, cons=.24, exp=.10),
         "flex": dict(aim=.18, fire=.22, entry=.14, util=.18, cons=.18, exp=.10)}
def yr(evc): return 2023 if evc == "Y23" else 2024 if evc.endswith("24") else 2025 if evc.endswith("25") else 2026
def age_of(p):
    b = births.get(p["id"]) or (None if "@" in p["id"] else (births.get(p["name"]) or births.get(p["name"].lower())))
    return (2026 - b[0] - (1 if (b[1], b[2]) > (11, 19) else 0)) if b else None
def pot_up(p, recs):
    by_y = {}
    for r in recs:
        y = yr(r["ev"]); m = max(1, r["s"]["maps"]); a = by_y.setdefault(y, [0.0, 0]); a[0] += r["s"]["r"] * m; a[1] += m
    ys = sorted(by_y); trend = 0.0
    if len(ys) >= 2:
        trend = by_y[ys[-1]][0] / by_y[ys[-1]][1] - sum(by_y[y][0] for y in ys[:-1]) / sum(by_y[y][1] for y in ys[:-1])
    t = max(-2, min(4, round(trend * 25))); age = age_of(p)
    if age is not None: a = 10 if age <= 19 else 7 if age <= 21 else 4 if age <= 23 else 2 if age <= 25 else 0
    elif p["tier"] == 2: a = 7
    else:
        e = p["A"].get("exp", 60); a = 6 if e < 40 else 4 if e < 60 else 2 if e < 80 else 1
    return max(0, min(15, a + t)), round(trend, 3)

# part of the slope is the player's own effect on his team's results (one of five players), which is not team context
OWN = 0.8
report["own_share_removed"] = 1 - OWN
adjusted = 0
for p in players:
    recs = raw.get(p["id"]) or []
    if not p["est"] and p.get("s"):
        s_raw = p.get("s_raw") or dict(p["s"])
        s = dict(s_raw); dev, n = ctx.get(p["id"], (0.0, 0))
        if n:
            shrink = n / (n + 10)                 # few matched maps -> smaller shift
            scale = 1.0 if p["tier"] == 1 else 0.72
            for k in STATS: s[k] = s_raw[k] - OWN * slopes[k] * dev * shrink * scale
            adjusted += 1
        p["s_raw"] = s_raw; p["s"] = {k: round(v, 3) for k, v in s.items()}
        p["ctx"] = round(dev, 3) if n else None
        A = attrs(p["s"], p["maps"], len(p.get("evs") or []), p.get("intl") or 0)
        p["A"] = {k: round(v) for k, v in A.items()}
    w = ROLEW[p["role"]]
    p["_score"] = sum(p["A"][k] * w[k] for k in w)
    p["potUp"], p["trend"] = pot_up(p, recs)
    p["_ly"] = max([yr(r["ev"]) for r in recs]) if recs else 2026
report["players_team_adjusted"] = adjusted
t1 = [p["_score"] for p in players if p["tier"] == 1 and not p["est"]]
mu = sum(t1) / len(t1); sd = (sum((x - mu) ** 2 for x in t1) / len(t1)) ** 0.5
# keep the original OVR scale: tier-1 measured players get the same mean and SD as in the base pipeline
base = json.load(open(os.path.join(ROOT, "tools", "raw", "players_base.json"), encoding="utf-8"))
bo = [p["ovr"] for p in base if p["tier"] == 1 and not p["est"]]
BMU = sum(bo) / len(bo); BSD = (sum((x - BMU) ** 2 for x in bo) / len(bo)) ** 0.5
report["ovr_scale"] = [round(BMU, 2), round(BSD, 2)]
for p in players:
    o = BMU + BSD * (p["_score"] - mu) / sd
    if p["tier"] == 1 and p["est"]: o = min(o, BMU - 4)
    if p["tier"] == 2: o = min(o - 2, BMU + 1.6 * BSD)
    o -= max(0, 2025 - p["_ly"]) * 1.5
    p["ovr"] = int(round(max(50, min(97, o))))
    del p["_score"], p["_ly"]

# ---------- 3. map factors ----------
# A player's rating on one map minus his rating on all maps, per year. If this were a stable trait the 2025 and 2026
# deltas of the same player-map would correlate. The correlation is measured here and used as the shrink factor
# (empirical Bayes); with a correlation at or below zero no player map factor is applied.
POOL = ["Bind", "Haven", "Lotus", "Sunset", "Abyss", "Corrode", "Summit"]
allr = {}
for r in maprows:
    if r["map"] == "all" and r["rating"] is not None: allr[(r["vid"], r["span"])] = r["rating"]
dl = defaultdict(dict); names = {}
for r in maprows:
    if r["map"] == "all" or r["rating"] is None or not r["rnd"]: continue
    base = allr.get((r["vid"], r["span"]))
    if base is None: continue
    dl[(r["vid"], r["map"])][r["span"]] = (r["rating"] - base, r["rnd"]); names[r["vid"]] = (r["name"], r["cc"])
xs, ys = [], []
for d in dl.values():
    if 2025 in d and 2026 in d and d[2025][1] >= 150 and d[2026][1] >= 150: xs.append(d[2025][0]); ys.append(d[2026][0])
mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
rmap = sum((a - mx) * (b - my) for a, b in zip(xs, ys)) / (sum((a - mx) ** 2 for a in xs) * sum((b - my) ** 2 for b in ys)) ** 0.5
report["player_map_year_to_year_r"] = round(rmap, 3); report["player_map_pairs"] = len(xs)
withmap = 0
for p in players: p.pop("mapf", None)
if rmap > 0:
    for (vid, m), d in dl.items():
        if m not in POOL: continue
        p = match(names[vid][0], names[vid][1], 1)
        if not p: continue
        w = sum(n for _, n in d.values()); v = sum(x * n for x, n in d.values()) / w
        p.setdefault("mapf", {})[m] = round(rmap * v * w / (w + 300), 3)
    withmap = sum(1 for p in players if p.get("mapf"))
report["players_with_map_factors"] = withmap
report["players"] = len(players)
json.dump(players, open(D("players.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(report, open(D("build_report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(report, indent=1))
