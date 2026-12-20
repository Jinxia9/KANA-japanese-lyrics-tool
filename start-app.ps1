$ErrorActionPreference = "Stop"

$projectRoot = $PSScriptRoot
$backendDir = Join-Path $projectRoot "backend"
$frontendDir = Join-Path $projectRoot "frontend"
$runtimeDir = Join-Path $projectRoot ".runtime"

New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

function Test-AppPort {
    param([int]$Port)
    return [bool](
        Get-NetTCPConnection -State Listen -LocalPort $Port `
            -ErrorAction SilentlyContinue |
            Select-Object -First 1
    )
}

Write-Host "Checking lyrics tool services..."

if (-not (Test-AppPort 8000)) {
    $pythonPath = Join-Path $backendDir ".venv\Scripts\python.exe"
    if (-not (Test-Path -LiteralPath $pythonPath)) {
        Write-Host "Optional backend is not installed; starting the offline web app only."
    } else {
        Write-Host "Starting optional backend on port 8000..."
        Start-Process `
            -FilePath $pythonPath `
            -ArgumentList "-m", "uvicorn", "app.main:app", "--env-file", ".env", "--host", "0.0.0.0", "--port", "8000" `
            -WorkingDirectory $backendDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $runtimeDir "backend.out.log") `
            -RedirectStandardError (Join-Path $runtimeDir "backend.err.log")
    }
} else {
    Write-Host "Backend is already running on port 8000."
}

if (-not (Test-AppPort 3000)) {
    $npmCommand = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
    if (-not $npmCommand) {
        Write-Host "npm.cmd was not found. Please install Node.js."
        exit 1
    }

    Write-Host "Starting frontend on port 3000..."
    Start-Process `
        -FilePath $npmCommand.Source `
        -ArgumentList "run", "dev" `
        -WorkingDirectory $frontendDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $runtimeDir "frontend.out.log") `
        -RedirectStandardError (Join-Path $runtimeDir "frontend.err.log")
} else {
    Write-Host "Frontend is already running on port 3000."
}

$deadline = (Get-Date).AddSeconds(60)
do {
    Start-Sleep -Milliseconds 700
    $frontendReady = Test-AppPort 3000
} until ($frontendReady -or (Get-Date) -gt $deadline)

if (-not $frontendReady) {
    Write-Host "Frontend did not start within 60 seconds."
    Write-Host "Frontend log: $(Join-Path $runtimeDir "frontend.err.log")"
    exit 1
}

Start-Process "http://localhost:3000"
Write-Host ""
Write-Host "Lyrics tool is ready: http://localhost:3000"
Write-Host "Use the stop batch file to stop the running services."
