. (Join-Path $PSScriptRoot "paths.ps1"); & (Join-Path $composer "tools\setup\web_login.ps1") -CaddyDir $caddyDir; exit $LASTEXITCODE
