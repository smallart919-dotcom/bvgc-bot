@echo off
title BVGC Bot
cd /d "%~dp0"
if not exist node_modules (
  echo Installing for the first time...
  call npm install
)
:loop
echo Starting BVGC Bot... (close this window to stop it)
node index.js
echo The bot stopped. Restarting in 5 seconds...
timeout /t 5 >nul
goto loop
