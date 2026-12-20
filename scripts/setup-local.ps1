$ErrorActionPreference = "Stop"
$psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
if (-not (Test-Path $psql)) { $psql = "psql" }
$env:PGPASSWORD = if ($env:PGPASSWORD) { $env:PGPASSWORD } else { "postgres" }
& $psql -U postgres -h localhost -d postgres -v ON_ERROR_STOP=1 -f "$PSScriptRoot\provision-db.sql"
Write-Host "Databases and roles are ready."
