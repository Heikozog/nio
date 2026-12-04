@echo off
chcp 65001 >nul
title NIO V3.0 - Beenden
echo  Beende den Nio-Server (Port 8770). Ollama laeuft weiter.
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8770 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"
echo  Erledigt.
timeout /t 3 >nul
