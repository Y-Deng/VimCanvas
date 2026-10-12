@echo off
setlocal
cd /d "%~dp0"
echo Tests open and close disposable editor windows automatically.
echo Please do not type into or close those windows. The suite stops on failure.
call npm run build
if errorlevel 1 goto :done
node scripts/test-gui-all.cjs %*
:done
echo.
echo Report: work\gui-suite-report.json
pause
