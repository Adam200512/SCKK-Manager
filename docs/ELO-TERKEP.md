# Élő térkép

A **Élő térkép** menüpont a szolgálatban lévő tagokat mutatja a radarv4 térképen, taxi vagy vontató ikonnal.
Az ikonra kattintva látszik a név, a rang, a jármű (a profilból), az állapot és a helyzet frissessége.

| Szabály | Működés |
| --- | --- |
| Szolgálat | Csak a szolgálatba lépett tag látszik. Kijelentkezéskor azonnal, bezárt appnál vagy elszállt netnél 45 mp után tűnik el. |
| Ikon | A Discord részleg dönti el. Akinek mindkettő megvan, a Taxi / Vontatás kapcsolóval választ. Részleg nélkül taxi. |
| Állapot | **Fuvarban**, ha fut a taxiórája. Szüneteltetett vagy leállított óránál **Szabad**. A csak vontatósok ezért mindig szabadok. |
| Láthatóság | Minden bejelentkezett tag lát minden szolgálatban lévőt, szolgálaton kívül is. |

## Élesítés és teszt

**1. Szerver.** Töltsd fel az új `server-api/api.php` fájlt a régi helyére. A `live_positions` tábla az első
hívásnál magától létrejön. Amíg a régi fájl fut, a térkép oldal ezt ki is írja, az app többi része működik.

**2. Indítás.** `npm run dev`, vagy telepítőhöz `npm run build:win`.

**3. Radar.** Ha a radar a szokásos helyén van (bal alsó sarok), nincs mit beállítani: szolgálatba lépéskor az app
magától megkeresi. A SeeMTA fusson **ablakos vagy keret nélküli** módban, mert valódi teljes képernyőnél a kép
fekete lehet. Ha a radart áthelyezted vagy átméretezted:

1. Élő térkép → **Radar beállítása** → válaszd ki a játék ablakát → **Kép készítése**, majd 5 mp alatt válts a játékra.
2. A piros keret a szokásos helyet mutatja. Ha nem a radaron van, húzz egy újat, a saját nyilad legyen a közepén.
3. **Mentés és próba**. Az első keresés néhány másodperc.

**4. Ellenőrizd:**

- [ ] Szolgálatba lépés után „Megvan a helyzeted” üzenet jön, és a pont tényleg ott van, ahol állsz.
- [ ] Szolgálatba lépés után vezetés közben követ, akkor is, ha az app más oldalon vagy a játék mögött van.
- [ ] Egy másik tag gépén is látszol, jó ikonnal, névvel, ranggal és járművel.
- [ ] Taxióra indításakor pár másodperc múlva „Fuvarban”, szünetnél és lezárásnál „Szabad”.
- [ ] Szolgálat leadása után eltűnsz a többieknél is.

Ha nem találja meg a helyzeted, küldj egy képernyőképet, amin látszik a radar. Addig a **Kézi helyzet** gombbal
bejelölheted magad; ez a keresést is segíti.

## Honnan jöhet a helyzet?

A SeeMTA-nak nem találtam nyilvános API-ját, ezért minden tag appja a **saját** helyzetét állapítja meg, és a
szerverünk gyűjti össze.

| | Megoldás | Automatikus | Kockázat | Állapot |
| --- | --- | --- | --- | --- |
| A | **Radar felismerése képről** | igen | kicsi: csak képet olvas, a játékhoz nem nyúl | **kész** |
| B | **Kézi bejelölés** a térképen | nem | nincs | **kész**, tartalék |
| C | **SeeMTA küldi** a szerverünknek | igen | nincs, a legpontosabb | a SeeMTA fejlesztőin múlik |
| D | **Koordináta szövegből** (MTA napló vagy képernyőfelirat) | igen | kicsi | csak ha a játék kiírja a koordinátát |
| E | **Nagytérkép felismerése** képről | félig | kicsi | terv, ha a radar nem olvasható jól |
| F | Játék memóriájának olvasása, DLL | igen | **kitiltás** | nem javaslom |

**A – Radar.** Az app 1,5 mp-enként kivágja a radart a játékablak képéből, és megkeresi, a térkép melyik részére
illik, tetszőleges elforgatással. Csak a fehér utakat (és a sárga útvonalat) hasonlítja, mert a radar többi része
áttetsző. A felülnézeti és a döntött, 3D-s radart is ismeri. A kevésbé biztos találatot egy második képkocka
igazolja. A képek a gépen maradnak.
Kód: `src/livemap/` (`locator.js` illesztés, `tracker.js` követés, `capture.js` ablakkép).

**C – SeeMTA.** Szerveroldalon a `getElementPosition` és a `fetchRemote` elég hozzá: 3-5 mp-enként egy hívás a
szolgálatban lévőkről. Nálunk ehhez külön végpont és külön kulcs kell (a mostani kulcsot ne add ki), valamint
játékosnév–Discord összerendelés. A `live_positions` tábla és a térkép változatlan maradhat.

**D – Szöveg.** Az MTA `console.log` fájljában csak az van, amit a szerver kiír. Átszámítás (becslés, ismert
városok alapján, kb. ±50 egység): `x = (X + 3260) / 6520`, `y = (3260 - Y) / 6520`.

**F – Memória.** Az MTA csalásvédelme a trénereket és a beinjektált DLL-eket kitiltással bünteti.

## Feltevések, amiket a játékban kell ellenőrizni

- **A SeeMTA szabályzatát nem tudtam elolvasni** (az oldal nem adta ki a szövegét). Mielőtt a tagoknak kiadod,
  kérdezd meg egy admintól, hogy a radarról olvasó, helyzetet megosztó app engedélyezett-e.
- Élő játékban nem mértem, csak kimentett képernyőképeken és utánzott vezetésen (lásd lent).
- Más felbontásnál a radar mérete az ablak magasságával arányos. A képek 1920×1080-asak voltak; eltérő méretnél az
  app több nagyítást is végigpróbál, ez tovább tarthat.
- Út nélküli helyen (tenger, sivatag, hegyoldal, belső tér) nincs mihez illeszteni: ilyenkor az utolsó ismert
  helyzet marad.
- Az élő szerveren a `server-api/api.php` fut (nem a régebbi Node változat).

## Mérés (1.2.4)

| Próba | Eredmény |
| --- | --- |
| 44 valódi SeeMTA radarkép (40 felülnézeti, 4 döntött) pontatlan kerettel, 720p és 1440p méretben is | mind a 44 felismerve |
| 27 radar nélküli képrészlet | 1 téves találat |
| A régi eljárás 6 valódi radarképen | 1 felismerve |
| Utánzott vezetés, ahol az út látszik | átlagosan 2 egység eltérés (a térkép 6655 egység széles) |

A térkép az appban a `radarv4.webp` fele akkora felbontású másolata (`src/assets/live-map.webp`), hogy ne foglaljon
közel 180 MB memóriát.

## Szerver API

| Hívás | Törzs | Mit csinál |
| --- | --- | --- |
| `livemap_list` | – | szolgálatban lévő tagok |
| `livemap_duty` | `user_id, on_duty, division` | szolgálat be / ki |
| `livemap_update` | `user_id, division, position?` | életjel 4 mp-enként; `position`: `{x, y, source}`, 0..1 a térképen |
