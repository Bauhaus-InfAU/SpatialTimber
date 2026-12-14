@echo off
title Stop public access
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\stop_public.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
