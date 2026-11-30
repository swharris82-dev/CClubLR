@echo off
REM Puts the plant gateway back on the port it had before move_gateway_port.bat.
net session 1>NUL 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0move_gateway_port.ps1" -Undo
echo.
echo Results saved to %~dp0results\gateway_port.txt
pause
