# Isolated local TEST backend - port 4014, database hospitality_core_test (from the worktree .env).
# Contains NO secrets. Everything below either removes an inherited override, sets a harmless
# placeholder, or generates/amends a value in memory that is never written or printed.
$wt = "C:\Users\Administrator\Documents\Razzo Risiti Hospitality - EPIC1\phase2-p203-worktree\backend"
Set-Location $wt

# 1. Never inherit a database target from the launching shell (dotenv does not override
#    variables that already exist, which is how the 4001 server ended up on the dev database).
foreach ($n in 'DATABASE_URL','DIRECT_DATABASE_URL','SHADOW_DATABASE_URL','TEST_DATABASE_URL','TEST_DIRECT_DATABASE_URL') {
  Remove-Item "Env:$n" -ErrorAction SilentlyContinue
}

# 1b. Larger connection pool for browser-level concurrency. The .env test URL is tuned for serial test runs
#     (tiny pool) and the server crashed with Prisma P2028 under a browser crawl. Same database, more connections.
$envLine = Get-Content (Join-Path $wt ".env") | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = $envLine.Substring('DATABASE_URL='.Length).Trim().Trim('"')
$u = [regex]::Replace($u, '([?&])(connection_limit|pool_timeout)=[^&]*&?', '$1').TrimEnd('?', '&')
$sep = if ($u.Contains('?')) { '&' } else { '?' }
$env:DATABASE_URL = $u + $sep + "connection_limit=12&pool_timeout=30"

# 2. Own Redis logical database (index 2) so no key, lock or session can collide with the dev backend (index 0).
$env:REDIS_URL = "redis://127.0.0.1:6379/2"

# 3. Fresh random session-signing secret: no session minted by any other server is valid here.
$bytes = New-Object byte[] 48; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:JWT_SECRET = [Convert]::ToBase64String($bytes)

# 4. Integrations disabled: placeholder credentials + gateway pointed at a closed local port.
$env:MPESA_CONSUMER_KEY = "disabled-isolated-test"; $env:MPESA_CONSUMER_SECRET = "disabled-isolated-test"
$env:MPESA_PASSKEY = "disabled-isolated-test"; $env:MPESA_SHORTCODE = "000000"
$env:MPESA_ENVIRONMENT = "sandbox"; $env:MPESA_CALLBACK_BASE_URL = "http://localhost:4014"
$env:RAZZO_PAY_BASE_URL = "http://127.0.0.1:9"; $env:RAZZO_PAY_ENVIRONMENT = "sandbox"
$env:RAZZO_PAY_REFRESH_TOKEN = "disabled-isolated-test"; $env:RAZZO_PAY_WEBHOOK_SECRET = "disabled-isolated-test"
$env:CLOUDINARY_API_KEY = "disabled-isolated-test"; $env:CLOUDINARY_API_SECRET = "disabled-isolated-test"
foreach ($n in 'GMAIL_USER','GMAIL_APP_PASSWORD','GMAIL_FROM_ADDRESS','RESEND_API_KEY','BREVO_SMTP_USER','BREVO_SMTP_PASSWORD','BREVO_FROM_ADDRESS') {
  Remove-Item "Env:$n" -ErrorAction SilentlyContinue   # no email credentials => every send fails safely
}

# 5. Workers off (event dispatcher, subscribers, OTA poller, hold sweeper), own port and frontend origin.
$env:BACKGROUND_WORKERS_ENABLED = "false"
$env:PORT = "4014"
$env:FRONTEND_URL = "http://localhost:8094"

npx.cmd tsx src/server.ts
