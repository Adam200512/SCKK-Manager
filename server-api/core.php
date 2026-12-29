<?php
// Közös függvények. A beállítások és a titkok a config.php fájlban vannak.
require_once __DIR__ . '/config.php';

function getDB() {
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';port=' . DB_PORT . ';dbname=' . DB_NAME . ';charset=utf8mb4';
        $pdo = new PDO($dsn, DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    }
    return $pdo;
}

function respond($data, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

// ── Bemenet ellenőrzése ──────────────────────────────────────────────────────
// Hibás értéknél érthető üzenettel, 400-as kóddal leállnak.

function badRequest($message) {
    respond(['success' => false, 'error' => $message], 400);
}

// Üres, nem kötelező mezőnél null
function inputText($body, $field, $label, $max, $required = true) {
    $value = $body[$field] ?? '';
    if (!is_string($value)) badRequest("Érvénytelen mező: $label.");
    $value = trim($value);
    if ($value === '') {
        if ($required) badRequest("Kötelező mező: $label.");
        return null;
    }
    if (mb_strlen($value) > $max) badRequest("Túl hosszú mező: $label (legfeljebb $max karakter).");
    return $value;
}

function inputChoice($body, $field, $label, $choices) {
    $value = $body[$field] ?? null;
    if (!in_array($value, $choices, true)) badRequest("Érvénytelen érték: $label.");
    return $value;
}

function inputDate($body, $field, $label, $required = true, $format = 'Y-m-d') {
    $value = $body[$field] ?? '';
    if (($value === '' || $value === null) && !$required) return null;
    $date = is_string($value) ? DateTimeImmutable::createFromFormat("!$format", $value) : false;
    if (!$date || $date->format($format) !== $value) badRequest("Érvénytelen dátum: $label.");
    return $value;
}

function inputNumber($body, $field, $label, $min, $max, $decimals = 0) {
    $value = $body[$field] ?? null;
    if ((!is_int($value) && !is_float($value)) || $value < $min || $value > $max) {
        badRequest("Érvénytelen szám: $label.");
    }
    return round($value, $decimals);
}

function getBody() {
    $body = json_decode(file_get_contents('php://input'), true);
    return is_array($body) ? $body : [];
}
