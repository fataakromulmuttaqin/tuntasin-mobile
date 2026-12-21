@echo off
title Tuntasin - Local Monitor Server
cd /d "%~dp0"
echo Menjalankan Web Monitor Lokal di http://localhost:8787 ...
start "" "http://localhost:8787"
node monitor-server.mjs
pause
