# Feltölti az SCKK BOT-ot és az API új fájljait a szerverre, majd elindítja a telepítést.
# Kétszer kéri a szerver jelszavát (feltöltés, telepítés), első alkalommal a bot tokenjét is.
# Ha már mindenki az új appot használja: telepit-bot.ps1 -RegiKulcsTiltas
param([switch]$RegiKulcsTiltas)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = (Get-Content (Join-Path $root '.env.deploy') | Select-String '^SERVER_SSH=(.+)$').Matches.Groups[1].Value.Trim()
$package = Join-Path $env:TEMP 'sckk-bot.tgz'

& "$env:SystemRoot\System32\tar.exe" -czf $package --exclude node_modules --exclude .env --exclude test -C $root server-bot server-api/core.php server-api/auth.php server-api/api.php server-api/bot.php server-api/office.php server-api/fleet.php server-api/init.php -C $PSScriptRoot setup-sckk-bot.sh
if ($LASTEXITCODE) { throw 'A csomagolás nem sikerült.' }
scp -o PubkeyAuthentication=no $package "${server}:sckk-bot.tgz"
if ($LASTEXITCODE) { throw 'A feltöltés nem sikerült.' }
Remove-Item $package
$option = if ($RegiKulcsTiltas) { '--regi-kulcs-tiltas' } else { '' }
ssh -t -o PubkeyAuthentication=no $server 'd=$(mktemp -d) && tar -xzf sckk-bot.tgz -C $d && rm sckk-bot.tgz && bash $d/setup-sckk-bot.sh OPCIO; r=$?; rm -rf $d; exit $r'.Replace('OPCIO', $option)
if ($LASTEXITCODE) { throw 'A telepítés nem sikerült, a fenti üzenet mutatja az okát.' }
