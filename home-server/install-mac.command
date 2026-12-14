#!/bin/bash
# 홀덤 나잇 집 PC 서버 설치 (맥): 부품 설치 → 설정 → 로그인할 때 저절로 켜지게 등록(launchd) → 지금 켜기
# Finder 에서 두 번 클릭하거나, 터미널에서 ./home-server/install-mac.command
set -e
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
LABEL=com.holdemnight.homeserver
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

case "$ROOT" in
  "$HOME/Desktop"*|"$HOME/Documents"*|"$HOME/Downloads"*)
    echo "이 폴더가 데스크탑·문서·다운로드 안에 있어요. 맥은 자동 실행 프로그램이 이 폴더들을 읽는 걸 막을 수 있어서,"
    echo "홈 폴더 바로 아래(예: $HOME/holdem-night)로 옮긴 뒤 다시 실행하는 걸 권해요."
    read -r -p "그래도 계속할까요? (y/N) " a; [ "$a" = y ] || exit 1;;
esac

NODE="$(command -v node || true)"
for p in /opt/homebrew/bin/node /usr/local/bin/node; do [ -z "$NODE" ] && [ -x "$p" ] && NODE="$p"; done
if [ -z "$NODE" ]; then echo "Node.js 가 없어요. https://nodejs.org 에서 LTS 버전을 설치하거나 brew install node 후 다시 실행해 주세요."; exit 1; fi
NPM="$(dirname "$NODE")/npm"
export PATH="$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:$PATH"

echo; echo "[1/4] 이미 켜져 있으면 잠깐 끌게요"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true

echo; echo "[2/4] 게임 서버 부품 설치 (npm ci, 몇 분 걸릴 수 있어요)"
"$NPM" ci --omit=dev --no-audit --no-fund

echo; echo "[3/4] 설정"
"$NODE" home-server/setup.cjs

echo; echo "[4/4] 로그인할 때 저절로 켜지게 등록하고 지금 켜요"
mkdir -p "$HOME/Library/LaunchAgents" home-server/data
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$ROOT/home-server/run.cjs</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$ROOT/home-server/data/launchd.log</string>
  <key>StandardErrorPath</key><string>$ROOT/home-server/data/launchd.log</string>
</dict>
</plist>
PLISTEOF
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo
echo "다 됐어요. 20초쯤 뒤에 home-server 폴더의 '지금-주소.txt' 를 열면 인터넷 주소가 나와요."
echo "이 맥 브라우저에서 http://localhost:3000 을 열어도 로비에 인터넷 주소와 QR 이 보여요."
echo "상태 보기: node home-server/run.cjs --status"
