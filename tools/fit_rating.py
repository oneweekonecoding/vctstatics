"""Fit vlr.gg's rating (its formula is not published) from the stats it shows, on 2025-2026 VCT and Challengers events
(players with >= 60 rounds at the event, weighted by rounds): rating ~ KPR + deaths per round + ADR + KAST + APR + log(FK/FD).
The engine uses it to report a vlr-style rating for simulated maps. Output data/rating_formula.json"""
import json, os, math
import numpy as np
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
E = json.load(open(os.path.join(ROOT, "tools", "raw", "events.json"), encoding="utf-8"))
rows = [e for e in E if e["year"] >= 2025 and (e["rnd"] or 0) >= 60 and None not in (e["rating"], e["kpr"], e["kd"], e["adr"], e["kast"], e["apr"], e["fkfd"]) and e["fkfd"] > 0 and e["kd"] > 0]
X = np.array([[1, e["kpr"], e["kpr"] / e["kd"], e["adr"] / 100, e["kast"] / 100, e["apr"], math.log(e["fkfd"])] for e in rows])
y = np.array([e["rating"] for e in rows]); w = np.array([e["rnd"] for e in rows]); W = np.sqrt(w)
b, *_ = np.linalg.lstsq(X * W[:, None], y * W, rcond=None); res = y - X @ b
r2 = 1 - np.average(res ** 2, weights=w) / np.average((y - np.average(y, weights=w)) ** 2, weights=w)
out = {"coef": [round(float(v), 4) for v in b], "terms": ["const", "kpr", "dpr", "adr/100", "kast (0-1)", "apr", "ln fk/fd"],
       "n": len(rows), "r2": round(float(r2), 4), "rmse": round(float(np.sqrt(np.average(res ** 2, weights=w))), 4)}
json.dump(out, open(os.path.join(ROOT, "data", "rating_formula.json"), "w"), indent=1)
print(out)
