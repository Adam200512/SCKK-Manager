// Az API belépését és jogosultságait próbálja ki valódi PHP-val és MariaDB-vel, utánzott Discorddal.
// Futtatás: PHP_BIN=... TEST_DB_PORT=... node --test server-api/test/api.test.cjs
// A TEST_DB_PORT egy üres, eldobható MariaDB legyen, jelszó nélküli root felhasználóval.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const mysql = require('mysql2/promise');

const PHP = process.env.PHP_BIN || 'php';
const DB_PORT = Number(process.env.TEST_DB_PORT);
const MEMBER = '1576228625177383072';
const ROLE = { driver: '1576228508680855822', leader: '1576228344591163562', director: '1576227999664046190',
  taxi: '1583195145497485383' };
const PORT = 18091;
const DISCORD_PORT = 18092;
const DB = 'sckk_api_teszt';

// Az utánzott Discord: a belépési kód és a token is a tag neve
const members = {
  sofor: { id: '10001', roles: [MEMBER, ROLE.driver, ROLE.taxi] },
  masik: { id: '10002', roles: [MEMBER, ROLE.driver] },
  vezeto: { id: '10003', roles: [MEMBER, ROLE.leader] },
  igazgato: { id: '10004', roles: [MEMBER, ROLE.director] },
  idegen: { id: '10005', roles: [] },
  kivulallo: { id: '10006', roles: null },
};
let discordDown = false;
let discord, php, db, dir;

function discordHandler(req, res) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const send = (code, data) => { res.writeHead(code); res.end(JSON.stringify(data)); };
    if (discordDown) return send(503, {});
    if (req.url === '/oauth2/token') {
      const form = new URLSearchParams(body);
      if (form.get('client_secret') !== 'teszt-secret' || !members[form.get('code')]) return send(400, { error: 'invalid_grant' });
      return send(200, { access_token: form.get('code'), expires_in: 604800 });
    }
    const name = (req.headers.authorization || '').replace('Bearer ', '');
    const member = members[name];
    if (!member) return send(401, {});
    if (req.url === '/users/@me') return send(200, { id: member.id, username: name, avatar: null });
    return member.roles ? send(200, { roles: member.roles }) : send(404, {});
  });
}

async function call(action, { token, key, params = {}, body } = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}/api.php?${new URLSearchParams({ action, ...params })}`, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token && { 'X-Session-Token': token }), ...(key && { 'X-API-Key': key }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  try { return { status: res.status, data: JSON.parse(text) }; } catch { throw new Error(`${action}: ${text}`); }
}
const login = async (code) => (await call('auth_login', { body: { code } })).data;
const expireCheck = () => db.query('UPDATE api_sessions SET checked_at = NOW() - INTERVAL 1 HOUR');

const users = {};
before(async () => {
  assert.ok(DB_PORT, 'Add meg a TEST_DB_PORT értékét.');
  db = await mysql.createConnection({ host: '127.0.0.1', port: DB_PORT, user: 'root', multipleStatements: true });
  await db.query(`DROP DATABASE IF EXISTS ${DB}; CREATE DATABASE ${DB} CHARACTER SET utf8mb4; USE ${DB}`);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sckk-api-'));
  for (const file of fs.readdirSync(path.join(__dirname, '..')).filter((f) => f.endsWith('.php') && f !== 'config.php')) {
    fs.copyFileSync(path.join(__dirname, '..', file), path.join(dir, file));
  }
  fs.writeFileSync(path.join(dir, 'config.php'), `<?php
define('BOT_API_KEY', 'bot-kulcs'); define('API_KEY', 'regi-kulcs');
define('DISCORD_CLIENT_ID', '1'); define('DISCORD_CLIENT_SECRET', 'teszt-secret');
define('DISCORD_API_URL', 'http://127.0.0.1:${DISCORD_PORT}');
define('DB_HOST', '127.0.0.1'); define('DB_PORT', ${DB_PORT}); define('DB_USER', 'root'); define('DB_PASS', ''); define('DB_NAME', '${DB}');`);
  execFileSync(PHP, ['init.php'], { cwd: dir });
  discord = http.createServer(discordHandler).listen(DISCORD_PORT, '127.0.0.1');
  php = spawn(PHP, ['-S', `127.0.0.1:${PORT}`, '-t', dir], { stdio: 'ignore' });
  for (let i = 0; ; i++) {
    try { await call('users_list'); break; } catch (error) {
      if (i > 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  for (const name of ['sofor', 'masik', 'vezeto', 'igazgato']) users[name] = await login(name);
});
after(async () => {
  php?.kill();
  discord?.close();
  discord?.closeAllConnections();
  await db?.query(`DROP DATABASE IF EXISTS ${DB}`);
  await db?.end();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('belépés: rang és részleg a Discordról, a token nem kerül az adatbázisba', async () => {
  assert.equal(users.sofor.user.rank, 'Sofőr');
  assert.deepEqual(users.sofor.divisions, ['TAXI']);
  assert.deepEqual(users.igazgato.divisions, ['TAXI', 'VONTATÁS']);
  assert.match(users.sofor.token, /^[0-9a-f]{64}$/);
  const [rows] = await db.query('SELECT token_hash FROM api_sessions');
  assert.ok(rows.every((row) => row.token_hash !== users.sofor.token));
});

test('rossz kód, nem tag és rang nélküli tag nem léphet be', async () => {
  for (const code of ['nincs-ilyen', 'idegen', 'kivulallo', '', 5]) {
    const { status, data } = await call('auth_login', { body: { code } });
    assert.ok(status >= 400 && !data.success && !data.token, String(code));
  }
});

test('belépés nélkül és rossz tokennel minden tiltott', async () => {
  for (const token of [undefined, 'rossz', '0'.repeat(64)]) {
    for (const action of ['users_list', 'tariffs_list', 'user_update', 'livemap_list', 'bot_sync', 'nincs_ilyen']) {
      assert.equal((await call(action, { token, body: {} })).status, 401, action);
    }
  }
});

test('sofőr nem éri el a vezetői és a bot műveleteket', async () => {
  const { token } = users.sofor;
  for (const action of ['users_list', 'user_update', 'user_update_permissions', 'user_upsert', 'vehicle_upsert',
    'tariff_save', 'tariff_delete', 'trips_all', 'payments_all', 'payment_mark_paid', 'payment_create',
    'weekly_closing', 'closing_post', 'closing_post_status', 'paintjob_all', 'paintjob_update_status',
    'tow_prices_save', 'bot_sync', 'bot_closing_next', 'bot_closing_done', 'nincs_ilyen']) {
    const body = { user_id: users.sofor.user.id, rank: 'Igazgató', actor_user_id: users.igazgato.user.id };
    assert.equal((await call(action, { token, body })).status, 403, action);
  }
  assert.equal((await call('auth_me', { token })).data.user.rank, 'Sofőr');
});

test('más nevében nem lehet adatot kérni vagy írni', async () => {
  const { token } = users.sofor;
  const other = users.masik;
  const trip = { user_id: other.user.id, trip_date: '2026-12-21', amount: 100 };
  assert.ok((await call('trip_add', { token, body: trip })).data.success);
  assert.equal((await call('trips_mine', { token: other.token })).data.length, 0);
  const mine = (await call('trips_mine', { token, params: { user_id: other.user.id } })).data;
  assert.equal(mine.length, 1);
  assert.equal((await call('user_get', { token, params: { discord_id: '10004' } })).data.user.discord_id, '10001');

  assert.equal((await call('trip_delete', { token: other.token, body: { id: mine[0].id } })).status, 403);
  assert.equal((await call('trips_all', { token: users.vezeto.token })).data.length, 1);
  assert.ok((await call('trip_delete', { token, body: { id: mine[0].id } })).data.success);
});

test('taxióra: csak a sajátját állíthatja', async () => {
  const start = (await call('taxi_start', { token: users.sofor.token, body: { user_id: 999, tariff_id: 1 } })).data;
  const body = { session_id: Number(start.session_id), total_seconds: 60, total_fare: 9 };
  assert.equal((await call('taxi_pause', { token: users.masik.token, body })).status, 403);
  assert.equal((await call('taxi_stop', { token: users.igazgato.token, body })).status, 403);
  assert.equal((await call('taxi_active', { token: users.sofor.token })).data.status, 'running');
  assert.ok((await call('taxi_stop', { token: users.sofor.token, body })).data.success);
});

test('élő térkép: a tag csak magát teheti szolgálatba', async () => {
  const { data } = await call('livemap_duty', { token: users.sofor.token,
    body: { user_id: users.masik.user.id, on_duty: true, division: 'TAXI' } });
  assert.deepEqual(data.members.map((m) => m.user_id), [users.sofor.user.id]);
});

test('vezető ment tagot, de rangot csak Igazgató állít', async () => {
  const id = users.masik.user.id;
  const body = { user_id: id, ic_name: 'Teszt Elek', rank: 'Igazgató', is_active: true, discord_username: 'hamis' };
  const read = async () => (await db.query('SELECT * FROM users WHERE id=?', [id]))[0][0];
  assert.ok((await call('user_update', { token: users.vezeto.token, body })).data.success);
  assert.deepEqual([(await read()).ic_name, (await read()).rank, (await read()).discord_username], ['Teszt Elek', 'Sofőr', 'masik']);
  const perms = { user_id: id, permissions: { can_manage_users: 0, can_manage_tariffs: 0, can_view_all_trips: 0,
    can_manage_weekly_payments: 0, can_manage_paintjob: 0, can_edit_vehicles: 1 } };
  assert.equal((await call('user_update_permissions', { token: users.vezeto.token, body: perms })).status, 403);
  assert.ok((await call('user_update_permissions', { token: users.igazgato.token, body: perms })).data.success);
  const vehicle = { user_id: id, vehicle_name: 'Taxi', vehicle_type: 'saját', license_plate: 'ABC-123' };
  assert.ok((await call('vehicle_upsert', { token: users.masik.token, body: vehicle })).data.success);
  assert.ok((await call('user_update', { token: users.igazgato.token, body: { ...body, rank: 'Tanuló Sofőr' } })).data.success);
  assert.equal((await read()).rank, 'Tanuló Sofőr');
});

test('vezetői műveletek a belépett vezető nevében futnak', async () => {
  const { token, user } = users.vezeto;
  const body = { user_id: users.sofor.user.id, week_start: '2026-12-21', week_end: '2026-12-27', amount: 500 };
  assert.ok((await call('payment_create', { token, body })).data.success);
  const payment = (await call('payments_all', { token })).data[0];
  assert.ok((await call('payment_mark_paid', { token, body: { payment_id: payment.id, paid_by: 1 } })).data.success);
  assert.equal((await call('payments_all', { token })).data[0].paid_by, user.id);
  assert.ok((await call('weekly_closing', { token, body: { week_start: '2026-12-21' } })).data.success);
  assert.ok((await call('closing_post', { token, body: { week_start: '2026-12-21' } })).data.success);
  assert.ok((await call('tow_prices_save', { token, body: { prices: [{ zone_key: 'A', depot_key: 'B', price: 5 }] } })).data.success);
});

const grant = (id, permissions) => call('user_update_permissions', { token: users.igazgato.token, body: { user_id: id, permissions } });

test('vizsga, számlatömb, kassza: Operatív vezető sem éri el, csak akinek az Igazgató megadja', async () => {
  const { token, user } = users.vezeto;
  for (const action of ['exams_list', 'exam_save', 'invoice_books_list', 'invoice_book_add', 'cash_list', 'cash_save']) {
    assert.equal((await call(action, { token, body: {} })).status, 403, action);
    assert.equal((await call(action, { token: users.sofor.token, body: {} })).status, 403, action);
    assert.notEqual((await call(action, { token: users.igazgato.token, body: {} })).status, 403, action);
  }
  assert.ok((await grant(user.id, { can_manage_exams: true })).data.success);
  const exams = (await call('exams_list', { token })).data;
  assert.ok(exams.success);
  assert.ok(exams.members.some((m) => m.id === users.sofor.user.id && m.name === 'sofor'));
  assert.deepEqual(Object.keys(exams.members[0]), ['id', 'name', 'rank']);
  assert.equal((await call('cash_list', { token, body: {} })).status, 403);
  // Régebbi app mentése (az új jogok nélkül) nem veszi el az újat
  await grant(user.id, { can_manage_users: false });
  assert.ok((await call('exams_list', { token })).data.success);
  assert.equal((await call('fleet_list', { token: users.sofor.token })).status, 403);
  assert.ok((await call('fleet_list', { token })).data.success);
});

test('vizsga: a vizsgáztató a belépett tag, flottakezelőnél nincs gyakorlat, másét csak Igazgató törli', async () => {
  const { token, user } = users.vezeto;
  const exam = { examinee_name: 'Teszt Elek', exam_date: '2026-12-29T18:30', exam_type: 'sofor',
    theory_passed: true, theory_score: 85, practical_passed: false, actor_user_id: 1, examiner_id: 1 };
  const saved = (await call('exam_save', { token, body: exam })).data.exam;
  assert.deepEqual([saved.examiner_id, saved.examiner_name, saved.exam_date, saved.theory_score, saved.practical_passed],
    [user.id, 'vezeto', '2026-12-29 18:30:00', 85, 0]);
  const fleet = (await call('exam_save', { token, body: { ...exam, exam_type: 'ov_flotta', practical_passed: true } })).data.exam;
  assert.equal(fleet.practical_passed, null);
  for (const bad of [{ examinee_name: ' ' }, { exam_type: 'x' }, { exam_date: '2026-02-31T10:00' }, { theory_passed: null },
    { practical_passed: undefined }, { theory_score: 101 }]) {
    assert.equal((await call('exam_save', { token, body: { ...exam, ...bad } })).status, 400, JSON.stringify(bad));
  }
  const other = (await call('exam_save', { token: users.igazgato.token, body: exam })).data.exam;
  assert.equal((await call('exam_delete', { token, body: { id: other.id } })).status, 403);
  assert.ok((await call('exam_delete', { token, body: { id: saved.id } })).data.success);
  assert.ok((await call('exam_delete', { token: users.igazgato.token, body: { id: fleet.id } })).data.success);
});

test('számlatömb: egy aktív tömb tagonként, leadás, archiválás, visszaállítás', async () => {
  const { token } = users.igazgato;
  const add = (member_id, book_number) => call('invoice_book_add', { token, body: { member_id, book_number } });
  const books = async () => (await call('invoice_books_list', { token })).data.books;
  assert.ok((await add(users.sofor.user.id, 'T-001')).data.success);
  assert.match((await add(users.sofor.user.id, 'T-002')).data.error, /már van aktív/);
  assert.match((await add(users.masik.user.id, 'T-001')).data.error, /Ezzel a számmal/);
  assert.equal((await add(99999, 'T-003')).status, 400);
  const id = (await books())[0].id;
  const entry = { book_id: id, entry_date: '2026-12-28', revenue: 1500.5, invoice_count: 12 };
  assert.ok((await call('invoice_entry_add', { token, body: entry })).data.success);
  assert.ok((await call('invoice_entry_add', { token, body: { ...entry, revenue: 100, invoice_count: 3 } })).data.success);
  assert.equal((await call('invoice_entry_add', { token, body: { ...entry, revenue: -1 } })).status, 400);
  const [book] = await books();
  assert.deepEqual([book.revenue, book.invoice_count, book.entry_count, book.last_entry_date], [1600.5, 15, 2, '2026-12-28']);

  assert.ok((await call('invoice_book_archive', { token, body: { id, archived: true } })).data.success);
  assert.equal((await call('invoice_entry_add', { token, body: entry })).status, 400);
  const { entries } = (await call('invoice_entries', { token, body: { book_id: id } })).data;
  assert.equal(entries.length, 2);
  assert.equal((await call('invoice_entry_delete', { token, body: { id: entries[0].id } })).status, 400);
  assert.ok((await add(users.sofor.user.id, 'T-002')).data.success);
  assert.equal((await call('invoice_book_archive', { token, body: { id, archived: false } })).status, 400);
  assert.equal((await books()).filter((b) => b.archived_at === null).length, 1);
});

test('kassza: időszak, nyitó egyenleg, kép megmarad, cserélhető és törölhető', async () => {
  const { token } = users.igazgato;
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const save = (body) => call('cash_save', { token, body });
  const list = async () => (await call('cash_list', { token, body: { from: '2026-12-01', to: '2026-12-31' } })).data;
  const income = { kind: 'income', name: 'Leadás', amount: 1000, entry_date: '2026-12-10', notes: '' };
  assert.ok((await save({ ...income, entry_date: '2026-11-30' })).data.success);
  assert.ok((await save({ ...income, image })).data.success);
  assert.ok((await save({ ...income, kind: 'expense', name: 'Tankolás', amount: 250.75 })).data.success);
  let data = await list();
  assert.equal(data.opening, 1000);
  assert.deepEqual(data.entries.map((e) => [e.name, e.amount, e.has_image]), [['Tankolás', 250.75, 0], ['Leadás', 1000, 1]]);
  const { id } = data.entries[1];
  assert.ok((await save({ ...income, id, amount: 1100 })).data.success);
  assert.equal((await call('cash_image', { token, body: { id } })).data.image, `data:image/png;base64,${image}`);
  assert.ok((await save({ ...income, id, image: null })).data.success);
  assert.equal((await call('cash_image', { token, body: { id } })).status, 404);
  for (const bad of [{ amount: 0 }, { amount: '5' }, { kind: 'x' }, { image: 'PHNjcmlwdD4=' }, { image: '***' }]) {
    assert.equal((await save({ ...income, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await save({ ...income, id: 99999 })).status, 404);
  assert.ok((await call('cash_delete', { token, body: { id } })).data.success);
  data = await list();
  assert.equal(data.entries.length, 1);
});

test('flotta: mentés, szerkesztés, figyelmeztetés a boton keresztül, törlés', async () => {
  const { token } = users.vezeto;
  const car = { ownership: 'céges', division: 'VONTATÁS', model: 'Ford F-550', vin: '123', license_plate: 'SCK-001', owner: 'SCKK',
    tuning_engine: 'Profi', airride: true, radar: 'prémium', paintjob: 'támogatással', registration_until: '2027-01-15' };
  const list = async () => (await call('fleet_list', { token })).data.vehicles;
  assert.ok((await call('fleet_save', { token, body: car })).data.success);
  assert.equal((await call('fleet_save', { token, body: { ...car, radar: 'x' } })).status, 400);
  const [vehicle] = await list();
  for (const key of Object.keys(car)) assert.equal(vehicle[key], key === 'airride' ? 1 : car[key], key);
  assert.ok((await call('fleet_save', { token, body: { ...vehicle, tuning_engine: '', registration_until: '' } })).data.success);
  assert.deepEqual([(await list())[0].tuning_engine, (await list())[0].registration_until], [null, null]);

  const added = (await call('fleet_warning_add', { token, body: { vehicle_id: vehicle.id, reason: 'Sérült kasztni' } })).data;
  assert.equal((await call('fleet_warning_add', { token, body: { vehicle_id: 999, reason: 'x' } })).status, 404);
  const status = async () => (await call('fleet_warning_status', { token, body: { id: added.id } })).data.status;
  assert.equal(await status(), 'pending');
  const next = () => call('bot_warning_next', { key: 'bot-kulcs', body: {} });
  const { warning } = (await next()).data;
  assert.deepEqual([warning.id, warning.license_plate, warning.issuer_name, warning.warning_number], [added.id, 'SCK-001', 'vezeto', 1]);
  assert.ok((await call('bot_warning_done', { key: 'bot-kulcs', body: { id: added.id, message_id: '5' } })).data.success);
  assert.equal(await status(), 'done');
  assert.equal((await next()).data.warning, null);
  const [{ warnings }] = await list();
  assert.equal(warnings[0].reason, 'Sérült kasztni');
  assert.ok(Math.abs(warnings[0].issued_at - Date.now() / 1000) < 60);
  assert.equal((await call('fleet_delete', { token: users.sofor.token, body: { id: vehicle.id } })).status, 403);
  assert.ok((await call('fleet_delete', { token, body: { id: vehicle.id } })).data.success);
  assert.equal((await list()).length, 0);
});

test('a bot kulcsa csak a bot műveleteire jó, a régi appok kulcsa átmenetileg él', async () => {
  assert.ok((await call('bot_closing_next', { key: 'bot-kulcs', body: {} })).data.success);
  assert.equal((await call('users_list', { key: 'bot-kulcs' })).status, 401);
  assert.equal((await call('users_list', { key: 'regi-kulcs' })).status, 200);
  assert.equal((await call('users_list', { key: 'rossz' })).status, 401);
});

test('rangváltozás és kilépés a Discordon érvényre jut, Discord-hibánál marad a régi', async () => {
  const { token } = users.vezeto;
  members.vezeto.roles = [MEMBER, ROLE.driver];
  discordDown = true;
  await expireCheck();
  assert.equal((await call('auth_me', { token })).data.user.rank, 'Operatív vezető');
  discordDown = false;
  await expireCheck();
  assert.equal((await call('users_list', { token })).status, 403);
  assert.equal((await call('auth_me', { token })).data.user.rank, 'Sofőr');
  members.vezeto.roles = null;
  await expireCheck();
  assert.equal((await call('auth_me', { token })).status, 401);
  members.vezeto.roles = [MEMBER, ROLE.leader];
  assert.equal((await call('auth_me', { token })).status, 401);
});

test('kijelentkezés és lejárat után a token nem él', async () => {
  const first = (await login('masik')).token;
  assert.ok((await call('auth_logout', { token: first, body: {} })).data.success);
  assert.equal((await call('auth_me', { token: first })).status, 401);
  const second = (await login('masik')).token;
  await db.query('UPDATE api_sessions SET expires_at = NOW() - INTERVAL 1 SECOND');
  assert.equal((await call('auth_me', { token: second })).status, 401);
});

test('az init.php weben nem futtatható', async () => {
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/init.php`)).status, 404);
});
