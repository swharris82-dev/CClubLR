@echo off
REM Makes the Google Play upload key for Clubhouse IQ Starter. Run once, on your PC.
REM Needs Java (keytool). If "keytool is not recognized", install Temurin 17 from adoptium.net and open a new window.
REM Keep upload.jks and its password somewhere safe (a password manager and a USB drive). Never commit it.
setlocal
cd /d "%~dp0"
if exist upload.jks (echo upload.jks already exists here. Not overwriting it.& pause & exit /b 1)
echo.
echo You will be asked for a password twice, then your name and organization.
echo Use the same password for the key when asked. Write it down.
echo.
keytool -genkeypair -v -keystore upload.jks -alias clubhouseiq-starter -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Harris Services LLC, O=Harris Services LLC, L=Little Rock, ST=Arkansas, C=US"
if errorlevel 1 (echo keytool failed.& pause & exit /b 1)
certutil -encode upload.jks upload.jks.b64.txt >nul
powershell -NoProfile -Command "(Get-Content upload.jks.b64.txt | Where-Object { $_ -notmatch 'CERTIFICATE' }) -join '' | Set-Content upload.jks.base64.txt"
del upload.jks.b64.txt
echo.
echo Done. Now in GitHub: swharris82-dev/CClubLR, Settings, Secrets and variables, Actions, New repository secret:
echo   UPLOAD_KEYSTORE_B64   = everything in upload.jks.base64.txt
echo   UPLOAD_KEYSTORE_PASS  = the password you just typed
echo   UPLOAD_KEY_ALIAS      = clubhouseiq-starter
echo Then delete upload.jks.base64.txt. Keep upload.jks.
pause
