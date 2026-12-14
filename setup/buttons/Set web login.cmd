@echo off
title Set web login
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\web_login.ps1"
echo.
if errorlevel 1 (echo FAILED, see the messages above.) else (echo Done.)
echo.
pause
