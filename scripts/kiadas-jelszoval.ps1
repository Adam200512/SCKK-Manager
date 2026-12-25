# Tartalék kiadás, ha az "npm run release:win" SSH-kulcsát nem fogadja el a szerver.
# A dist-electron mappában lévő kész telepítőt tölti fel, jelszóval, a .env.deploy SERVER_SSH felhasználójával.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = (Get-Content (Join-Path $root '.env.deploy') | Select-String '^SERVER_SSH=(.+)$').Matches.Groups[1].Value.Trim()
$dist = Join-Path $root 'dist-electron'
$version = (Get-Content (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$setup = "SCKK Manager Setup $version.exe"
$package = Join-Path $env:TEMP 'sckk-release.tar'

if (-not (Select-String -Path (Join-Path $dist 'latest.yml') -SimpleMatch "version: $version" -Quiet)) {
  throw "A latest.yml nem a(z) $version verzióhoz tartozik. Előbb készítsd el a buildet."
}
& "$env:SystemRoot\System32\tar.exe" -cf $package -C $dist $setup "$setup.blockmap" latest.yml
if ($LASTEXITCODE) { throw 'A csomagolás nem sikerült.' }
Write-Host "Feltöltés: $version (a szerver jelszavát kéri)"
scp -o PubkeyAuthentication=no $package "${server}:sckk-release.tar"
if ($LASTEXITCODE) { throw 'A feltöltés nem sikerült.' }
Remove-Item $package
# A latest.yml kerül be utoljára, így az appok csak a teljes feltöltés után látják az új verziót
Write-Host 'Közzététel (a szerver és a sudo jelszavát kéri)'
ssh -t -o PubkeyAuthentication=no $server 'w=/var/www/updates/sckk/win; d=$(mktemp -d) && tar -xf sckk-release.tar -C $d && rm sckk-release.tar && sudo cp $d/*.exe $d/*.blockmap $w/ && sudo chown --reference=$w/latest.yml $w/*.exe $w/*.blockmap && sudo chmod 644 $w/*.exe $w/*.blockmap && sudo cp $d/latest.yml $w/latest.yml; r=$?; rm -rf $d; exit $r'
if ($LASTEXITCODE) { throw 'A közzététel nem sikerült, a fenti üzenet mutatja az okát.' }
Write-Host "Kész: a(z) $version verzió kint van."
& node (Join-Path $PSScriptRoot 'github-release.cjs')
