const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');

// Load .env manually (works both in dev and packaged)
function loadEnv() {
  const envPaths = [
    path.join(process.resourcesPath || '', '.env'),
    path.join(__dirname, '..', '.env'),
    path.join(process.cwd(), '.env'),
  ];
  for (const p of envPaths) {
    if (fs.existsSync(p)) {
      const lines = fs.readFileSync(p, 'utf-8').split('\n');
      for (const line of lines) {
        const [k, ...v] = line.split('=');
        if (k && v.length) process.env[k.trim()] = v.join('=').trim();
      }
      break;
    }
  }
}
loadEnv();

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: parseInt(process.env.DB_PORT || '3306'),
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });
  }
  return pool;
}

async function query(sql, params = []) {
  const p = getPool();
  const [rows] = await p.execute(sql, params);
  return rows;
}

async function initDatabase() {
  const p = getPool();
  const conn = await p.getConnection();
  try {
    // Users table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        discord_id VARCHAR(32) UNIQUE NOT NULL,
        discord_username VARCHAR(100) NOT NULL,
        discord_avatar VARCHAR(200),
        ic_name VARCHAR(100),
        rank ENUM('Tanuló Sofőr','Sofőr','Szakképzett Sofőr','Operatív vezető','Igazgató') DEFAULT 'Tanuló Sofőr',
        is_active TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Admin permissions table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS admin_permissions (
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
      )
    `);

    // Vehicles table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS vehicles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        vehicle_name VARCHAR(100),
        vehicle_type ENUM('saját','céges') DEFAULT 'céges',
        license_plate VARCHAR(20),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Taxi tariffs table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS taxi_tariffs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        time_from TIME NOT NULL,
        time_to TIME NOT NULL,
        price_per_minute DECIMAL(10,2) NOT NULL,
        base_fare DECIMAL(10,2) DEFAULT 0,
        is_active TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Insert default tariff if none exists
    const [tariffs] = await conn.execute('SELECT COUNT(*) as cnt FROM taxi_tariffs');
    if (tariffs[0].cnt === 0) {
      await conn.execute(`
        INSERT INTO taxi_tariffs (name, time_from, time_to, price_per_minute, base_fare) VALUES
        ('Nappali tarifa', '06:00:00', '14:00:00', 2.50, 5.00),
        ('Délutáni tarifa', '14:00:00', '20:00:00', 3.00, 5.00),
        ('Éjszakai tarifa', '20:00:00', '23:59:59', 4.00, 5.00)
      `);
    }

    // Taxi sessions table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS taxi_sessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        tariff_id INT,
        started_at TIMESTAMP,
        ended_at TIMESTAMP NULL,
        paused_seconds INT DEFAULT 0,
        total_seconds INT DEFAULT 0,
        total_fare DECIMAL(10,2) DEFAULT 0,
        status ENUM('running','paused','stopped') DEFAULT 'running',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (tariff_id) REFERENCES taxi_tariffs(id)
      )
    `);

    // Trips (fuvarok) table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS trips (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        trip_date DATE NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        invoice_image_url VARCHAR(500),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Weekly payments table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS weekly_payments (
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
      )
    `);

    // Paintjob support table
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS paintjob_support (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        month_year VARCHAR(7) NOT NULL,
        status ENUM('pending','approved','rejected') DEFAULT 'pending',
        allocated_by INT NULL,
        allocated_at TIMESTAMP NULL,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    console.log('[DB] Database initialized successfully');
  } catch (err) {
    console.error('[DB] Init error:', err.message);
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { query, getPool, initDatabase };
