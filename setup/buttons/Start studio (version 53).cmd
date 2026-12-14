@echo off
title Start studio (version 53)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\start_studio_v53.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
