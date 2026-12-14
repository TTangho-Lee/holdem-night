#!/bin/bash
# 집 PC 서버 다시 켜기 (설정을 바꾼 뒤 등). 빠른 터널이면 인터넷 주소가 새로 바뀌어요
cd "$(dirname "$0")/.."
LABEL=com.holdemnight.homeserver
launchctl kickstart -k "gui/$(id -u)/$LABEL" || { echo "등록되지 않았어요. install-mac.command 를 먼저 실행해 주세요"; exit 1; }
echo "다시 켰어요. 20초 뒤 상태를 보여 드릴게요..."; sleep 20
NODE="$(command -v node || true)"; for p in /opt/homebrew/bin/node /usr/local/bin/node; do [ -z "$NODE" ] && [ -x "$p" ] && NODE="$p"; done
"$NODE" home-server/run.cjs --status
