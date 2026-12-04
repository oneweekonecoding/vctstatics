"""Team history of every player in tools/raw/events.json from vlr.gg player pages (Current Teams / Past Teams).
Output tools/raw/careers.json {vid: {"cur": [[team, note, dates]], "past": [[team, note, dates]]}}. Resumable: players
already in the output are skipped; pages are cached in tools/cache."""
import json, os, re, html
import vlr_fetch as V
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "tools", "raw", "careers.json")

def section(h, title, stop):
    i = h.find(title)
    if i < 0: return []
    j = min([k for k in (h.find(s, i + len(title)) for s in stop) if k > 0] or [len(h)])
    rows = []
    for href, body in re.findall(r'<a class="wf-module-item[^"]*" href="(/team/\d+/[^"]+)"[^>]*>(.*?)</a>', h[i:j], re.S):
        txt = [html.unescape(re.sub(r"\s+", " ", t)).strip() for t in re.split(r"<[^>]+>", body)]
        txt = [t for t in txt if t]
        if not txt: continue
        name = txt[0]; rest = txt[1:]
        dates = next((t for t in rest if re.search(r"(19|20)\d\d|present|joined", t, re.I)), "")
        notes = " ".join(t for t in rest if t != dates)
        rows.append([name, notes, dates])
    return rows

def parse(h):
    return {"cur": section(h, "Current Teams", ["Past Teams", "Event Placements", "Agents"]),
            "past": section(h, "Past Teams", ["Event Placements", "Agents", "Total Winnings", "wf-sidebar"])}

if __name__ == "__main__":
    E = json.load(open(os.path.join(ROOT, "tools", "raw", "events.json"), encoding="utf-8"))
    names = {p["name"].lower() for p in json.load(open(os.path.join(ROOT, "data", "players.json"), encoding="utf-8"))}
    vids = sorted({e["vid"] for e in E if e["name"].lower() in names})   # players in the site DB only
    out = json.load(open(OUT)) if os.path.exists(OUT) else {}
    print("players", len(vids), "done", len(out), flush=True)
    for n, v in enumerate(vids):
        if str(v) in out: continue
        try: out[str(v)] = parse(V.get(f"https://www.vlr.gg/player/{v}"))
        except Exception as ex: print("fail", v, ex, flush=True); continue
        if n % 100 == 0:
            json.dump(out, open(OUT, "w"), ensure_ascii=False); print(n, flush=True)
    json.dump(out, open(OUT, "w"), ensure_ascii=False); print("done", len(out), flush=True)
