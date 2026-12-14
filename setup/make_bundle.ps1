# Makes the data bundle a fresh machine needs besides the hub's git content: everything that is not in git and
# cannot be rebuilt there. Run on the machine that has the data; carry the folder over; give it to
# setup\bootstrap.ps1 -Data <folder>. Reads only; writes only into -Out. Nothing here is published.
#   archive.bundle        the archive repository (no remote), as a git bundle
#   archive.facts.sqlite  its stored measures (ignored by its git; rebuildable, but slowly)
#   models\fem_surrogate  the structure model's weights
#   data\berlin           Berlin map data (4.5 GB), only with -Berlin
#   models\ag             Layout Generator model files, only with -Generator
#   docs                  local\docs (the housing guideline the Furnisher links to), if present
param(
    [string]$Out = "",        # default: <hub>\local\bundle
    [switch]$Berlin,
    [switch]$Generator
)
$ErrorActionPreference = "Stop"
$hub = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if (-not $Out) { $Out = Join-Path $hub "local\bundle" }
New-Item -ItemType Directory -Force $Out | Out-Null
function Copy-Tree($from, $to) {
    if (-not (Test-Path $from)) { Write-Host "SKIPPED  $from is not there"; return }
    New-Item -ItemType Directory -Force $to | Out-Null
    & robocopy $from $to /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy failed: $from" }
    Write-Host "OK       $to"
}

$archive = Join-Path $hub "archive"
if (Test-Path (Join-Path $archive ".git")) {
    $dirty = @(& git -C $archive status --porcelain).Count
    if ($dirty -gt 0) { Write-Host "NOTE     archive\ has $dirty uncommitted entries; the bundle holds committed work only" }
    $b = Join-Path $Out "archive.bundle"
    & git -C $archive bundle create $b --all 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "git bundle failed" }
    & git -C $archive rev-parse HEAD | Set-Content -LiteralPath (Join-Path $Out "archive.head.txt") -Encoding ascii
    Write-Host ("OK       archive.bundle  ({0:N0} MB, HEAD {1})" -f ((Get-Item $b).Length / 1MB), (Get-Content (Join-Path $Out "archive.head.txt")).Substring(0, 8))
    $facts = Join-Path $archive "archive\facts.sqlite"
    if (Test-Path $facts) { Copy-Item -LiteralPath $facts -Destination (Join-Path $Out "archive.facts.sqlite") -Force; Write-Host "OK       archive.facts.sqlite  (the stored measures; without it a new machine recomputes them, which takes many minutes)" }
} else { Write-Host "SKIPPED  archive\ is not a repository here" }

Copy-Tree (Join-Path $hub "local\models\fem_surrogate") (Join-Path $Out "models\fem_surrogate")
if (Test-Path (Join-Path $hub "local\docs")) { Copy-Tree (Join-Path $hub "local\docs") (Join-Path $Out "docs") }
if ($Berlin) { Copy-Tree (Join-Path $hub "local\data\berlin") (Join-Path $Out "data\berlin") } else { Write-Host "NOTE     Berlin map data not included (add -Berlin, 4.5 GB)" }
if ($Generator) { Copy-Tree (Join-Path $hub "local\models\ag") (Join-Path $Out "models\ag") } else { Write-Host "NOTE     Layout Generator model files not included (add -Generator)" }
Write-Host ""
Write-Host "Bundle in $Out. It holds project data and copyrighted material: carry it by hand, never publish it."
exit 0
