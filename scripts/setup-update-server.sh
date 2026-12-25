#!/usr/bin/env bash
# A szerveren kell futtatni: elindítja a frissítések HTTPS-kiszolgálóját a 9248-as porton.
# Előfeltétel: az Nginx Proxy Managerben kért Let's Encrypt tanúsítvány a domainhez.
# Használat: sudo bash setup-update-server.sh   (többször is futtatható)
set -euo pipefail

DOMAIN="${UPDATE_DOMAIN:-updates.radam.hu}"
PORT=9248
NPM_CONTAINER="nginx-proxy-manager"
CONTAINER="sckk-updates"
WEB_ROOT="/var/www/updates"
CONF_DIR="/etc/sckk-updates"

fail() { echo "HIBA: $*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fail "sudo-val futtasd."
for cmd in docker openssl curl; do
  command -v "$cmd" >/dev/null || fail "Hiányzik: $cmd"
done
[[ -d "$WEB_ROOT/sckk/win" ]] || fail "Hiányzik a $WEB_ROOT/sckk/win mappa."

LE_DIR="$(docker inspect "$NPM_CONTAINER" \
  --format '{{range .Mounts}}{{if eq .Destination "/etc/letsencrypt"}}{{.Source}}{{end}}{{end}}')" \
  || fail "Nem található a(z) $NPM_CONTAINER konténer."
[[ -n "$LE_DIR" ]] || fail "Az Nginx Proxy Manager tanúsítványmappája nem található."

# A domainhez tartozó, legkésőbb lejáró tanúsítvány kiválasztása
CERT_NAME=""; BEST=0
for cert in "$LE_DIR"/live/*/fullchain.pem; do
  [[ -e "$cert" ]] || continue
  openssl x509 -in "$cert" -noout -checkend 0 >/dev/null || continue
  openssl x509 -in "$cert" -noout -checkhost "$DOMAIN" | grep -q "does match" || continue
  expires="$(date -d "$(openssl x509 -in "$cert" -noout -enddate | cut -d= -f2)" +%s)"
  if (( expires > BEST )); then BEST=$expires; CERT_NAME="$(basename "$(dirname "$cert")")"; fi
done
[[ -n "$CERT_NAME" ]] || fail "Nincs érvényes tanúsítvány a(z) $DOMAIN domainhez. Előbb kérd meg az Nginx Proxy Managerben."
echo "Tanúsítvány: $CERT_NAME"

mkdir -p "$CONF_DIR"
cat > "$CONF_DIR/default.conf" <<CONF
server {
    listen $PORT ssl;
    server_name $DOMAIN;
    root /var/www;
    autoindex off;

    ssl_certificate /etc/letsencrypt/live/$CERT_NAME/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$CERT_NAME/privkey.pem;

    location = /updates/sckk/win/latest.yml {
        try_files \$uri =404;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    }

    location /updates/sckk/win/ {
        try_files \$uri =404;
    }

    location / { return 404; }
}
CONF

# Host hálózat: a kérés a UFW 9248-as szabályán megy át, nem a Docker porttovábbításán.
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" --restart unless-stopped --network host \
  -v "$CONF_DIR:/etc/nginx/conf.d:ro" \
  -v "$WEB_ROOT:/var/www/updates:ro" \
  -v "$LE_DIR:/etc/letsencrypt:ro" \
  nginx:alpine >/dev/null

# Az NPM magától megújítja a tanúsítványt, naponta újratöltjük, hogy az új legyen érvényben
echo "17 4 * * * root docker exec $CONTAINER nginx -s reload >/dev/null 2>&1" > /etc/cron.d/sckk-updates
chmod 644 /etc/cron.d/sckk-updates

URL="https://$DOMAIN:$PORT/updates/sckk/win/latest.yml"
CODE=000
for _ in 1 2 3 4 5; do
  sleep 1
  CODE="$(curl -s -o /dev/null -m 5 -w '%{http_code}' --resolve "$DOMAIN:$PORT:127.0.0.1" "$URL" || true)"
  [[ "$CODE" == "000" ]] || break
done
case "$CODE" in
  200) echo "Kész: a frissítési szerver működik, és van kiadott verzió." ;;
  404) echo "Kész: a frissítési szerver működik, de még nincs feltöltött verzió." ;;
  *)   docker logs --tail 20 "$CONTAINER" >&2 || true; fail "A szerver nem válaszol megfelelően (HTTP $CODE)." ;;
esac
