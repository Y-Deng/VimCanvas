@echo off
setlocal
rem The default shortcut always uses the bundled, isolated environment.
rem Use npm start for advanced environment overrides.
set "LAZYWEB_PROFILE=lazyvim"
set "LAZYWEB_BACKEND=native"
set "LAZYWEB_NVIM="
set "LAZYWEB_NVIM_ARGS_JSON="
set "LAZYWEB_WSL_DISTRO="
call "%~dp0scripts\start-demo.cmd" %*
exit /b %errorlevel%
