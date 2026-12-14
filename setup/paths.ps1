# Where things are in the hub layout. Dot-sourced by the scripts in this folder.
$hub      = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$composer = Join-Path $hub "repos\SpatialTimber-Building_Composer"
$studioHome = Join-Path $hub "local\STC_studio"
$projects = Join-Path $hub "local\STC_studio_projects"
$caddyDir = Join-Path $hub "setup\caddy"