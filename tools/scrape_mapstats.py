"""Per-map player stats from vlr.gg/stats (tier VCT and VCL, 2025 and 2026, 2026 map pool + all maps).
Output: tools/raw/mapstats.json"""
import re, json, os, vlr_fetch as V
MAPS = {"all": None, "Bind": 1, "Haven": 2, "Lotus": 11, "Sunset": 12, "Abyss": 13, "Corrode": 14, "Summit": 16}
COLS = ["maps", "rnd", "rating", "acs", "kd", "kast", "adr", "kpr", "apr", "fkfd", "hsp"]
def num(s):
    s = s.strip().rstrip("%")
    try: return float(s)
    except: return None
def parse(h):
    i = h.find("<table"); t = h[i:h.find("</table>", i)]
    out = []
    for r in re.findall(r"<tr[^>]*>(.*?)</tr>", t, re.S)[1:]:
        m = re.search(r'href="/player/(\d+)/[^"]*"', r)
        if not m: continue
        name = re.search(r'st-pl-name[^>]*>\s*([^<]*?)\s*<', r).group(1)
        cc = re.search(r'st-pl-country[^>]*>\s*([^<]*?)\s*<', r)
        d = {"vid": int(m.group(1)), "name": name, "cc": cc.group(1) if cc else ""}
        for c in COLS:
            mm = re.search(r'data-col="' + c + r'"[^>]*>\s*([^<]*?)\s*<', r)
            d[c] = num(mm.group(1)) if mm else None
        ag = re.findall(r'agents/([a-z0-9]+)\.png">\s*<span class="st-agent-n">(\d+)%', r)
        d["ag"] = [[a, int(p)] for a, p in ag]
        out.append(d)
    return out
def main():
  rows = []
  for span in ["2026", "2025"]:
      for tier in ["vct+vcl"]:
          for mname, mid in MAPS.items():
              page = 1
              while True:
                  url = f"https://www.vlr.gg/stats?tier%5B%5D=vct&tier%5B%5D=vcl&span={span}&side=all&min_rounds={60 if mid else 150}&min_rating=0" + (f"&map_id%5B%5D={mid}" if mid else "") + f"&sort=rating&dir=desc&page={page}"
                  got = parse(V.get(url))
                  for g in got: g.update(span=int(span), tier=tier, map=mname)
                  rows += got
                  if len(got) < 100 or page > 120: break
                  page += 1
              print(span, tier, mname, "pages", page, "rows", len(rows), flush=True)
  os.makedirs(os.path.join(os.path.dirname(__file__), "raw"), exist_ok=True)
  json.dump(rows, open(os.path.join(os.path.dirname(__file__), "raw", "mapstats.json"), "w"))
  print("done", len(rows))

if __name__ == "__main__":
    main()
