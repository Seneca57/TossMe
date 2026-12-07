@echo off
setlocal
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8765"

set "PROJECT_DIR=%~dp0"
if "%PROJECT_DIR:~-1%"=="\" set "PROJECT_DIR=%PROJECT_DIR:~0,-1%"

"%PROJECT_DIR%\.venv\Scripts\python.exe" "%PROJECT_DIR%\server.py" --port %PORT%
