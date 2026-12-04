"""Fill in missing birthdates from Liquipedia (VALORANT wiki) and merge them into data/birthdates.json.

Liquipedia blocks requests from cloud/server IPs, so run this on your own computer:
    python3 tools/fetch_birthdates.py            (from the repository root, Python 3.8+, no packages needed)
Then rebuild ratings:   python3 tools/build_players.py
and commit data/birthdates.json and data/players.json.

It follows Liquipedia's API rules: a descriptive User-Agent, gzip, one request every 2.5 seconds, and up to 50 titles per request.
A player is only accepted when the page is not a disambiguation page. Pages for players with common names may need a manual
look; those are listed in tools/birthdates_review.txt with the team written on the Liquipedia page."""
import json, os, re, time, gzip, urllib.request, urllib.parse

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
API = "https://liquipedia.net/valorant/api.php"
UA = "VCTRosterSim/1.0 (fan-made, non-commercial stats tool; birthdate lookup)"
players = json.load(open(os.path.join(ROOT, "data", "players.json"), encoding="utf-8"))
births = json.load(open(os.path.join(ROOT, "data", "birthdates.json"), encoding="utf-8"))

def has(p): return any(k in births for k in (p["id"], p["name"], p["name"].lower()))
todo = {}
for p in players:
    if not has(p): todo.setdefault(p["name"], []).append(p)
names = sorted(todo)
print(len(names), "players without a birthdate")

def call(titles):
    q = {"action": "query", "format": "json", "prop": "revisions", "rvprop": "content", "rvslots": "main", "redirects": "1", "titles": "|".join(titles)}
    req = urllib.request.Request(API + "?" + urllib.parse.urlencode(q), headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    raw = urllib.request.urlopen(req, timeout=60).read()
    try: raw = gzip.decompress(raw)
    except OSError: pass
    return json.loads(raw)

def title(n): return n[:1].upper() + n[1:]
found, review = {}, []
for i in range(0, len(names), 50):
    chunk = names[i:i + 50]
    data = call([title(n) for n in chunk])["query"]
    back = {}
    for m in data.get("normalized", []) + data.get("redirects", []): back[m["to"]] = back.get(m["from"], m["from"])
    for pg in data.get("pages", {}).values():
        if "revisions" not in pg: continue
        text = pg["revisions"][0]["slots"]["main"]["*"]
        src = back.get(pg["title"], pg["title"])
        name = next((n for n in chunk if title(n) == src or n == src), None)
        if not name: continue
        if re.search(r"\{\{\s*(disambig|Disambiguation)", text, re.I): review.append(f"{name}\tdisambiguation page"); continue
        m = re.search(r"\|\s*birth_date\s*=\s*(\d{4})-(\d{1,2})-(\d{1,2})", text)
        team = (re.search(r"\|\s*team\s*=\s*([^\n|]*)", text) or [None, ""])[1].strip()
        if m:
            found[name] = [int(m.group(1)), int(m.group(2)), int(m.group(3))]
            review.append(f"{name}\t{m.group(1)}-{m.group(2)}-{m.group(3)}\tliquipedia team: {team}\tour team: {todo[name][0].get('team')}")
    print(f"{min(i + 50, len(names))}/{len(names)}  found so far {len(found)}", flush=True)
    time.sleep(2.5)

for name, b in found.items():
    for p in todo[name]: births[p["id"]] = b
json.dump(births, open(os.path.join(ROOT, "data", "birthdates.json"), "w", encoding="utf-8"), ensure_ascii=False)
open(os.path.join(ROOT, "tools", "birthdates_review.txt"), "w", encoding="utf-8").write("\n".join(review))
print("added", len(found), "birthdates; see tools/birthdates_review.txt")
