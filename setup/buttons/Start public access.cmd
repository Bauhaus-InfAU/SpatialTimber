@echo off
title Start public access
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\start_public.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
