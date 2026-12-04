"""tools/rosters2027.txt (expected 2027 Kickoff rosters) -> data/league2027.json
Line format: name|country|p1 / p2 / ... (? = empty)|head coach|assistant coaches|old team key"""
import json, os, re
D = os.path.join(os.path.dirname(__file__), "..", "data")
P = json.load(open(os.path.join(D, "players.json"), encoding="utf-8"))
ALIAS = {"cryo": "Cryocells", "spikezin": "spike", "canzerra": "S1:canezerra@AM", "aaay": "AAAAY"}
EVENTS = {"PA": ("VCT 2027 Pacific Kickoff", 3181), "AM": ("VCT 2027 Americas Kickoff", 3178), "EM": ("VCT 2027 EMEA Kickoff", 3176), "CN": ("VCT 2027 China Kickoff", 3182)}
SLOTS = 12
by = {}
for p in P: by.setdefault(p["name"].lower(), []).append(p)
ids = {p["id"] for p in P}
def resolve(n):
    a = ALIAS.get(n.lower())
    if a in ids: return a
    c = by.get((a or n).lower(), [])
    if not c: raise SystemExit("unknown player " + n)
    c.sort(key=lambda p: (p["tier"] != 1, bool(p["est"]), -p["maps"]))
    return c[0]["id"]
def key_of(name, old):
    return old or re.sub(r"[^a-z0-9]", "", name.lower())[:6]
leagues, reg = [], None
for line in open(os.path.join(os.path.dirname(__file__), "rosters2027.txt"), encoding="utf-8"):
    line = line.strip()
    if not line: continue
    m = re.fullmatch(r"\[(\w+)\]", line)
    if m:
        reg = m.group(1); name, eid = EVENTS[reg]
        leagues.append({"id": reg, "name": name, "vlr": eid, "teams": []}); continue
    name, cc, ros, hc, ac, old = (line.split("|") + [""] * 6)[:6]
    pl = [None if x.strip() in ("?", "") else resolve(x.strip()) for x in ros.split("/")]
    leagues[-1]["teams"].append({"key": key_of(name, old), "name": name, "country": cc, "roster": (pl + [None] * 5)[:5], "subs": [x for x in pl[5:] if x],
                                 "hc": "" if hc == "?" else hc, "ac": ac, "tbd": False})
for L in leagues:
    n = len(L["teams"])
    for i in range(SLOTS - n):
        L["teams"].append({"key": "tbd-%s-%d" % (L["id"].lower(), i + 1), "name": "TBD %d" % (i + 1), "country": "", "roster": [None] * 5, "subs": [], "hc": "", "ac": "", "tbd": True})
seen = {}
for L in leagues:
    for t in L["teams"]:
        for pid in t["roster"] + t["subs"]:
            if pid in seen: raise SystemExit("duplicate %s in %s and %s" % (pid, seen[pid], t["name"]))
            if pid: seen[pid] = t["name"]
json.dump({"season": 2027, "source": "expected rosters provided by the user; teams from vlr.gg kickoff event pages", "leagues": leagues},
          open(os.path.join(D, "league2027.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print({L["id"]: [t["name"] for t in L["teams"]] for L in leagues})
print("players placed", len(seen))
