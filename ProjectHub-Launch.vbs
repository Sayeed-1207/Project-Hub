Set shell = CreateObject("WScript.Shell")
projectDir = "E:\Project-350\ProjectHub_new-main"
powershell = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
script = Chr(34) & projectDir & "\ProjectHub-Desktop.ps1" & Chr(34)
shell.CurrentDirectory = projectDir
shell.Run Chr(34) & powershell & Chr(34) & " -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File " & script, 0, False
