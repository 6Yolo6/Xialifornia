@echo off
chcp 65001 >nul
title XIALIFORNIA 一键生成宣传片
echo ============================================================
echo   XIALIFORNIA 厦利福尼亚 · 一键生成 1080p 宣传片
echo ============================================================
echo.
echo   请选择录制模式（直接回车默认选 [1]）：
echo   [1] 零卡顿逐帧 60fps + Ultra 画质（推荐，绝对不掉帧，约 3~5 分钟）
echo   [2] 高配 GPU 实时 60fps + Ultra 画质（RTX 独显极速，约 1.5 分钟）
echo   [3] 零卡顿逐帧 30fps + High  画质（通用主机省时，约 2 分钟）
echo.
set /p CHOICE=请输入选项 [1/2/3]: 

set MODE=frame-step
set FPS=60
set QUALITY=ultra

if "%CHOICE%"=="2" (
  set MODE=realtime
  set FPS=60
  set QUALITY=ultra
)
if "%CHOICE%"=="3" (
  set MODE=frame-step
  set FPS=30
  set QUALITY=high
)

echo.
echo 正在启动流水线: Mode=%MODE% FPS=%FPS% Quality=%QUALITY% ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run_promo.ps1" -Mode %MODE% -Fps %FPS% -Quality %QUALITY%
echo.
pause
