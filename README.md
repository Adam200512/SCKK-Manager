# SCKK Manager

Electron és React alapú Windows alkalmazás a SeeMTA-n működő SCKK Taxi & Fuvar cég
adminisztrációjához: fuvarok, taxióra, vontatási kalkulátor, élő térkép, heti zárás, vizsgák,
számlatömbök, kassza, flotta.

| Mappa | Tartalom |
| --- | --- |
| `src`, `electron` | az asztali alkalmazás |
| `server-api` | PHP API a MariaDB adatbázishoz |
| `server-bot` | Discord bot (felvétel, rangok, moderáció, heti zárás) |
| `installer`, `scripts` | telepítő felülete, kiadó és szervertelepítő szkriptek |

## Fejlesztés

Node.js 22 kell hozzá. A titkok és szervercímek nincsenek a tárhelyben, a mintákból kell
létrehozni őket:

```powershell
npm ci
Copy-Item .env.example .env
Copy-Item app-config.env.example app-config.env
Copy-Item server-api\config.example.php server-api\config.php
npm run dev
```

A `npm run check:secrets` megnézi, hogy nem kerülne-e titok a gitbe.

## Windows telepítő

- `npm run build:win` elkészíti a telepítőt a `dist-electron` mappába.
- Az alkalmazás induláskor és időszakosan ellenőrzi a frissítéseket. A felhasználó a
  **Frissítések** menüpontból kézzel is ellenőrizhet, letölthet és telepíthet.

## Változó szerver-IP kezelése

Az app az `app-config.env` (fejlesztéskor a `.env`) fájl `SERVER_DDNS_HOST` domainjéből induláskor, percenként és
kapcsolódási hibánál lekéri a szerver aktuális IP-jét. Csak akkor vált át rá, ha az új
címen az API válaszol. Az `API_BASE` a kiinduló cím, ha a domain nem használható.

```env
API_BASE=http://api.example.com
SERVER_DDNS_HOST=sajatnev.duckdns.org
```

A `sckk.duckdns.org` címet a szerver tartja frissen. Beállítás:

1. Másold fel a `scripts/setup-duckdns.sh` fájlt a szerverre, és futtasd ott:

   ```bash
   bash setup-duckdns.sh
   ```

   Bekéri a DuckDNS tokent, kipróbálja, majd beállítja az 5 perces cron sort.
   A tokent a `~/.duckdns.conf` fájlba menti, amelyet csak a saját felhasználód olvashat.

2. A `radam.hu` DNS-kezelőjében töröld az `updates` A (és ha van, AAAA) rekordját,
   és vedd fel helyette ezt:

   | Név | Típus | Érték | TTL |
   | --- | --- | --- | --- |
   | `updates` | CNAME | `sckk.duckdns.org.` | 300 |

   Így az appfrissítés és az SFTP-kiadás is követi az IP-változást.

## Belépés és jogosultság

Az appban nincs kulcs vagy jelszó. A tag Discorddal lép be, a kapott kódot a szerver
(`server-api/auth.php`) váltja be, lekéri a szerepeit, és munkamenetet ad. Minden kérésnél a
szerver dönti el, mit tehet a tag: a szabályok az `ACTION_ACCESS` táblában vannak, ami nincs
benne, az tilos. A Discord-szerepeket 5 percenként újra ellenőrzi.

A vizsga könyvelés, a számlatömbök és a kassza joga (`DIRECTOR_GRANTED`) az Operatív vezetőnek sem jár
automatikusan: az Igazgató adja meg a **Felhasználók** menüben.

A bot külön kulcsot használ (`BOT_API_KEY`), ezzel csak a bot műveletei hívhatók. Az 1.2.5-ös és
régebbi appok közös kulcsa átmenetileg még él. Ha már mindenki frissített, így tiltható le:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\telepit-bot.ps1 -RegiKulcsTiltas
```

Az API tesztje PHP-t és egy eldobható MariaDB-t igényel, lásd `server-api/test/api.test.cjs`.

## SCKK BOT (Discord)

A `server-bot` mappában lévő bot a szerveren, az `sckk-bot` konténerben fut. Belépéskor
rangot ad, kezeli a felvételt és a kirúgást, a rangokat az adatbázisba írja, és kiteszi az
appból kért heti zárást. Az adatbázist csak az API-n (`server-api/bot.php`) keresztül éri el.

- **Telepítés és frissítés:** `powershell -ExecutionPolicy Bypass -File scripts\telepit-bot.ps1`
- **Discord-beállítás:** a Developer Portalon kell a *Server Members Intent*, a szerveren a
  *Szerepek kezelése*, *Csatornák kezelése*, *Üzenetek kezelése*, *Tagok kirúgása / kitiltása / időtúllépése* jog, és a bot szerepe legyen a kezelt szerepek fölött.
- **Moderáció (vezetőknek):** `/clear`, `/clearchat`, `/timeout`, `/untimeout`, `/kick`, `/ban`, `/unban`.
- **Ticketek:** a `/ticketpanel` kiteszi a nyitó gombot az adott szobába, a `/behiv` behív valakit a
  ticketbe. A ticket szobák a gomb kategóriájában jönnek létre.
- **Jármű figyelmeztetések:** a Flotta menüben mentett figyelmeztetést a bot kiírja a `CHANNELS.warnings` szobába.
- **Heti zárás sablonja:** a szerveren `~/sckk-bot/sablonok/heti-zaras.json`. Mentés után a
  következő kiírás már az újat használja, a telepítés nem írja felül.
- **Azonosítók (szobák, szerepek):** `server-bot/src/config.js`.
- **Napló:** `docker logs --tail 50 sckk-bot` · **Teszt:** `npm test` a `server-bot` mappában.

## Frissítési szerver telepítése (Ubuntu + Nginx Proxy Manager)

A frissítések publikus, HTTPS-en kiszolgált statikus fájlok. Az app a
`https://updates.radam.hu/updates/sckk/win/` címet (443-as port) használja. Ezt az
Nginx Proxy Manager (NPM) továbbítja a szerveren a 9248-as porton futó kiszolgálónak,
és a tanúsítványt is az NPM kéri és újítja meg.

### 1. Kiszolgáló és frissítési könyvtár

```bash
sudo ufw allow 9248/tcp
sudo adduser --disabled-password --gecos "" sckk-deploy
sudo usermod -aG www-data sckk-deploy
sudo install -d -o sckk-deploy -g www-data -m 2775 /var/www/updates/sckk/win
```

Az NPM felületén kérj Let's Encrypt tanúsítványt az `updates.radam.hu` domainhez
(HTTP ellenőrzéssel), majd másold a szerverre és futtasd a scriptet:

```bash
sudo bash setup-update-server.sh
```

A `scripts/setup-update-server.sh` megkeresi az NPM tanúsítványát, elindít egy Nginx
konténert (`sckk-updates`) a 9248-as porton, és kipróbálja. Ha az NPM-ben új
tanúsítványt hozol létre, futtasd újra.

Végül az NPM-ben az `updates.radam.hu` proxy host célja legyen
`https://A_SZERVER_BELSO_IP-JE:9248`, az SSL fülön pedig a fenti tanúsítvány.
A 9248-as portot a routeren csak az 1.2.1-es és régebbi appok miatt kell átirányítani.

### 2. Kiadási SFTP-kulcs

A fejlesztői Windows gépen hozz létre külön kulcsot:

```powershell
ssh-keygen -t ed25519 -C sckk-update -f "$env:USERPROFILE\.ssh\sckk-update"
```

A `.pub` fájl egy sorát add hozzá a szerveren a
`/home/sckk-deploy/.ssh/authorized_keys` fájlhoz. A sor elején korlátozd a kulcsot
SFTP-re (az `ssh-ed25519 AAAA...` részt a saját publikus kulcsodra cseréld):

```bash
sudo install -d -o sckk-deploy -g sckk-deploy -m 700 /home/sckk-deploy/.ssh
sudo nano /home/sckk-deploy/.ssh/authorized_keys
```

```text
restrict,command="internal-sftp" ssh-ed25519 AAAA... sckk-update
```

Állítsd be a jogosultságokat:

```bash
sudo chown sckk-deploy:sckk-deploy /home/sckk-deploy/.ssh/authorized_keys
sudo chmod 600 /home/sckk-deploy/.ssh/authorized_keys
```

A szerver SSH hostkulcsának SHA-256 ujjlenyomatát ezzel kérheted le:

```bash
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256
```

### 3. App és kiadási beállítások

Az alkalmazás projektjének `.env` és `app-config.env` fájljába is tedd be a publikus URL-t:

```env
UPDATE_SERVER_URL=https://updates.radam.hu/updates/sckk/win/
```

Az `.env` csak a fejlesztői gépen marad. A telepítőbe az `app-config.env` kerül be,
ezért abba csak nyilvános beállítást (szervercím, frissítési URL) írj, jelszót vagy
kulcsot **ne**. Ha a szerver címe változik, mindkét fájlban írd át.

A telepítő felülete az `installer` mappában van. A képek forrása az
`installer/design/art.html`, módosítás után: `npx electron installer/design/render.cjs`.

Másold le a `.env.deploy.example` fájlt `.env.deploy` néven, majd add meg benne:

```env
UPDATE_SSH_HOST=updates.example.com
UPDATE_SSH_PORT=22
UPDATE_SSH_USER=sckk-deploy
UPDATE_SSH_KEY_PATH=C:\Users\SAJAT_FELHASZNALO\.ssh\sckk-update
UPDATE_SSH_HOST_KEY_SHA256=SHA256:A_SZERVER_UJJLENYOMATA
UPDATE_SSH_REMOTE_PATH=/var/www/updates/sckk/win
SERVER_SSH=felhasznalo@A_SZERVER_CIME
```

A `.env.deploy` és a privát SSH-kulcs maradjon titkos; a `.env.deploy` nincs
becsomagolva az alkalmazásba.

### 4. Első kiadás és további frissítések

1. Növeld a `version` értékét a `package.json` fájlban (a már telepített verziónál
   nagyobbra; például `1.0.0` után `1.0.1`).
2. A fenti `UPDATE_SERVER_URL` és SFTP-beállítások után futtasd:

   ```powershell
   npm run release:win
   ```

3. A parancs elkészíti a Windows telepítőt, majd feltölti a telepítőt és a
   `.blockmap` fájlt. A `latest.yml` kerül fel utoljára.
4. Ellenőrizd, hogy a
   `https://updates.radam.hu/updates/sckk/win/latest.yml` cím HTTPS-en
   elérhető (a kiadás után HTTP 200 választ kell adnia).
5. Az első, updater nélküli telepítést használó gépekre egyszer kézzel telepítsd
   az új, updaterrel készült Setup `.exe`-t. Ezután a következő kiadások már az app
   **Frissítések** menüpontjából telepíthetők.

### 5. GitHub Release

Az `npm run release:win` és a `scripts/kiadas-jelszoval.ps1` a végén a GitHubra is kiteszi a
verziót: titokellenőrzés, commit, `vX.Y.Z` tag, push, majd Release a telepítővel. Ha ez nem
sikerül, az appfrissítést nem érinti, és külön is újrapróbálható: `npm run release:github`.
Első használat előtt egyszer be kell jelentkezni: `git credential-manager github login`.

Minden további kiadásnál emeld a verziószámot, majd futtasd újra a
`npm run release:win` parancsot. A frissítési szerver HTTPS-t használ; HTTP-s
frissítési URL-t az app szándékosan nem fogad el.

## Aláírás

A Windows telepítők jelenleg nincsenek digitálisan aláírva. Éles terjesztéshez
code-signing tanúsítvány ajánlott a SmartScreen figyelmeztetések csökkentésére.


## Licenc

A forráskód [MIT licencű](LICENSE). A licenc nem vonatkozik a játékból származó térkép- és
radarképekre (`src/radarv4.webp`, `src/terkep-zona-alap.png`, `src/assets/*-map.webp`) és az
SCKK logóra. A Barlow betűtípus az [SIL Open Font License](src/assets/fonts/OFL.txt) alatt áll.
