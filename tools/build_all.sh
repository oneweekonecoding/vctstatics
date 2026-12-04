#!/bin/sh
# Rebuild every derived data file in order (from the repository root). Needs python3 and node; network only for pages
# not yet in tools/cache (vlr.gg). Engine settings are in tools/engine_cfg.json and js/app.js (ENGINE_CFG).
set -e
python3 tools/build_agent_skills.py > /dev/null   # utility tags from the official ability texts (scrape_agent_skills.py)
python3 tools/map_structure.py      > /dev/null   # sites, lanes, distances, rotations from the VCT MANAGE layout grids
python3 tools/build_map_profile.py  > /dev/null   # map structure, pro agent picks and utility per map
python3 tools/fit_rating.py      > /dev/null   # vlr.gg rating formula for simulated maps
python3 tools/build_players.py   > /dev/null   # team-results adjustment, tier-2 conversion, shrinkage, OVR
python3 tools/build_mapmeta.py                  # per-map side balance, team map strength
python3 tools/build_regions.py   > /dev/null   # region and tier-2 offsets from international results
node tools/calibrate.js '{}' data/calibration.json
N=4000 node tools/tactics_check.js '{}' data/tactics_check.json   # site / utility effects, side balance with and without them
python3 tools/build_careers.py                  # team history and per-event records for the player page
if [ -f tools/raw/liquipedia_raw.json ]; then       # Liquipedia cross-check (needs the vlr.gg career list above)
  python3 tools/merge_liquipedia.py               # birthdates + tools/raw/lp_parsed.json + tools/liquipedia_review.txt
  python3 tools/build_careers.py > /dev/null      # career list again, with Liquipedia dates
fi
python3 tools/stamp_version.py                  # new ?v= on css/js/data links so browsers drop cached copies
