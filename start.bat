@echo off
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js is not installed. Get version 22.18 or newer from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules call npm install
start "" /min cmd /c "timeout /t 6 >nul & start http://localhost:4173"
call npm start
pause
