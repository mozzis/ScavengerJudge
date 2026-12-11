@echo off
rem Lets other devices on your PRIVATE network reach port 8080. Run once, as Administrator.
net session >nul 2>&1 || (echo Please right-click this file and choose "Run as administrator". & pause & exit /b 1)
netsh advfirewall firewall delete rule name="Scavenger Hunt Judging" >nul 2>&1
netsh advfirewall firewall add rule name="Scavenger Hunt Judging" dir=in action=allow protocol=TCP localport=8080 profile=private
echo Done. To remove later: netsh advfirewall firewall delete rule name="Scavenger Hunt Judging"
pause
