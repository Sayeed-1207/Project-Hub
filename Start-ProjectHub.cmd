@echo off
setlocal
cd /d "%~dp0"

netstat -ano -p tcp 2>NUL | findstr /R /C:"LISTENING *8080" >NUL
if errorlevel 1 (
    start "" /min cmd /d /c "npm start"
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ready=$false; for($i=0;$i -lt 40;$i++){ try { $r=Invoke-WebRequest 'http://127.0.0.1:8080/app-entry.html' -TimeoutSec 2 -UseBasicParsing; if($r.StatusCode -eq 200){$ready=$true; break}}catch{} Start-Sleep -Milliseconds 500 }; if(-not $ready){exit 1}"
if errorlevel 1 exit /b 1

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:8080/app-entry.html --window-size=1280,800
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://localhost:8080/app-entry.html --window-size=1280,800
) else (
    start "" "http://localhost:8080/app-entry.html"
)
