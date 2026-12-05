@echo off
setlocal
echo ============================================
echo  AuditPulse AI - local setup
echo ============================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is required. Install Node 20+ from https://nodejs.org
  pause
  exit /b 1
)

if not exist .env (
  copy .env.example .env
  echo Created .env - edit MYSQL_*, JWT_SECRET and integration keys before starting.
)

echo Installing dependencies...
call npm install || goto :error

echo Creating database schema (MySQL)...
call npx drizzle-kit push || goto :error

echo.
echo Setup complete.
echo   1. Edit .env with your MySQL connection, JWT_SECRET, GROQ_API_KEY, GEMINI_API_KEY and SMTP settings.
echo   2. Run start.bat
pause
exit /b 0

:error
echo [ERROR] Setup failed. Review the output above.
pause
exit /b 1
