@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.12 or newer is required.
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo Installing npm dependencies...
  call npm install
  if errorlevel 1 goto :failed
)

if not exist "vendor\nvim\nvim-win64\bin\nvim.exe" (
  echo Installing portable Neovim...
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "scripts\install-nvim.ps1"
  if errorlevel 1 goto :failed
)

call npm start -- %*
exit /b %errorlevel%

:failed
echo.
echo Setup failed. Run "npm run check" for diagnostics.
pause
exit /b 1
