$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectDir

$Python = Join-Path $ProjectDir ".msi-venv\Scripts\python.exe"
if (-not (Test-Path $Python)) {
    Write-Host "Creating .msi-venv with Python 3.12 via uv..." -ForegroundColor Cyan
    uv venv --python 3.12 .msi-venv
    uv pip install --python $Python -r requirements.txt cx_Freeze pillow
}

if (Test-Path "build") { Remove-Item -Recurse -Force "build" }
if (Test-Path "dist") { Remove-Item -Recurse -Force "dist" }

Write-Host "Building standalone Windows MSI installer..." -ForegroundColor Cyan
& $Python setup_msi.py bdist_msi

$builtMsi = Get-ChildItem -Path "dist" -Filter "*.msi" | Select-Object -First 1
if ($builtMsi -and $builtMsi.Name -ne "TossMe-1.0.0-win64.msi") {
    Move-Item -Force $builtMsi.FullName (Join-Path $builtMsi.DirectoryName "TossMe-1.0.0-win64.msi")
}

Write-Host "`nBuilt installer(s):" -ForegroundColor Green
Get-ChildItem -Path "dist" -Filter "*.msi" | Select-Object Name, Length, FullName
