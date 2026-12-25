<?php
// Az adatbázis táblái. Csak parancssorból fut: docker exec sckk-api php /var/www/html/SCKK-APP/init.php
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
];

$results = [];
foreach ($tables as $sql) {
    try {
        $db->exec($sql);
        // Extract table name for feedback
        preg_match('/CREATE TABLE IF NOT EXISTS (\w+)/', $sql, $m);
        $results[] = ['table' => $m[1] ?? '?', 'status' => 'ok'];
    } catch (Exception $e) {
        preg_match('/CREATE TABLE IF NOT EXISTS (\w+)/', $sql, $m);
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
