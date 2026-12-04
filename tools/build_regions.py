"""Region and tier strength, applied as a duel-power offset per player (run after build_players.py).

Player stats are earned inside one league, so a 1.05 rating in one region is not the same as 1.05 in another.
1. International results. Every map of Masters / Champions 2023-2026 (vlr.gg event match pages) between teams of two
   regions. Each team's strength at that event is the average duel power of the five players who played most maps
   there (current ratings). With the engine's own slope (map win logit per unit of power, tools/engine_slope.js) fixed,
   a logistic fit finds the power offset per region that makes the engine's predictions match the real results.
   Recent years weigh more; a normal prior (SD 3) keeps a region with few maps from moving far; offsets average 0.
2. Tier 2. Stats are converted to tier-1 level in build_players.py with the mapping measured from players who moved
   from tier 2 to tier 1. Here the same movers give a per-region correction: how much better or worse each region's
   Challengers players did in tier 1 than the pooled mapping predicts (shrunk with 40 movers of prior weight).
Writes p.radj (OVR points) and p.reg (region the stats come from) into data/players.json and data/regions.json."""
import json, os, re, math, sys, subprocess
from collections import defaultdict
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "tools"))
import vlr_fetch as V
D = lambda f: os.path.join(ROOT, "data", f)
players = json.load(open(D("players.json"), encoding="utf-8"))
E = json.load(open(os.path.join(ROOT, "tools", "raw", "events.json"), encoding="utf-8"))
REG = ["AM", "EM", "PA", "CN"]
YW = {2026: 1.0, 2025: 0.7, 2024: 0.5, 2023: 0.35}
for p in players:                                   # start from the ratings build_players.py wrote
    if "ovr0" in p: p["ovr"] = p["ovr0"]
    if "rt0" in p: p["rt"] = p["rt0"]
MR, SDR, BMU, BSD = json.load(open(D("build_report.json")))["rating_to_ovr"]
POW_W = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "engine_cfg.json")))["powW"]   # the engine's pow() weights
POW_O = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "engine_cfg.json"))).get("powO", 0.45)
pw = lambda p: POW_O * p["ovr"] + sum(w * p["A"].get(k, 50) for k, w in POW_W.items())
slope = json.loads(subprocess.check_output(["node", os.path.join(ROOT, "tools", "engine_slope.js")]))["slope"]

by = defaultdict(list)
for p in players: by[p["name"].lower()].append(p)
def match(name, tag, tier):
    c = by.get(name.lower(), [])
    if len(c) <= 1: return c[0] if c else None
    t = [p for p in c if "@" in p["id"] and tag and p["id"].split("@")[1].lower() == tag.lower()]
    return t[0] if t else sorted(c, key=lambda p: (p["tier"] != tier, bool(p["est"]), -p["maps"]))[0]

# team -> region, from the regional league events of the same year
RK = {"americas": "AM", "emea": "EM", "pacific": "PA", "china": "CN"}
treg = {}
for e in E:
    m = re.search(r"(americas|emea|pacific|china)-(kickoff|stage|league)", e["slug"])
    if m and e.get("team"): treg[(e["year"], e["team"])] = RK[m.group(1)]
def region_of(year, team):
    for y in (year, year - 1, year + 1):
        if (y, team) in treg: return treg[(y, team)]
INTL = re.compile(r"masters-(?!.*challengers)|valorant-champions-|lock-in")
evs = {e["ev"]: (e["slug"], e["year"]) for e in E if e["tier"] == 1 and INTL.search(e["slug"])}
roster = defaultdict(list)
for e in E:
    if e["ev"] in evs and e.get("team"): roster[(e["ev"], e["team"])].append(e)
def team_pow(ev, team):
    rows = sorted(roster.get((ev, team), []), key=lambda r: -(r["maps"] or 0))[:5]
    ps = [match(r["name"], r["tag"], 1) for r in rows]; ps = [p for p in ps if p]
    return sum(pw(p) for p in ps) / len(ps) if len(ps) >= 4 else None

games = []
for ev, (slug, year) in evs.items():
    h = V.get(f"https://www.vlr.gg/event/matches/{ev}/{slug}/?series_id=all")
    for body in re.findall(r'class="wf-module-item match-item[^"]*"(.*?)</a>', h, re.S):
        tn = [re.sub(r"\s+", " ", x).strip() for x in re.findall(r'<div class="text-of">\s*(?:<span[^>]*>\s*</span>)?\s*([^<]+?)\s*</div>', body.split("match-item-eta")[0], re.S)]
        sc = re.findall(r'class="match-item-vs-team-score[^"]*">\s*(\d+)\s*<', body)
        if len(tn) != 2 or len(sc) != 2: continue
        ra, rb = region_of(year, tn[0]), region_of(year, tn[1])
        if not ra or not rb or ra == rb: continue
        pa, pb = team_pow(ev, tn[0]), team_pow(ev, tn[1])
        if pa is None or pb is None: continue
        games.append(dict(ev=slug, year=year, a=tn[0], b=tn[1], ra=ra, rb=rb, wa=int(sc[0]), wb=int(sc[1]), d=pa - pb))

# logistic fit: P(a wins a map) = 1 / (1 + exp(-slope * (d + R[ra] - R[rb])))
R = {r: 0.0 for r in REG}; PSD = 3.0
for _ in range(60):
    g = {r: -R[r] / PSD ** 2 for r in REG}; H = {r: 1 / PSD ** 2 for r in REG}
    for x in games:
        w = YW[x["year"]]; p = 1 / (1 + math.exp(-slope * (x["d"] + R[x["ra"]] - R[x["rb"]])))
        res = x["wa"] - (x["wa"] + x["wb"]) * p; inf = (x["wa"] + x["wb"]) * p * (1 - p) * slope * slope * w
        g[x["ra"]] += w * slope * res; g[x["rb"]] -= w * slope * res; H[x["ra"]] += inf; H[x["rb"]] += inf
    for r in REG: R[r] += g[r] / H[r]
    mu = sum(R.values()) / 4
    for r in REG: R[r] -= mu
se = {r: 1 / math.sqrt(H[r]) for r in REG}
rec = {r: [0, 0] for r in REG}
for x in games: rec[x["ra"]][0] += x["wa"]; rec[x["ra"]][1] += x["wb"]; rec[x["rb"]][0] += x["wb"]; rec[x["rb"]][1] += x["wa"]
pred = {r: [0.0, 0] for r in REG}            # expected map wins with no region offset, to show what the offset corrects
for x in games:
    p = 1 / (1 + math.exp(-slope * x["d"])); n = x["wa"] + x["wb"]
    pred[x["ra"]][0] += n * p; pred[x["rb"]][0] += n * (1 - p); pred[x["ra"]][1] += n; pred[x["rb"]][1] += n

# tier 2 movers: residual of tier-1 rating next year after the pooled conversion, by region
t2 = json.load(open(D("build_report.json")))["t2_conversion"]
pid_reg = {}
yagg = defaultdict(lambda: [0.0, 0.0])
for e in E:
    if e["maps"] and e["rating"] is not None:
        a = yagg[(e["vid"], e["year"], e["tier"])]; a[0] += e["rating"] * e["maps"]; a[1] += e["maps"]
names = {e["vid"]: (e["name"], e["tag"]) for e in E}
resid = defaultdict(list)
st = t2["stayers"]
for (vid, y, t), a in yagg.items():
    if t != 2 or a[1] < 8: continue
    nx = yagg.get((vid, y + 1, 1))
    if not nx or nx[1] < 8: continue
    p = match(*names[vid], 2)
    if not p: continue
    x = a[0] / a[1]; v = t2["r"][0] + t2["r"][1] * x                       # tier-1 equivalent
    expect = st[0] + st[1] * v                                              # what a tier-1 player at v does next year
    resid[p["region"]].append((nx[0] / nx[1] - expect, min(a[1], nx[1])))
rpp = t2["pow_per_rating"]
T2R = {}
for r in REG:
    xs = resid.get(r, []); n = len(xs); m = sum(d * w for d, w in xs) / max(1, sum(w for _, w in xs))
    T2R[r] = dict(n=n, rating=round(m * n / (n + 40), 4), pow=round(m * n / (n + 40) / st[1] * rpp, 2))

for p in players:
    p["ovr0"] = p["ovr"]; p["reg"] = p["region"]
    off = R.get(p["region"], 0) + (T2R[p["region"]]["pow"] if p["tier"] == 2 and p["region"] in T2R else 0)
    p["radj"] = round(off / 0.45, 2)                                         # OVR carries 0.45 of duel power
    p["ovr"] = round(max(35, min(105, p["ovr0"] + p["radj"])), 1)
    p["rt0"] = p["rt"]                                                         # rating before the region offset
    p["rt"] = round(MR + (p["ovr"] - BMU) / BSD * SDR, 3)                   # shown rating, vlr.gg scale, region included
out = {"rating_per_ovr": round(SDR / BSD, 5), "slope": slope, "maps": sum(x["wa"] + x["wb"] for x in games), "series": len(games),
       "events": sorted(set(x["ev"] for x in games)),
       "region": {r: {"pow": round(R[r], 2), "se": round(se[r], 2), "ovr": round(R[r] / 0.45, 1), "rating": round(R[r] / 0.45 * SDR / BSD, 3), "maps_w": rec[r][0], "maps_l": rec[r][1],
                      "expected_w": round(pred[r][0], 1)} for r in REG},
       "tier2": T2R, "games": games}
json.dump(out, open(D("regions.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(players, open(D("players.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(json.dumps({k: v for k, v in out.items() if k != "games"}, indent=1, ensure_ascii=False))
