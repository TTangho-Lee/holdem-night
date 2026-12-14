@echo off
chcp 65001 >nul
rem 지금 주소·상태 보기
node "%~dp0run.cjs" --status
echo.
echo 기록 파일: %~dp0data\home-server.log
pause
