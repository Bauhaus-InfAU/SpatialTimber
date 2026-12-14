# Stops the Design Studio that setup\start_studio.ps1 started (default port 8765).
# It stops only the recorded process, and only if that process still is the studio's server.
param([int]$Port = 8765, [switch]$Served)
$ErrorActionPreference = "Stop"
$hub = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$pidFile = Join-Path $hub "local\run\studio_$Port.pid"
if (-not (Test-Path $pidFile)) { Write-Host "No studio was started from here on port $Port."; exit 0 }
$id = [int](Get-Content -LiteralPath $pidFile -TotalCount 1)
$proc = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
if ($proc -and $proc.CommandLine -match "stc_studio" -and $proc.CommandLine -match "--port $Port") {
    & taskkill /PID $id /T /F | Out-Null
    Write-Host "Design Studio on port $Port stopped (process $id)."
} else {
    Write-Host "The recorded process $id is not the studio any more; nothing stopped."
}
Remove-Item -LiteralPath $pidFile -Confirm:$false
exit 0
