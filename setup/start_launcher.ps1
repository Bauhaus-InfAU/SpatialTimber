# Starts SpatialTimber (home), the launcher, on http://127.0.0.1:8760/ and opens it in the browser.
# Builds the pages first if the launcher's page is not built. Safe to run twice: a running launcher is only opened.
param([switch]$NoBrowser)
$ErrorActionPreference = "Stop"
$hub = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "env.ps1")
$url = "http://127.0.0.1:8760/"
$run = Join-Path $hub "local\run"; $logs = Join-Path $hub "local\logs"
New-Item -ItemType Directory -Force $run, $logs | Out-Null

function Test-Launcher { try { (Invoke-WebRequest "$($url)api/health" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false } }

if (-not (Test-Launcher)) {
    if (-not (Test-Path (Join-Path $hub "apps\launcher\web\dist\index.html"))) {
        Write-Host "Building the pages (first start) ..."
        Push-Location $hub; try { npm run build; if ($LASTEXITCODE -ne 0) { throw "npm run build failed" } } finally { Pop-Location }
    }
    $node = (Get-Command node).Source
    $p = Start-Process -FilePath $node -ArgumentList "server.mjs" -WorkingDirectory (Join-Path $hub "apps\launcher\server") -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs "launcher.log") -RedirectStandardError (Join-Path $logs "launcher.err.log")
    Set-Content -LiteralPath (Join-Path $run "launcher.pid") -Value $p.Id -Encoding ascii
    $ok = $false
    foreach ($i in 1..40) { if (Test-Launcher) { $ok = $true; break }; Start-Sleep -Milliseconds 250 }
    if (-not $ok) { throw "The launcher did not answer on $url. See $logs\launcher.err.log" }
    Write-Host "SpatialTimber (home) started, process $($p.Id)."
} else {
    Write-Host "SpatialTimber (home) is already running."
}
if (-not $NoBrowser) { Start-Process $url }
exit 0
