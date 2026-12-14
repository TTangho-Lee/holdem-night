@echo off
chcp 65001 >nul
setlocal
rem 게임 업데이트: 서버 끄기 → 새 코드 받기(git pull) → 부품 설치 → 다시 켜기
cd /d "%~dp0.."
where git >nul 2>nul
if errorlevel 1 (
  echo git 이 없어요. 안내서의 "업데이트" 를 보고 새 파일을 받아 주세요.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-windows.ps1" -Stop
git pull --ff-only
if errorlevel 1 echo 새 코드를 받지 못했어요. 이 폴더의 파일을 직접 고친 적이 있으면 안내서의 "업데이트" 를 봐 주세요.
call npm ci --omit=dev --no-audit --no-fund
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-windows.ps1" -Start
echo 다시 켰어요.
pause
