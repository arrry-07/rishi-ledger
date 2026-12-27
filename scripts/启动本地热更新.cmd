@echo off
setlocal
chcp 65001 >nul
set "SCRIPT="
if exist "%~dp0dev-hot.ps1" set "SCRIPT=%~dp0dev-hot.ps1"
if not defined SCRIPT if exist "%~dp0scripts\dev-hot.ps1" set "SCRIPT=%~dp0scripts\dev-hot.ps1"
if not defined SCRIPT if defined RISHI_APP_ROOT if exist "%RISHI_APP_ROOT%\scripts\dev-hot.ps1" set "SCRIPT=%RISHI_APP_ROOT%\scripts\dev-hot.ps1"
if not defined SCRIPT goto :missing
where pwsh >nul 2>&1
if %errorlevel%==0 goto :run_pwsh
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
goto :done
:run_pwsh
pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
:done
if errorlevel 1 pause
exit /b %errorlevel%
:missing
echo [ERROR] dev-hot.ps1 not found near %~dp0
pause
exit /b 1
