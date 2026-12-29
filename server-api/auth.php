<?php
// Belépés Discorddal és jogosultság-ellenőrzés. Minden kérés ezen megy át (authorize).
// Az azonosítók az app electron/auth.cjs és a bot src/config.js fájljában is szerepelnek.

const DISCORD_API          = 'https://discord.com/api/v10';
const DISCORD_REDIRECT_URI = 'http://localhost:7373/callback';
const DISCORD_GUILD        = '1576221906284056777';
const DISCORD_MEMBER_ROLE  = '1576228625177383072';

// Alacsonyabbtól a magasabb felé, a legmagasabb rang nyer
const DISCORD_RANKS = [
    '1576228511495233597' => 'Tanuló Sofőr',
    '1576228508680855822' => 'Sofőr',
    '1576228434647064596' => 'Szakképzett Sofőr',
    '1576228344591163562' => 'Operatív vezető',
    '1576227999664046190' => 'Igazgató',
];
const DISCORD_DIVISIONS = [
    'TAXI'     => ['1583195145497485383', '1576227999664046190', '1583195391904579775'],
    'VONTATÁS' => ['1583195072231637012', '1576227999664046190', '1583195391904579775'],
];
const LEADER_RANKS = ['Operatív vezető', 'Igazgató'];

const PERMISSIONS = [
    'can_manage_users', 'can_manage_tariffs', 'can_view_all_trips', 'can_manage_weekly_payments',
    'can_manage_paintjob', 'can_edit_vehicles', 'can_manage_exams', 'can_manage_invoices', 'can_manage_cash',
];
// Ezek az Operatív vezetőnek sem járnak automatikusan: csak az Igazgatónak, és akinek ő megadja
const DIRECTOR_GRANTED = ['can_manage_exams', 'can_manage_invoices', 'can_manage_cash'];

const SESSION_DAYS    = 7;
const RECHECK_SECONDS = 300; // ennyi időnként kérdezzük meg újra a Discordot a tag szerepeiről

function ensureSessionTable($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS api_sessions (
        token_hash CHAR(64) PRIMARY KEY,
        user_id INT NOT NULL,
        discord_token VARCHAR(255) NOT NULL,
        divisions VARCHAR(64) NOT NULL DEFAULT '',
        checked_at DATETIME NOT NULL,
        expires_at DATETIME NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )");
}

// ── Discord ──────────────────────────────────────────────────────────────────

// [HTTP kód, válasz]. A 0 kód azt jelenti, hogy a Discord nem érhető el.
function discordRequest($path, $token = null, $form = null) {
    $base = defined('DISCORD_API_URL') ? DISCORD_API_URL : DISCORD_API; // a tesztek átírják
    $curl = curl_init($base . $path);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 8,
        CURLOPT_HTTPHEADER     => $token === null ? [] : ["Authorization: Bearer $token"],
    ]);
    if ($form !== null) curl_setopt($curl, CURLOPT_POSTFIELDS, http_build_query($form));
    $response = curl_exec($curl);
    $code = $response === false ? 0 : curl_getinfo($curl, CURLINFO_HTTP_CODE);
    curl_close($curl);
    return [$code, json_decode((string) $response, true)];
}

// null = nem léphet be, egyébként a rang és a részlegek
function discordAccess($member) {
    $roles = array_map('strval', $member['roles'] ?? []);
    if (!in_array(DISCORD_MEMBER_ROLE, $roles, true)) return null;
    $rank = 'Tanuló Sofőr';
    foreach (DISCORD_RANKS as $role => $name) {
        if (in_array((string) $role, $roles, true)) $rank = $name;
    }
    $divisions = array_keys(array_filter(DISCORD_DIVISIONS, fn($ids) => array_intersect($ids, $roles)));
    return ['rank' => $rank, 'divisions' => $divisions];
}

// ── Belépés ──────────────────────────────────────────────────────────────────

function saveLoginUser($db, $discordUser, $rank) {
    $id     = (string) $discordUser['id'];
    $avatar = empty($discordUser['avatar'])
        ? null : "https://cdn.discordapp.com/avatars/$id/{$discordUser['avatar']}.png";
    $find = $db->prepare("SELECT id FROM users WHERE discord_id=? ORDER BY id ASC LIMIT 1");
    $find->execute([$id]);
    $userId = $find->fetchColumn();
    if ($userId) {
        $db->prepare("UPDATE users SET discord_username=?, discord_avatar=?, rank=? WHERE id=?")
           ->execute([$discordUser['username'], $avatar, $rank, $userId]);
    } else {
        $db->prepare("INSERT INTO users (discord_id, discord_username, discord_avatar, rank) VALUES (?, ?, ?, ?)")
           ->execute([$id, $discordUser['username'], $avatar, $rank]);
        $userId = $db->lastInsertId();
    }
    $perms = $db->prepare("SELECT 1 FROM admin_permissions WHERE user_id=?");
    $perms->execute([$userId]);
    if (!$perms->fetchColumn()) {
        $db->prepare("INSERT INTO admin_permissions (user_id) VALUES (?)")->execute([$userId]);
    }
    return (int) $userId;
}

function sessionResponse($db, $userId, $divisions) {
    $user = $db->prepare("SELECT * FROM users WHERE id=?");
    $user->execute([$userId]);
    $perms = $db->prepare("SELECT * FROM admin_permissions WHERE user_id=?");
    $perms->execute([$userId]);
    return [
        'success'     => true,
        'user'        => $user->fetch(),
        'permissions' => $perms->fetch() ?: null,
        'divisions'   => $divisions === '' ? [] : explode(',', $divisions),
    ];
}

function authLogin($db, $body) {
    $code = $body['code'] ?? null;
    if (!is_string($code) || $code === '') {
        respond(['success' => false, 'error' => 'Hiányzik a Discord belépési kód.'], 400);
    }
    [$status, $tokens] = discordRequest('/oauth2/token', null, [
        'client_id'     => DISCORD_CLIENT_ID,
        'client_secret' => DISCORD_CLIENT_SECRET,
        'grant_type'    => 'authorization_code',
        'code'          => $code,
        'redirect_uri'  => DISCORD_REDIRECT_URI,
    ]);
    if ($status !== 200 || empty($tokens['access_token'])) {
        error_log("SCKK belépés: a Discord tokencsere hibája, HTTP $status " . ($tokens['error'] ?? ''));
        respond(['success' => false, 'error' => 'A Discord nem fogadta el a belépést. Próbáld újra.'], 502);
    }
    $discordToken = $tokens['access_token'];
    [$userStatus, $discordUser] = discordRequest('/users/@me', $discordToken);
    [$memberStatus, $member] = discordRequest('/users/@me/guilds/' . DISCORD_GUILD . '/member', $discordToken);
    if ($memberStatus === 404) {
        respond(['success' => false, 'error' =>
            "Nem vagy tagja az SCKK Discord szervernek.\nCsak a szerver tagjai használhatják az alkalmazást."], 403);
    }
    if ($userStatus !== 200 || $memberStatus !== 200) {
        respond(['success' => false, 'error' => 'A Discord most nem válaszol. Próbáld újra később.'], 502);
    }
    $access = discordAccess($member);
    if (!$access) {
        respond(['success' => false, 'error' =>
            "Nincs jogosultságod az alkalmazás használatához.\nKérj hozzáférést az Igazgatótól!"], 403);
    }

    $userId    = saveLoginUser($db, $discordUser, $access['rank']);
    $token     = bin2hex(random_bytes(32));
    $divisions = implode(',', $access['divisions']);
    $lifetime  = min((int) ($tokens['expires_in'] ?? 0) ?: PHP_INT_MAX, SESSION_DAYS * 86400);
    $db->exec("DELETE FROM api_sessions WHERE expires_at < NOW()");
    // Az adatbázisba csak a token lenyomata kerül
    $db->prepare(
        "INSERT INTO api_sessions (token_hash, user_id, discord_token, divisions, checked_at, expires_at)
         VALUES (?, ?, ?, ?, NOW(), NOW() + INTERVAL ? SECOND)"
    )->execute([hash('sha256', $token), $userId, $discordToken, $divisions, $lifetime]);
    respond(['token' => $token] + sessionResponse($db, $userId, $divisions));
}

// ── Munkamenet ───────────────────────────────────────────────────────────────

function denySession($db, $hash, $message) {
    $db->prepare("DELETE FROM api_sessions WHERE token_hash=?")->execute([$hash]);
    respond(['success' => false, 'error' => $message], 401);
}

function loadSession($db, $hash) {
    $stmt = $db->prepare(
        "SELECT s.user_id, s.discord_token, s.divisions,
                TIMESTAMPDIFF(SECOND, s.checked_at, NOW()) AS check_age,
                u.rank, u.discord_id, ap." . implode(', ap.', PERMISSIONS) . "
         FROM api_sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN admin_permissions ap ON ap.user_id = u.id
         WHERE s.token_hash=? AND s.expires_at > NOW() LIMIT 1"
    );
    $stmt->execute([$hash]);
    return $stmt->fetch();
}

function requireSession($db) {
    $hash = hash('sha256', (string) ($_SERVER['HTTP_X_SESSION_TOKEN'] ?? ''));
    $me = loadSession($db, $hash);
    if (!$me) respond(['success' => false, 'error' => 'Lejárt a belépésed, jelentkezz be újra.'], 401);

    if ((int) $me['check_age'] >= RECHECK_SECONDS) {
        // Előre léptetjük az időt, így egyszerre csak egy kérés fordul a Discordhoz
        $claim = $db->prepare("UPDATE api_sessions SET checked_at=NOW()
                               WHERE token_hash=? AND checked_at <= NOW() - INTERVAL ? SECOND");
        $claim->execute([$hash, RECHECK_SECONDS]);
        if ($claim->rowCount() === 1) {
            [$status, $member] = discordRequest('/users/@me/guilds/' . DISCORD_GUILD . '/member', $me['discord_token']);
            if ($status === 401) denySession($db, $hash, 'Lejárt a belépésed, jelentkezz be újra.');
            if ($status === 404) denySession($db, $hash, 'Már nem vagy tagja az SCKK Discord szervernek.');
            if ($status === 200) {
                $access = discordAccess($member);
                if (!$access) denySession($db, $hash, 'Már nincs jogosultságod az alkalmazáshoz.');
                $db->prepare("UPDATE users SET rank=? WHERE id=?")->execute([$access['rank'], $me['user_id']]);
                $db->prepare("UPDATE api_sessions SET divisions=? WHERE token_hash=?")
                   ->execute([implode(',', $access['divisions']), $hash]);
                $me = loadSession($db, $hash);
            }
            // Más hibánál (a Discord nem elérhető) a legutóbb ismert rang marad érvényben
        }
    }
    $me['user_id'] = (int) $me['user_id'];
    $me['token_hash'] = $hash;
    return $me;
}

// ── Jogosultságok ────────────────────────────────────────────────────────────

// any: minden belépett tag; self: csak a saját adatai; leader: vezetők;
// director: Igazgató; can_*: vezetők, vagy akinek ez a joga megvan (kivétel: DIRECTOR_GRANTED).
// Ami nincs itt, az tilos.
const ACTION_ACCESS = [
    'auth_me'                 => 'any',
    'auth_logout'             => 'any',
    'user_get'                => 'self',
    'users_list'              => 'can_manage_users',
    'user_update'             => 'can_manage_users',
    'user_update_permissions' => 'director',
    'vehicle_upsert'          => 'can_edit_vehicles',
    'vehicle_get'             => 'self',
    'tariffs_list'            => 'any',
    'tariff_active'           => 'any',
    'tariff_save'             => 'can_manage_tariffs',
    'tariff_delete'           => 'can_manage_tariffs',
    'taxi_start'              => 'self',
    'taxi_active'             => 'self',
    'taxi_pause'              => 'own_taxi',
    'taxi_resume'             => 'own_taxi',
    'taxi_stop'               => 'own_taxi',
    'trip_add'                => 'self',
    'trips_mine'              => 'self',
    'trips_weekly_stats'      => 'self',
    'trips_monthly_stats'     => 'self',
    'trips_all'               => 'can_view_all_trips',
    'trip_delete'             => 'own_trip',
    'payments_user'           => 'self',
    'payment_current_week'    => 'self',
    'payments_all'            => 'can_manage_weekly_payments',
    'payment_mark_paid'       => 'can_manage_weekly_payments',
    'payment_create'          => 'can_manage_weekly_payments',
    'weekly_closing'          => 'leader',
    'closing_post'            => 'leader',
    'closing_post_status'     => 'leader',
    'paintjob_apply'          => 'self',
    'paintjob_mine'           => 'self',
    'paintjob_all'            => 'can_manage_paintjob',
    'paintjob_update_status'  => 'can_manage_paintjob',
    'tow_prices_list'         => 'any',
    'tow_prices_save'         => 'leader',
    'exams_list'              => 'can_manage_exams',
    'exam_save'               => 'can_manage_exams',
    'exam_delete'             => 'can_manage_exams',
    'invoice_books_list'      => 'can_manage_invoices',
    'invoice_book_add'        => 'can_manage_invoices',
    'invoice_book_archive'    => 'can_manage_invoices',
    'invoice_entries'         => 'can_manage_invoices',
    'invoice_entry_add'       => 'can_manage_invoices',
    'invoice_entry_delete'    => 'can_manage_invoices',
    'cash_list'               => 'can_manage_cash',
    'cash_save'               => 'can_manage_cash',
    'cash_image'              => 'can_manage_cash',
    'cash_delete'             => 'can_manage_cash',
    'fleet_list'              => 'can_edit_vehicles',
    'fleet_save'              => 'can_edit_vehicles',
    'fleet_delete'            => 'can_edit_vehicles',
    'fleet_warning_add'       => 'can_edit_vehicles',
    'fleet_warning_delete'    => 'can_edit_vehicles',
    'fleet_warning_status'    => 'can_edit_vehicles',
    'livemap_list'            => 'any',
    'livemap_duty'            => 'self',
    'livemap_update'          => 'self',
];
const BOT_ACTIONS = [
    'bot_sync', 'bot_closing_next', 'bot_closing_done', 'bot_warning_next', 'bot_warning_done',
];

function ownsRow($db, $table, $id, $userId) {
    $stmt = $db->prepare("SELECT 1 FROM $table WHERE id=? AND user_id=?");
    $stmt->execute([$id, $userId]);
    return (bool) $stmt->fetchColumn();
}

function isAllowed($db, $me, $access, $body) {
    $leader = in_array($me['rank'], LEADER_RANKS, true);
    switch ($access) {
        case 'any':
        case 'self':     return true;
        case 'leader':   return $leader;
        case 'director': return $me['rank'] === 'Igazgató';
        case 'own_taxi': return ownsRow($db, 'taxi_sessions', $body['session_id'] ?? 0, $me['user_id']);
        case 'own_trip': return $leader || ownsRow($db, 'trips', $body['id'] ?? $_GET['id'] ?? 0, $me['user_id']);
        default:
            if ($me['rank'] === 'Igazgató' || (int) $me[$access] === 1) return true;
            return $leader && !in_array($access, DIRECTOR_GRANTED, true);
    }
}

function keyMatches($name) {
    $key = (string) ($_SERVER['HTTP_X_API_KEY'] ?? '');
    return $key !== '' && defined($name) && constant($name) !== '' && hash_equals(constant($name), $key);
}

// Továbbengedi vagy elutasítja a kérést. A hívó által küldött azonosítókat felülírja a belépett tagéval,
// így más nevében senki nem kérhet semmit.
function authorize($db, $action, &$body) {
    if (in_array($action, BOT_ACTIONS, true) && keyMatches('BOT_API_KEY')) return;
    // Átmenet: az 1.2.5-ös és régebbi appok közös kulcsa. A telepit-bot.ps1 -RegiKulcsTiltas veszi ki.
    if (keyMatches('API_KEY')) return;

    ensureSessionTable($db);
    if ($action === 'auth_login') authLogin($db, $body);

    $me = requireSession($db);
    $access = ACTION_ACCESS[$action] ?? null;
    if ($access === null || !isAllowed($db, $me, $access, $body)) {
        respond(['success' => false, 'error' => 'Ehhez nincs jogosultságod.'], 403);
    }
    if ($action === 'auth_me') respond(sessionResponse($db, $me['user_id'], $me['divisions']));
    if ($action === 'auth_logout') {
        $db->prepare("DELETE FROM api_sessions WHERE token_hash=?")->execute([$me['token_hash']]);
        respond(['success' => true]);
    }

    if ($access === 'self') {
        $body['user_id'] = $_GET['user_id'] = $me['user_id'];
        $_GET['discord_id'] = $me['discord_id'];
    }
    foreach (['actor_user_id', 'paid_by', 'updated_by', 'allocated_by'] as $field) $body[$field] = $me['user_id'];

    if ($action === 'user_update') {
        unset($body['discord_username'], $body['discord_avatar']);
        // Rangot csak Igazgató állíthat, mindenki más mentésénél a mostani marad
        if ($me['rank'] !== 'Igazgató') {
            $rank = $db->prepare("SELECT rank FROM users WHERE id=?");
            $rank->execute([$body['user_id'] ?? 0]);
            $body['rank'] = $rank->fetchColumn();
        }
    }
}
