' Runs home-server\run.cjs without a console window (used by the scheduled task)
' Argument 0: full path of node.exe
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
node = "node"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
sh.CurrentDirectory = fso.GetParentFolderName(here)
sh.Run """" & node & """ """ & here & "\run.cjs""", 0, True
