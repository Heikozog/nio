@echo off
chcp 65001 >nul
title NIO V3.0 - Starter
cd /d "%~dp0"
echo.
echo  NIO V3.0 - Beyond the Visible (lokale KI)
echo  ------------------------------------------

rem 1) Node.js vorhanden?
where node >nul 2>nul
if errorlevel 1 (
  echo  [FEHLT] Node.js ist nicht installiert. Siehe INSTALLATION-V3.0.md, Schritt 1.
  pause & exit /b 1
)

rem 2) Ollama vorhanden?
where ollama >nul 2>nul
if errorlevel 1 (
  echo  [FEHLT] Ollama ist nicht installiert. Siehe INSTALLATION-V3.0.md, Schritt 2.
  pause & exit /b 1
)

rem 3) Ollama darf nicht im Netzwerk freigegeben sein
if defined OLLAMA_HOST (
  echo %OLLAMA_HOST% | findstr /i "0.0.0.0 :: \*" >nul && (
    echo  [WARNUNG] OLLAMA_HOST=%OLLAMA_HOST% gibt Ollama im Netzwerk frei.
    echo            Fuer Nio nicht noetig. Variable in den Windows-Umgebungsvariablen loeschen.
    echo.
  )
)

rem 4) Ollama laeuft? Sonst lokal starten (Standard: nur 127.0.0.1)
curl -s -m 3 http://127.0.0.1:11434/api/version >nul 2>nul
if errorlevel 1 (
  echo  Starte Ollama ...
  start "Ollama" /min ollama serve
  timeout /t 6 /nobreak >nul
)
curl -s -m 3 http://127.0.0.1:11434/api/version >nul 2>nul
if errorlevel 1 (
  echo  [FEHLER] Ollama antwortet nicht. Ollama-App starten und erneut versuchen.
  pause & exit /b 1
)
echo  Ollama laeuft (nur lokal).

rem 5) Nio-Server starten, falls noch nicht aktiv
curl -s -m 3 http://localhost:8770/api/status >nul 2>nul
if errorlevel 1 (
  start "NIO-Server" /min node "%~dp0nio-server.js"
  timeout /t 2 /nobreak >nul
)
curl -s -m 3 http://localhost:8770/api/status >nul 2>nul
if errorlevel 1 (
  echo  [FEHLER] Nio-Server startet nicht. Fenster "NIO-Server" in der Taskleiste ansehen.
  pause & exit /b 1
)
echo  Nio-Server laeuft: http://localhost:8770

rem 6) Nio als eigenes Fenster in Edge oeffnen
start "" msedge --app=http://localhost:8770/ 2>nul || start "" http://localhost:8770/
exit /b 0
