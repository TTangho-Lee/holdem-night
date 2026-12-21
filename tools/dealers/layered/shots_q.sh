#!/bin/bash
# 빠른 고화질 확인 (얼굴 가까이·45도·눈 아주 가까이): shots_q.sh <out> <ids> [FACES]
OUT=$1; IDS=$2; F=${3:-/home/user/pack}
mkdir -p $OUT
OFFS=${OFFS:-'[[0,1.3,0.75, 0,1.29,0.08, 22],[0.55,1.3,0.55, 0,1.29,0.05, 22],[0,1.31,0.42, 0,1.31,0.08, 12]]'}
VW=${VW:-1920} VH=${VH:-1080} FACES=$F OFFS="$OFFS" timeout 3000 node /home/user/rt/layershot_hd.cjs /home/claude/holdem-night $OUT mid $IDS 2>&1 | grep -E "shot|pageerror|Error" | head -40
