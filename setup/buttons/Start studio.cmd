@echo off
title Start studio
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\start_studio.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
