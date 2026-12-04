@echo off
chcp 65001 >nul
title NIO - Autostart entfernen
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\NIO-Server.lnk" 2>nul
echo  Autostart entfernt. Der laufende Server bleibt bis zum Neustart an (oder Nio-Beenden.bat).
pause
