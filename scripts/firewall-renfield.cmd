@echo off
rem Renfield-plus door de Windows-firewall laten (stations op het LAN en via een VPN)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0firewall-renfield.ps1" %*
pause
