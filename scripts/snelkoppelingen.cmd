@echo off
rem Snelkoppelingen voor BoltStation en de contest-programma's (Startmenu en bureaublad)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0snelkoppelingen.ps1" %*
pause
