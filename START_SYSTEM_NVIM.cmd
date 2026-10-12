@echo off
setlocal
rem Advanced opt-in: loads the user's system Neovim configuration and plugins.
set "VIMCANVAS_PROFILE=user"
set "VIMCANVAS_BACKEND=native"
call "%~dp0scripts\start-demo.cmd" %*
exit /b %errorlevel%
