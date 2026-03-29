@echo off
:: run_all.bat
:: Convenient double-click entry for the PowerShell script.

set SCRIPT_DIR=%~dp0
set PS_SCRIPT=%SCRIPT_DIR%run_all.ps1

echo Starting Web and AI servers...
powershell -ExecutionPolicy Bypass -File "%PS_SCRIPT%"

echo Launch triggered.
pause
