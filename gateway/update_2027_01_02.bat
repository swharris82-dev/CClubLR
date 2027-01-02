@echo off
REM Clubhouse IQ HVAC PC update, 1/2/2027
REM 1. BAS control program ctl-2027-01-02. The app needs it to change heating,
REM    cooling and unoccupied setpoints, and schedule hours. Schedule hours stay
REM    off in the app until they are tested and turned on there.
REM 2. Reads the building controls' own schedules once and sends them to the app
REM    (ciq_bas_schedules.py). This run changes nothing in the controls. After
REM    that the app has its own Read from controls button.
REM The plant gateway, the BAS scanner and bas_control.json are not touched.
REM Needs in this folder: ciq_bas_control.py and ciq_bas_schedules.py.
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
set "OUT=%RES%\update_2027_01_02.txt"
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
if exist "%SRC%ciq_bas_schedules.py" copy /y "%SRC%ciq_bas_schedules.py" "%GW%\ciq_bas_schedules.py" >> "%OUT%" 2>&1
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
type "%RES%\bas_control_test.txt"
echo.
echo The control program is running again.

if exist "%SRC%ciq_bas_schedules.py" (
  echo  Reading the schedules from the building controls. This takes a few minutes...
  pushd "%GW%"
  "%PY%" -I ciq_bas_schedules.py --send > "%RES%\bas_schedules.txt" 2>&1
  popd
  type "%RES%\bas_schedules.txt"
) else (
  echo ciq_bas_schedules.py is not in this folder, so the schedules were not read.
)
echo done >> "%OUT%"
echo.
echo Done. You can close this window.
pause
