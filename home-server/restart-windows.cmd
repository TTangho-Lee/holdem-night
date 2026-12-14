@echo off
chcp 65001 >nul
rem 집 PC 서버 다시 켜기 (설정을 바꾼 뒤 등). 빠른 터널이면 인터넷 주소가 새로 바뀌어요
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-windows.ps1" -Restart
echo 20초쯤 기다렸다가 상태를 보여 드릴게요...
timeout /t 20 >nul
node "%~dp0run.cjs" --status
pause
