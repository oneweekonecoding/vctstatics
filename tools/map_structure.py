"""Map structure from the VCT MANAGE layout grids (tools/raw/vctmanage.json, import_vctmanage.py).

Walking distance = shortest path on the 48x48 grid (8 directions, no cutting corners, walls from the grid, Bind's
teleporters one-way from the attacker side, as in the game). For every map:
  sites      site names (2 or 3), from the grid
  lanes      attacker lanes: each site's main, plus mid when the map has one
  atk/def    walking distance from the attacker / defender spawn to each site
  rot        for each site: distance for the defenders standing on the other sites to get there (mean over them)
  mid_to     sites reachable from mid without passing a site's main or another site
  entr       attacker entrances into each site: separate openings of the site that attackers reach without passing
             the defender spawn or another site
  contact    for each lane: where attackers and defenders meet if both walk at the same speed from their spawns,
             as the share of the attackers' route to that lane's site (lower = the defenders contest the lane earlier)
Distances are in grid cells; tools/build_map_profile.py turns them into seconds."""
import json, os
from collections import deque
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DIRS = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)]

def load(name, R):
    D = R["maps"][name]; rows = D["rows"]; H, W = len(rows), len(rows[0])
    three = D["n"] == 3
    FL = {"a": "c", "c": "a", "1": "3", "3": "1"} if three else {"a": "b", "b": "a", "1": "2", "2": "1"}
    Z = {"a": "A", "b": "B", "c": "C", "S": "AS", "D": "DS", "1": "Amain", "2": "Bmain", "3": "Cmain", "m": "Mid"}
    g = [[False] * W for _ in range(H)]; zone = [[""] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            ch = rows[y][x]
            if ch == ".": continue
            ch = FL.get(ch, ch); g[y][x] = True
            zone[y][x] = "" if (name in R["nomid"] and ch == "m") else Z.get(ch, "")
    for x, y in R["open"].get(name, []): g[y][x] = True
    w = D.get("w")
    def wall(x, y, nx, ny):
        if not w: return False
        if nx == x + 1 and ny == y: return int(w[y][x]) & 1
        if nx == x - 1 and ny == y: return int(w[y][nx]) & 1
        if ny == y + 1 and nx == x: return int(w[y][x]) & 2
        if ny == y - 1 and nx == x: return int(w[ny][x]) & 2
        return False
    def ok(x, y, nx, ny):
        if not (0 <= nx < W and 0 <= ny < H) or not g[ny][nx]: return False
        dx, dy = nx - x, ny - y
        if dx and dy:
            if not g[y][nx] or not g[ny][x]: return False
            return not (wall(x, y, nx, y) or wall(nx, y, nx, ny) or wall(x, y, x, ny) or wall(x, ny, nx, ny))
        return not wall(x, y, nx, ny)
    cells = lambda z: [(x, y) for y in range(H) for x in range(W) if zone[y][x] == z and g[y][x]]
    return {"g": g, "zone": zone, "ok": ok, "cells": cells, "H": H, "W": W, "three": three, "tp_raw": D.get("tp") or [], "note": D.get("note")}

def bfs(M, starts, block=lambda x, y: False, tp=None):
    dist = {}; q = deque()
    for s in starts: dist[s] = 0; q.append(s)
    while q:
        x, y = q.popleft(); d = dist[(x, y)]
        nb = [(x + dx, y + dy) for dx, dy in DIRS if M["ok"](x, y, x + dx, y + dy)]
        if tp and (x, y) in tp: nb.append(tp[(x, y)])
        for n in nb:
            if n in dist or block(*n): continue
            dist[n] = d + 1; q.append(n)
    return dist

def structure(name, R):
    M = load(name, R); zone = M["zone"]
    sites = ["A", "B", "C"] if M["three"] else ["A", "B"]
    S, Dd = M["cells"]("AS"), M["cells"]("DS")
    # one-way teleporters: the end nearer the attacker spawn is the entrance
    d0 = bfs(M, S); tp = {}
    for a, b in M["tp_raw"]:
        a, b = tuple(a), tuple(b)
        i, o = (a, b) if d0.get(a, 1e9) <= d0.get(b, 1e9) else (b, a)
        tp[i] = o
    dS, dD = bfs(M, S, tp=tp), bfs(M, Dd, tp=tp)
    near = lambda dist, z: min(dist.get(c, 10 ** 9) for c in M["cells"](z))
    out = {"sites": sites, "note": M["note"], "atk": {}, "def": {}, "rot": {}, "entr": {}, "mid_to": [], "lanes": {}, "contact": {}}
    for s in sites:
        out["atk"][s] = near(dS, s); out["def"][s] = near(dD, s)
        ds = bfs(M, M["cells"](s), tp=tp)
        out["rot"][s] = round(sum(near(ds, o) for o in sites if o != s) / (len(sites) - 1), 1)
        # entrances: openings of the site reachable from the attacker spawn without the defender spawn or other sites
        other = {o for o in sites if o != s} | {"DS"}
        da = bfs(M, S, block=lambda x, y: zone[y][x] in other, tp=tp)
        sc = set(M["cells"](s))
        edge = {c for c in sc if any(M["ok"](c[0], c[1], c[0] + dx, c[1] + dy) and (c[0] + dx, c[1] + dy) not in sc and (c[0] + dx, c[1] + dy) in da for dx, dy in DIRS)}
        comp, seen = 0, set()
        for c in edge:
            if c in seen: continue
            comp += 1; st = [c]; seen.add(c)
            while st:
                x, y = st.pop()
                for dx, dy in DIRS:
                    n = (x + dx, y + dy)
                    if n in edge and n not in seen: seen.add(n); st.append(n)
        out["entr"][s] = comp
    mid = M["cells"]("Mid")
    if mid:
        for s in sites:
            blk = {o for o in sites if o != s} | {"DS", s[0] + "main"}
            dm = bfs(M, mid, block=lambda x, y: zone[y][x] in blk, tp=tp)
            if near(dm, s) < 10 ** 9: out["mid_to"].append(s)
    lanes = {s: s + "main" for s in sites}
    if mid: lanes["Mid"] = "Mid"
    for ln, z in lanes.items():
        lc = M["cells"](z)
        if not lc: continue
        target = ln if ln in sites else None
        # contact: the lane cell where the attacker and defender walking distances are closest to equal
        best = min(lc, key=lambda c: (abs(dS.get(c, 1e9) - dD.get(c, 1e9)), dS.get(c, 1e9)))
        route = (out["atk"][target] if target else max(dS.get(c, 0) for c in lc)) or 1
        out["lanes"][ln] = {"zone": z, "site": target, "len": max(dS.get(c, 0) for c in lc) - min(dS.get(c, 10 ** 9) for c in lc) + 1}
        out["contact"][ln] = round(dS.get(best, 0) / route, 2)
    return out

def main():
    R = json.load(open(os.path.join(ROOT, "tools", "raw", "vctmanage.json"), encoding="utf-8"))
    res = {m: structure(m, R) for m in R["maps"]}
    json.dump(res, open(os.path.join(ROOT, "tools", "raw", "map_structure.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for m, v in res.items(): print(m.ljust(9), "atk", v["atk"], "def", v["def"], "rot", v["rot"], "entr", v["entr"], "mid->", v["mid_to"], "contact", v["contact"])

if __name__ == "__main__":
    main()
