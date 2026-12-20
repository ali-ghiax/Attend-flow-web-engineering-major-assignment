$ErrorActionPreference = "Stop"
$psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
$dump = Join-Path $env:TEMP "attendflow-restore-drill.sql"
$env:PGPASSWORD = "postgres"
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" -U postgres -h localhost -d attendflow -f $dump
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
& $psql -U postgres -h localhost -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'attendflow_restore' AND pid <> pg_backend_pid();"
& $psql -U postgres -h localhost -d postgres -c "DROP DATABASE IF EXISTS attendflow_restore;"
& $psql -U postgres -h localhost -d postgres -c "CREATE DATABASE attendflow_restore OWNER attendflow_migrator;"
& $psql -U postgres -h localhost -d attendflow_restore -f $dump
if ($LASTEXITCODE -ne 0) { throw "restore failed" }
$countSql = Join-Path $env:TEMP "attendflow-restore-count.sql"
Set-Content -Path $countSql -Value 'SELECT COUNT(*) FROM "Institution";' -Encoding ascii
$count = (& $psql -U postgres -h localhost -d attendflow_restore -t -A -f $countSql).Trim()
Write-Host "Restore drill institution count: $count"
if ([int]$count -lt 1) { throw "Restore drill did not recover institution rows." }
