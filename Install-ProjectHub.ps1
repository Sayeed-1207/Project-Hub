$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$launcher = Join-Path $projectDir 'Start-ProjectHub.cmd'
$icon = Join-Path $projectDir 'frontend\app-icon.ico'

$wsh = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs'

foreach ($folder in @($desktop, $startMenu)) {
    $shortcutPath = Join-Path $folder 'ProjectHub.lnk'
    $shortcut = $wsh.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = '%SystemRoot%\System32\cmd.exe'
    $shortcut.Arguments = '/d /c ""' + $launcher + '""'
    $shortcut.WorkingDirectory = $projectDir
    $shortcut.IconLocation = "$icon,0"
    $shortcut.WindowStyle = 7
    $shortcut.Description = 'Open ProjectHub directly'
    $shortcut.Save()
}

Write-Host 'ProjectHub shortcut now uses the clean silent launcher.'
