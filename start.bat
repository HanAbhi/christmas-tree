@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies, one moment...
  call npm install
)
start "" http://localhost:5173
call npm run dev -- --port 5173 --strictPort
pause
