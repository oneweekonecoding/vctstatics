"""Download Liquipedia (VALORANT wiki) player data for every player on the site. Run it on your own computer:
Liquipedia blocks cloud/server IPs.

    python3 tools/fetch_liquipedia.py            (repository root, Python 3.8+, no packages)

Then commit tools/raw/liquipedia_raw.json and push; tools/merge_liquipedia.py cross-checks it against vlr.gg and merges
birthdates and team history (run by the maintainer or:  python3 tools/merge_liquipedia.py && sh tools/build_all.sh).

What it fetches, following the Liquipedia API terms of use (descriptive User-Agent, gzip, one query per 2 s, one parse
per 30 s, 50 titles per query):
  1. Page wikitext for every player name (50 per request, about 50 requests, 2 minutes). Disambiguation pages are
     followed to the player pages they list.
  2. For players on a VCT 2026 or 2027 roster whose infobox history is filled automatically ({{TeamHistoryAuto}}), the
     rendered infobox (action=parse, section 0), which holds the dated history. 30 s apart, about 1-2 hours.
     --all-history does this for every player (many hours); --no-history skips it.
Only the infobox part of each page is kept. Progress is cached in tools/lp_cache/, so a stopped run continues where it
left off. If Liquipedia answers with its rate-limit page the script stops and saves what it has; run it again later."""
import json, os, re, sys, time, gzip, hashlib, urllib.request, urllib.parse, urllib.error

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
API = "https://liquipedia.net/valorant/api.php"
UA = "VCTStatics/1.0 (https://github.com/oneweekonecoding/vctstatics; fan-made non-commercial stats site)"
CACHE = os.path.join(ROOT, "tools", "lp_cache")
OUT = os.path.join(ROOT, "tools", "raw", "liquipedia_raw.json")
os.makedirs(CACHE, exist_ok=True)
_last = {"query": 0.0, "parse": 0.0}
GAP = {"query": 2.1, "parse": 31.0}

class RateLimited(Exception): pass

def call(params, kind="query"):
    q = dict(params, format="json")
    url = API + "?" + urllib.parse.urlencode(q)
    fn = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest() + ".json")
    if os.path.exists(fn):
        return json.load(open(fn, encoding="utf-8"))
    wait = GAP[kind] - (time.time() - _last[kind])
    if wait > 0: time.sleep(wait)
    _last[kind] = time.time()
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    try:
        raw = urllib.request.urlopen(req, timeout=60).read()
    except urllib.error.HTTPError as e:
        if e.code == 429: raise RateLimited()
        raise
    try: raw = gzip.decompress(raw)
    except OSError: pass
    txt = raw.decode("utf-8", "replace")
    if txt.lstrip().startswith("<"):                        # HTML instead of JSON: the rate-limit page
        raise RateLimited()
    data = json.loads(txt)
    json.dump(data, open(fn, "w", encoding="utf-8"), ensure_ascii=False)
    return data

def infobox(text):
    """the {{Infobox player ...}} block, by brace matching"""
    i = text.lower().find("{{infobox player")
    if i < 0: return None
    depth, j = 0, i
    while j < len(text) - 1:
        two = text[j:j + 2]
        if two == "{{": depth += 1; j += 2; continue
        if two == "}}":
            depth -= 1; j += 2
            if depth == 0: return text[i:j]
            continue
        j += 1
    return text[i:i + 8000]

def title_of(name): return name[:1].upper() + name[1:]
DISAMBIG = re.compile(r"\{\{\s*(disambig|disambiguation|dab)\b", re.I)

def fetch_wikitext(titles, pages, asked_for):
    for k in range(0, len(titles), 50):
        chunk = titles[k:k + 50]
        d = call({"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main", "redirects": "1", "titles": "|".join(chunk)})
        q = d.get("query", {})
        back = {}
        for m in q.get("normalized", []): back[m["to"]] = m["from"]
        for m in q.get("redirects", []): back[m["to"]] = back.get(m["from"], m["from"])
        for pg in q.get("pages", {}).values():
            t = pg.get("title"); src = back.get(t, t)
            if "missing" in pg or "revisions" not in pg:
                pages.setdefault(src, {"missing": True}); continue
            text = pg["revisions"][0]["slots"]["main"].get("*", "")
            entry = {"infobox": infobox(text), "requested": asked_for.get(src, src)}
            if DISAMBIG.search(text) or (entry["infobox"] is None and "may refer to" in text):
                entry["disambig"] = True
                entry["links"] = sorted(set(l.split("|")[0].strip() for l in re.findall(r"\[\[([^\]]+)\]\]", text) if "(" in l and ":" not in l.split("|")[0]))
            pages[t] = entry
            if src != t: pages[t]["redirect_from"] = src
        print(f"  wikitext {min(k + 50, len(titles))}/{len(titles)}", flush=True)

def main():
    args = set(sys.argv[1:])
    players = json.load(open(os.path.join(ROOT, "data", "players.json"), encoding="utf-8"))
    out = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {"pages": {}, "html": {}}
    pages, html = out["pages"], out["html"]
    names = sorted({p["name"] for p in players})
    asked = {title_of(n): n for n in names}
    try:
        todo = [t for t in asked if t not in pages and not any(v.get("redirect_from") == t for v in pages.values())]
        print(len(names), "player names,", len(todo), "to fetch", flush=True)
        fetch_wikitext(todo, pages, asked)
        cand = sorted({l for v in list(pages.values()) if v.get("disambig") for l in v.get("links", [])} - set(pages))
        if cand:
            print(len(cand), "pages listed on disambiguation pages", flush=True)
            fetch_wikitext(cand, pages, {c: c for c in cand})
        if "--no-history" not in args:
            vct = set()
            for t in json.load(open(os.path.join(ROOT, "data", "teams.json"), encoding="utf-8")): vct.update(x for x in t["roster"] if x)
            for L in json.load(open(os.path.join(ROOT, "data", "league2027.json"), encoding="utf-8"))["leagues"]:
                for t in L["teams"]: vct.update(x for x in t["roster"] + t.get("subs", []) if x)
            vnames = {p["name"].lower() for p in players if p["id"] in vct}
            need = [t for t, v in pages.items() if v.get("infobox") and not re.search(r"\{\{\s*TH\s*\|", v["infobox"])
                    and ("--all-history" in args or (v.get("requested") or t).lower() in vnames or t.split(" (")[0].lower() in vnames)]
            need = [t for t in need if t not in html]
            print(len(need), "rendered infoboxes to fetch (30 s each, about", round(len(need) * 31 / 60), "min)", flush=True)
            for n, t in enumerate(need):
                d = call({"action": "parse", "page": t, "prop": "text", "section": "0", "disabletoc": "1"}, "parse")
                h = d.get("parse", {}).get("text", {}).get("*", "")
                i = h.find("History")
                html[t] = h[max(0, i - 200): i + 25000] if i >= 0 else ""
                if n % 10 == 9:
                    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False); print(f"  history {n + 1}/{len(need)}", flush=True)
    except RateLimited:
        print("Liquipedia answered with its rate-limit page. Progress saved; run again later (hours, not minutes).")
    except KeyboardInterrupt:
        print("stopped; progress saved")
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print("saved", OUT, "pages", len(pages), "rendered histories", len(html))
    print("next: git add tools/raw/liquipedia_raw.json && git commit -m 'Liquipedia data' && git push")

if __name__ == "__main__":
    main()
