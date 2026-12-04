@echo off
setlocal
echo Starting AuditPulse AI app and persistent queue worker...

if "%WORKER_TOKEN%"=="" set WORKER_TOKEN=local-worker-token-change-me
if "%APP_URL%"=="" set APP_URL=http://localhost:3000

start "AuditPulse AI - App" cmd /k "npm run dev"
timeout /t 8 >nul
start "AuditPulse AI - Worker" cmd /k "scripts\worker-loop.cmd"

echo App:    %APP_URL%
echo Worker: polling /api/internal/worker every few seconds
echo Sign in with the bootstrap admin from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD.
timeout /t 4 >nul
start %APP_URL%
