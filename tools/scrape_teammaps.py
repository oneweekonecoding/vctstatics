"""Per-map match history of every 2027 Kickoff team from vlr.gg team stats pages.
Output: tools/raw/teammaps.json  {team_key: {"vlr": id, "name": ..., "games": [{date, map, opp, rw, rl, atk:[w,l], def:[w,l]}]}}"""
import re, json, os, html, vlr_fetch as V
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
L = json.load(open(os.path.join(ROOT, "data", "league2027.json"), encoding="utf-8"))
def norm(s): return re.sub(r"[^a-z0-9]", "", html.unescape(s).lower().replace("ü", "u").replace("á", "a"))
def parse(h):
    i = h.find("<table"); t = h[i:h.find("</table>", i)]
    games, cur = [], None
    for r in re.findall(r"<tr[^>]*>(.*?)</tr>", t, re.S):
        m = re.search(r"^\s*<td[^>]*>\s*<div[^>]*>\s*([A-Za-z]+)\s*\((\d+)\)", r, re.S) or re.search(r">\s*([A-Z][a-z]+)\s*\((\d+)\)\s*<", r)
        if m and 'class="game"' not in r: cur = m.group(1); continue
        g = re.search(r'class="game".*?<div>\s*(\d{4}/\d{1,2}/\d{1,2})\s*</div>.*?class="text-of">\s*([^<]*?)\s*</div>.*?game-score">\s*(\d+)/(\d+)\s*<(.*?)game-event-name', r, re.S)
        if not g or not cur: continue
        halves = re.findall(r'game-half-label mod-(atk|def)[^"]*">\s*\w+\s*</div>\s*<div>\s*(\d+)/(\d+)', g.group(5))
        side = {"atk": [0, 0], "def": [0, 0]}
        for sd, w, l in halves: side[sd][0] += int(w); side[sd][1] += int(l)
        games.append(dict(date=g.group(1), map=cur, opp=html.unescape(g.group(2)), rw=int(g.group(3)), rl=int(g.group(4)), atk=side["atk"], **{"def": side["def"]}))
    return games
ALIAS = {"KRÜ Visa": ("2355", "kr-esports"), "Weibo Gaming": ("1224", "weibo-gaming")}
def main():
  out = {}
  for ev in L["leagues"]:
      h = V.get(f"https://www.vlr.gg/event/{ev['vlr']}/")
      links = {norm(n): (tid, slug) for tid, slug, n in re.findall(r'href="/team/(\d+)/([^"]+)"[^>]*>\s*([^<]+?)\s*<', h)}
      for t in ev["teams"]:
          if t["tbd"]: continue
          hit = ALIAS.get(t["name"]) or links.get(norm(t["name"])) or next((v for k, v in links.items() if k.startswith(norm(t["name"])[:5])), None)
          if not hit: print("no vlr link for", t["name"]); continue
          tid, slug = hit
          games = parse(V.get(f"https://www.vlr.gg/team/stats/{tid}/{slug}/"))
          out[t["key"]] = {"vlr": int(tid), "name": t["name"], "games": games}
          print(t["name"], tid, "games", len(games), flush=True)
  json.dump(out, open(os.path.join(ROOT, "tools", "raw", "teammaps.json"), "w"), ensure_ascii=False)
  print("done", len(out))

if __name__ == "__main__":
    main()
