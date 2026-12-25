#!/usr/bin/env bash
# A szerveren kell futtatni: 5 percenként beküldi a szerver aktuális IP-jét a DuckDNS-nek.
# Használat: bash setup-duckdns.sh   (a tokent bekéri, a képernyőn nem jelenik meg)
set -euo pipefail

DOMAIN="sckk"
CONF="$HOME/.duckdns.conf"
CRON_LINE="*/5 * * * * curl -sS -m 30 -K $CONF -o /dev/null"

command -v curl >/dev/null    || { echo "Hiányzik a curl: sudo apt install curl"; exit 1; }
command -v crontab >/dev/null || { echo "Hiányzik a cron: sudo apt install cron"; exit 1; }

read -rsp "DuckDNS token: " TOKEN; echo
[[ "$TOKEN" =~ ^[A-Za-z0-9-]+$ ]] || { echo "Hibás token formátum."; exit 1; }

umask 077
TMP_CONF="$(mktemp)"
trap 'rm -f "$TMP_CONF"' EXIT
printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&ip="\n' "$DOMAIN" "$TOKEN" > "$TMP_CONF"

RESULT="$(curl -sS -m 30 -K "$TMP_CONF")"
if [[ "$RESULT" != "OK" ]]; then
  echo "A DuckDNS elutasította a frissítést (válasz: $RESULT). Ellenőrizd a tokent."
  exit 1
fi
mv "$TMP_CONF" "$CONF"

EXISTING="$(crontab -l 2>/dev/null | grep -vF "$CONF" || true)"
{ [[ -z "$EXISTING" ]] || printf '%s\n' "$EXISTING"; printf '%s\n' "$CRON_LINE"; } | crontab -
echo "Kész: a $DOMAIN.duckdns.org 5 percenként frissül."
