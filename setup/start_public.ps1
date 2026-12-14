. (Join-Path $PSScriptRoot "paths.ps1"); & (Join-Path $composer "tools\setup\start_public.ps1") -CaddyDir $caddyDir; exit $LASTEXITCODE
