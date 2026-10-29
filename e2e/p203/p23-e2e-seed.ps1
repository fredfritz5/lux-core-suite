# Seeds FICTIONAL organizations into the DISPOSABLE TEST database only, for WP-8C browser acceptance.
# Connection strings are read into this process only; nothing is printed.
$root = "C:\Users\Administrator\Documents\Razzo Risiti Hospitality - EPIC1"
function Get-EnvValue($file, $key) { $l = Get-Content $file | Where-Object { $_ -match "^$key=" } | Select-Object -First 1; if (-not $l) { return $null }; return $l.Substring($key.Length + 1).Trim().Trim('"') }
$isolated = Join-Path $root "phase2-p203-worktree\backend\.env"
foreach ($n in 'DIRECT_DATABASE_URL','SHADOW_DATABASE_URL','TEST_DATABASE_URL','TEST_DIRECT_DATABASE_URL') { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }
$env:DATABASE_URL = Get-EnvValue $isolated 'TEST_DATABASE_URL'
$env:JWT_SECRET = "seed-only-not-used-for-signing-0000000000000000"
$env:REDIS_URL = "redis://127.0.0.1:6379/2"
Set-Location (Join-Path $root "phase2-p203-worktree\backend")
& (Join-Path $root ".runtime\e2e\node_modules\.bin\tsx.cmd") (Join-Path $root ".runtime\e2e\seed-p203.ts")
