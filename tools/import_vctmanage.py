"""Import reference data from VCT MANAGE 2.0 (the site owner's own game, a single index.html) into tools/raw/vctmanage.json:

  maps    MAPGEN: 48x48 layout grids traced from the minimaps (zones: a/b/c sites, 1/2/3 mains, m mid, S attacker
          spawn, D defender spawn, # other floor), walls (w: bit1 wall to the right, bit2 wall below), Bind's one-way
          teleporters (tp), number of sites (n) and a note. The grids store sites mirrored (A where B, or C, really is);
          map_structure.py swaps them back the same way the game does.
  skills  SKD: each agent's C/Q/E/X ability with one type (smoke, flash, info, ...)
  stg1    STG1: league and team per year 2024-2026 by player

    python3 tools/import_vctmanage.py path/to/index.html"""
import json, os, re, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

def obj(t, name):
    i = t.find("const %s=" % name)
    if i < 0: i = t.find("const %s =" % name)
    i = t.find("=", i) + 1
    while t[i] in " \n": i += 1
    if t[i] == "{" and name == "SKD":                         # JS object literal with bare keys
        j, d = i, 0
        while True:
            if t[j] == "{": d += 1
            elif t[j] == "}":
                d -= 1
                if d == 0: break
            j += 1
        s = re.sub(r"([{,]\s*)([A-Za-z]\w*)\s*:", r'\1"\2":', t[i:j + 1])
        return json.loads(s)
    return json.JSONDecoder().raw_decode(t[i:])[0]

def main():
    t = open(sys.argv[1], encoding="utf-8", errors="replace").read()
    maps = obj(t, "MAPGEN")
    for v in maps.values(): v.pop("off", None)
    out = {"source": "VCT MANAGE 2.0 index.html", "maps": maps, "skills": obj(t, "SKD"), "stg1": obj(t, "STG1"),
           "nomid": ["Bind"], "open": {"Bind": [[25, 10], [24, 10]]}}
    json.dump(out, open(os.path.join(ROOT, "tools", "raw", "vctmanage.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print({k: len(v) for k, v in out.items() if isinstance(v, (dict, list))})

if __name__ == "__main__":
    main()
