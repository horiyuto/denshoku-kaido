@echo off
cd /d "%~dp0"
if not exist dist\dekotora.html (
  call npm install
  call node build.mjs
)
start "" "%~dp0dist\dekotora.html"
