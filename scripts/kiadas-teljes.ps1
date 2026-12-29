# Teljes kiadás jelszóval: előbb a szerver és a bot, utána az appfrissítés és a GitHub.
# A dist-electron mappában már kész telepítőt teszi ki. Ha a szerver frissítése hibázik, az app nem kerül ki.
$ErrorActionPreference = 'Stop'
Read-Host 'A szerver jelszavát többször kérni fogja. Nyomj Entert az induláshoz'
& (Join-Path $PSScriptRoot 'telepit-bot.ps1')
& (Join-Path $PSScriptRoot 'kiadas-jelszoval.ps1')
