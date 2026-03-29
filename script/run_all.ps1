# run_all.ps1
# This script starts both the AI (Flask) and Web (Django) servers in separate windows.

$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$BASE_DIR = Split-Path -Parent $SCRIPT_DIR
$AI_PATH = "$BASE_DIR\AI_model\transfer"
$WEB_PATH = "$BASE_DIR\shopping_platform_fixedT"

$AI_ENV = "tower"
$WEB_ENV = "shop"

$CONDA_ROOT = $null
if ($env:CONDA_EXE) {
    $CONDA_ROOT = Split-Path -Parent (Split-Path -Parent $env:CONDA_EXE)
}

$AI_PY_USER = Join-Path $env:USERPROFILE ".conda\envs\$AI_ENV\python.exe"
$WEB_PY_USER = Join-Path $env:USERPROFILE ".conda\envs\$WEB_ENV\python.exe"

$AI_PY_CONDA = if ($CONDA_ROOT) { Join-Path $CONDA_ROOT "envs\$AI_ENV\python.exe" } else { $null }
$WEB_PY_CONDA = if ($CONDA_ROOT) { Join-Path $CONDA_ROOT "envs\$WEB_ENV\python.exe" } else { $null }

$AI_PY = if (Test-Path $AI_PY_USER) { $AI_PY_USER } elseif ($AI_PY_CONDA -and (Test-Path $AI_PY_CONDA)) { $AI_PY_CONDA } else { $null }
$WEB_PY = if (Test-Path $WEB_PY_USER) { $WEB_PY_USER } elseif ($WEB_PY_CONDA -and (Test-Path $WEB_PY_CONDA)) { $WEB_PY_CONDA } else { $null }

Write-Host "--- Starting AI Model Transfer Server (Flask) ---" -ForegroundColor Cyan
if ($AI_PY) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$AI_PATH'; `$env:PYTHONUNBUFFERED='1'; & '$AI_PY' app.py"
} else {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$AI_PATH'; `$env:PYTHONUNBUFFERED='1'; conda run --no-capture-output -n $AI_ENV python app.py"
}

Write-Host "--- Starting Web Platform Server (Django) ---" -ForegroundColor Green
if ($WEB_PY) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$WEB_PATH'; `$env:PYTHONUNBUFFERED='1'; & '$WEB_PY' manage.py runserver 127.0.0.1:8001"
} else {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$WEB_PATH'; `$env:PYTHONUNBUFFERED='1'; conda run --no-capture-output -n $WEB_ENV python manage.py runserver 127.0.0.1:8001"
}

Write-Host "`nServers are being launched in separate windows." -ForegroundColor Yellow
Write-Host "AI Server: http://127.0.0.1:5005"
Write-Host "Web Server: http://127.0.0.1:8001"
