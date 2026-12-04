@echo off
setlocal
cd /d "%~dp0.."
:loop
node scripts\worker.mjs
if not errorlevel 1 goto :eof
echo [worker] exited with an error. Restarting in 5 seconds...
timeout /t 5 >nul
goto loop
