' NIO V3.0 - Desktop-Start ohne schwarzes Fenster:
' startet bei Bedarf Ollama und den Nio-Server (beide nur lokal) und oeffnet Nio als App-Fenster.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
ordner = fs.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = ordner

Function Erreichbar(url)
  On Error Resume Next
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 1000, 1000, 2000, 2000
  h.Open "GET", url, False
  h.Send
  Erreichbar = (Err.Number = 0 And h.Status = 200)
  On Error GoTo 0
End Function

If Not Erreichbar("http://127.0.0.1:11434/api/version") Then
  sh.Run "ollama serve", 0, False
  WScript.Sleep 5000
End If
If Not Erreichbar("http://localhost:8770/api/status") Then
  sh.Run "node """ & ordner & "\nio-server.js""", 0, False
  For i = 1 To 10
    WScript.Sleep 500
    If Erreichbar("http://localhost:8770/api/status") Then Exit For
  Next
End If
sh.Run "msedge --app=http://localhost:8770/", 1, False
