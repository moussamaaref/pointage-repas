' Lanceur du logiciel de pointage repas
'  - demarre le serveur local en arriere-plan (s'il ne tourne pas deja)
'  - ouvre la fenetre du logiciel (Microsoft Edge en mode application)
' Argument "serveur" : demarre uniquement le serveur (demarrage automatique de Windows)
Option Explicit
Dim sh, fso, dir, node, edge, url, port, i, ok, mode
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
port = "8080"
url = "http://localhost:" & port & "/"
mode = ""
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

node = dir & "\runtime\node.exe"
If Not fso.FileExists(node) Then node = "node"

If Not ServeurActif() Then
  If Not fso.FolderExists(dir & "\data") Then fso.CreateFolder(dir & "\data")
  sh.CurrentDirectory = dir
  sh.Run "cmd /c """"" & node & """ --no-warnings """ & dir & "\src\serveur.js"" >> """ & dir & "\data\serveur.log"" 2>&1""", 0, False
  ok = False
  For i = 1 To 40
    WScript.Sleep 250
    If ServeurActif() Then ok = True : Exit For
  Next
  If Not ok Then
    MsgBox "Le serveur de pointage n'a pas pu demarrer." & vbCrLf & "Consultez le fichier data\serveur.log", vbCritical, "Pointage repas"
    WScript.Quit 1
  End If
End If

If mode = "serveur" Then WScript.Quit 0

edge = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
If Not fso.FileExists(edge) Then edge = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe"
If mode = "borne" Then url = url & "borne.html"
If fso.FileExists(edge) Then
  If mode = "borne" Then
    sh.Run """" & edge & """ --app=" & url & " --start-fullscreen --autoplay-policy=no-user-gesture-required", 1, False
  Else
    sh.Run """" & edge & """ --app=" & url & " --start-maximized", 1, False
  End If
Else
  sh.Run url, 1, False
End If

Function ServeurActif()
  Dim http
  ServeurActif = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 500, 500, 1000, 1000
  http.Open "GET", "http://127.0.0.1:" & port & "/img/icone.svg", False
  http.Send
  If Err.Number = 0 Then
    If http.Status = 200 Then ServeurActif = True
  End If
  Err.Clear
  On Error GoTo 0
End Function
