@echo off
chcp 65001 >nul
title NIO - Autostart einrichten
cd /d "%~dp0"
echo  Richte ein: Nio-Server startet unsichtbar bei der Windows-Anmeldung.
echo  Damit ist die installierte NIO-App immer verbunden (gruen).
powershell -NoProfile -Command "$l=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\NIO-Server.lnk'); $l.TargetPath='wscript.exe'; $l.Arguments='\"%~dp0Nio-Server-unsichtbar.vbs\"'; $l.WorkingDirectory='%~dp0'; $l.Save()"
curl -s -m 3 http://localhost:8770/api/status >nul 2>nul || wscript.exe "%~dp0Nio-Server-unsichtbar.vbs"
timeout /t 2 /nobreak >nul
curl -s -m 3 http://localhost:8770/api/status >nul 2>nul && echo  Fertig: Nio-Server laeuft und startet ab jetzt automatisch. || echo  [FEHLER] Nio-Server laeuft nicht. Bitte Nio-Starten.bat ausfuehren und Meldung ansehen.
echo  Abschalten: Nio-Autostart-aus.bat
pause
