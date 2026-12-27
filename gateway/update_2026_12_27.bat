@echo off
REM Clubhouse IQ HVAC PC update, 12/27/2026
REM BAS control program ctl-2026-12-27: any point a manager opens in the app can
REM be changed, points are read every minute for 2 hours after a change, and the
REM app is told which outputs are held by hand. Only this program is replaced;
REM the plant gateway, the BAS scanner and bas_control.json are not touched.
REM To undo: copy ciq_bas_control.prev.py over ciq_bas_control.py and restart
REM the "Clubhouse IQ BAS Control" task.
net session 1>NUL 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "SRC=%~dp0"
set "GW=C:\ClubhouseIQ\Gateway"
set "PY=%GW%\venv\Scripts\python.exe"
set "RES=%SRC%results"
if not exist "%RES%" mkdir "%RES%"
set "OUT=%RES%\update_2026_12_27.txt"
echo Update %date% %time% > "%OUT%"

if not exist "%SRC%ciq_bas_control.py" (
  echo ciq_bas_control.py is not in this folder. Copy it here first.
  pause
  exit /b 1
)

for %%T in ("Clubhouse IQ BAS Control") do schtasks /End /TN %%T >> "%OUT%" 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*ciq_bas_control.py*' } | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }" >> "%OUT%" 2>&1
timeout /t 2 /nobreak 1>NUL

copy /y "%GW%\ciq_bas_control.py" "%GW%\ciq_bas_control.prev.py" 1>NUL
copy /y "%SRC%ciq_bas_control.py" "%GW%\ciq_bas_control.py" >> "%OUT%" 2>&1
echo copied >> "%OUT%"

echo  Checking the control program (reads only, writes nothing)...
pushd "%GW%"
"%PY%" -I ciq_bas_control.py test --port 47814 > "%RES%\bas_control_test.txt" 2>&1
echo control test exit %errorlevel% >> "%OUT%"
popd

for %%T in ("Clubhouse IQ BAS Control") do (
  schtasks /Change /TN %%T /ENABLE >> "%OUT%" 2>&1
  schtasks /Run /TN %%T >> "%OUT%" 2>&1
)
echo done >> "%OUT%"
type "%RES%\bas_control_test.txt"
echo.
echo Done. The control program is running again.
timeout /t 15
