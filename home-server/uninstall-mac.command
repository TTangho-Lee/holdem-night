#!/bin/bash
# 집 PC 서버 끄기 + 자동 실행 지우기 (게임 파일과 설정은 그대로)
LABEL=com.holdemnight.homeserver
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null && echo "집 PC 서버를 껐어요" || echo "켜져 있지 않았어요"
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist" && echo "자동 실행을 지웠어요"
