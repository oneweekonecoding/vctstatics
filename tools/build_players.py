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
# Eleven attributes, 0-100. Each one is one real number of the player, placed on the spread of
# tier-1 players with records: 0 and 100 are the tier-1 mean -/+ 2.2 SD (RANGE, measured below), so 50 is a typical
# tier-1 player and only the rare extremes are cut:
#   aim HS%, fire ADR, frag kills per round, surv deaths per round (fewer = higher), entry FK/FD, util assists per round,
#   kast KAST, cons event-to-event rating swing (smaller = higher), big rating at international events against his own
#   league events, flex how many agents he really plays (effective number), exp maps, events and international events.
ATTR_KEYS = ["aim", "fire", "frag", "surv", "entry", "util", "kast", "cons", "big", "flex", "exp"]
RANGE = {}
def zr(k, v, inv=False):
    lo, hi = RANGE[k]; x = z(v, lo, hi); return 1 - x if inv else x
def attrs(s, maps, nev, intl, ex):
    return dict(aim=100 * zr("hs", s["hs"]), fire=100 * zr("adr", s["adr"]), frag=100 * zr("kpr", s["kpr"]),
                surv=100 * zr("dpr", s["kpr"] / max(0.3, s["kd"]), True), entry=100 * zr("fkfd", s["fkfd"]),
                util=100 * zr("apr", s["apr"]), kast=100 * zr("kast", s["kast"]), cons=100 * zr("swing", ex["swing"], True),
                big=100 * zr("big", ex["big"]), flex=100 * zr("flex", ex["flex"]),
                exp=100 * min(1, 0.15 + 0.007 * maps + 0.05 * nev + 0.1 * intl))
# players without records: the base pipeline's six estimates, spread over the eleven
def attrs_est(A):
    return dict(aim=A["aim"], fire=A["fire"], frag=round((A["aim"] + A["fire"]) / 2), surv=A["cons"], entry=A["entry"], util=A["util"],
                kast=A["cons"], cons=A["cons"], big=A["cons"], flex=A["util"], exp=A["exp"])
ROLEW = {"duelist": dict(aim=.10, fire=.14, frag=.16, surv=.06, entry=.20, util=.02, kast=.08, cons=.08, big=.04, flex=.04, exp=.08),
         "initiator": dict(aim=.07, fire=.09, frag=.08, surv=.08, entry=.06, util=.22, kast=.14, cons=.10, big=.04, flex=.04, exp=.08),
         "controller": dict(aim=.06, fire=.08, frag=.07, surv=.10, entry=.03, util=.20, kast=.16, cons=.12, big=.04, flex=.04, exp=.10),
         "sentinel": dict(aim=.09, fire=.10, frag=.10, surv=.14, entry=.05, util=.10, kast=.12, cons=.12, big=.04, flex=.04, exp=.10),
         "flex": dict(aim=.08, fire=.10, frag=.10, surv=.08, entry=.08, util=.12, kast=.12, cons=.10, big=.04, flex=.10, exp=.08)}
INTL_EV = {"CHAMPS", "LON", "SANT"}
def extra(recs):
    """swing: map-weighted SD of event ratings (events with 5+ maps); big: international minus own-league rating in
    2026 (tier-1 events); flex: exp(entropy) of map-weighted agent shares. Each is pulled toward the population value
    in proportion to how little data there is (filled in after the population values are known)."""
    ev = [(r["s"]["r"], r["s"]["maps"]) for r in recs if r["s"].get("maps", 0) >= 5 and r["s"].get("r") is not None]
    sw = None
    if len(ev) >= 2:
        W = sum(m for _, m in ev); mu = sum(x * m for x, m in ev) / W; sw = ((sum(m * (x - mu) ** 2 for x, m in ev) / W), len(ev))
    it = [(r["s"]["r"], r["s"]["maps"]) for r in recs if r["ev"] in INTL_EV]
    dm = [(r["s"]["r"], r["s"]["maps"]) for r in recs if r["tier"] == 1 and r["ev"] not in INTL_EV and yr(r["ev"]) == 2026]
    bg = None
    if it and dm:
        mi = sum(m for _, m in it); md = sum(m for _, m in dm)
        bg = (sum(x * m for x, m in it) / mi - sum(x * m for x, m in dm) / md, mi)
    ag = defaultdict(float)
    for r in recs:
        for a, pc in (r.get("ag") or []): ag[a] += r["s"].get("maps", 0) * pc / 100
    T = sum(ag.values()); fl = None
    if T > 0: fl = (math.exp(-sum(v / T * math.log(v / T) for v in ag.values() if v > 0)), T)
    return dict(sw=sw, bg=bg, fl=fl)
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

# ---------- 1b. tier-2 -> tier-1 conversion, measured ----------
# Players with >= 8 tier-2 maps in year y and >= 8 tier-1 maps in y+1 (movers), against tier-1 players in both years
# (stayers). A tier-2 value x is worth v in tier 1 where stayers(v) = movers(x): both groups regress toward the mean,
# so this removes the selection of promoted players. Replaces the hand-set t2_discount of the original pipeline.
yagg = defaultdict(lambda: defaultdict(float))
for r in events:
    if not r.get("maps") or r["rating"] is None: continue
    a = yagg[(r["vid"], r["year"], r["tier"])]; a["m"] += r["maps"]
    for k in STATS:
        if r[VLRK[k]] is not None: a[k] += r[VLRK[k]] * r["maps"]
def lfit(pairs):
    W = sum(w for _, _, w in pairs); mx = sum(x * w for x, _, w in pairs) / W; my = sum(y * w for _, y, w in pairs) / W
    b = sum(w * (x - mx) * (y - my) for x, y, w in pairs) / sum(w * (x - mx) ** 2 for x, _, w in pairs); return my - b * mx, b
T2C = {}; STAY = None
for k in STATS:
    st, mv = [], []
    for (vid, y, t), a in yagg.items():
        nx = yagg.get((vid, y + 1, 1))
        if a["m"] < 8 or not nx or nx["m"] < 8: continue
        (st if t == 1 else mv).append((a[k] / a["m"], nx[k] / nx["m"], min(a["m"], nx["m"])))
    a1, b1 = lfit(st); a2, b2 = lfit(mv)
    T2C[k] = ((a2 - a1) / b1, b2 / b1)
    if k == "r": STAY = (a1, b1); report["t2_movers"] = len(mv); report["t2_stayers"] = len(st)
OLD = dict(r=(0.72, 0.70, -0.03), acs=(150, 0.72, -6), adr=(98, 0.72, -4), kd=(0.75, 0.70, -0.03), kpr=(0.55, 0.72, -0.02),
           kast=(66, 0.75, -1), fkfd=(1.0, 0.6, -0.05))
BASEP = {p["id"]: p for p in json.load(open(os.path.join(ROOT, "tools", "raw", "players_base.json"), encoding="utf-8"))}
# Shrink strength, measured (empirical Bayes): k = per-map noise variance / true between-player variance of rating,
# from event-to-event variation of the same player (2025-2026). Low-map players are pulled k maps toward their tier's mean.
def eb_k(tier):
    per = defaultdict(list)
    for r in events:
        if r["tier"] == tier and r.get("maps") and r["rating"] is not None and r["year"] >= 2025: per[r["vid"]].append((r["rating"], r["maps"]))
    num = den = 0.0
    for xs in per.values():
        if len(xs) < 2: continue
        W = sum(m for _, m in xs); mu = sum(x * m for x, m in xs) / W; num += sum(m * (x - mu) ** 2 for x, m in xs); den += len(xs) - 1
    s2 = num / den
    obs = [(sum(x * m for x, m in xs) / sum(m for _, m in xs), sum(m for _, m in xs)) for xs in per.values()]
    obs = [o for o in obs if o[1] >= 5]; mu = sum(x for x, _ in obs) / len(obs)
    tau2 = sum((x - mu) ** 2 for x, _ in obs) / len(obs) - sum(s2 / m for _, m in obs) / len(obs)
    return s2 / tau2
KEB = {1: eb_k(1), 2: eb_k(2)}
report["shrink_k_maps"] = {t: round(v, 1) for t, v in KEB.items()}
t2raw = defaultdict(lambda: [0.0, 0.0])
for (vid, y, t), a in yagg.items():
    if t == 2:
        for k in STATS: t2raw[k][0] += a[k]; t2raw[k][1] += a["m"]
T2MEAN = dict(PRIOR, **{k: T2C[k][0] + T2C[k][1] * v[0] / v[1] for k, v in t2raw.items()})
report["t2_mean_t1_equivalent"] = {k: round(v, 3) for k, v in T2MEAN.items()}
def restat(p, s_base):
    """base stats are the weighted record (tier 2 with the base pipeline's hand-set discount, undone here); tier 2 gets the
    measured conversion; then shrink with the measured k toward the tier's own mean (tier 2: the converted tier-2 mean)"""
    t = p["tier"]; a = p["maps"] / (p["maps"] + KEB[t]); out = dict(s_base); rec = dict(s_base)
    for k in STATS:
        raw = s_base[k]
        if t == 2:
            if k in OLD: c, m, o = OLD[k]; raw = (raw - c - o) / m + c
            elif k == "apr": raw = raw / 0.95
        rec[k] = raw
        if t == 2:
            raw = T2C[k][0] + T2C[k][1] * raw
        out[k] = a * raw + (1 - a) * (T2MEAN[k] if t == 2 else PRIOR[k])
    return out, rec

# part of the slope is the player's own effect on his team's results (one of five players), which is not team context
OWN = 0.8
report["own_share_removed"] = 1 - OWN
adjusted = 0
for p in players:
    p.pop("ovr0", None); p.pop("radj", None); p.pop("rt0", None)
    recs = raw.get(p["id"]) or []
    if not p["est"] and p.get("s"):
        s_raw = dict(BASEP[p["id"]]["s"]) if p["id"] in BASEP and BASEP[p["id"]].get("s") else (p.get("s_raw") or dict(p["s"]))
        conv, rec = restat(p, s_raw); s_raw = {k: round(v, 3) for k, v in conv.items()}; p["s_rec"] = {k: round(v, 3) for k, v in rec.items()}
        s = dict(s_raw); dev, n = ctx.get(p["id"], (0.0, 0))
        if n:
            shrink = n / (n + 10)                 # few matched maps -> smaller shift
            scale = 1.0 if p["tier"] == 1 else 0.72
            for k in STATS: s[k] = s_raw[k] - OWN * slopes[k] * dev * shrink * scale
            adjusted += 1
        p["s_raw"] = s_raw; p["s"] = {k: round(v, 3) for k, v in s.items()}
        p["ctx"] = round(dev, 3) if n else None
        p["_ex"] = extra(recs)
    elif p["id"] in BASEP and BASEP[p["id"]].get("A"):
        p["A"] = attrs_est(BASEP[p["id"]]["A"])
    p["_ly"] = max([yr(r["ev"]) for r in recs]) if recs else 2026
report["players_team_adjusted"] = adjusted
# population values and ranges (tier-1 players with records), then the attributes
meas = [p for p in players if "_ex" in p]; t1m = [p for p in meas if p["tier"] == 1]
def wmean(xs): W = sum(w for _, w in xs); return sum(v * w for v, w in xs) / W
SW0 = wmean([(p["_ex"]["sw"][0], 1) for p in t1m if p["_ex"]["sw"]]); BG0 = wmean([(p["_ex"]["bg"][0], 1) for p in t1m if p["_ex"]["bg"]])
FL0 = wmean([(p["_ex"]["fl"][0], 1) for p in t1m if p["_ex"]["fl"]])
for p in meas:
    e = p["_ex"]; sw, bg, fl = e["sw"], e["bg"], e["fl"]
    a = sw[1] / (sw[1] + 3) if sw else 0; swing = (a * math.sqrt(sw[0]) if sw else 0) + (1 - a) * math.sqrt(SW0)
    a = bg[1] / (bg[1] + 15) if bg else 0; big = (a * bg[0] if bg else 0) + (1 - a) * BG0
    a = fl[1] / (fl[1] + 10) if fl else 0; flx = (a * fl[0] if fl else 0) + (1 - a) * FL0
    p["_ex"] = dict(swing=swing, big=big, flex=flx)
def pct(xs, q): xs = sorted(xs); return xs[min(len(xs) - 1, max(0, int(q * (len(xs) - 1) + 0.5)))]
vals = dict(hs=[p["s"]["hs"] for p in t1m], adr=[p["s"]["adr"] for p in t1m], kpr=[p["s"]["kpr"] for p in t1m],
            dpr=[p["s"]["kpr"] / max(0.3, p["s"]["kd"]) for p in t1m], fkfd=[p["s"]["fkfd"] for p in t1m], apr=[p["s"]["apr"] for p in t1m],
            kast=[p["s"]["kast"] for p in t1m], swing=[p["_ex"]["swing"] for p in t1m], big=[p["_ex"]["big"] for p in t1m], flex=[p["_ex"]["flex"] for p in t1m])
for k, xs in vals.items():
    m = sum(xs) / len(xs); sdv = (sum((x - m) ** 2 for x in xs) / len(xs)) ** 0.5
    c = BG0 if k == "big" else m                     # no international data = 50
    RANGE[k] = (c - 2.2 * sdv, c + 2.2 * sdv)
report["attr_ranges"] = {k: [round(a, 4), round(b, 4)] for k, (a, b) in RANGE.items()}
report["attr_population"] = dict(swing_var=round(SW0, 5), big=round(BG0, 4), flex=round(FL0, 3))
for p in meas:
    A = attrs(p["s"], p["maps"], len(p.get("evs") or []), p.get("intl") or 0, p.pop("_ex"))
    p["A"] = {k: round(v) for k, v in A.items()}
for p in players:
    w = ROLEW[p["role"]]
    p["_score"] = sum(p["A"][k] * w[k] for k in w)
    p["potUp"], p["trend"] = pot_up(p, raw.get(p["id"]) or [])
t1 = [p["_score"] for p in players if p["tier"] == 1 and not p["est"]]
mu = sum(t1) / len(t1); sd = (sum((x - mu) ** 2 for x in t1) / len(t1)) ** 0.5
# keep the original OVR scale: tier-1 measured players get the same mean and SD as in the base pipeline
base = json.load(open(os.path.join(ROOT, "tools", "raw", "players_base.json"), encoding="utf-8"))
bo = [p["ovr"] for p in base if p["tier"] == 1 and not p["est"]]
BMU = sum(bo) / len(bo); BSD = (sum((x - BMU) ** 2 for x in bo) / len(bo)) ** 0.5
report["ovr_scale"] = [round(BMU, 2), round(BSD, 2)]
# Strength is the vlr.gg rating: OVR (the engine's internal strength number) is a linear rescale of the player's rating
# (team-adjusted, tier-1 level, shrunk), so ranking by OVR is ranking by rating. Players with no recorded stats keep the
# estimate from their attributes on the same scale. rt is the rating shown on the site (region offset added in build_regions.py).
rr = [p["s"]["r"] for p in players if p["tier"] == 1 and not p["est"]]
MR = sum(rr) / len(rr); SDR = (sum((x - MR) ** 2 for x in rr) / len(rr)) ** 0.5
report["rating_to_ovr"] = [round(MR, 4), round(SDR, 4), round(BMU, 2), round(BSD, 2)]
# Role offset (rating points): vlr.gg's rating counts kills and damage most, so support roles read low for the same
# value to a team. A small fixed plus by main role: initiator > controller > sentinel = flex > duelist.
ROLE_RT = {"initiator": 0.025, "controller": 0.015, "sentinel": 0.01, "flex": 0.01, "duelist": 0.0}
report["role_rating_offset"] = ROLE_RT
for p in players:
    z = (p["s"]["r"] - MR) / SDR if (p.get("s") and not p["est"]) else (p["_score"] - mu) / sd
    z += ROLE_RT.get(p["role"], 0) / SDR
    o = BMU + BSD * z
    if p["tier"] == 1 and p["est"]: o = min(o, BMU - 4)
    o -= max(0, 2025 - p["_ly"]) * 1.5                       # not active since: 1.5 per missed year
    p["ovr"] = round(max(40, min(99, o)), 1)
    p["rt"] = round(MR + (p["ovr"] - BMU) / BSD * SDR, 3)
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
POW_W = json.load(open(os.path.join(ROOT, "tools", "engine_cfg.json")))["powW"]   # same weights as the engine's pow()
POW_O = json.load(open(os.path.join(ROOT, "tools", "engine_cfg.json"))).get("powO", 0.45)
pw = lambda p: POW_O * p["ovr"] + sum(w * p["A"][k] for k, w in POW_W.items())
t1 = [p for p in players if p["tier"] == 1 and not p["est"]]
_, ppr = lfit([(p["s"]["r"], pw(p), 1) for p in t1])
report["t2_conversion"] = {**{k: [round(a, 4), round(b, 4)] for k, (a, b) in T2C.items()}, "stayers": [round(STAY[0], 4), round(STAY[1], 4)], "pow_per_rating": round(ppr, 2)}
report["events_n"] = len({r["ev"] for r in events})
report["players"] = len(players)
json.dump(players, open(D("players.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(report, open(D("build_report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(report, indent=1))
