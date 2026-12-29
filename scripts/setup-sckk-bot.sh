#!/usr/bin/env bash
# A szerveren fut, a telepit-bot.ps1 indítja: frissíti az SCKK API-t, majd elindítja a botot.
# A bot tokenjét csak az első telepítéskor kéri be, a képernyőn nem jelenik meg.
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
API_DIR="$HOME/SCKK-APP"
BOT_DIR="$HOME/sckk-bot"
API_URL="http://127.0.0.1:8090/api.php"

fail() { echo "HIBA: $*" >&2; exit 1; }

[[ -f "$API_DIR/api.php" && -f "$API_DIR/config.php" ]] || fail "Nem találom az API-t itt: $API_DIR"
CONFIG="$API_DIR/config.php"
DISABLE_LEGACY=0; [[ "${1:-}" == "--regi-kulcs-tiltas" ]] && DISABLE_LEGACY=1

# Egy define('NEV', 'ertek') sor értéke a megadott fájlból
config_value() { sed -nE "s/^define\('$1', *'([^']*)'\);.*/\1/p" "$2"; }
# A Discord a client id + secret párost ellenőrzi; a secret a standard bemeneten megy át
discord_secret_ok() {
  [[ "$(printf 'user = "%s:%s"\n' "$1" "$2" |
    curl -sS -m 15 -o /dev/null -w '%{http_code}' -K - -d grant_type=client_credentials -d scope=identify \
      https://discord.com/api/v10/oauth2/token)" == 200 ]]
}

# A titkok a parancssorban se látszódjanak, ezért a curl a standard bemeneten kapja őket
api_works() {
  printf 'header = "X-API-Key: %s"\n' "$API_KEY" |
    curl -sS -m 15 -K - "$API_URL?action=$1" | grep -q "$2"
}
discord_status() {
  printf 'header = "Authorization: Bot %s"\n' "$1" |
    curl -sS -m 15 -o /dev/null -w '%{http_code}' -K - "https://discord.com/api/v10/$2"
}

# ── Token ────────────────────────────────────────────────────────────────────
TOKEN=""
[[ -f "$BOT_DIR/.env" ]] && TOKEN="$(sed -n 's/^DISCORD_BOT_TOKEN=//p' "$BOT_DIR/.env")"
# Ha a mentett token már nem érvényes (újat generáltál), újra bekérjük
if [[ -z "$TOKEN" || "$(discord_status "$TOKEN" users/@me)" == 401 ]]; then
  read -rsp "SCKK BOT token: " TOKEN; echo
fi
[[ "$TOKEN" =~ ^[A-Za-z0-9._-]+$ ]] || fail "Hibás token formátum."
[[ "$(discord_status "$TOKEN" users/@me)" == 200 ]] || fail "A Discord nem fogadta el a tokent."
[[ "$(discord_status "$TOKEN" guilds/1576221906284056777)" == 200 ]] || fail "A bot nincs bent az SCKK Discord szerveren. Előbb hívd meg."

# ── API ──────────────────────────────────────────────────────────────────────
PHP_FILES=(core.php auth.php bot.php office.php fleet.php init.php api.php)
for file in "${PHP_FILES[@]}"; do
  docker exec -i sckk-api php -l < "$SRC/server-api/$file" >/dev/null || fail "Hibás PHP fájl: $file"
done

# Új config.php: a bot saját kulcsot kap, a Discord secret pedig az appból ide kerül
NEW_CONFIG="$(mktemp)"
trap 'rm -f "$NEW_CONFIG"' EXIT
API_KEY="$(config_value BOT_API_KEY "$CONFIG")"
[[ -n "$API_KEY" ]] || API_KEY="$(openssl rand -hex 32)"
CLIENT_ID="$(config_value DISCORD_CLIENT_ID "$CONFIG")"
[[ -n "$CLIENT_ID" ]] || CLIENT_ID="1576221523222732870"
CLIENT_SECRET="$(config_value DISCORD_CLIENT_SECRET "$CONFIG")"
if (( DISABLE_LEGACY )); then
  echo "Az 1.2.5-ös és régebbi appok ezután nem működnek."
  echo "Előbb a Developer Portalon (OAuth2 > Reset Secret) kérj új client secretet."
  CLIENT_SECRET=""
fi
if [[ -z "$CLIENT_SECRET" ]]; then
  read -rsp "Discord client secret: " CLIENT_SECRET; echo
fi
[[ "$CLIENT_SECRET" =~ ^[A-Za-z0-9_-]+$ ]] || fail "Hibás client secret formátum."
discord_secret_ok "$CLIENT_ID" "$CLIENT_SECRET" || fail "A Discord nem fogadta el a client secretet."
{
  echo '<?php'
  echo '// A telepit-bot.ps1 készítette. A minta: server-api/config.example.php'
  echo "define('BOT_API_KEY', '$API_KEY');"
  echo "define('DISCORD_CLIENT_ID', '$CLIENT_ID');"
  echo "define('DISCORD_CLIENT_SECRET', '$CLIENT_SECRET');"
  # A közös kulcs csak a régi appok miatt marad, a --regi-kulcs-tiltas kiveszi
  (( DISABLE_LEGACY )) || grep -E "^define\('API_KEY'," "$CONFIG" || true
  grep -E "^define\('DB_(HOST|PORT|USER|PASS|NAME)'," "$CONFIG"
} > "$NEW_CONFIG"
[[ "$(grep -c "^define('DB_" "$NEW_CONFIG")" == 5 ]] || fail "A config.php adatbázis-beállításait nem tudtam átvenni."
docker exec -i sckk-api php -l < "$NEW_CONFIG" >/dev/null || fail "Hibás lett az új config.php."

BACKUP="$(realpath "$API_DIR/..")/sckk-api-mentes-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 "$BACKUP"
for file in config.php "${PHP_FILES[@]}"; do
  [[ ! -f "$API_DIR/$file" ]] || cp -p "$API_DIR/$file" "$BACKUP/"
done
restore() {
  # Előbb az api.php, mert a régi config.php csak a régi api.php fájllal működik
  cp "$BACKUP/api.php" "$API_DIR/api.php"
  cat "$BACKUP/config.php" > "$CONFIG"
  fail "$1 A régi API-t visszaállítottam."
}
install_php() { cp "$SRC/server-api/$1" "$API_DIR/$1"; chmod 644 "$API_DIR/$1"; }
# Előbb az új táblák és oszlopok, mert az új auth.php már számít rájuk
install_php core.php
install_php init.php
# A mappa helye a konténerben a csatolástól függ, ezért ott keressük, ahol az imént bemásolt init.php látszik
INIT_PATH=""
while IFS= read -r dir; do
  [[ -n "$dir" ]] || continue
  if docker exec sckk-api grep -q fleet_vehicles "$dir/init.php" </dev/null 2>/dev/null; then INIT_PATH="$dir/init.php"; break; fi
done < <(docker inspect -f '{{range .Mounts}}{{println .Destination}}{{end}}' sckk-api)
if [[ -z "$INIT_PATH" ]]; then
  docker inspect -f '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}' sckk-api >&2
  restore "Az új init.php nem látszik a konténerben."
fi
INIT_RESULT="$(docker exec sckk-api php "$INIT_PATH" 2>&1)" || { echo "$INIT_RESULT" >&2; restore "Az adatbázis frissítése nem futott le."; }
if [[ "$INIT_RESULT" != *'"success":true'* || "$INIT_RESULT" == *'"status":"error"'* ]]; then
  echo "$INIT_RESULT" >&2
  restore "Az adatbázis frissítése hibát adott."
fi
# Az új api.php a többi fájlra épül, ezért utoljára kerül be. A cat megtartja a config.php jogosultságait.
for file in bot.php office.php fleet.php auth.php; do install_php "$file"; done
cat "$NEW_CONFIG" > "$CONFIG"
cp "$SRC/server-api/api.php" "$API_DIR/api.php"
sleep 3 # a PHP gyorsítótára ennyi időn belül észreveszi a cserét

api_works bot_closing_next '"success":true' || restore "A bot kulcsával nem működik az API."
curl -sS -m 15 "$API_URL?action=users_list" | grep -q '"success":false' || restore "Az API kulcs nélkül is kiadott adatot."
curl -sS -m 15 -H 'Content-Type: application/json' -d '{"code":"proba"}' "$API_URL?action=auth_login" |
  grep -q 'nem fogadta el a bel' || restore "A Discord-belépés nem érhető el a szerverről."
echo "Az API frissült. A régi mentése: $BACKUP"
if (( DISABLE_LEGACY )); then echo "A régi közös kulcs letiltva."; else echo "A régi appok közös kulcsa még él."; fi

# ── Bot ──────────────────────────────────────────────────────────────────────
mkdir -p "$BOT_DIR/sablonok"
rm -rf "$BOT_DIR/src"
cp -r "$SRC/server-bot/src" "$BOT_DIR/src"
cp "$SRC"/server-bot/{package.json,package-lock.json,Dockerfile,docker-compose.yml,.dockerignore} "$BOT_DIR/"
# A szerveren már átírt sablont nem írjuk felül
[[ -f "$BOT_DIR/sablonok/heti-zaras.json" ]] || cp "$SRC/server-bot/sablonok/heti-zaras.json" "$BOT_DIR/sablonok/"
chmod 755 "$BOT_DIR/sablonok"; chmod 644 "$BOT_DIR/sablonok/heti-zaras.json"
( umask 077
  printf 'DISCORD_BOT_TOKEN=%s\nAPI_URL=http://sckk-api/api.php\nAPI_KEY=%s\n' "$TOKEN" "$API_KEY" > "$BOT_DIR/.env" )

cd "$BOT_DIR"
docker compose up -d --build
echo "Várok a bot indulására…"
for _ in $(seq 1 20); do
  sleep 2
  if docker logs sckk-bot 2>&1 | grep -q 'Teljes szinkron'; then
    docker logs --tail 20 sckk-bot
    echo "Kész: az SCKK BOT fut."
    exit 0
  fi
done
docker logs --tail 30 sckk-bot
fail "A bot elindult, de a szinkron nem készült el. A fenti napló mutatja az okát."
