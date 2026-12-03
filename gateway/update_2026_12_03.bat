@echo off
REM Clubhouse IQ HVAC PC update, 12/3/2026
REM - BAS scanner and BAS control program read config.json even with a BOM
REM   (fix_ip.ps1 on 12/1 saved it with one, and both programs lost the server
REM   and key: no AHU, zone or fan coil data since 12/1 11:24).
REM - BAS control program ctl-2026-12-03c: AHU controls and zone dampers.
REM Keeps bas_scan.json, bas_control.json and the saved point names.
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
set "OUT=%RES%\update_2026_12_03.txt"
echo Update %date% %time% > "%OUT%"

for %%T in ("Clubhouse IQ BAS Scan" "Clubhouse IQ BAS Control") do schtasks /End /TN %%T >> "%OUT%" 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*ciq_bas_scan.py*' -or $_.CommandLine -like '*ciq_bas_control.py*' } | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }" >> "%OUT%" 2>&1
timeout /t 2 /nobreak 1>NUL

copy /y "%GW%\ciq_bas_scan.py" "%GW%\ciq_bas_scan.prev.py" 1>NUL
copy /y "%GW%\ciq_bas_control.py" "%GW%\ciq_bas_control.prev.py" 1>NUL
copy /y "%SRC%ciq_bas_scan.py" "%GW%\ciq_bas_scan.py" >> "%OUT%" 2>&1
copy /y "%SRC%ciq_bas_control.py" "%GW%\ciq_bas_control.py" >> "%OUT%" 2>&1
echo copied >> "%OUT%"

echo  Checking the control program (reads only, writes nothing)...
pushd "%GW%"
"%PY%" -I ciq_bas_control.py test --port 47814 > "%RES%\bas_control_test.txt" 2>&1
echo control test exit %errorlevel% >> "%OUT%"
popd

for %%T in ("Clubhouse IQ BAS Scan" "Clubhouse IQ BAS Control") do (
  schtasks /Change /TN %%T /ENABLE >> "%OUT%" 2>&1
  schtasks /Run /TN %%T >> "%OUT%" 2>&1
)
echo done >> "%OUT%"
type "%RES%\bas_control_test.txt"
echo.
echo Done. The BAS scanner and the control program are running again.
timeout /t 15
