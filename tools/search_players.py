"""Find vlr.gg ids for site players whose name did not match any vlr event row (tools/raw/no_vlr_id.json, from
build_careers.py) with vlr.gg player search, then read their player pages for team history.
A result is accepted only when its name equals the player's name (case-insensitive); with several, the one whose page
lists the player's 2026 team. Output tools/raw/careers_search.json {"_vid": {player id: vlr id}, vlr id: {cur, past}}."""
import json, os, re, html, urllib.parse
import vlr_fetch as V
from scrape_careers import parse
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RAW = lambda f: os.path.join(ROOT, "tools", "raw", f)
players = {p["id"]: p for p in json.load(open(os.path.join(ROOT, "data", "players.json"), encoding="utf-8"))}
miss = json.load(open(RAW("no_vlr_id.json")))
out = {"_vid": {}}
for n, pid in enumerate(miss):
    p = players[pid]; q = p["name"]
    try: h = V.get("https://www.vlr.gg/search/?q=" + urllib.parse.quote_plus(q) + "&type=players")
    except RuntimeError as ex: print(n, q, "search failed", ex, flush=True); continue
    hits = [(vid, html.unescape(re.sub(r"\s+", " ", t)).strip()) for vid, t in re.findall(r'href="/search/r/player/(\d+)/idx".*?<div class="search-item-title">\s*(.*?)\s*</div>', h, re.S)]
    hits = [v for v, t in hits if t.lower() == q.lower()]
    best = None
    for vid in hits[:4]:
        car = parse(V.get(f"https://www.vlr.gg/player/{vid}"))
        names = " ".join(t[0] for t in car["cur"] + car["past"]).lower()
        if best is None or (p.get("team") and p["team"].lower() in names): best = (vid, car)
        if p.get("team") and p["team"].lower() in names: break
    if best: out["_vid"][pid] = int(best[0]); out[best[0]] = best[1]
    print(n, q, best[0] if best else "-", flush=True)
json.dump(out, open(RAW("careers_search.json"), "w"), ensure_ascii=False)
print("found", len(out["_vid"]), "of", len(miss))
