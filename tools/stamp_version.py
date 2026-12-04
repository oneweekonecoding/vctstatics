"""Stamp a version into index.html (css, js and data file links) so browsers fetch the new files after an update
instead of a cached old copy. Run after changing js, css or data (build_all.sh runs it last)."""
import os, re, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
f = os.path.join(ROOT, "index.html")
s = open(f, encoding="utf-8").read()
v = time.strftime("%Y%m%d%H%M%S")
s = re.sub(r'(\.(?:css|js))\?v=[0-9A-Za-z]*', r'\1?v=' + v, s)
s = re.sub(r'window\.VCT_VER = "[^"]*"', 'window.VCT_VER = "' + v + '"', s)
open(f, "w", encoding="utf-8").write(s)
print("version", v)
