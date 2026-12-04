"""Polite vlr.gg fetcher with on-disk cache (tools/cache). 1.2s between network requests."""
import os, time, hashlib, urllib.request, http.cookiejar
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
CACHE = os.path.join(os.path.dirname(__file__), "cache")
os.makedirs(CACHE, exist_ok=True)
_cj = http.cookiejar.CookieJar()
_op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_cj))
_last = [0.0]
def get(url, retries=3):
    fn = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest() + ".html")
    if os.path.exists(fn):
        return open(fn, encoding="utf-8").read()
    for a in range(retries):
        wait = 1.2 - (time.time() - _last[0])
        if wait > 0: time.sleep(wait)
        _last[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en"})
            resp = _op.open(req, timeout=40)
            if resp.geturl().split("?")[0].rstrip("/") != url.split("?")[0].rstrip("/") or ("?" in url and "?" not in resp.geturl()):
                # first visit redirects (cookie set) and drops the query: fetch again with the cookie
                resp.read(); time.sleep(1.2); resp = _op.open(urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en"}), timeout=40)
                if "?" in url and "?" not in resp.geturl(): raise RuntimeError("redirected without query: " + resp.geturl())
            h = resp.read().decode("utf-8", "replace")
            open(fn, "w", encoding="utf-8").write(h)
            return h
        except Exception as e:
            print("  retry", a, url, e); time.sleep(3 * (a + 1))
    raise RuntimeError("failed " + url)
