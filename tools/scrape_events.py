"""Per-event player stats with team, plus each team's map record at that event (vlr.gg).
Output: tools/raw/events.json  [{ev, slug, year, tier, vid, name, tag, team, maps, rnd, rating, ..., tw, tl}]"""
import re, json, os, vlr_fetch as V
from scrape_mapstats import parse as parse_stats

def listing():
    seen = {}
    for tier, pages in [(60, 4), (61, 24)]:
        for page in range(1, pages + 1):
            h = V.get(f"https://www.vlr.gg/events/?tier={tier}&page={page}")
            for i, s in re.findall(r'href="/event/(\d+)/([^"]+)"', h):
                seen.setdefault(i, (s, tier))
    return seen
INC = re.compile(r"(vct-202[3-6]-.*(kickoff|stage-[12]|ascension|threshold)$|champions-tour-202[34]-.*(kickoff|stage-[12]|league|masters-.*|lock-in.*)$|valorant-(champions|masters)-.*202[3-6]$|^challengers-(league-)?202[4-6]-.*|^china-(national-tournament|evolution-series)-202[4-6].*)")
EXC = re.compile(r"qualifier|open|relegation|promotion|up-and-down|showdown|last-chance|2027")

def initials(name): return "".join(w[0] for w in re.findall(r"[A-Za-z0-9]+", name)).upper()
def tag_match(tag, names):
    t = re.sub(r"[^A-Z0-9]", "", tag.upper()); best, bs = None, 0
    if not t: return None
    for n in names:
        variants = {n, re.sub(r"^(team|the)\s+", "", n, flags=re.I), re.sub(r"\s+(esports?|gaming|e-sports|club|academy)$", "", n, flags=re.I)}
        for v in variants:
            u = re.sub(r"[^A-Z0-9]", "", v.upper()); ini = initials(v); sc = 0
            if not u: continue
            if ini == t: sc = 5
            elif u.startswith(t): sc = 4
            elif len(ini) > 1 and (ini.startswith(t) or t.startswith(ini)): sc = 3
            else:
                it = iter(u)
                if u[0] == t[0] and all(c in it for c in t): sc = 2
            if sc > bs: best, bs = n, sc
    return best if bs >= 2 else None

def team_records(eid, slug):
    h = V.get(f"https://www.vlr.gg/event/matches/{eid}/{slug}/?series_id=all")
    rec = {}
    for body in re.findall(r'class="wf-module-item match-item[^"]*"(.*?)</a>', h, re.S):
        teams = [re.sub(r"\s+", " ", x).strip() for x in re.findall(r'<div class="text-of">\s*(?:<span[^>]*>\s*</span>)?\s*([^<]+?)\s*</div>', body.split('match-item-eta')[0], re.S)]
        sc = re.findall(r'class="match-item-vs-team-score[^"]*">\s*(\d+)\s*<', body)
        if len(teams) == 2 and len(sc) == 2:
            a, b = int(sc[0]), int(sc[1])
            for n, w, l in ((teams[0], a, b), (teams[1], b, a)):
                r = rec.setdefault(n, [0, 0]); r[0] += w; r[1] += l
    return rec

def year_of(slug):
    m = re.search(r"202[3-6]", slug); return int(m.group(0)) if m else None

if __name__ == "__main__":
    evs = {i: v for i, v in listing().items() if INC.search(v[0]) and not EXC.search(v[0])}
    print("events", len(evs), flush=True)
    out = []
    for eid, (slug, tier) in sorted(evs.items(), key=lambda x: int(x[0])):
        rec = team_records(eid, slug)
        rows = []; page = 1
        while True:
            got = parse_stats(V.get(f"https://www.vlr.gg/event/stats/{eid}/{slug}?min_rounds=0&page={page}"))
            rows += got
            if len(got) < 100: break
            page += 1
        names = list(rec); nomatch = set()
        for r in rows:
            team = tag_match(r["cc"], names) if r["cc"] else None
            if not team: nomatch.add(r["cc"])
            w, l = rec.get(team, [None, None])
            r.update(ev=int(eid), slug=slug, year=year_of(slug), tier=1 if tier == 60 and "ascension" not in slug else 2, tag=r.pop("cc"), team=team, tw=w, tl=l)
            out.append(r)
        print(eid, slug, "players", len(rows), "teams", len(rec), "unmatched tags", sorted(nomatch), flush=True)
    json.dump(out, open(os.path.join(os.path.dirname(__file__), "raw", "events.json"), "w"))
    print("done", len(out))
