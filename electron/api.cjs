// HTTP API client – minden DB hívás ezen keresztül megy
const https = require('https');
const http  = require('http');
const path  = require('path');
const fs    = require('fs');
const { createServerAddress } = require('./server-address.cjs');

function loadEnv() {
  const envPaths = [
    path.join(process.resourcesPath || '', 'app-config.env'),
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

const API_BASE = process.env.API_BASE || 'http://127.0.0.1:8090';
const API_HOST = process.env.API_HOST || 'localhost';

// A belépéskor kapott munkamenet. Csak a memóriában él, az app újraindításakor újra be kell lépni.
let sessionToken = null;
let onSessionLost = () => {};

const CONNECT_TIMEOUT_MS = 5000;

const serverAddress = createServerAddress({
  apiBase:  API_BASE,
  apiHost:  API_HOST,
  ddnsHost: process.env.SERVER_DDNS_HOST,
});
serverAddress.start();

function sendRequest(base, action, params, body) {
  return new Promise((resolve, reject) => {
    const qs = new URLSearchParams({ action, ...params }).toString();
    const urlStr = `${base}/?${qs}`;
    const parsed = new URL(urlStr);
    let connected = false;
    let connectTimer = null;

    // safeToRetry: a kérést biztosan nem dolgozta fel a szerverünk
    const fail = (error, safeToRetry) => {
      clearTimeout(connectTimer);
      error.safeToRetry = safeToRetry;
      reject(error);
    };

    const options = {
      hostname: parsed.hostname,
      port:     parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path:     parsed.pathname + parsed.search,
      method:   body ? 'POST' : 'GET',
      headers: {
        ...(sessionToken && { 'X-Session-Token': sessionToken }),
        'Host':        API_HOST,
        'Content-Type':'application/json',
      },
    };

    const usedToken = sessionToken;
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('error', (error) => fail(error, !body));
      res.on('end', () => {
        let result;
        try {
          result = JSON.parse(data);
        } catch {
          // Nem JSON: a régi IP-n valószínűleg már egy idegen gép válaszol
          fail(new Error('Invalid JSON response: ' + data.slice(0, 200)), true);
          return;
        }
        if (res.statusCode === 401 && usedToken) {
          const message = result?.error || 'Lejárt a belépésed, jelentkezz be újra.';
          if (usedToken === sessionToken) {
            sessionToken = null;
            onSessionLost(message);
          }
          fail(new Error(message), false);
          return;
        }
        resolve(result);
      });
    });

    req.on('socket', (socket) => {
      const onConnect = () => { connected = true; clearTimeout(connectTimer); };
      if (!socket.connecting) { onConnect(); return; }
      connectTimer = setTimeout(
        () => req.destroy(new Error('API connection timed out')), CONNECT_TIMEOUT_MS);
      socket.once('connect', onConnect);
    });
    req.on('error', (error) => fail(error, !body || !connected));
    req.setTimeout(10000, () => { req.destroy(new Error('API request timed out')); });

    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function request(action, params = {}, body = null) {
  await serverAddress.start(); // csak az első címlekérdezést várja meg
  const base = serverAddress.getBase();
  try {
    return await sendRequest(base, action, params, body);
  } catch (error) {
    // Hiba esetén azonnal új címet kérünk; ha változott, egyszer újrapróbáljuk.
    // Már elküldött módosítást nem ismétlünk, nehogy duplán rögzüljön.
    await serverAddress.refresh();
    if (!error.safeToRetry || serverAddress.getBase() === base) throw error;
    return sendRequest(serverAddress.getBase(), action, params, body);
  }
}

// ── Convenience wrappers ──────────────────────────────────────────────────────

const api = {
  // Belépés
  authLogin: async (code) => {
    const result = await request('auth_login', {}, { code });
    if (!result?.success || !result.token) throw new Error(result?.error || 'A bejelentkezés nem sikerült.');
    const { token, ...session } = result;
    sessionToken = token;
    return session;
  },
  authMe: () => request('auth_me'),
  authLogout: async () => {
    if (!sessionToken) return;
    const done = request('auth_logout', {}, {});
    sessionToken = null;
    await done;
  },
  onSessionLost: (callback) => { onSessionLost = callback; },

  // Users
  userGet: (discordId) =>
    request('user_get', { discord_id: discordId }),
  usersList: () =>
    request('users_list'),
  userUpdate: (userId, data) =>
    request('user_update', {}, { user_id: userId, ...data }),
  userUpdatePermissions: (userId, permissions) =>
    request('user_update_permissions', {}, { user_id: userId, permissions }),

  // Vehicles
  vehicleUpsert: (actorUserId, userId, vehicleName, vehicleType, licensePlate) =>
    request('vehicle_upsert', {}, { actor_user_id: actorUserId, user_id: userId, vehicle_name: vehicleName, vehicle_type: vehicleType, license_plate: licensePlate }),
  vehicleGet: (userId) =>
    request('vehicle_get', { user_id: userId }),

  // Tariffs
  tariffsList: () =>
    request('tariffs_list'),
  tariffSave: (tariff) =>
    request('tariff_save', {}, tariff),
  tariffDelete: (id) =>
    request('tariff_delete', {}, { id }),
  tariffActive: () =>
    request('tariff_active'),

  // Taxi sessions
  taxiStart: (userId, tariffId) =>
    request('taxi_start', {}, { user_id: userId, tariff_id: tariffId }),
  taxiPause: (sessionId) =>
    request('taxi_pause', {}, { session_id: sessionId }),
  taxiResume: (sessionId) =>
    request('taxi_resume', {}, { session_id: sessionId }),
  taxiStop: (sessionId, totalSeconds, totalFare) =>
    request('taxi_stop', {}, { session_id: sessionId, total_seconds: totalSeconds, total_fare: totalFare }),
  taxiActive: (userId) =>
    request('taxi_active', { user_id: userId }),

  // Trips
  tripAdd: (userId, tripDate, amount, invoiceUrl, notes) =>
    request('trip_add', {}, { user_id: userId, trip_date: tripDate, amount, invoice_url: invoiceUrl, notes }),
  tripsMine: (userId) =>
    request('trips_mine', { user_id: userId }),
  tripsAll: () =>
    request('trips_all'),
  tripDelete: (id) =>
    request('trip_delete', {}, { id }),
  tripsWeeklyStats: (userId) =>
    request('trips_weekly_stats', { user_id: userId }),
  tripsMonthlyStats: (userId) =>
    request('trips_monthly_stats', { user_id: userId }),

  // Payments
  paymentsUser: (userId) =>
    request('payments_user', { user_id: userId }),
  paymentsAll: () =>
    request('payments_all'),
  paymentMarkPaid: (paymentId, paidBy) =>
    request('payment_mark_paid', {}, { payment_id: paymentId, paid_by: paidBy }),
  paymentCreate: (userId, weekStart, weekEnd, amount, notes) =>
    request('payment_create', {}, { user_id: userId, week_start: weekStart, week_end: weekEnd, amount, notes }),
  paymentCurrentWeek: (userId) =>
    request('payment_current_week', { user_id: userId }),

  // Heti zárás
  weeklyClosing: (actorUserId, weekStart) =>
    request('weekly_closing', {}, { actor_user_id: actorUserId, week_start: weekStart }),
  closingPost: (actorUserId, weekStart) =>
    request('closing_post', {}, { actor_user_id: actorUserId, week_start: weekStart }),
  closingPostStatus: (id) =>
    request('closing_post_status', {}, { id }),

  // Vontatási árak (zóna × telep)
  towPricesList: () =>
    request('tow_prices_list'),
  towPricesSave: (prices, updatedBy) =>
    request('tow_prices_save', {}, { prices, updated_by: updatedBy }),

  // Élő térkép
  livemapList: () =>
    request('livemap_list'),
  livemapDuty: (userId, onDuty, division) =>
    request('livemap_duty', {}, { user_id: userId, on_duty: onDuty, division }),
  livemapUpdate: (userId, division, position) =>
    request('livemap_update', {}, { user_id: userId, division, position }),

  // Vizsgák
  examsList: () => request('exams_list'),
  examSave: (exam) => request('exam_save', {}, exam),
  examDelete: (id) => request('exam_delete', {}, { id }),

  // Számlatömbök
  invoiceBooksList: () => request('invoice_books_list'),
  invoiceBookAdd: (memberId, bookNumber) =>
    request('invoice_book_add', {}, { member_id: memberId, book_number: bookNumber }),
  invoiceBookArchive: (id, archived) => request('invoice_book_archive', {}, { id, archived }),
  invoiceEntries: (bookId) => request('invoice_entries', {}, { book_id: bookId }),
  invoiceEntryAdd: (entry) => request('invoice_entry_add', {}, entry),
  invoiceEntryDelete: (id) => request('invoice_entry_delete', {}, { id }),

  // Kassza
  cashList: (from, to) => request('cash_list', {}, { from, to }),
  cashSave: (entry) => request('cash_save', {}, entry),
  cashImage: (id) => request('cash_image', {}, { id }),
  cashDelete: (id) => request('cash_delete', {}, { id }),

  // Flotta
  fleetList: () => request('fleet_list'),
  fleetSave: (vehicle) => request('fleet_save', {}, vehicle),
  fleetDelete: (id) => request('fleet_delete', {}, { id }),
  fleetWarningAdd: (vehicleId, reason) =>
    request('fleet_warning_add', {}, { vehicle_id: vehicleId, reason }),
  fleetWarningDelete: (id) => request('fleet_warning_delete', {}, { id }),
  fleetWarningStatus: (id) => request('fleet_warning_status', {}, { id }),

  // Paintjob
  paintjobApply: (userId, monthYear) =>
    request('paintjob_apply', {}, { user_id: userId, month_year: monthYear }),
  paintjobAll: () =>
    request('paintjob_all'),
  paintjobMine: (userId) =>
    request('paintjob_mine', { user_id: userId }),
  paintjobUpdateStatus: (id, status, allocatedBy) =>
    request('paintjob_update_status', {}, { id, status, allocated_by: allocatedBy }),
};

module.exports = api;
