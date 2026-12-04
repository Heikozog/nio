' NIO V3.0 - startet den Nio-Server ohne schwarzes Fenster (nur 127.0.0.1:8770)
Set sh = CreateObject("WScript.Shell")
ordner = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = ordner
sh.Run "node """ & ordner & "\nio-server.js""", 0, False
