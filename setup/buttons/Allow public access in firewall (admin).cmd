@echo off
title Allow public access in firewall (admin)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\allow_public_firewall.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
