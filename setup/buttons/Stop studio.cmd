@echo off
title Stop studio
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\stop_studio.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
