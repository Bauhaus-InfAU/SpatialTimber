# Stops the Design Studio version 53 started by start_studio_v53.ps1 (the old Composer clone's own stop).
. (Join-Path $PSScriptRoot "paths.ps1"); & (Join-Path $composer "tools\setup\stop_studio.ps1") -Home_ $studioHome; exit $LASTEXITCODE
