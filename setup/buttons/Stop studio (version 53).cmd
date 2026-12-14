@echo off
title Stop studio (version 53)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\stop_studio_v53.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
