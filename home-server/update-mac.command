#!/bin/bash
# 게임 업데이트: 새 코드 받기(git pull) → 부품 설치 → 다시 켜기
set -e
cd "$(dirname "$0")/.."
LABEL=com.holdemnight.homeserver
NODE="$(command -v node || true)"
for p in /opt/homebrew/bin/node /usr/local/bin/node; do [ -z "$NODE" ] && [ -x "$p" ] && NODE="$p"; done
git pull --ff-only
"$(dirname "$NODE")/npm" ci --omit=dev --no-audit --no-fund
launchctl kickstart -k "gui/$(id -u)/$LABEL" && echo "업데이트하고 다시 켰어요"
