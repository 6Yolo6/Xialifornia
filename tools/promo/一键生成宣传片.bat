@echo off
setlocal
chcp 65001 >nul
title XIALIFORNIA Promo Generator
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run_promo.ps1" -Interactive %*
set "PROMO_EXIT_CODE=%ERRORLEVEL%"
echo.
if not "%PROMO_EXIT_CODE%"=="0" echo Promo generation failed. See the error above.
pause
exit /b %PROMO_EXIT_CODE%
