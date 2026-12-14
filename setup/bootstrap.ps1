# Stands the ensemble up in this hub folder on a machine that has only the hub's git content (and, for the data,
# a bundle made by setup\make_bundle.ps1 on the machine that has it). Safe to run again: it only adds what is
# missing and never overwrites or deletes. It ends with setup\check.ps1.
#
#   powershell -ExecutionPolicy Bypass -File setup\bootstrap.ps1 -Data D:\bundle
#
# Needed before: git, Node 20.11.0 through fnm (fnm install 20.11.0), Python 3.12 (python.org), and for the models
# an NVIDIA card with a current driver. Clone the hub with core.autocrlf=false: stored ids hash file bytes.
# Not done here (said at the end): the Layout Generator's own environment local\envs\ag050 (the engine's
# docs\installation.md), and the engine source repositories under repos\ (nothing at run time needs them).
param(
    [string]$Data = "",       # a bundle folder from make_bundle.ps1; without it the data steps are skipped
    [string]$Python = "",     # python.exe of a Python 3.12; default: the py launcher, then python on PATH
    [switch]$Structure,       # also make local\envs\structure (torch with CUDA, about 7 GB to download)
    [switch]$SkipPages        # do not run npm ci and the page builds
)
$ErrorActionPreference = "Stop"
$hub = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
Set-Location $hub
$notes = New-Object System.Collections.Generic.List[string]
function Step($t) { Write-Host ""; Write-Host "== $t" }
function Have($p) { Test-Path (Join-Path $hub $p) }
function Run($exe, [string[]]$argv) {
    & $exe @argv
    if ($LASTEXITCODE -ne 0) { throw "Failed ($LASTEXITCODE): $exe $($argv -join ' ')" }
}

Step "Tools"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "git is not on PATH." }
$crlf = (& git config --get core.autocrlf)
if ($crlf -ne "false") { $notes.Add("git core.autocrlf is '$crlf' here, not 'false'. If the hub was cloned that way, stored ids can differ: clone again with git -c core.autocrlf=false clone ...") }
$crLines = @(& git -C $hub ls-files --eol -- stc apps/studio | Select-String -Pattern "i/lf\s+w/crlf").Count
if ($crLines -gt 0) { throw "$crLines tracked files under stc\ and apps\studio\ were turned from LF to CRLF on checkout. Clone the hub again with core.autocrlf=false." }
. (Join-Path $PSScriptRoot "env.ps1")    # Node 20.11.0 first on PATH; throws with the fix if it is missing
Write-Host ("OK       git, Node " + (& node -v))
if (-not $Python) {
    if (Get-Command py -ErrorAction SilentlyContinue) { $Python = (& py -3.12 -c "import sys;print(sys.executable)" 2>$null) }
    if (-not $Python -and (Get-Command python -ErrorAction SilentlyContinue)) { $Python = (Get-Command python).Source }
}
if (-not $Python -or -not (Test-Path $Python)) { throw "No Python found. Install Python 3.12 from python.org or pass -Python <python.exe>." }
$pyv = (& $Python -c "import sys;print('%d.%d' % sys.version_info[:2])")
if ($pyv -ne "3.12") { throw "Python 3.12 is needed, $Python is $pyv." }
Write-Host "OK       Python $pyv  ($Python)"

Step "Python environment for the studio and the archive (local\envs\stc)"
$stcPy = Join-Path $hub "local\envs\stc\Scripts\python.exe"
if (Test-Path $stcPy) { Write-Host "OK       already there" } else {
    Run $Python @("-m", "venv", (Join-Path $hub "local\envs\stc"))
    Run $stcPy @("-m", "pip", "install", "--disable-pip-version-check", "-q", "-c", (Join-Path $hub "setup\constraints-stc.txt"), "-e", "stc[dev]", "-e", "apps\studio\server")
    Write-Host "OK       made"
}
Run $stcPy @("-c", "import stc, stc_studio")

Step "Python environment for the structure model (local\envs\structure)"
$strPy = Join-Path $hub "local\envs\structure\Scripts\python.exe"
if (Test-Path $strPy) { Write-Host "OK       already there" }
elseif ($Structure) {
    Run $Python @("-m", "venv", (Join-Path $hub "local\envs\structure"))
    Run $strPy @("-m", "pip", "install", "--disable-pip-version-check", "-q", "-r", (Join-Path $hub "setup\requirements-structure.txt"))
    Write-Host "OK       made"
} else { Write-Host "SKIPPED  (add -Structure)"; $notes.Add("The structure step of the studio needs local\envs\structure: run bootstrap again with -Structure.") }

Step "Pages (npm ci, build)"
if ($SkipPages) { Write-Host "SKIPPED" } else {
    if (Have "node_modules\.bin\tsc.cmd") { Write-Host "OK       packages already installed" } else { Run "npm" @("ci", "--no-audit", "--no-fund"); Write-Host "OK       packages installed" }
    Run "npm" @("run", "build")
    Write-Host "OK       pages built"
}

Step "Data from the bundle"
if (-not $Data) { Write-Host "SKIPPED  (no -Data folder given)"; $notes.Add("No data bundle was given: make one with setup\make_bundle.ps1 on the machine that has the data, then run bootstrap again with -Data <folder>.") }
else {
    if (-not (Test-Path $Data)) { throw "The bundle folder is not there: $Data" }
    function Take($from, $to, $what) {
        $src = Join-Path $Data $from; $dst = Join-Path $hub $to
        if (Test-Path $dst) { Write-Host "OK       $what already there"; return }
        if (-not (Test-Path $src)) { Write-Host "MISSING  $what is not in the bundle ($from)"; $notes.Add("$what is missing: $to"); return }
        New-Item -ItemType Directory -Force $dst | Out-Null
        & robocopy $src $dst /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Copy failed: $src" }
        Write-Host "OK       $what copied"
    }
    $archive = Join-Path $hub "archive"
    if (Test-Path (Join-Path $archive ".git")) { Write-Host "OK       archive repository already there" }
    elseif (Test-Path (Join-Path $Data "archive.bundle")) {
        Run "git" @("-c", "core.autocrlf=false", "clone", "-q", (Join-Path $Data "archive.bundle"), $archive)
        Run "git" @("-C", $archive, "config", "core.autocrlf", "false")
        Run "git" @("-C", $archive, "remote", "remove", "origin")
        Write-Host ("OK       archive repository made from the bundle, HEAD " + (& git -C $archive rev-parse --short HEAD))
    } else { Write-Host "MISSING  archive.bundle is not in the bundle"; $notes.Add("The studio and the Apartment Archive cannot start without archive\.") }
    $facts = Join-Path $archive "archive\facts.sqlite"
    if ((Test-Path (Join-Path $archive ".git")) -and -not (Test-Path $facts) -and (Test-Path (Join-Path $Data "archive.facts.sqlite"))) {
        Copy-Item -LiteralPath (Join-Path $Data "archive.facts.sqlite") -Destination $facts
        Write-Host "OK       archive facts copied from the bundle"
    }
    if ((Test-Path (Join-Path $archive ".git")) -and -not (Test-Path $facts)) {
        Write-Host "NOTE     no stored facts in the bundle: computing them now, this takes many minutes"
        Run $stcPy @("-m", "stc.cli", "archive", "facts", "build", "--home", $archive, "--procs", "6")
        Write-Host "OK       archive facts built"
    }
    Take "models\fem_surrogate" "local\models\fem_surrogate" "structure model weights"
    Take "data\berlin" "local\data\berlin" "Berlin map data"
    Take "models\ag" "local\models\ag" "Layout Generator model files"
    if (Test-Path (Join-Path $Data "docs")) { Take "docs" "local\docs" "local documents" }
}
New-Item -ItemType Directory -Force (Join-Path $hub "local\scratch\stc"), (Join-Path $hub "local\studio\projects"), (Join-Path $hub "local\studio\home"), (Join-Path $hub "local\run"), (Join-Path $hub "local\logs") | Out-Null

if (-not (Have "local\envs\ag050\python.exe")) { $notes.Add("The Layout Generator needs its own environment local\envs\ag050 (conda, torch with CUDA): follow docs\installation.md of SpatialTimber-Apartment_Generators at tag v0.5.0. Not automated here.") }

Step "Machine check"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "check.ps1")
Write-Host ""
if ($notes.Count -gt 0) { Write-Host "Left to do:"; foreach ($n in $notes) { Write-Host "  - $n" } } else { Write-Host "Nothing left to do. Start with setup\buttons\Start SpatialTimber.cmd." }
exit 0
