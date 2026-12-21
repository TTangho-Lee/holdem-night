#!/bin/bash
# 게임 화면: shots.sh <out> <ids 1,2,..> [FACES]
OUT=$1; IDS=$2; F=${3:-/home/user/pack}
mkdir -p $OUT
OFFS='[[0,1.3,0.8, 0,1.29,0.08],[0.6,1.3,0.55, 0,1.29,0.08],[0.82,1.28,0.05, 0,1.27,0.05],[0,1.32,-0.85, 0,1.25,0.05],[0,1.25,2.2, 0,1.05,0.25],[1.6,1.15,1.4, 0,1.05,0.25]]'
FACES=$F OFFS="$OFFS" timeout 1500 node /home/user/rt/layershot.cjs /home/claude/holdem-night $OUT mid $IDS 2>&1 | grep -E "shot|pageerror|Error|layered" | head -40
