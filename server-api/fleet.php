<?php
// Flotta: járművek, figyelmeztetések, és a figyelmeztetések Discord-kiírása a bottal. Az api.php tölti be.

const FLEET_TUNINGS = [
    'tuning_engine' => 'motor', 'tuning_gearbox' => 'váltó', 'tuning_tires' => 'gumi', 'tuning_brakes' => 'fék',
    'tuning_turbo' => 'turbo', 'tuning_ecu' => 'ECU', 'tuning_suspension' => 'felfüggesztés',
    'tuning_backfire' => 'backfire', 'tuning_weight' => 'súlycsökkentés',
];

function fleetList($db) {
    $warnings = [];
    $rows = $db->query(
        "SELECT id, vehicle_id, reason, issuer_name, UNIX_TIMESTAMP(issued_at) AS issued_at, post_status
         FROM fleet_warnings ORDER BY id");
    foreach ($rows as $row) $warnings[$row['vehicle_id']][] = $row;
    $vehicles = $db->query("SELECT * FROM fleet_vehicles ORDER BY model, license_plate")->fetchAll();
    respond(['success' => true, 'vehicles' => array_map(
        fn($v) => $v + ['warnings' => $warnings[$v['id']] ?? []], $vehicles)]);
}

function fleetSave($db, $body) {
    $values = [
        'ownership'          => inputChoice($body, 'ownership', 'céges vagy saját', ['céges', 'saját']),
        'division'           => inputChoice($body, 'division', 'részleg', ['TAXI', 'VONTATÁS']),
        'model'              => inputText($body, 'model', 'kocsi típusa', 100),
        'vin'                => inputText($body, 'vin', 'alvázszám', 50, false),
        'license_plate'      => inputText($body, 'license_plate', 'rendszám', 20),
        'owner'              => inputText($body, 'owner', 'tulajdonos', 100, false),
        'airride'            => empty($body['airride']) ? 0 : 1,
        'radar'              => inputChoice($body, 'radar', 'traffipax radar', ['nincs', 'normál', 'prémium']),
        'paintjob'           => inputChoice($body, 'paintjob', 'paintjob', ['nincs', 'van', 'támogatással']),
        'registration_until' => inputDate($body, 'registration_until', 'forgalmi érvényessége', false),
    ];
    foreach (FLEET_TUNINGS as $field => $label) $values[$field] = inputText($body, $field, "$label tuning", 50, false);

    $columns = array_keys($values);
    if (!empty($body['id'])) {
        $exists = $db->prepare("SELECT 1 FROM fleet_vehicles WHERE id=?");
        $exists->execute([$body['id']]);
        if (!$exists->fetchColumn()) respond(['success' => false, 'error' => 'Ez a jármű már nem létezik.'], 404);
        $set = implode(', ', array_map(fn($c) => "$c=?", $columns));
        $db->prepare("UPDATE fleet_vehicles SET $set WHERE id=?")->execute([...array_values($values), $body['id']]);
    } else {
        $marks = implode(', ', array_fill(0, count($columns), '?'));
        $db->prepare("INSERT INTO fleet_vehicles (" . implode(', ', $columns) . ") VALUES ($marks)")
           ->execute(array_values($values));
    }
    respond(['success' => true]);
}

function fleetDelete($db, $body) {
    deleteRow($db, 'fleet_vehicles', $body['id'] ?? 0);
}

// ── Figyelmeztetések ─────────────────────────────────────────────────────────

// Mentéskor pending állapotba kerül, a bot pár másodpercen belül kiírja a Discordra
function fleetWarningAdd($db, $body) {
    $reason = inputText($body, 'reason', 'indok', 500);
    $vehicle = $db->prepare("SELECT 1 FROM fleet_vehicles WHERE id=?");
    $vehicle->execute([$body['vehicle_id'] ?? 0]);
    if (!$vehicle->fetchColumn()) respond(['success' => false, 'error' => 'Ez a jármű már nem létezik.'], 404);
    $db->prepare("INSERT INTO fleet_warnings (vehicle_id, reason, issued_by, issuer_name) VALUES (?, ?, ?, ?)")
       ->execute([$body['vehicle_id'], $reason, $body['actor_user_id'], memberName($db, $body['actor_user_id'])]);
    respond(['success' => true, 'id' => (int) $db->lastInsertId()]);
}

function fleetWarningDelete($db, $body) {
    deleteRow($db, 'fleet_warnings', $body['id'] ?? 0);
}

function fleetWarningStatus($db, $body) {
    $stmt = $db->prepare("SELECT post_status AS status, post_error FROM fleet_warnings WHERE id=?");
    $stmt->execute([$body['id'] ?? 0]);
    $row = $stmt->fetch();
    if (!$row) respond(['success' => false, 'error' => 'Nincs ilyen figyelmeztetés.'], 404);
    respond(['success' => true] + $row);
}

function botWarningNext($db) {
    $warning = $db->query(
        "SELECT w.id, w.reason, w.issuer_name, UNIX_TIMESTAMP(w.issued_at) AS issued_at,
                v.model, v.license_plate, v.vin, v.owner, v.ownership, v.division,
                (SELECT COUNT(*) FROM fleet_warnings x WHERE x.vehicle_id = v.id AND x.id <= w.id) AS warning_number
         FROM fleet_warnings w JOIN fleet_vehicles v ON v.id = w.vehicle_id
         WHERE w.post_status='pending' ORDER BY w.id LIMIT 1"
    )->fetch();
    respond(['success' => true, 'warning' => $warning ?: null]);
}

function botWarningDone($db, $body) {
    $messageId = $body['message_id'] ?? null;
    $db->prepare("UPDATE fleet_warnings SET post_status=?, message_id=?, post_error=? WHERE id=?")->execute([
        $messageId ? 'done' : 'failed',
        $messageId,
        $messageId ? null : mb_substr((string) ($body['error'] ?? 'Ismeretlen hiba'), 0, 500),
        $body['id'] ?? 0,
    ]);
    respond(['success' => true]);
}
