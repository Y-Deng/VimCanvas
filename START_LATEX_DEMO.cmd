@echo off
setlocal
call "%~dp0START_DEMO.cmd" "%~dp0examples\welcome.tex"
exit /b %errorlevel%
