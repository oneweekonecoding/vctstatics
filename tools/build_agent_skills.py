"""Utility tags for every agent ability, from the official Korean descriptions (tools/raw/agent_skills_raw.json,
scrape_agent_skills.py). Tags come from keyword rules below, so they can be checked against the text on the page.

Output data/agent_skills.json
Tags: smoke, flash, nearsight (vision cut without a full blind), recon, damage, cc (concuss, stun, slow, suppress, restrain,
decay, pull), wall, trap (sentinel setups that trigger on enemies), heal (heal or revive), mobility, buff, gun, counter
(destroys enemy devices).

  {agent: {"url", "abilities": [{"name", "desc", "tags", "ult"}], "util": {tag: amount}}}
Each ability also gets its key (C/Q/E/X) and the type the VCT MANAGE table gives it (tools/raw/vctmanage.json); that
type is added to the keyword tags when they do not already include it.
util: each basic ability adds min(1, 1.5 / number of its tags) to each of its tags; the ultimate adds 0.35 of that
(it is up in roughly one round in three). The engine (engine/sim_core.js) turns these into execute, site hold,
post-plant and retake strength."""
import json, os, re
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RULES = [
    ("smoke", r"시야를 차단|시야를 가리|연막|연기|성운|가스 구름"),
    ("flash", r"실명|섬광(?!등을 장착)|섬광등"),
    ("nearsight", r"시야가 제한|시야를 제한|가시거리"),
    ("recon", r"위치를 드러|위치가 드러|위치를 표시|드러내는|탐지|흔적|조종|발각"),
    ("damage", r"피해를 입히(?!거나)|피해를 입힙|피해를 입혀|큰 피해|지속 피해|범위 피해|치명적인 피해|공격하는 포탑|피해를 입는|폭발하는 미사일|일련의 폭발|복제되며 잠시 후 폭발"),
    ("cc", r"뇌진탕|멍하|제압|둔화|구속|속박|취약|끌어당|약화시|밀어|공중으로 들어|띄웁|억제|빠져나갈 수 없|부패|앉아서|사용 불가|느리게 만|속도를 늦|생포"),
    ("wall", r"장벽|벽이 폭발|탄환을 막"),
    ("trap", r"함정|알람봇|포탑|센서|봉쇄 장치|스파이캠"),
    ("heal", r"체력을 회복|체력이 회복|회복시|치유|부활"),
    ("mobility", r"순간이동|순간 이동|(?<!에게 )돌진|빠르게 이동|날아오릅|속도를 높|속도 상승|슬라이드|체공"),
    ("buff", r"전투 자극제|속사|광란|보호막|무적|무형|체력 증가"),
    ("gun", r"피스톨|저격총|단검|번개 광선|로켓|결투"),
    ("counter", r"모든 장치를 파괴"),
]

def tags_of(desc):
    t = [k for k, rx in RULES if re.search(rx, desc)]
    if "nearsight" in t and "flash" in t: t.remove("nearsight")
    if "mobility" in t and "조종" in desc: t.remove("mobility")          # a bot or drone that dashes, not the agent
    return t

# official Korean name -> key where the VCT MANAGE table (tools/raw/vctmanage.json) uses an older or other name
KEY_FIX = {"Yoru": {"관문 충돌": "E"}, "Iso": {"구슬 보호막": "E"}, "Waylay": {"포화": "C", "광속": "Q", "굴절": "E", "초점 교차": "X"},
           "Hush": {"염력": None, "격류": "C", "섬광등": "Q", "진형 붕괴": "E", "일체 정지": "X"}, "Gekko": {"기절봇": "E", "폭파봇 지옥": "C"},
           "Tejo": {"잠입 드론": "C", "유도 일제 사격": "E"}, "Omen": {"어둠의 장막": "E"}, "Harbor": {"만조": "E", "폭풍 쇄도": "C", "해만 (해만 연막)": "Q"},
           "Clove": {"계략": "E", "활력 회복": "C"}, "Miks": {"파동": "C", "화음": "Q", "웨이브폼": "E", "요동치는 베이스": "X"},
           "Deadlock": {"음향 센서": "Q", "장벽망": "E"}, "Vyse": {"가지치기": "Q"}, "Veto": {"지름길": "C", "목조르기": "Q", "요격기": "E", "진화": "X"}}
# VCT MANAGE ability type -> tag used here; the type is added to the keyword tags (two sources for each ability)
# abilities changed since the VCT MANAGE table was written (or typed loosely there): its type is not used
NO_GT = {("Harbor", "폭풍 쇄도"), ("Veto", "요격기")}
GTYPE = {"smoke": "smoke", "flash": "flash", "info": "recon", "stun": "cc", "zone": "damage", "trap": "trap", "wall": "wall", "move": "mobility", "heal": "heal", "buff": "buff"}
nk = lambda x: re.sub(r"[\s/()]", "", x)

def key_of(ag, name, game):
    if name in KEY_FIX.get(ag, {}): return KEY_FIX[ag][name]
    for k, v in game.items():
        if nk(v[0]) == nk(name) or nk(v[0]) in nk(name) or nk(name) in nk(v[0]): return k
    return None

def main():
    raw = json.load(open(os.path.join(ROOT, "tools", "raw", "agent_skills_raw.json"), encoding="utf-8"))
    vm = os.path.join(ROOT, "tools", "raw", "vctmanage.json")
    SKD = json.load(open(vm, encoding="utf-8"))["skills"] if os.path.exists(vm) else {}
    out = {}
    for ag, v in raw.items():
        ab, util = [], {}
        n = len(v["abilities"])
        for i, a in enumerate(v["abilities"]):
            name = re.sub(r"^[A-Z]\s*-\s*", "", a["name"]).strip()
            ult = i == n - 1
            t = tags_of(a["desc"])
            game = SKD.get(ag, {}); key = key_of(ag, name, game); gt = GTYPE.get(game[key][2]) if key and key in game else None
            if (ag, name) in NO_GT: gt = None
            if gt == "damage" and "cc" in t: gt = None        # "zone" on a slow or stun: no damage implied
            if gt and gt not in t and not (gt == "flash" and "nearsight" in t): t.append(gt)
            w = (min(1.0, 1.5 / len(t)) if t else 0) * (0.35 if ult else 1)
            for k in t: util[k] = round(util.get(k, 0) + w, 3)
            ab.append({"name": name, "key": key, "desc": a["desc"], "tags": t, "game": game[key][2] if key and key in game else None, "ult": ult})
        out[ag] = {"url": v["url"], "abilities": ab, "util": util}
    json.dump(out, open(os.path.join(ROOT, "data", "agent_skills.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for ag, v in out.items(): print(ag.ljust(10), " / ".join((a["key"] or "-") + " " + a["name"] + ":" + ",".join(a["tags"]) for a in v["abilities"]))

if __name__ == "__main__":
    main()
