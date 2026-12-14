@echo off
title Start SpatialTimber
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\start_launcher.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above. & echo. & pause) else (echo Done.)
