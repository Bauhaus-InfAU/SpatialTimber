# Checks that this machine can run the ensemble: tools, repositories at their pins, environments, data, and which
# servers answer right now. Reads only; changes nothing. Run it after a move, an update or on a new machine.
#   powershell -NoProfile -ExecutionPolicy Bypass -File setup\check.ps1
# Exit code 0: nothing is missing. 1: at least one line says MISSING or WRONG.
$ErrorActionPreference = "Continue"
$hub = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$script:bad = 0
function Line($state, $what, $detail = "") {
    if ($state -in "MISSING", "WRONG") { $script:bad++ }
    $colour = @{ OK = "Green"; MISSING = "Red"; WRONG = "Red"; NOTE = "Yellow"; UP = "Green"; DOWN = "DarkGray" }[$state]
    Write-Host ("{0,-8} {1}{2}" -f $state, $what, $(if ($detail) { "  ($detail)" } else { "" })) -ForegroundColor $colour
}
function Section($t) { Write-Host ""; Write-Host $t -ForegroundColor Cyan }

Section "Tools"
$node20 = Join-Path $env:APPDATA "fnm\node-versions\v20.11.0\installation\node.exe"
if (Test-Path $node20) { Line OK "Node 20.11.0 (fnm)" } else { Line MISSING "Node 20.11.0 (fnm)" "fnm install 20.11.0" }
$git = Get-Command git -ErrorAction SilentlyContinue
if ($git) { Line OK "git" ((& git --version) -replace "git version ", "") } else { Line MISSING "git" }
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($smi) {
    $g = (& nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader,nounits) | Select-Object -First 1
    Line OK "graphics card" $g
} else { Line NOTE "graphics card" "nvidia-smi not found: the Layout Generator and the Structure Check need a GPU" }
if (Test-Path (Join-Path $hub "node_modules\@spatialtimber\ui")) { Line OK "npm install done in the hub" } else { Line MISSING "npm install in the hub" "run npm install in $hub under Node 20.11.0" }

Section "Repositories (setup\repos.lock.json)"
$lock = Get-Content (Join-Path $PSScriptRoot "repos.lock.json") -Raw | ConvertFrom-Json
foreach ($r in $lock.repos) {
    $dir = Join-Path $hub ("repos\" + $r.folder)
    # The apps run from the copies in engines\ and from the hub's own code: a clone is the source, not a need.
    if (-not (Test-Path (Join-Path $dir ".git"))) { Line NOTE $r.folder "not cloned under repos\ (source only, the apps do not need it)"; continue }
    $head = (& git -C $dir rev-parse HEAD 2>$null)
    $want = if ($r.clone_at) { $r.clone_at } elseif ($r.pin) { $r.pin } else { $null }
    if ($want) {
        if ($head -eq $want) { Line OK $r.folder ("at its pin " + $head.Substring(0, 8)) }
        else { Line WRONG $r.folder ("at " + $head.Substring(0, 8) + ", pin is " + $want.Substring(0, 8)) }
    } else { Line OK $r.folder ($(if ($r.track) { "follows " + $r.track } else { "no pin" }) + ", at " + $head.Substring(0, 8)) }
}

Section "Engine copies in the hub (engines\)"
foreach ($e in "furnisher", "furnisher-d9d6a25", "apartment-mix") {
    $m = Join-Path $hub "engines\$e\manifest.json"
    if (Test-Path $m) { Line OK "engines\$e" "manifest present" } else { Line MISSING "engines\$e" "no manifest.json" }
}

Section "Environments and data (local\)"
$things = @(
    @{ p = "local\envs\stc\python.exe"; alt = "local\envs\stc\Scripts\python.exe"; what = "Python for the studio and stc"; need = $true },
    @{ p = "local\envs\ag050\python.exe"; what = "Python for the Layout Generator"; need = $true },
    @{ p = "repos\SpatialTimber-Building_Composer\.venv\Scripts\python.exe"; what = "Python of the studio version 53 (the way back)"; need = $false },

    @{ p = "local\envs\structure\Scripts\python.exe"; what = "Python for the structure model"; need = $true },
    @{ p = "local\models\fem_surrogate\best_model.pth"; what = "structure model weights"; need = $true },
    @{ p = "local\models\ag"; what = "Layout Generator model files"; need = $true },
    @{ p = "local\data\berlin"; what = "Berlin map data, the whole city"; need = $false; note = "not there: the Design Studio shows the preview pack only (1 x 1 km around the site). All of Berlin: setup\fetch_berlin.py, see setup\README.md" },
    @{ p = "archive\.git"; what = "the archive repository (the studio's data root)"; need = $true },
    @{ p = "local\studio\home"; what = "studio home"; need = $true },
    @{ p = "local\studio\projects"; what = "studio projects"; need = $true },
    @{ p = "local\scratch\stc"; what = "studio scratch"; need = $true },
    @{ p = "local\test\stc_home"; what = "the tests' own archive copy (only for running the tests; made by stc\tests\make_test_home.py)"; need = $false },
    @{ p = "local\STC_studio_projects"; what = "projects of version 53 (the way back)"; need = $false }
)
foreach ($t in $things) {
    $found = (Test-Path (Join-Path $hub $t.p)) -or ($t.alt -and (Test-Path (Join-Path $hub $t.alt)))
    if ($found) { Line OK $t.what $t.p } elseif ($t.need) { Line MISSING $t.what $t.p } else { Line NOTE $t.what $(if ($t.note) { $t.note } else { $t.p + " not there yet" }) }
}

Section "Servers right now"
$apps = Get-ChildItem (Join-Path $hub "apps") -Directory | ForEach-Object { $f = Join-Path $_.FullName "app.json"; if (Test-Path $f) { Get-Content $f -Raw | ConvertFrom-Json } } | Sort-Object port
foreach ($a in $apps) {
    $up = $false
    try { $up = (Invoke-WebRequest $a.health -UseBasicParsing -TimeoutSec 2).StatusCode -lt 500 } catch { }
    $startable = $a.start.command -and -not $a.start.command.StartsWith("TODO")
    Line $(if ($up) { "UP" } else { "DOWN" }) ("{0,-22} port {1}" -f $a.title, $a.port) $(if ($startable) { "" } else { "no start command yet" })
}

Write-Host ""
if ($script:bad -eq 0) { Write-Host "Nothing is missing." -ForegroundColor Green; exit 0 }
Write-Host "$($script:bad) point(s) MISSING or WRONG, see above." -ForegroundColor Red; exit 1
