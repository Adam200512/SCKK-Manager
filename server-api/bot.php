<?php
// Az SCKK Discord bot és a heti zárás kiírásának függvényei. Az api.php tölti be.

function ensureBotTables($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS discord_members (
        discord_id VARCHAR(32) PRIMARY KEY,
        in_company TINYINT(1) NOT NULL,
        divisions VARCHAR(64) NOT NULL DEFAULT '',
        updated_at DATETIME NOT NULL
    )");
    $db->exec("CREATE TABLE IF NOT EXISTS closing_posts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        week_start DATE NOT NULL,
        requested_by INT NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        message_id VARCHAR(32) NULL,
        error VARCHAR(500) NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_status (status)
    )");
}

const BOT_RANKS = ['Tanuló Sofőr', 'Sofőr', 'Szakképzett Sofőr', 'Operatív vezető', 'Igazgató'];

// null = a bot még sosem látta, egyébként 0 vagy 1
function botKnownState($db, $discordId) {
    $stmt = $db->prepare("SELECT in_company FROM discord_members WHERE discord_id=?");
    $stmt->execute([$discordId]);
    $value = $stmt->fetchColumn();
    return $value === false ? null : (int) $value;
}

function botSaveState($db, $discordId, $known, $inCompany, $divisions) {
    $sql = $known === null
        ? "INSERT INTO discord_members (in_company, divisions, updated_at, discord_id) VALUES (?, ?, ?, ?)"
        : "UPDATE discord_members SET in_company=?, divisions=?, updated_at=? WHERE discord_id=?";
    $db->prepare($sql)->execute([$inCompany, $divisions, date('Y-m-d H:i:s'), $discordId]);
}

function botMemberIn($db, $m) {
    $id = (string) ($m['discord_id'] ?? '');
    if (!preg_match('/^\d{5,32}$/', $id) || !in_array($m['rank'] ?? null, BOT_RANKS, true) ||
        !is_string($m['username'] ?? null) || !is_array($m['divisions'] ?? null)) {
        throw new InvalidArgumentException('Érvénytelen tagadat.');
    }
    $known = botKnownState($db, $id);
    $find = $db->prepare("SELECT id FROM users WHERE discord_id=? ORDER BY id ASC LIMIT 1");
    $find->execute([$id]);
    if ($find->fetchColumn()) {
        // Az aktív jelölést csak visszatéréskor állítjuk, az admin kézi beállítása így megmarad
        $active = $known === 0 ? ", is_active=1" : "";
        $db->prepare("UPDATE users SET discord_username=?, discord_avatar=?, rank=?$active WHERE discord_id=?")
           ->execute([$m['username'], $m['avatar'] ?? null, $m['rank'], $id]);
    } else {
        $db->prepare("INSERT INTO users (discord_id, discord_username, discord_avatar, rank) VALUES (?, ?, ?, ?)")
           ->execute([$id, $m['username'], $m['avatar'] ?? null, $m['rank']]);
        $db->prepare("INSERT INTO admin_permissions (user_id) VALUES (?)")->execute([$db->lastInsertId()]);
    }
    botSaveState($db, $id, $known, 1, implode(',', $m['divisions']));
}

function botMemberOut($db, $discordId) {
    $known = botKnownState($db, $discordId);
    if ($known === 0) return;
    $db->prepare("UPDATE users SET is_active=0 WHERE discord_id=?")->execute([$discordId]);
    botSaveState($db, $discordId, $known, 0, '');
}

// complete: a members a cég teljes névsora, aki nincs rajta, az kilépett
function botSync($db, $body) {
    $members  = $body['members'] ?? [];
    $left     = $body['left'] ?? [];
    $complete = !empty($body['complete']);
    if (!is_array($members) || !is_array($left) || ($complete && count($members) === 0)) {
        respond(['success' => false, 'error' => 'Érvénytelen névsor.'], 400);
    }
    $db->beginTransaction();
    try {
        foreach ($members as $m) botMemberIn($db, $m);
        if ($complete) {
            $ids  = array_map('strval', array_column($members, 'discord_id'));
            $all  = $db->query("SELECT discord_id FROM users UNION SELECT discord_id FROM discord_members")
                       ->fetchAll(PDO::FETCH_COLUMN);
            $left = array_diff(array_map('strval', $all), $ids);
        }
        foreach ($left as $id) botMemberOut($db, (string) $id);
        $db->commit();
    } catch (Exception $e) {
        $db->rollBack();
        respond(['success' => false, 'error' => $e->getMessage()], 400);
    }
    respond(['success' => true]);
}

// ── Heti zárás ───────────────────────────────────────────────────────────────

function requireClosingAdmin($db, $body) {
    $actor = $db->prepare("SELECT rank FROM users WHERE id=?");
    $actor->execute([$body['actor_user_id'] ?? 0]);
    if (!in_array($actor->fetchColumn(), ['Igazgató', 'Operatív vezető'], true)) {
        respond(['success' => false, 'error' => 'A heti zárást csak admin kezelheti.'], 403);
    }
}

// Bármelyik napot kapjuk, a hét hétfőtől vasárnapig tart
function closingWeek($value) {
    $day = DateTimeImmutable::createFromFormat('!Y-m-d', (string) $value);
    if (!$day || $day->format('Y-m-d') !== $value) {
        respond(['success' => false, 'error' => 'Érvénytelen hét.'], 400);
    }
    $monday = $day->modify('-' . ((int) $day->format('N') - 1) . ' days');
    return [$monday->format('Y-m-d'), $monday->modify('+6 days')->format('Y-m-d')];
}

function closingPost($db, $body) {
    requireClosingAdmin($db, $body);
    [$weekStart] = closingWeek($body['week_start'] ?? '');
    $pending = $db->prepare("SELECT id FROM closing_posts WHERE week_start=? AND status='pending' LIMIT 1");
    $pending->execute([$weekStart]);
    $id = $pending->fetchColumn();
    if (!$id) {
        $db->prepare("INSERT INTO closing_posts (week_start, requested_by, created_at) VALUES (?, ?, ?)")
           ->execute([$weekStart, $body['actor_user_id'], date('Y-m-d H:i:s')]);
        $id = $db->lastInsertId();
    }
    respond(['success' => true, 'id' => (int) $id]);
}

function closingPostStatus($db, $body) {
    $stmt = $db->prepare("SELECT status, error FROM closing_posts WHERE id=?");
    $stmt->execute([$body['id'] ?? 0]);
    $row = $stmt->fetch();
    if (!$row) respond(['success' => false, 'error' => 'Nincs ilyen kiírás.'], 404);
    respond(['success' => true, 'status' => $row['status'], 'post_error' => $row['error']]);
}

function botClosingNext($db) {
    $post = $db->query("SELECT id, week_start FROM closing_posts WHERE status='pending' ORDER BY id LIMIT 1")->fetch();
    if (!$post) respond(['success' => true, 'post' => null]);
    // Ha ez a hét már ki van írva, a bot azt az üzenetet frissíti
    $previous = $db->prepare(
        "SELECT message_id FROM closing_posts WHERE week_start=? AND status='done' ORDER BY id DESC LIMIT 1");
    $previous->execute([$post['week_start']]);
    $week = closingWeek($post['week_start']);
    respond(['success' => true, 'post' => [
        'id'                  => (int) $post['id'],
        'week_start'          => $week[0],
        'week_end'            => $week[1],
        'previous_message_id' => $previous->fetchColumn() ?: null,
        'members'             => weeklyClosingMembers($db, $week),
    ]]);
}

function botClosingDone($db, $body) {
    $messageId = $body['message_id'] ?? null;
    $db->prepare("UPDATE closing_posts SET status=?, message_id=?, error=? WHERE id=?")->execute([
        $messageId ? 'done' : 'failed',
        $messageId,
        $messageId ? null : mb_substr((string) ($body['error'] ?? 'Ismeretlen hiba'), 0, 500),
        $body['id'] ?? 0,
    ]);
    respond(['success' => true]);
}
