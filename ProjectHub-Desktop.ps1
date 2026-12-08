$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Set-Location $PSScriptRoot

function Test-PortReady([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

if (-not (Test-PortReady 3306)) {
    $mysqlCandidates = @(
        'E:\xampp\mysql\bin\mysqld.exe',
        'C:\xampp\mysql\bin\mysqld.exe',
        'D:\xampp\mysql\bin\mysqld.exe'
    )
    $mysqlExe = $mysqlCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

    if ($mysqlExe) {
        $mysqlBin = Split-Path $mysqlExe -Parent
        $mysqlIni = Join-Path $mysqlBin 'my.ini'
        Start-Process -FilePath $mysqlExe -ArgumentList "--defaults-file=$mysqlIni","--standalone" -WorkingDirectory $mysqlBin -WindowStyle Hidden

        for ($i = 0; $i -lt 30; $i++) {
            if (Test-PortReady 3306) { break }
            Start-Sleep -Milliseconds 500
        }
    }
}

if (-not (Test-PortReady 8080)) {
    $npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
    if (-not $npmCmd) {
        $npmCmd = 'C:\Program Files\nodejs\npm.cmd'
    }

    if (-not (Test-Path $npmCmd)) {
        [System.Windows.Forms.MessageBox]::Show('Node.js was not found. Install Node.js and try again.', 'ProjectHub')
        exit 1
    }

    Start-Process -FilePath 'cmd.exe' -ArgumentList '/d','/c',"""$npmCmd"" start" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
}

$url = 'http://127.0.0.1:8080/app-entry.html'
$healthUrl = 'http://127.0.0.1:8080/api/health'
$ready = $false
$databaseReady = $false
for ($i = 0; $i -lt 50; $i++) {
    try {
        $response = Invoke-WebRequest -Uri $url -TimeoutSec 2 -UseBasicParsing
        if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
            $ready = $true
            try {
                $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2
                $databaseReady = $health.database -eq 'connected'
            } catch {}
            break
        }
    } catch {}
    Start-Sleep -Milliseconds 500
}

if (-not $ready) {
    [System.Windows.Forms.MessageBox]::Show('ProjectHub could not start. Check that Node.js is installed and MySQL/XAMPP is available.', 'ProjectHub')
    exit 1
}

if (-not $databaseReady) {
    [System.Windows.Forms.MessageBox]::Show('ProjectHub started, but the MySQL database is unavailable. Start MySQL/XAMPP, then reopen ProjectHub.', 'ProjectHub')
}

$edgePaths = @(
    "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe"
)
$chromePaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)

$browser = ($edgePaths + $chromePaths | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1)
if ($browser) {
    Start-Process -FilePath $browser -ArgumentList '--app=http://localhost:8080/app-entry.html','--window-size=1280,800','--window-position=120,80'
} else {
    Start-Process $url
}
