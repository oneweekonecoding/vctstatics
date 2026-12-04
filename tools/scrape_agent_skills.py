"""Agent abilities from the official Korean agent pages (playvalorant.com/ko-kr/agents/<slug>/).

Output tools/raw/agent_skills_raw.json  {agent en name: {"url", "abilities": [{"name", "desc"}]}}  in page order; the last one
is the ultimate. tools/build_agent_skills.py turns the descriptions into utility tags for the engine."""
import json, os, re, time, hashlib, urllib.request
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, "tools", "cache"); os.makedirs(CACHE, exist_ok=True)
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
SLUG = {"Kayo": "kay-o"}

def get(url):
    fn = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest() + ".html")
    if os.path.exists(fn): return open(fn, encoding="utf-8").read()
    time.sleep(1.5)
    h = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ko"}), timeout=40).read().decode("utf-8", "replace")
    open(fn, "w", encoding="utf-8").write(h); return h

def strip(s): return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s or "")).strip()

def abilities(h):
    d = json.loads(re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', h, re.S).group(1))
    found = []
    def walk(o):
        if isinstance(o, dict):
            if (o.get("header") or {}).get("title") in ("특수 스킬", "ABILITIES", "Abilities") and isinstance(o.get("groups"), list):
                found.append([{"name": g["content"]["title"], "desc": strip(g["content"]["description"]["body"])} for g in o["groups"] if g.get("content")])
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(d)
    return found[0] if found else []

def main():
    agents = json.load(open(os.path.join(ROOT, "data", "agents.json"), encoding="utf-8"))
    out = {}
    for a in agents:
        url = "https://playvalorant.com/ko-kr/agents/%s/" % SLUG.get(a["en"], a["en"].lower())
        try: ab = abilities(get(url))
        except Exception as e: print("failed", a["en"], e); ab = []
        out[a["en"]] = {"url": url, "abilities": ab}
        print(a["en"], len(ab), flush=True)
    json.dump(out, open(os.path.join(ROOT, "tools", "raw", "agent_skills_raw.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
