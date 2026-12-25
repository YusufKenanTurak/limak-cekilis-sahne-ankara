# Bu klasörün içinde çalıştırın. /cekilis-sahne uygulamasına dokunmaz.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
New-Item -ItemType Directory -Force -Path data, logs | Out-Null
node --version
npm ci
npm run build
node scripts\yaz-kimlik.js
Write-Output 'Hazırlık bitti. Veritabanı ve hizmet adımları SUNUCU.md dosyasındadır.'
