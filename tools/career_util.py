"""Career entries from vlr.gg player pages and Liquipedia infoboxes, in one form:
   {"team", "role", "start", "end", "inactive", "cur", "src"}  dates as "YYYY", "YYYY-MM" or "YYYY-MM-DD", end None = still there."""
import re, html as H
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
ROLE_KO = {"stand-in": "대체 선수", "standin": "대체 선수", "trial": "트라이얼", "loan": "임대", "coach": "코치", "head coach": "감독",
           "assistant coach": "코치", "manager": "매니저", "analyst": "분석가", "performance coach": "퍼포먼스 코치", "substitute": "후보", "inactive": "비활성"}

def norm_team(s):
    s = H.unescape(s or "").lower()
    s = re.sub(r"\b(e-?sports?|gaming|team|club|gg)\b", " ", s)
    return re.sub(r"[^a-z0-9]", "", s)

def _ym(txt):
    m = re.search(r"(" + "|".join(MONTHS) + r")\s+(\d{4})", (txt or "").lower())
    return "%s-%02d" % (m.group(2), MONTHS.index(m.group(1)) + 1) if m else None

def from_vlr(t):
    """[team, note, dates, current] from scrape_careers.py"""
    team, note, dates, cur = t[0], (t[1] or ""), (t[2] or ""), bool(t[3])
    inact = _ym(re.search(r"inactive from (\w+ \d{4})", (note + " " + dates).lower()).group(1)) if re.search(r"inactive from \w+ \d{4}", (note + " " + dates).lower()) else None
    role = re.sub(r"inactive from \w+ \d{4}", "", note, flags=re.I).strip().lower()
    d = re.sub(r"inactive from \w+ \d{4}", "", dates, flags=re.I).strip()
    start = end = None
    if "–" in d or " - " in d:
        a, b = re.split(r"\s*[–-]\s*", d, 1); start, end = _ym(a), _ym(b)
    elif d.lower().startswith("joined"): start = _ym(d)
    elif d.lower().startswith("left"): end = _ym(d)
    return {"team": team, "role": role, "start": start, "end": end, "inactive": inact, "cur": cur, "src": "vlr"}

def months(s):
    if not s: return None
    return int(s[:4]) * 12 + (int(s[5:7]) - 1 if len(s) >= 7 else 6)

def merge(vlr, lp):
    """vlr entries + Liquipedia [[team, start, end, role]]: same team with start dates within 2 months (or a vlr entry
    without dates) -> one entry with Liquipedia's exact dates, src "vlr+lp"; the rest stay with their own source."""
    out = [dict(e) for e in vlr]; used = set()
    for team, s, e, role in lp:
        k = norm_team(team); best = None
        for i, v in enumerate(out):
            if i in used or norm_team(v["team"]) != k: continue
            gap = abs(months(v["start"]) - months(s)) if v["start"] and s else (0 if not v["start"] else 99)
            if gap <= 2 and (best is None or gap < best[1]): best = (i, gap)
        if best:
            v = out[best[0]]; used.add(best[0])
            v["conflict"] = bool(v["start"] and s and abs(months(v["start"]) - months(s)) > 1)
            v.update(start=s or v["start"], end=e if (e or not v["end"]) else v["end"], src="vlr+lp")
            if role and not v["role"]: v["role"] = role.lower()
        else:
            out.append({"team": team, "role": (role or "").lower(), "start": s, "end": e, "inactive": None, "cur": False, "src": "lp"})
            used.add(len(out) - 1)
    return out

def order(entries):
    """current first, then newest start; undated entries keep their place after dated ones"""
    dated = [e for e in entries if e["start"] or e["end"]]; undated = [e for e in entries if not (e["start"] or e["end"])]
    dated.sort(key=lambda e: (not e["cur"], -(months(e["start"]) or months(e["end"]) or 0)))
    return dated + undated
