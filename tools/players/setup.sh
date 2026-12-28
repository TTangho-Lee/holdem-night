#!/bin/bash
# 플레이어 굽기 준비 (한 번): 원본 Rocketbox(MIT) 에서 10종의 그림·몸만 받고 뼈·면을 꺼내 둠.  그 뒤:  python3 tools/players/bake.py all
H=$(cd "$(dirname "$0")" && pwd); RB=${RB_DIR:-/tmp/rocketbox}; RAW=${RAW:-/tmp/players_raw}; N="Male_Adult_02 Male_Adult_04 Male_Adult_06 Male_Adult_09 Male_Adult_12 Male_Adult_16 Female_Adult_01 Female_Adult_04 Female_Adult_12 Female_Adult_15"
pip install --break-system-packages numpy opencv-python-headless scipy pillow trimesh embreex cairocffi >/dev/null 2>&1
[ -d "$RB/.git" ] || git clone -q --depth 1 --filter=blob:none --no-checkout https://github.com/microsoft/Microsoft-Rocketbox "$RB"
cd "$RB" && git sparse-checkout set --no-cone $(for n in $N; do echo "/Assets/Avatars/Adults/$n/Textures/" "/Assets/Avatars/Adults/$n/$n.png" "/Assets/Avatars/Adults/$n/Export/$n.fbx"; done) && git checkout -q
for n in $N; do node "$H/dump.mjs" "$H/../.." "$RB/Assets/Avatars/Adults/$n/Export/$n.fbx" "$RAW/$n" | cut -c1-80; done
