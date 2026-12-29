<?php
require_once __DIR__ . '/core.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/bot.php';
require_once __DIR__ . '/office.php';
require_once __DIR__ . '/fleet.php';

$db     = getDB();

function ensureTowPricesTable($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS tow_prices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        zone_key VARCHAR(32) NOT NULL,
        depot_key VARCHAR(32) NOT NULL,
        price DECIMAL(10,2) NOT NULL DEFAULT 0,
        updated_by INT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_zone_depot (zone_key, depot_key)
    )");
}

// ── Élő térkép ───────────────────────────────────────────────────────────────
// Ennyi másodperc jelzés nélkül a tag lekerül a térképről (bezárt app, elszállt net)
const LIVEMAP_TIMEOUT = 45;

function ensureLiveMapTable($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS live_positions (
        user_id INT PRIMARY KEY,
        division VARCHAR(16) NOT NULL,
        on_duty TINYINT(1) NOT NULL DEFAULT 0,
        map_x DECIMAL(7,6) NULL,
        map_y DECIMAL(7,6) NULL,
        source VARCHAR(16) NULL,
        duty_since DATETIME NULL,
        position_at DATETIME NULL,
        last_seen DATETIME NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )");
}

function liveMapDivision($value) {
    if (!in_array($value, ['TAXI', 'VONTATÁS'], true)) {
        respond(['success' => false, 'error' => 'Érvénytelen részleg.'], 400);
    }
    return $value;
}

// Minden szolgálatban lévő tag. "Fuvarban" az, akinek fut a taxiórája.
function liveMapMembers($db) {
    $rows = $db->query(
        "SELECT lp.user_id, lp.division, lp.map_x, lp.map_y, lp.source,
                TIMESTAMPDIFF(SECOND, lp.duty_since, NOW()) AS duty_seconds,
                TIMESTAMPDIFF(SECOND, lp.position_at, NOW()) AS position_age,
                COALESCE(NULLIF(u.ic_name, ''), u.discord_username) AS name, u.rank,
                v.vehicle_name, v.vehicle_type, v.license_plate,
                EXISTS (SELECT 1 FROM taxi_sessions ts
                        WHERE ts.user_id = lp.user_id AND ts.status = 'running') AS in_ride
         FROM live_positions lp
         JOIN users u ON u.id = lp.user_id
         LEFT JOIN vehicles v ON v.id = (SELECT MAX(id) FROM vehicles WHERE user_id = lp.user_id)
         WHERE lp.on_duty = 1 AND lp.last_seen >= NOW() - INTERVAL " . LIVEMAP_TIMEOUT . " SECOND
         ORDER BY name"
    )->fetchAll();
    return array_map(fn($r) => [
        'user_id'       => (int) $r['user_id'],
        'name'          => $r['name'],
        'rank'          => $r['rank'],
        'division'      => $r['division'],
        'status'        => (int) $r['in_ride'] === 1 ? 'fuvarban' : 'szabad',
        'vehicle_name'  => $r['vehicle_name'],
        'vehicle_type'  => $r['vehicle_type'],
        'license_plate' => $r['license_plate'],
        'x'             => $r['map_x'] === null ? null : (float) $r['map_x'],
        'y'             => $r['map_y'] === null ? null : (float) $r['map_y'],
        'source'        => $r['source'],
        'duty_seconds'  => (int) $r['duty_seconds'],
        'position_age'  => $r['position_age'] === null ? null : (int) $r['position_age'],
    ], $rows);
}

// Tagonként egy hét fuvarjai, bevétele és leadandója. $week: [hétfő, vasárnap]
function weeklyClosingMembers($db, $week) {
    // discord_id szerint összesítünk, mert egy taghoz több users sor is tartozhat.
    // Inaktív tag csak akkor szerepel, ha volt fuvarja vagy leadandója a héten.
    $stmt = $db->prepare(
        "SELECT u.id, u.discord_id, u.discord_username, u.ic_name, u.rank,
                COALESCE(t.trip_count, 0) AS trip_count,
                COALESCE(t.revenue, 0) AS revenue,
                COALESCE(p.payment_count, 0) AS payment_count,
                COALESCE(p.due, 0) AS due,
                COALESCE(p.paid, 0) AS paid,
                COALESCE(p.unpaid_count, 0) AS unpaid_count
         FROM users u
         INNER JOIN (SELECT MIN(id) AS id FROM users GROUP BY discord_id) canonical_users ON canonical_users.id = u.id
         LEFT JOIN (
            SELECT tu.discord_id, COUNT(*) AS trip_count, SUM(tr.amount) AS revenue
            FROM trips tr JOIN users tu ON tu.id = tr.user_id
            WHERE tr.trip_date BETWEEN ? AND ?
            GROUP BY tu.discord_id
         ) t ON t.discord_id = u.discord_id
         LEFT JOIN (
            SELECT pu.discord_id, COUNT(*) AS payment_count, SUM(wp.amount) AS due,
                   SUM(IF(wp.is_paid = 1, wp.amount, 0)) AS paid,
                   SUM(IF(wp.is_paid = 1, 0, 1)) AS unpaid_count
            FROM weekly_payments wp JOIN users pu ON pu.id = wp.user_id
            WHERE wp.week_start BETWEEN ? AND ?
            GROUP BY pu.discord_id
         ) p ON p.discord_id = u.discord_id
         WHERE u.is_active = 1 OR t.trip_count > 0 OR p.payment_count > 0
         ORDER BY revenue DESC, u.discord_username"
    );
    $stmt->execute([...$week, ...$week]);
    return array_map(function ($r) {
        $payments = (int) $r['payment_count'];
        $unpaid   = (int) $r['unpaid_count'];
        if ($payments === 0)          $status = 'none';
        elseif ($unpaid === 0)        $status = 'paid';
        elseif ($unpaid < $payments)  $status = 'partial';
        else                          $status = 'unpaid';
        return [
            'user_id'          => (int) $r['id'],
            'discord_id'       => $r['discord_id'],
            'discord_username' => $r['discord_username'],
            'ic_name'          => $r['ic_name'],
            'rank'             => $r['rank'],
            'trip_count'       => (int) $r['trip_count'],
            'revenue'          => (float) $r['revenue'],
            'due'              => (float) $r['due'],
            'paid'             => (float) $r['paid'],
            'payment_status'   => $status,
        ];
    }, $stmt->fetchAll());
}

$action = $_GET['action'] ?? '';
$body   = getBody();
authorize($db, $action, $body);

switch ($action) {

    // ── USERS ────────────────────────────────────────────────────────────────

    case 'user_upsert':
        $rank = $body['rank'] ?? null;
        $findUser = $db->prepare("SELECT id FROM users WHERE discord_id=? ORDER BY id ASC LIMIT 1");
        $findUser->execute([$body['discord_id']]);
        $existingId = $findUser->fetchColumn();

        if ($existingId) {
            $updateSql = "UPDATE users SET discord_username=:username, discord_avatar=:avatar";
            $params = [
                ':username' => $body['discord_username'],
                ':avatar' => $body['discord_avatar'] ?? null,
                ':id' => $existingId,
            ];
            if ($rank) {
                $updateSql .= ", rank=:rank";
                $params[':rank'] = $rank;
            }
            $db->prepare($updateSql . " WHERE id=:id")->execute($params);
        } else {
            $columns = "discord_id, discord_username, discord_avatar";
            $values = ":discord_id, :username, :avatar";
            $updates = "discord_username=VALUES(discord_username), discord_avatar=VALUES(discord_avatar)";
            $params = [
                ':discord_id' => $body['discord_id'],
                ':username' => $body['discord_username'],
                ':avatar' => $body['discord_avatar'] ?? null,
            ];
            if ($rank) {
                $columns .= ", rank";
                $values .= ", :rank";
                $updates .= ", rank=VALUES(rank)";
                $params[':rank'] = $rank;
            }
            $db->prepare(
                "INSERT INTO users ($columns) VALUES ($values)
                 ON DUPLICATE KEY UPDATE $updates"
            )->execute($params);
        }
        $userStmt = $db->prepare("SELECT * FROM users WHERE discord_id=? ORDER BY id ASC LIMIT 1");
        $userStmt->execute([$body['discord_id']]);
        $user = $userStmt->fetch();
        // Ensure permissions row
        $db->prepare("INSERT IGNORE INTO admin_permissions (user_id) VALUES (?)")->execute([$user['id']]);
        respond(['user' => $user]);

    case 'user_get':
        $userStmt = $db->prepare("SELECT * FROM users WHERE discord_id=? ORDER BY id ASC LIMIT 1");
        $userStmt->execute([$_GET['discord_id'] ?? '']);
        $user = $userStmt->fetch();
        if (!$user) respond(null);
        $perms = $db->query("SELECT * FROM admin_permissions WHERE user_id = {$user['id']}")->fetch();
        respond(['user' => $user, 'permissions' => $perms ?: null]);

    case 'users_list':
        $rows = $db->query(
            "SELECT u.*, v.vehicle_name, v.vehicle_type, v.license_plate,
                    ap." . implode(', ap.', PERMISSIONS) . "
             FROM users u
             INNER JOIN (SELECT MIN(id) AS id FROM users GROUP BY discord_id) canonical_users ON canonical_users.id = u.id
             LEFT JOIN vehicles v ON v.user_id = u.id
             LEFT JOIN admin_permissions ap ON ap.user_id = u.id"
        )->fetchAll();
        respond($rows);

    case 'user_update':
        $updateFields = "ic_name=:ic, rank=:rank, is_active=:active";
        $updateParams = [
            ':ic'     => $body['ic_name'],
            ':rank'   => $body['rank'],
            ':active' => $body['is_active'] ? 1 : 0,
            ':id'     => $body['user_id'],
        ];
        if (array_key_exists('discord_username', $body)) {
            $updateFields .= ", discord_username=:username";
            $updateParams[':username'] = $body['discord_username'];
        }
        if (array_key_exists('discord_avatar', $body)) {
            $updateFields .= ", discord_avatar=:avatar";
            $updateParams[':avatar'] = $body['discord_avatar'];
        }
        $stmt = $db->prepare("UPDATE users SET $updateFields WHERE id=:id");
        $stmt->execute($updateParams);
        respond(['success' => true]);

    case 'user_update_permissions':
        // Csak a küldött jogokat írjuk át, így egy régebbi app nem nullázza le az újakat
        $sent = array_intersect_key((array) ($body['permissions'] ?? []), array_flip(PERMISSIONS));
        if (!$sent) badRequest('Hiányoznak a jogosultságok.');
        $fields = implode(', ', array_map(fn($name) => "$name=?", array_keys($sent)));
        $values = array_map(fn($value) => $value ? 1 : 0, array_values($sent));
        $db->prepare("UPDATE admin_permissions SET $fields WHERE user_id=?")
           ->execute([...$values, $body['user_id'] ?? 0]);
        respond(['success' => true]);

    // ── VEHICLES ─────────────────────────────────────────────────────────────

    case 'vehicle_upsert':
        $actor = $db->prepare(
            "SELECT u.rank, ap.can_edit_vehicles
             FROM users u
             LEFT JOIN admin_permissions ap ON ap.user_id=u.id
             WHERE u.id=?"
        );
        $actor->execute([$body['actor_user_id'] ?? 0]);
        $actorUser = $actor->fetch();
        $isAdmin = $actorUser &&
            (in_array($actorUser['rank'], ['Igazgató', 'Operatív vezető'], true) ||
             (int) $actorUser['can_edit_vehicles'] === 1);
        if (!$isAdmin) {
            respond(['success' => false, 'error' => 'Járművet csak admin módosíthat.'], 403);
        }

        $exists = $db->prepare("SELECT id FROM vehicles WHERE user_id=?");
        $exists->execute([$body['user_id']]);
        if ($exists->fetch()) {
            $stmt = $db->prepare("UPDATE vehicles SET vehicle_name=:n, vehicle_type=:t, license_plate=:p WHERE user_id=:id");
        } else {
            $stmt = $db->prepare("INSERT INTO vehicles (vehicle_name, vehicle_type, license_plate, user_id) VALUES (:n,:t,:p,:id)");
        }
        $stmt->execute([':n' => $body['vehicle_name'], ':t' => $body['vehicle_type'], ':p' => $body['license_plate'], ':id' => $body['user_id']]);
        respond(['success' => true]);

    case 'vehicle_get':
        $row = $db->prepare("SELECT * FROM vehicles WHERE user_id=?");
        $row->execute([$_GET['user_id'] ?? 0]);
        respond($row->fetch() ?: null);

    // ── TARIFFS ───────────────────────────────────────────────────────────────

    case 'tariffs_list':
        respond($db->query("SELECT * FROM taxi_tariffs ORDER BY time_from")->fetchAll());

    case 'tariff_save':
        if (!empty($body['id'])) {
            $stmt = $db->prepare("UPDATE taxi_tariffs SET name=:n,time_from=:tf,time_to=:tt,price_per_minute=:ppm,base_fare=:bf,is_active=:a WHERE id=:id");
            $stmt->execute([':n'=>$body['name'],':tf'=>$body['time_from'],':tt'=>$body['time_to'],':ppm'=>$body['price_per_minute'],':bf'=>$body['base_fare'],':a'=>$body['is_active']?1:0,':id'=>$body['id']]);
        } else {
            $stmt = $db->prepare("INSERT INTO taxi_tariffs (name,time_from,time_to,price_per_minute,base_fare,is_active) VALUES (:n,:tf,:tt,:ppm,:bf,:a)");
            $stmt->execute([':n'=>$body['name'],':tf'=>$body['time_from'],':tt'=>$body['time_to'],':ppm'=>$body['price_per_minute'],':bf'=>$body['base_fare'],':a'=>$body['is_active']?1:0]);
        }
        respond(['success' => true]);

    case 'tariff_delete':
        $db->prepare("DELETE FROM taxi_tariffs WHERE id=?")->execute([$body['id'] ?? $_GET['id'] ?? 0]);
        respond(['success' => true]);

    case 'tariff_active':
        $now = date('H:i:s');
        $stmt = $db->prepare("SELECT * FROM taxi_tariffs WHERE is_active=1 AND time_from<=:t AND time_to>=:t2 ORDER BY time_from LIMIT 1");
        $stmt->execute([':t' => $now, ':t2' => $now]);
        respond($stmt->fetch() ?: null);

    // ── TAXI SESSIONS ─────────────────────────────────────────────────────────

    case 'taxi_start':
        $db->prepare("UPDATE taxi_sessions SET status='stopped', ended_at=NOW() WHERE user_id=? AND status IN ('running','paused')")->execute([$body['user_id']]);
        $stmt = $db->prepare("INSERT INTO taxi_sessions (user_id, tariff_id, started_at, status) VALUES (?,?,NOW(),'running')");
        $stmt->execute([$body['user_id'], $body['tariff_id']]);
        respond(['success' => true, 'session_id' => $db->lastInsertId()]);

    case 'taxi_pause':
        $db->prepare("UPDATE taxi_sessions SET status='paused' WHERE id=?")->execute([$body['session_id']]);
        respond(['success' => true]);

    case 'taxi_resume':
        $db->prepare("UPDATE taxi_sessions SET status='running' WHERE id=?")->execute([$body['session_id']]);
        respond(['success' => true]);

    case 'taxi_stop':
        $stmt = $db->prepare("UPDATE taxi_sessions SET status='stopped', ended_at=NOW(), total_seconds=?, total_fare=? WHERE id=?");
        $stmt->execute([$body['total_seconds'], $body['total_fare'], $body['session_id']]);
        respond(['success' => true]);

    case 'taxi_active':
        $stmt = $db->prepare(
            "SELECT ts.*, tt.price_per_minute, tt.base_fare, tt.name as tariff_name
             FROM taxi_sessions ts
             LEFT JOIN taxi_tariffs tt ON tt.id = ts.tariff_id
             WHERE ts.user_id=? AND ts.status IN ('running','paused')
             ORDER BY ts.id DESC LIMIT 1"
        );
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetch() ?: null);

    // ── TRIPS ─────────────────────────────────────────────────────────────────

    case 'trip_add':
        $stmt = $db->prepare("INSERT INTO trips (user_id,trip_date,amount,invoice_image_url,notes) VALUES (?,?,?,?,?)");
        $stmt->execute([$body['user_id'], $body['trip_date'], $body['amount'], $body['invoice_url'] ?? null, $body['notes'] ?? null]);
        respond(['success' => true]);

    case 'trips_mine':
        $stmt = $db->prepare("SELECT * FROM trips WHERE user_id=? ORDER BY trip_date DESC");
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetchAll());

    case 'trips_all':
        respond($db->query(
            "SELECT t.*, u.discord_username, u.ic_name FROM trips t JOIN users u ON u.id=t.user_id ORDER BY t.trip_date DESC"
        )->fetchAll());

    case 'trip_delete':
        $db->prepare("DELETE FROM trips WHERE id=?")->execute([$body['id'] ?? $_GET['id'] ?? 0]);
        respond(['success' => true]);

    case 'trips_weekly_stats':
        $stmt = $db->prepare(
            "SELECT COUNT(*) as count, COALESCE(SUM(amount),0) as total FROM trips
             WHERE user_id=?
               AND trip_date >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)
               AND trip_date <= DATE_ADD(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY), INTERVAL 6 DAY)"
        );
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetch());

    case 'trips_monthly_stats':
        $stmt = $db->prepare(
            "SELECT COUNT(*) as count, COALESCE(SUM(amount),0) as total FROM trips
             WHERE user_id=? AND MONTH(trip_date)=MONTH(CURDATE()) AND YEAR(trip_date)=YEAR(CURDATE())"
        );
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetch());

    // ── WEEKLY PAYMENTS ───────────────────────────────────────────────────────

    case 'payments_user':
        $stmt = $db->prepare("SELECT * FROM weekly_payments WHERE user_id=? ORDER BY week_start DESC");
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetchAll());

    case 'payments_all':
        respond($db->query(
            "SELECT wp.*, u.discord_username, u.ic_name FROM weekly_payments wp JOIN users u ON u.id=wp.user_id ORDER BY wp.week_start DESC"
        )->fetchAll());

    case 'payment_mark_paid':
        $stmt = $db->prepare("UPDATE weekly_payments SET is_paid=1, paid_at=NOW(), paid_by=? WHERE id=?");
        $stmt->execute([$body['paid_by'], $body['payment_id']]);
        respond(['success' => true]);

    case 'payment_create':
        $stmt = $db->prepare("INSERT INTO weekly_payments (user_id,week_start,week_end,amount,notes) VALUES (?,?,?,?,?)");
        $stmt->execute([$body['user_id'], $body['week_start'], $body['week_end'], $body['amount'], $body['notes'] ?? null]);
        respond(['success' => true]);

    case 'payment_current_week':
        $stmt = $db->prepare(
            "SELECT * FROM weekly_payments WHERE user_id=? AND week_start=DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY) LIMIT 1"
        );
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetch() ?: null);

    // ── HETI ZÁRÁS ────────────────────────────────────────────────────────────

    // Tagonként egy hét fuvarjai, bevétele és leadandója. Csak admin kérheti le.
    case 'weekly_closing':
        requireClosingAdmin($db, $body);
        $week = closingWeek($body['week_start'] ?? '');
        $members = weeklyClosingMembers($db, $week);
        respond(['success' => true, 'week_start' => $week[0], 'week_end' => $week[1], 'members' => $members]);

    // Kiírás a Discordra: a kérés sorba kerül, a bot pár másodpercen belül elviszi
    case 'closing_post':
        ensureBotTables($db);
        closingPost($db, $body);

    case 'closing_post_status':
        closingPostStatus($db, $body);

    // ── DISCORD BOT ──────────────────────────────────────────────────────────

    case 'bot_sync':
        ensureBotTables($db);
        botSync($db, $body);

    case 'bot_closing_next':
        ensureBotTables($db);
        botClosingNext($db);

    case 'bot_closing_done':
        botClosingDone($db, $body);

    case 'bot_warning_next':
        botWarningNext($db);

    case 'bot_warning_done':
        botWarningDone($db, $body);

    // ── VIZSGÁK, SZÁMLATÖMBÖK, KASSZA (office.php) ───────────────────────────

    case 'exams_list':           examsList($db);
    case 'exam_save':            examSave($db, $body);
    case 'exam_delete':          examDelete($db, $body);
    case 'invoice_books_list':   invoiceBooksList($db);
    case 'invoice_book_add':     invoiceBookAdd($db, $body);
    case 'invoice_book_archive': invoiceBookArchive($db, $body);
    case 'invoice_entries':      invoiceEntries($db, $body);
    case 'invoice_entry_add':    invoiceEntryAdd($db, $body);
    case 'invoice_entry_delete': invoiceEntryDelete($db, $body);
    case 'cash_list':            cashList($db, $body);
    case 'cash_save':            cashSave($db, $body);
    case 'cash_image':           cashImage($db, $body);
    case 'cash_delete':          cashDelete($db, $body);

    // ── FLOTTA (fleet.php) ───────────────────────────────────────────────────

    case 'fleet_list':           fleetList($db);
    case 'fleet_save':           fleetSave($db, $body);
    case 'fleet_delete':         fleetDelete($db, $body);
    case 'fleet_warning_add':    fleetWarningAdd($db, $body);
    case 'fleet_warning_delete': fleetWarningDelete($db, $body);
    case 'fleet_warning_status': fleetWarningStatus($db, $body);

    // ── PAINTJOB ─────────────────────────────────────────────────────────────

    case 'paintjob_apply':
        $exists = $db->prepare("SELECT id FROM paintjob_support WHERE user_id=? AND month_year=?");
        $exists->execute([$body['user_id'], $body['month_year']]);
        if ($exists->fetch()) {
            respond(['success' => false, 'error' => 'Már jelentkeztél erre a hónapra.']);
        }
        $db->prepare("INSERT INTO paintjob_support (user_id, month_year) VALUES (?,?)")->execute([$body['user_id'], $body['month_year']]);
        respond(['success' => true]);

    case 'paintjob_all':
        respond($db->query(
            "SELECT ps.*, u.discord_username, u.ic_name, v.vehicle_name, v.license_plate
             FROM paintjob_support ps
             JOIN users u ON u.id=ps.user_id
             LEFT JOIN vehicles v ON v.user_id=ps.user_id
             ORDER BY ps.created_at DESC"
        )->fetchAll());

    case 'paintjob_mine':
        $stmt = $db->prepare("SELECT * FROM paintjob_support WHERE user_id=? ORDER BY created_at DESC");
        $stmt->execute([$_GET['user_id'] ?? 0]);
        respond($stmt->fetchAll());

    case 'paintjob_update_status':
        $stmt = $db->prepare("UPDATE paintjob_support SET status=?, allocated_by=?, allocated_at=NOW() WHERE id=?");
        $stmt->execute([$body['status'], $body['allocated_by'], $body['id']]);
        respond(['success' => true]);

    // ── VONTATÁSI ÁRAK ───────────────────────────────────────────────────────

    case 'tow_prices_list':
        ensureTowPricesTable($db);
        respond($db->query("SELECT zone_key, depot_key, price FROM tow_prices")->fetchAll());

    case 'tow_prices_save':
        ensureTowPricesTable($db);
        $prices = $body['prices'] ?? [];
        if (!is_array($prices)) {
            respond(['success' => false, 'error' => 'Érvénytelen árlista.'], 400);
        }
        $upsert = $db->prepare(
            "INSERT INTO tow_prices (zone_key, depot_key, price, updated_by) VALUES (:z, :d, :p, :u)
             ON DUPLICATE KEY UPDATE price=VALUES(price), updated_by=VALUES(updated_by)"
        );
        $remove = $db->prepare("DELETE FROM tow_prices WHERE zone_key=:z AND depot_key=:d");
        $db->beginTransaction();
        try {
            foreach ($prices as $row) {
                $zone  = (string) ($row['zone_key'] ?? '');
                $depot = (string) ($row['depot_key'] ?? '');
                if (!preg_match('/^[A-Z_]{1,32}$/', $zone) || !preg_match('/^[A-Z_]{1,32}$/', $depot)) {
                    throw new InvalidArgumentException('Érvénytelen zóna vagy telep.');
                }
                $price = $row['price'] ?? null;
                if ($price === null || $price === '') {
                    $remove->execute([':z' => $zone, ':d' => $depot]);
                    continue;
                }
                if (!is_numeric($price) || $price < 0) {
                    throw new InvalidArgumentException('Az ár nem lehet negatív.');
                }
                $upsert->execute([
                    ':z' => $zone,
                    ':d' => $depot,
                    ':p' => round((float) $price, 2),
                    ':u' => $body['updated_by'] ?? null,
                ]);
            }
            $db->commit();
        } catch (Exception $e) {
            $db->rollBack();
            respond(['success' => false, 'error' => $e->getMessage()], 400);
        }
        respond(['success' => true]);

    // ── ÉLŐ TÉRKÉP ───────────────────────────────────────────────────────────

    case 'livemap_list':
        ensureLiveMapTable($db);
        respond(['success' => true, 'members' => liveMapMembers($db)]);

    case 'livemap_duty':
        ensureLiveMapTable($db);
        if (empty($body['on_duty'])) {
            $db->prepare("UPDATE live_positions SET on_duty=0, map_x=NULL, map_y=NULL, position_at=NULL WHERE user_id=?")
               ->execute([$body['user_id'] ?? 0]);
        } else {
            // Új szolgálat: a korábbi helyzet már nem érvényes
            $db->prepare(
                "INSERT INTO live_positions (user_id, division, on_duty, duty_since, last_seen) VALUES (?, ?, 1, NOW(), NOW())
                 ON DUPLICATE KEY UPDATE division=VALUES(division), on_duty=1, map_x=NULL, map_y=NULL,
                    source=NULL, position_at=NULL, duty_since=NOW(), last_seen=NOW()"
            )->execute([$body['user_id'] ?? 0, liveMapDivision($body['division'] ?? null)]);
        }
        respond(['success' => true, 'members' => liveMapMembers($db)]);

    // Életjel pár másodpercenként; position csak akkor van, ha új helyzet érkezett
    case 'livemap_update':
        ensureLiveMapTable($db);
        $fields = "division=?, last_seen=NOW()";
        $params = [liveMapDivision($body['division'] ?? null)];
        $position = $body['position'] ?? null;
        if ($position !== null) {
            $x = $position['x'] ?? null;
            $y = $position['y'] ?? null;
            if (!is_numeric($x) || !is_numeric($y) || $x < 0 || $x > 1 || $y < 0 || $y > 1 ||
                !in_array($position['source'] ?? null, ['radar', 'manual'], true)) {
                respond(['success' => false, 'error' => 'Érvénytelen helyzet.'], 400);
            }
            $fields .= ", map_x=?, map_y=?, source=?, position_at=NOW()";
            array_push($params, round((float) $x, 6), round((float) $y, 6), $position['source']);
        }
        $params[] = $body['user_id'] ?? 0;
        // Csak meglévő szolgálatot frissít, így egy késve beérő jelzés nem kapcsolja vissza
        $db->prepare("UPDATE live_positions SET $fields WHERE user_id=? AND on_duty=1")->execute($params);
        $duty = $db->prepare("SELECT on_duty FROM live_positions WHERE user_id=?");
        $duty->execute([$body['user_id'] ?? 0]);
        respond([
            'success' => true,
            'on_duty' => (int) $duty->fetchColumn() === 1,
            'members' => liveMapMembers($db),
        ]);

    default:
        respond(['error' => 'Unknown action: ' . $action], 404);
}
