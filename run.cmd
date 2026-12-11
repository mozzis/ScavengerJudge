@echo off
rem Starts the Scavenger Hunt judging site. Leave this window open during judging.
cd /d "%~dp0"
dotnet run -c Release
pause
