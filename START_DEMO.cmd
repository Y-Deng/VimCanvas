@echo off
setlocal
rem The default shortcut always uses the bundled, isolated environment.
rem Use npm start for advanced environment overrides.
set "VIMCANVAS_PROFILE=lazyvim"
set "VIMCANVAS_BACKEND=native"
set "VIMCANVAS_NVIM="
set "VIMCANVAS_NVIM_ARGS_JSON="
set "VIMCANVAS_WSL_DISTRO="
call "%~dp0scripts\start-demo.cmd" %*
exit /b %errorlevel%
