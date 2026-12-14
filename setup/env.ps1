# Dot-source this before any npm, node or server command of the hub:  . <repository>\setup\env.ps1
# It puts Node 20.11.0 (fnm) first on PATH for this process only. A shell opened before the machine PATH was changed,
# or one started by an editor, can still find Node 24; results of the Furnisher depend on the Node version.
$node20 = Join-Path $env:APPDATA "fnm\node-versions\v20.11.0\installation"
if (-not (Test-Path (Join-Path $node20 "node.exe"))) { throw "Node 20.11.0 not found at $node20 (fnm install 20.11.0)" }
if (($env:Path -split ";")[0] -ne $node20) { $env:Path = $node20 + ";" + $env:Path }
$v = (& node -v)
if ($v -ne "v20.11.0") { throw "node is $v, expected v20.11.0" }