@echo off
cd /d "%~dp0"
node mobile-server.mjs
if errorlevel 1 pause
