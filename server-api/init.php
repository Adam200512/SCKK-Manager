<?php
// Az adatbázis táblái. Csak parancssorból fut: a setup-sckk-bot.sh futtatja a konténerben
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/core.php';

$db = getDB();

$tables = [
// Users
"CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    discord_id VARCHAR(32) UNIQUE NOT NULL,
    discord_username VARCHAR(100) NOT NULL,
    discord_avatar VARCHAR(200),
    ic_name VARCHAR(100),
    rank ENUM('Tanuló Sofőr','Sofőr','Szakképzett Sofőr','Operatív vezető','Igazgató') DEFAULT 'Tanuló Sofőr',
    is_active TINYINT(1) DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)",

// Admin permissions
"CREATE TABLE IF NOT EXISTS admin_permissions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    granted_by INT,
    can_manage_users TINYINT(1) DEFAULT 0,
    can_manage_tariffs TINYINT(1) DEFAULT 0,
    can_view_all_trips TINYINT(1) DEFAULT 0,
    can_manage_weekly_payments TINYINT(1) DEFAULT 0,
    can_manage_paintjob TINYINT(1) DEFAULT 0,
    can_edit_vehicles TINYINT(1) DEFAULT 0,
    can_manage_exams TINYINT(1) DEFAULT 0,
    can_manage_invoices TINYINT(1) DEFAULT 0,
    can_manage_cash TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
)",

// Vehicles
"CREATE TABLE IF NOT EXISTS vehicles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    vehicle_name VARCHAR(100),
    vehicle_type ENUM('saját','céges') DEFAULT 'céges',
    license_plate VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
)",

// Taxi tariffs
"CREATE TABLE IF NOT EXISTS taxi_tariffs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    time_from TIME NOT NULL,
    time_to TIME NOT NULL,
    price_per_minute DECIMAL(10,2) NOT NULL,
    base_fare DECIMAL(10,2) DEFAULT 0,
    is_active TINYINT(1) DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)",

// Taxi sessions
"CREATE TABLE IF NOT EXISTS taxi_sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    tariff_id INT,
    started_at TIMESTAMP NULL,
    ended_at TIMESTAMP NULL,
    paused_seconds INT DEFAULT 0,
    total_seconds INT DEFAULT 0,
    total_fare DECIMAL(10,2) DEFAULT 0,
    status ENUM('running','paused','stopped') DEFAULT 'running',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (tariff_id) REFERENCES taxi_tariffs(id)
)",

// Trips
"CREATE TABLE IF NOT EXISTS trips (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    trip_date DATE NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    invoice_image_url VARCHAR(500),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
)",

// Weekly payments
"CREATE TABLE IF NOT EXISTS weekly_payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    week_start DATE NOT NULL,
    week_end DATE NOT NULL,
    amount DECIMAL(10,2) DEFAULT 0,
    is_paid TINYINT(1) DEFAULT 0,
    paid_at TIMESTAMP NULL,
    paid_by INT,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
)",

// Paintjob support
"CREATE TABLE IF NOT EXISTS paintjob_support (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    month_year VARCHAR(7) NOT NULL,
    status ENUM('pending','approved','rejected') DEFAULT 'pending',
    allocated_by INT NULL,
    allocated_at TIMESTAMP NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
)",

// Vontatási árak: zónánként és telepenként
"CREATE TABLE IF NOT EXISTS tow_prices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    zone_key VARCHAR(32) NOT NULL,
    depot_key VARCHAR(32) NOT NULL,
    price DECIMAL(10,2) NOT NULL DEFAULT 0,
    updated_by INT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_zone_depot (zone_key, depot_key)
)",

// Élő térkép: a szolgálatban lévő tagok utolsó helyzete
"CREATE TABLE IF NOT EXISTS live_positions (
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
)",

// Vizsgák. A vizsgáztató nevét is eltesszük, hogy névváltás után is az eredeti maradjon.
"CREATE TABLE IF NOT EXISTS exams (
    id INT AUTO_INCREMENT PRIMARY KEY,
    examinee_name VARCHAR(100) NOT NULL,
    exam_date DATETIME NOT NULL,
    exam_type VARCHAR(16) NOT NULL,
    theory_passed TINYINT(1) NOT NULL,
    theory_score TINYINT UNSIGNED NULL,
    practical_passed TINYINT(1) NULL,
    practical_score TINYINT UNSIGNED NULL,
    examiner_id INT NOT NULL,
    examiner_name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) DEFAULT CHARSET=utf8mb4",

// Számlatömbök. active_user_id: aktív tömbnél a tag, archivált tömbnél NULL,
// így az egyedi index miatt egy tagnak egyszerre csak egy aktív tömbje lehet.
"CREATE TABLE IF NOT EXISTS invoice_books (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    active_user_id INT NULL,
    book_number VARCHAR(50) NOT NULL,
    issued_by INT NOT NULL,
    issued_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    archived_at DATETIME NULL,
    UNIQUE KEY uniq_active (active_user_id),
    UNIQUE KEY uniq_number (book_number),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4",

// Heti leadások: a legutóbbi leadás óta beírt bevétel és számlák száma
"CREATE TABLE IF NOT EXISTS invoice_entries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    book_id INT NOT NULL,
    entry_date DATE NOT NULL,
    revenue DECIMAL(12,2) NOT NULL,
    invoice_count INT NOT NULL,
    created_by INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (book_id) REFERENCES invoice_books(id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4",

// Kassza
"CREATE TABLE IF NOT EXISTS cash_entries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    kind VARCHAR(8) NOT NULL,
    name VARCHAR(100) NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    entry_date DATE NOT NULL,
    notes VARCHAR(1000) NULL,
    created_by INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_date (entry_date)
) DEFAULT CHARSET=utf8mb4",

// Külön táblában, hogy a tételek listázása ne olvassa be a képeket
"CREATE TABLE IF NOT EXISTS cash_images (
    entry_id INT PRIMARY KEY,
    mime VARCHAR(32) NOT NULL,
    data MEDIUMBLOB NOT NULL,
    FOREIGN KEY (entry_id) REFERENCES cash_entries(id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4",

// Flotta. A tuningok szövegek, mert a fokozatok nevei a játéktól függnek.
"CREATE TABLE IF NOT EXISTS fleet_vehicles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ownership VARCHAR(8) NOT NULL,
    division VARCHAR(16) NOT NULL,
    model VARCHAR(100) NOT NULL,
    vin VARCHAR(50) NULL,
    license_plate VARCHAR(20) NOT NULL,
    owner VARCHAR(100) NULL,
    tuning_engine VARCHAR(50) NULL,
    tuning_gearbox VARCHAR(50) NULL,
    tuning_tires VARCHAR(50) NULL,
    tuning_brakes VARCHAR(50) NULL,
    tuning_turbo VARCHAR(50) NULL,
    tuning_ecu VARCHAR(50) NULL,
    tuning_suspension VARCHAR(50) NULL,
    tuning_backfire VARCHAR(50) NULL,
    tuning_weight VARCHAR(50) NULL,
    airride TINYINT(1) NOT NULL DEFAULT 0,
    radar VARCHAR(16) NOT NULL DEFAULT 'nincs',
    paintjob VARCHAR(16) NOT NULL DEFAULT 'nincs',
    registration_until DATE NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) DEFAULT CHARSET=utf8mb4",

// Figyelmeztetések. A post_status mutatja, hogy a bot kiírta-e a Discordra.
"CREATE TABLE IF NOT EXISTS fleet_warnings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    vehicle_id INT NOT NULL,
    reason VARCHAR(500) NOT NULL,
    issued_by INT NOT NULL,
    issuer_name VARCHAR(100) NOT NULL,
    issued_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    post_status VARCHAR(16) NOT NULL DEFAULT 'pending',
    message_id VARCHAR(32) NULL,
    post_error VARCHAR(500) NULL,
    INDEX idx_post (post_status),
    FOREIGN KEY (vehicle_id) REFERENCES fleet_vehicles(id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4",
];

// Meglévő adatbázisban a később bevezetett jogok oszlopai
foreach (['can_manage_exams', 'can_manage_invoices', 'can_manage_cash'] as $column) {
    $tables[] = "ALTER TABLE admin_permissions ADD COLUMN IF NOT EXISTS $column TINYINT(1) DEFAULT 0";
}

$results = [];
foreach ($tables as $sql) {
    try {
        $db->exec($sql);
        // Extract table name for feedback
        preg_match('/TABLE (?:IF NOT EXISTS )?(\w+)/', $sql, $m);
        $results[] = ['table' => $m[1] ?? '?', 'status' => 'ok'];
    } catch (Exception $e) {
        preg_match('/TABLE (?:IF NOT EXISTS )?(\w+)/', $sql, $m);
        $results[] = ['table' => $m[1] ?? '?', 'status' => 'error', 'msg' => $e->getMessage()];
    }
}

// Default tariffs
$count = $db->query("SELECT COUNT(*) FROM taxi_tariffs")->fetchColumn();
if ($count == 0) {
    $db->exec("INSERT INTO taxi_tariffs (name, time_from, time_to, price_per_minute, base_fare) VALUES
        ('Nappali tarifa', '06:00:00', '14:00:00', 2.50, 5.00),
        ('Délutáni tarifa', '14:00:00', '20:00:00', 3.00, 5.00),
        ('Éjszakai tarifa', '20:00:00', '23:59:59', 4.00, 5.00)");
    $results[] = ['table' => 'taxi_tariffs', 'status' => 'seeded defaults'];
}

respond(['success' => true, 'tables' => $results]);
