$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 24 LTS, then run this file again.' }
if (-not (Test-Path -LiteralPath 'data/littleward.sqlite')) {
    $secret = Read-Host 'Choose manager password (at least 12 characters)' -AsSecureString
    $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
    if ($env:ADMIN_PASSWORD.Length -lt 12) { throw 'Password must be at least 12 characters.' }
}
Write-Host 'Open http://localhost:4173. Shared username: manager. Use Connect team to sign in.'
try { node server.mjs } finally { Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue }
