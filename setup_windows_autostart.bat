@echo off
setlocal EnableExtensions

set "PORT=%~1"
if "%PORT%"=="" set "PORT=8765"

set "PROJECT_DIR=%~dp0"
if "%PROJECT_DIR:~-1%"=="\" set "PROJECT_DIR=%PROJECT_DIR:~0,-1%"

set "TARGET_EXE=%PROJECT_DIR%\TossMeServer.exe"
set "TARGET_ARGS=--port %PORT%"

if not exist "%TARGET_EXE%" (
    set "TARGET_EXE=%PROJECT_DIR%\.venv\Scripts\pythonw.exe"
    set "TARGET_ARGS=\"%PROJECT_DIR%\server.py\" --port %PORT%"
)

if not exist "%TARGET_EXE%" (
    echo [ERROR] Could not find TossMeServer.exe or .venv\Scripts\pythonw.exe in:
    echo         %PROJECT_DIR%
    pause
    exit /b 1
)

:: Check for Administrator privileges; self-elevate if needed
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges to configure Windows Firewall and Task Scheduler...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%PORT%' -Verb RunAs"
    exit /b
)

echo.
echo ==============================================================
echo   TossMe - Windows Startup ^& Firewall Setup (Port %PORT%)
echo ==============================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop'; " ^
  "$port = [int]'%PORT%'; " ^
  "$projectDir = '%PROJECT_DIR%'; " ^
  "$targetExe = '%TARGET_EXE%'; " ^
  "$targetArgs = '%TARGET_ARGS%'; " ^
  "$ruleName = \"TossMe (TCP $port)\"; " ^
  "$taskName = 'TossMe-Server'; " ^
  "Write-Host '[1/3] Configuring Windows Firewall rule for Private networks...' -ForegroundColor Cyan; " ^
  "Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule; " ^
  "New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private -Description 'Allow TossMe local-network web app traffic on Private networks' | Out-Null; " ^
  "Write-Host \"      Added inbound TCP $port rule ($ruleName) for Private networks.\" -ForegroundColor Green; " ^
  "Write-Host '[2/3] Registering silent Windows Startup task...' -ForegroundColor Cyan; " ^
  "$action = New-ScheduledTaskAction -Execute $targetExe -Argument $targetArgs -WorkingDirectory $projectDir; " ^
  "$trigger = New-ScheduledTaskTrigger -AtStartup; " ^
  "$principal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\SYSTEM' -LogonType ServiceAccount -RunLevel Highest; " ^
  "$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1); " ^
  "Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Launch TossMe server silently in the background on Windows startup' -Force | Out-Null; " ^
  "Write-Host \"      Registered Task Scheduler job '$taskName' ($targetExe).\" -ForegroundColor Green; " ^
  "Write-Host '[3/3] Setup complete! You can start it now with: Start-ScheduledTask -TaskName TossMe-Server' -ForegroundColor Yellow"

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Setup encountered an error. Review the output above.
    pause
    exit /b 1
)

echo.
echo To remove later:
echo   schtasks /Delete /TN "TossMe-Server" /F
echo   netsh advfirewall firewall delete rule name="TossMe (TCP %PORT%)"
echo.
pause
