@echo off
chcp 65001 >nul
setlocal
rem 홀덤 나잇 집 PC 서버 설치 (윈도): 부품 설치 → 설정 → 로그인할 때 저절로 켜지게 등록 → 지금 켜기
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 가 없어요. https://nodejs.org 에서 LTS 버전을 설치하고 이 파일을 다시 실행해 주세요.
  pause
  exit /b 1
)
echo.
echo [1/4] 이미 켜져 있으면 잠깐 끌게요
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-windows.ps1" -Stop
echo.
echo [2/4] 게임 서버 부품 설치 (npm ci, 몇 분 걸릴 수 있어요)
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo 부품 설치에 실패했어요. 인터넷 연결을 확인하고 다시 실행해 주세요.
  pause
  exit /b 1
)
echo.
echo [3/4] 설정
node "%~dp0setup.cjs"
if errorlevel 1 (
  pause
  exit /b 1
)
echo.
echo [4/4] 로그인할 때 저절로 켜지게 등록하고 지금 켜요
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-windows.ps1" -Install
if errorlevel 1 (
  pause
  exit /b 1
)
echo.
echo 다 됐어요. 20초쯤 뒤에 home-server 폴더의 "지금-주소.txt" 를 열면 인터넷 주소가 나와요.
echo 이 PC 브라우저에서 http://localhost:3000 을 열어도 로비에 인터넷 주소와 QR 이 보여요.
pause
