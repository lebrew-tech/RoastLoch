@echo off
setlocal
cd /d "%~dp0"
set "npm_config_cache=%CD%\.local\npm"
if not exist "node_modules\.bin\vite.cmd" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm run dev -- --open
if not errorlevel 1 exit /b 0
:failed
echo RoastLoch could not start. Check Node.js and port 5173.
pause
exit /b 1
