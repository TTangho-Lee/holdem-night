@echo off
chcp 65001 >nul
rem 집 PC 서버 끄기 + 자동 실행 지우기 (게임 파일과 설정은 그대로)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-windows.ps1" -Uninstall
pause
