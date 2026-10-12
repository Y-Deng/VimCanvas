@echo off
setlocal
rem Advanced opt-in: loads the user's system Neovim configuration and plugins.
set "LAZYWEB_PROFILE=user"
set "LAZYWEB_BACKEND=native"
call "%~dp0scripts\start-demo.cmd" %*
exit /b %errorlevel%
