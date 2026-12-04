#!/bin/sh
# Rebuild every derived data file in order (from the repository root). Needs python3 and node; network only for pages
# not yet in tools/cache (vlr.gg). Engine settings are in tools/engine_cfg.json and js/app.js (ENGINE_CFG).
set -e
python3 tools/fit_rating.py      > /dev/null   # vlr.gg rating formula for simulated maps
python3 tools/build_players.py   > /dev/null   # team-results adjustment, tier-2 conversion, shrinkage, OVR
python3 tools/build_mapmeta.py                  # per-map side balance, team map strength
python3 tools/build_regions.py   > /dev/null   # region and tier-2 offsets from international results
node tools/calibrate.js '{}' data/calibration.json
python3 tools/build_careers.py                  # team history and per-event records for the player page
