@echo off
REM Moves the Clubhouse IQ plant gateway from BACnet port 47809 to 47816.
REM 47809 is Compass's default port for its Niagara BACnet/IP. See
REM move_gateway_port.ps1 for what it changes. Undo: undo_gateway_port.bat
net session 1>NUL 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0move_gateway_port.ps1"
echo.
echo Results saved to %~dp0results\gateway_port.txt
pause
