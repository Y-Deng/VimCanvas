@echo off
setlocal
cd /d "%~dp0"
echo Build unsigned Windows x64 installer and portable ZIP. Nothing is uploaded.
call npm run package:win
if errorlevel 1 goto :failed
call npm run test:release
if errorlevel 1 goto :failed
echo Build complete. Files and SHA256 checksums are in dist.
pause
exit /b 0
:failed
echo Build or verification failed. Keep this terminal output for diagnosis.
pause
exit /b 1
