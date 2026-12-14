# Stops SpatialTimber (home), the launcher, and the tools that were started from its page.
# It stops only the process this machine's start_launcher.ps1 recorded, and only if that process still is the launcher.
# The Design Studio has its own keeper and is not stopped here: use "Stop studio".
$ErrorActionPreference = "Stop"
$hub = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $hub "local\run\launcher.pid"
if (-not (Test-Path $pidFile)) { Write-Host "No launcher was started from here."; exit 0 }
$id = [int](Get-Content -LiteralPath $pidFile -TotalCount 1)
$proc = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
if ($proc -and $proc.Name -eq "node.exe" -and $proc.CommandLine -match "server\.mjs") {
    # First ask the launcher to stop what it owns (apps first, then the model services): it also knows the processes an
    # earlier launcher run started and this one took over, which are not in this process's tree.
    $port = if ($env:ST_LAUNCHER_PORT) { $env:ST_LAUNCHER_PORT } else { "8760" }
    try {
        $r = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/api/stop-all" -TimeoutSec 60
        foreach ($p in $r.results.PSObject.Properties) { Write-Host ("  {0}: {1}" -f $p.Name, $(if ($p.Value.ok) { "stopped" } else { "not stopped" })) }
    } catch { Write-Host "The launcher did not answer the stop request ($($_.Exception.Message)); stopping its process tree." }
    & taskkill /PID $id /T /F | Out-Null
    Write-Host "SpatialTimber (home) stopped (process $id and the tools it started)."
} else {
    Write-Host "The recorded process $id is not the launcher any more; nothing stopped."
}
Remove-Item -LiteralPath $pidFile -Confirm:$false
exit 0
