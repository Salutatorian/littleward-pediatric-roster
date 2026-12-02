$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 24 LTS, then run this file again.' }
$env:HOST = '0.0.0.0'
$env:PORT = '4173'
Write-Host 'Open http://localhost:4173. On first launch create your manager account in the browser.'
Write-Host 'Keep this window open. Nurses on your local network can use this computer''s network address on port 4173.'
node server.mjs
