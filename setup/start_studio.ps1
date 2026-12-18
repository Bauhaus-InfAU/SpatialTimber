# Starts the Design Studio (the hub's stc\ and apps\studio\) on http://127.0.0.1:8765/. One server process, no
# supervisor, every variable set here. Since the switch-over of 2026-12-12 this is the served studio; version 53
# (the old clone) starts with start_studio_v53.ps1.
# Data of the served studio: <hub>\archive (its own repository), local\studio\projects, local\studio\home,
# local\scratch\stc. A second studio for tests takes another -Port and its own three folders: two servers never
# share a projects folder.
# The page: on 8765 the built page (apps\studio\web\dist) is copied to local\run\studio_page_8765\dist at the start and
# served from there, so a later build of the main tree cannot change what is being shown; the served page changes only
# with a restart. Build the page from main before the start. -LivePage serves apps\studio\web\dist directly instead;
# a studio on another port does that unless -PinPage is given.
param(
    [int]$Port = 8765,
    [string]$StcHome = "",       # data root (archive\, briefs\, cache\); default: <hub>\archive
    [string]$Projects = "",      # default: local\studio\projects
    [string]$StudioHome = "",    # default: local\studio\home
    [switch]$Served,             # accepted and ignored (the name the switch-over used)
    [switch]$LivePage,           # 8765 only: serve apps\studio\web\dist directly, no pinned copy
    [switch]$PinPage             # other ports: pin the page as 8765 does
)
$ErrorActionPreference = "Stop"
$hub = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
. (Join-Path $PSScriptRoot "env.ps1")    # Node 20.11.0 first on PATH
if ($Port -ne 8765 -and (-not $StcHome -or -not $Projects -or -not $StudioHome)) {
    throw "A studio on another port than 8765 needs its own -StcHome, -Projects and -StudioHome (for example the copies under local\rebuild\)."
}
if (-not $StcHome) { $StcHome = Join-Path $hub "archive" }
if (-not $Projects) { $Projects = Join-Path $hub "local\studio\projects" }
if (-not $StudioHome) { $StudioHome = Join-Path $hub "local\studio\home" }
$python = Join-Path $hub "local\envs\stc\Scripts\python.exe"
foreach ($need in $python, $StcHome) { if (-not (Test-Path $need)) { throw "Missing: $need" } }

$url = "http://127.0.0.1:$Port/"
function Test-Up { try { (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2).StatusCode -lt 500 } catch { $false } }
if (Test-Up) { Write-Host "Something already answers on $url; nothing started."; exit 0 }

$run = Join-Path $hub "local\run"; $logs = Join-Path $hub "local\logs"
New-Item -ItemType Directory -Force $run, $logs, $Projects, $StudioHome | Out-Null

# a clean environment: nothing inherited from the caller or from the user scope
foreach ($k in @(Get-ChildItem env: | Where-Object { $_.Name -like "STC_*" -or $_.Name -eq "PYTHONPATH" -or $_.Name -eq "E10_FURNISHER_REPO" } | ForEach-Object Name | Sort-Object -Unique)) { Remove-Item "env:$k" -ErrorAction SilentlyContinue }
# and nothing of the session that calls this script: when an agent's shell or an editor's terminal starts the studio,
# its own session names (Claude Code, VS Code, the git credential helpers) must not reach the server, its agents or
# their tools. The studio's agents sign in from the user's stored login, not from these names.
foreach ($k in @(Get-ChildItem env: | Where-Object {
            $_.Name -like "CLAUDE*" -or $_.Name -like "VSCODE_*" -or $_.Name -like "ELECTRON_*" -or
            $_.Name -like "GIT_ASKPASS*" -or $_.Name -eq "SSH_ASKPASS" -or $_.Name -like "GH_*" -or $_.Name -like "GITHUB_*" -or
            $_.Name -eq "TERM_PROGRAM" -or $_.Name -eq "TERM_PROGRAM_VERSION" } | ForEach-Object Name | Sort-Object -Unique)) { Remove-Item "env:$k" -ErrorAction SilentlyContinue }
$env:PYTHONIOENCODING = "utf-8"
$env:STC_HOME = $StcHome
$env:STC_STUDIO_PROJECTS = $Projects
$env:STC_STUDIO_HOME = $StudioHome
$env:STC_STUDIO_VERSION = "53"
$env:STC_SCRATCH = Join-Path $hub "local\scratch\stc"
$env:STC_BERLIN_DATA = Join-Path $hub "local\data\berlin"
$env:STC_STUDIO_REGULATIONS = Join-Path $hub "local\demo\regulations"    # the documents of the chat's regulation flow; not in git
$env:STC_STRUCTURE_PYTHON = Join-Path $hub "local\envs\structure\Scripts\python.exe"    # setup\requirements-structure.txt
$env:STC_SURROGATE_WEIGHTS = Join-Path $hub "local\models\fem_surrogate\best_model.pth"
# TEMPORARY: the structure engine's source beside the hub, until engines\structure exists:
$env:STC_CLONE_FEM_SURROGATE = Join-Path $hub "repos\SpatialTimber-FEM_Surrogate"

$pin = if ($Port -eq 8765) { -not $LivePage } else { [bool]$PinPage }
if ($pin) {
    $dist = Join-Path $hub "apps\studio\web\dist"
    if (-not (Test-Path (Join-Path $dist "index.html"))) { throw "No built page at $dist. Run npm run build in the hub first." }
    $page = Join-Path $run "studio_page_$Port"
    & robocopy $dist (Join-Path $page "dist") /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying the page to $page failed (robocopy $LASTEXITCODE)." }
    $env:STC_STUDIO_PAGE = $page
    Write-Host "Page pinned: $page\dist (a copy of apps\studio\web\dist as built now)."
}

$log = Join-Path $logs "studio_$Port.log"
$p = Start-Process -FilePath $python -ArgumentList @("-m", "stc_studio", "serve", "--port", "$Port", "--home", "`"$StcHome`"", "--quiet") `
    -WorkingDirectory $hub -RedirectStandardOutput $log -RedirectStandardError ($log -replace "\.log$", ".err.log") -WindowStyle Hidden -PassThru
Set-Content -LiteralPath (Join-Path $run "studio_$Port.pid") -Value $p.Id -Encoding ascii
$ok = $false
foreach ($i in 1..120) { if (Test-Up) { $ok = $true; break }; if ($p.HasExited) { break }; Start-Sleep -Milliseconds 500 }
if (-not $ok) { throw "The studio did not answer on $url. See $log and its .err.log" }
Write-Host "Design Studio started on $url, process $($p.Id)."
exit 0
