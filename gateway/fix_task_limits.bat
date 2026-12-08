@echo off
REM Removes Windows' 3-day limit on the Clubhouse IQ tasks and starts them.
REM Put this and fix_task_limits.ps1 in C:\ClubhouseIQ\update, double-click, click Yes.
net session 1>NUL 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix_task_limits.ps1"
echo.
echo Done. Each task should say time limit PT0S, state Running.
pause
