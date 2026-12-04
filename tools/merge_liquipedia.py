"""Cross-check Liquipedia pages (tools/raw/liquipedia_raw.json, from fetch_liquipedia.py) against vlr.gg and merge.

Which page belongs to which player: candidates are the page with the player's name and the pages listed on its
disambiguation page. A candidate counts as the same person only if its team history shares a team with the player's
vlr.gg team history (names compared without "Esports", "Gaming", case and punctuation) or its infobox team is the
player's current vlr.gg team. The candidate with most shared teams wins.

Outputs
  data/birthdates.json         birthdates from verified pages are added; existing values that disagree are kept and listed
  tools/raw/lp_parsed.json     {player id: {title, verified, shared, birth, country, name, history: [[team, start, end, role]]}}
                               read by build_careers.py to add exact dates to the career list
  tools/liquipedia_review.txt  unverified pages, birthdate conflicts, career date conflicts over 45 days"""
import json, os, re, sys, html as H
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from career_util import norm_team, months
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RAW = lambda f: os.path.join(ROOT, "tools", "raw", f)
D = lambda f: os.path.join(ROOT, "data", f)

def field(box, key):
    m = re.search(r"\|\s*" + key + r"\s*=\s*([^\n|}]*)", box)
    return m.group(1).strip() if m and m.group(1).strip() else None

def date_of(s):
    """2001-05-05, 2001-05-??, 2001-05-xx, {{birth date and age|2001|5|5}} -> (y, m, d) with None for unknown parts"""
    if not s: return None
    m = re.search(r"(\d{4})\s*[-|]\s*(\d{1,2}|\?\?|xx)\s*[-|]\s*(\d{1,2}|\?\?|xx)", s)
    if not m: return None
    g = lambda x: int(x) if x.isdigit() else None
    return (int(m.group(1)), g(m.group(2)), g(m.group(3)))

DATE = r"(\d{4}-(?:\d{2}|\?\?|xx)-(?:\d{2}|\?\?|xx)|\d{4}-\d{2}|\d{4})"
def iso(s):
    if not s or s.lower().startswith("present"): return None
    s = s.replace("??", "xx"); y = s[:4]; m = s[5:7] if len(s) >= 7 and s[5:7].isdigit() else None; d = s[8:10] if len(s) >= 10 and s[8:10].isdigit() else None
    return y + ("-" + m if m else "") + ("-" + d if m and d else "")

def history_wikitext(box):
    out = []
    for t in re.findall(r"\{\{\s*(?:TH|TeamHistory)\s*\|([^{}]*(?:\{\{[^{}]*\}\}[^{}]*)*)\}\}", box, re.I):
        parts = [x.strip() for x in t.split("|")]
        ds = re.findall(DATE + r"|(Present)", " ".join(parts), re.I)
        flat = [a or b for a, b in ds]
        team = next((re.sub(r"\[\[|\]\]", "", x).split("|")[0] for x in parts if x and "=" not in x and not re.fullmatch(r"[\s\-—–]*" + DATE + r"?(\s*[\-—–]\s*(" + DATE + r"|Present))?[\s\-—–]*", x, re.I)), None)
        role = next((x.split("=", 1)[1].strip() for x in parts if x.lower().startswith(("role=", "pos="))), "")
        if team and flat:
            out.append([team, iso(flat[0]), iso(flat[1]) if len(flat) > 1 else None, role])
    return out

def history_html(h):
    out = []
    for m in re.finditer(DATE + r"\s*(?:&#160;)?\s*[—–-]\s*(?:&#160;)?\s*(" + DATE + r"|Present)", h):
        seg = h[m.end(): m.end() + 1500]
        t = re.search(r'title="([^"]+)"', seg)
        if not t: continue
        team = H.unescape(t.group(1)).split(" (")[0]
        stop = seg.find("</tr>"); row = seg[: stop if stop > 0 else 600]
        role = re.search(r"\((Stand-?in|Loan|Inactive|Substitute|Coach|Head Coach|Assistant Coach|Analyst|Trial)\)", row, re.I)
        out.append([team, iso(m.group(1)), iso(m.group(2)), role.group(1) if role else ""])
    return out

def main():
    if not os.path.exists(RAW("liquipedia_raw.json")):
        print("tools/raw/liquipedia_raw.json not found: run tools/fetch_liquipedia.py on your own computer first"); return
    raw = json.load(open(RAW("liquipedia_raw.json"), encoding="utf-8"))
    pages, htm = raw["pages"], raw.get("html", {})
    players = json.load(open(D("players.json"), encoding="utf-8"))
    car = json.load(open(D("careers.json"), encoding="utf-8"))
    births = json.load(open(D("birthdates.json"), encoding="utf-8"))
    by_req = defaultdict(list)
    for t, v in pages.items():
        if v.get("missing"): continue
        for k in {t, t.split(" (")[0], v.get("requested") or "", v.get("redirect_from") or ""}:
            if k: by_req[k.lower()].append(t)
    parsed, review = {}, []
    stats = defaultdict(int)
    for p in players:
        pid, name = p["id"], p["name"]
        cands = []
        for t in dict.fromkeys(by_req.get(name.lower(), [])):
            v = pages[t]
            if v.get("disambig"): cands += [l for l in v.get("links", []) if l in pages and pages[l].get("infobox")]
            elif v.get("infobox"): cands.append(t)
        cands = list(dict.fromkeys(cands))
        if not cands: stats["no_page"] += 1; continue
        vteams = [x for x in (car.get(pid) or {}).get("teams", []) if "vlr" in x[6]]          # vlr.gg entries only
        vt = {norm_team(x[0]) for x in vteams} - {""}
        cur = {norm_team(x[0]) for x in vteams if x[5]} - {""}
        best = None
        for t in cands:
            box = pages[t]["infobox"]
            hist = history_wikitext(box) or history_html(htm.get(t, ""))
            lt = {norm_team(h[0]) for h in hist} | ({norm_team(field(box, "team"))} if field(box, "team") else set())
            shared = len(vt & lt) + (1 if cur & lt else 0)
            if best is None or shared > best[1]: best = (t, shared, box, hist)
        t, shared, box, hist = best
        verified = shared > 0
        b = date_of(field(box, "birth_date") or field(box, "birth"))
        rec = {"title": t, "verified": verified, "shared": shared, "birth": b, "country": field(box, "country"), "name": field(box, "romanized_name") or field(box, "name"), "history": hist}
        parsed[pid] = rec; stats["verified" if verified else "unverified"] += 1
        if not verified:
            review.append(f"UNVERIFIED\t{pid}\tliquipedia: {t}\tno shared team (vlr: {', '.join(sorted(vt)) or '-'})"); continue
        if b and b[1] and b[2]:
            old = births.get(pid) or (None if "@" in pid else births.get(name) or births.get(name.lower()))
            if old and list(old[:3]) != [b[0], b[1], b[2]]:
                stats["birth_conflict"] += 1; review.append(f"BIRTH\t{pid}\tkept {old[:3]}\tliquipedia {b}")
            elif not old:
                births[pid] = [b[0], b[1], b[2]]; stats["birth_added"] += 1
            else: stats["birth_confirmed"] += 1
        elif b: stats["birth_partial"] += 1
        # date conflicts with vlr for the same team (vlr has month precision)
        vl = [{"team": x[0], "start": x[2]} for x in vteams]
        for team, st, en, role in hist:
            same = [v for v in vl if norm_team(v["team"]) == norm_team(team) and v["start"] and st]
            if same and min(abs(months(v["start"]) - months(st)) for v in same) > 1:
                v = min(same, key=lambda v: abs(months(v["start"]) - months(st)))
                stats["date_conflict"] += 1; review.append(f"DATES\t{pid}\t{team}\tvlr from {v['start']}\tliquipedia {st} - {en or 'present'}")
    json.dump(parsed, open(RAW("lp_parsed.json"), "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(births, open(D("birthdates.json"), "w", encoding="utf-8"), ensure_ascii=False)
    open(os.path.join(ROOT, "tools", "liquipedia_review.txt"), "w", encoding="utf-8").write("\n".join(review))
    print(json.dumps(dict(stats), ensure_ascii=False))

if __name__ == "__main__":
    main()
