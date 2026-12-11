@echo off
REM Clubhouse IQ: copy the boiler controllers' BAS trend logs into the app's
REM history (12/11). Read only: it never writes to the BAS. Safe to run again;
REM readings the app already has are skipped.
REM Put this file and ciq_bas_scan.py in C:\ClubhouseIQ\update and double-click.
net session 1>NUL 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "SRC=%~dp0"
set "GW=C:\ClubhouseIQ\Gateway"
set "PY=%GW%\venv\Scripts\python.exe"
set "RES=%SRC%results"
set "TASK=Clubhouse IQ BAS Scan"
if not exist "%RES%" mkdir "%RES%"

REM the newer scanner (it can read trend logs); the running task picks it up on restart
if exist "%SRC%ciq_bas_scan.py" (
  copy /y "%GW%\ciq_bas_scan.py" "%GW%\ciq_bas_scan.prev.py" 1>NUL
  copy /y "%SRC%ciq_bas_scan.py" "%GW%\ciq_bas_scan.py" 1>NUL
)

echo  Reading the trend logs from the boiler controllers and sending them to
echo  Clubhouse IQ. This can take 10 to 30 minutes on the slower controllers.
pushd "%GW%"
"%PY%" -I ciq_bas_scan.py trends --send > "%RES%\bas_trends_log.txt" 2>&1
echo trends exit %errorlevel% >> "%RES%\bas_trends_log.txt"
popd

schtasks /End /TN "%TASK%" 1>NUL 2>&1
schtasks /Run /TN "%TASK%" 1>NUL 2>&1
echo.
if exist "%RES%\bas_trends.txt" (type "%RES%\bas_trends.txt") else (type "%RES%\bas_trends_log.txt")
echo.
echo Done. You can close this window.
pause
