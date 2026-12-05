@echo off
setlocal
echo Starting AuditPulse AI with automatic queue processing...

if "%APP_URL%"=="" set APP_URL=http://localhost:3000

start "AuditPulse AI - App" cmd /k "npm run dev"
timeout /t 8 >nul

echo App:    %APP_URL%
echo Queue processing starts with the app
echo Sign in with the bootstrap admin from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD.
timeout /t 4 >nul
start %APP_URL%
