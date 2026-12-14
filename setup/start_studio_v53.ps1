# Starts the Design Studio version 53 from the old Composer clone (repos\SpatialTimber-Building_Composer), with its own keeper, on port 8765.
# Until the switch-over this is the same as start_studio.ps1; after it, this is the way back: Stop studio, then Start studio (version 53).
. (Join-Path $PSScriptRoot "paths.ps1"); & (Join-Path $composer "tools\setup\start_studio.ps1") -Home_ $studioHome -Projects $projects; exit $LASTEXITCODE
