const { ipcMain, globalShortcut, desktopCapturer } = require('electron');
const Store = require('electron-store');
const api = require('./api.cjs');
const { loginWithDiscord } = require('./auth.cjs');
const { saveExamPdf } = require('./exam-pdf.cjs');

const DEFAULT_TAXI_HOTKEYS = {
  start: 'Control+Alt+F6',
  stop: 'Control+Alt+F7',
  reset: 'Control+Alt+F8',
};

let registeredTaxiHotkeys = [];
let taxiHotkeyError = null;

function registerTaxiHotkeys(mainWindow, hotkeys) {
  const accelerators = Object.values(hotkeys);
  if (new Set(accelerators.map((key) => key.toLowerCase())).size !== accelerators.length) {
    return { success: false, error: 'Minden művelethez külön billentyűkombináció szükséges.' };
  }

  const previousBindings = taxiHotkeys;
  registeredTaxiHotkeys.forEach((accelerator) => globalShortcut.unregister(accelerator));
  registeredTaxiHotkeys = [];

  const register = (action, accelerator) => {
    const registered = globalShortcut.register(accelerator, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('taxi:hotkey', { action });
      }
    });
    if (registered) registeredTaxiHotkeys.push(accelerator);
    return registered;
  };

  for (const [action, accelerator] of Object.entries(hotkeys)) {
    try {
      if (register(action, accelerator)) continue;
      throw new Error(`A(z) ${accelerator} billentyűkombináció nem regisztrálható.`);
    } catch (error) {
      registeredTaxiHotkeys.forEach((key) => globalShortcut.unregister(key));
      registeredTaxiHotkeys = [];
      for (const [previousAction, previousAccelerator] of Object.entries(previousBindings)) {
        try {
          if (!register(previousAction, previousAccelerator)) {
            throw new Error(`Nem sikerült visszaállítani: ${previousAccelerator}`);
          }
        } catch (restoreError) {
          console.error('[IPC taxi:hotkeys] Could not restore previous shortcut:', restoreError.message);
        }
      }
      return { success: false, error: error.message };
    }
  }

  taxiHotkeys = { ...hotkeys };
  taxiHotkeyError = null;
  return { success: true, hotkeys: taxiHotkeys };
}

let taxiHotkeys = { ...DEFAULT_TAXI_HOTKEYS };

// Rang polling állapot
let rankPollInterval = null;
let currentDivisions = [];
let currentUser = null;
let onDuty = false; // élő térkép: szolgálatban van-e a bejelentkezett tag

function setCurrentUser({ user, permissions, divisions }) {
  currentUser = { id: user.id, rank: user.rank, canEditVehicles: Number(permissions?.can_edit_vehicles) === 1 };
  currentDivisions = divisions || [];
}

function startRankPolling(send) {
  clearInterval(rankPollInterval);
  // 5 percenként lekéri a szervertől a rangot és a részlegeket
  rankPollInterval = setInterval(async () => {
    const before = currentUser;
    const session = await api.authMe().catch(() => null);
    if (!session?.user || !before || currentUser !== before) return;
    const previousDivisions = currentDivisions.join('|');
    setCurrentUser(session);
    if (currentDivisions.join('|') !== previousDivisions) {
      send('auth:divisionsChanged', { divisions: currentDivisions });
    }
    if (currentUser.rank !== before.rank) send('auth:rankChanged', { newRank: currentUser.rank });
  }, 5 * 60 * 1000);
}

function endSession() {
  clearInterval(rankPollInterval);
  rankPollInterval = null;
  currentDivisions = [];
  currentUser = null;
  onDuty = false;
}

// A bot pár másodpercenként nézi a kiírandókat, ezért röviden megvárjuk az eredményt.
// posted: false = a kérés rögzítve, de a bot még nem válaszolt
async function waitForBotPost(fetchStatus) {
  for (let attempt = 0; attempt < 10; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const result = await fetchStatus().catch(() => null);
    if (result?.status === 'done') return { success: true, posted: true };
    if (result?.status === 'failed') {
      return { success: false, error: `A bot nem tudta kiírni: ${result.post_error}` };
    }
  }
  return { success: true, posted: false };
}

function setupIPC(mainWindow, overlayWindow) {
  const store = new Store();
  const storedHotkeys = store.get('taxiHotkeys', DEFAULT_TAXI_HOTKEYS);
  const savedHotkeys = storedHotkeys &&
    ['start', 'stop', 'reset'].every((action) => typeof storedHotkeys[action] === 'string')
    ? storedHotkeys
    : DEFAULT_TAXI_HOTKEYS;
  const hotkeyResult = registerTaxiHotkeys(mainWindow, savedHotkeys);
  if (!hotkeyResult.success) {
    taxiHotkeyError = hotkeyResult.error;
    console.error('[IPC taxi:hotkeys] Could not register shortcuts:', hotkeyResult.error);
  }

  ipcMain.handle('taxi:hotkeys:get', () => ({
    hotkeys: taxiHotkeys,
    error: taxiHotkeyError,
  }));
  ipcMain.handle('taxi:hotkeys:set', (_, hotkeys) => {
    if (!hotkeys || Object.keys(hotkeys).length !== 3 ||
      !['start', 'stop', 'reset'].every((action) => typeof hotkeys[action] === 'string')) {
      return { success: false, error: 'Érvénytelen billentyűbeállítás.' };
    }
    const result = registerTaxiHotkeys(mainWindow, hotkeys);
    if (result.success) store.set('taxiHotkeys', result.hotkeys);
    else taxiHotkeyError = result.error;
    return result;
  });

  // ── AUTH ──────────────────────────────────────────────────────────────────
  const send = (channel, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data);
  };
  api.onSessionLost((message) => {
    endSession();
    send('auth:expired', { message });
  });

  ipcMain.handle('auth:login', async () => {
    try {
      const session = await loginWithDiscord();
      setCurrentUser(session);
      startRankPolling(send);
      return session;
    } catch (err) {
      console.error('[IPC auth:login] ERROR:', err.message);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:getUser', async () => {
    try {
      return await api.authMe();
    } catch { return null; }
  });

  ipcMain.handle('auth:logout', async () => {
    const dutyUser = onDuty && currentUser;
    endSession();
    try {
      if (dutyUser) await api.livemapDuty(dutyUser.id, false, null);
      await api.authLogout();
    } catch (error) {
      console.error('[IPC auth:logout] A kijelentkezés nem ért el a szerverig:', error.message);
    }
    return { success: true };
  });

  // ── USERS ─────────────────────────────────────────────────────────────────
  ipcMain.handle('users:list', () => api.usersList());

  ipcMain.handle('users:update', (_, { userId, data }) =>
    api.userUpdate(userId, data));

  ipcMain.handle('users:updatePermissions', (_, { userId, permissions }) =>
    api.userUpdatePermissions(userId, permissions));

  // ── VEHICLES ──────────────────────────────────────────────────────────────
  ipcMain.handle('vehicles:upsert', (_, { userId, vehicleName, vehicleType, licensePlate }) => {
    if (!currentUser ||
      (!['Igazgató', 'Operatív vezető'].includes(currentUser.rank) && !currentUser.canEditVehicles)) {
      return { success: false, error: 'Járművet csak admin módosíthat.' };
    }
    return api.vehicleUpsert(currentUser.id, userId, vehicleName, vehicleType, licensePlate);
  });

  ipcMain.handle('vehicles:get', (_, userId) =>
    api.vehicleGet(userId));

  // ── TARIFFS ───────────────────────────────────────────────────────────────
  ipcMain.handle('tariffs:list',      () => api.tariffsList());
  ipcMain.handle('tariffs:save',      (_, tariff) => api.tariffSave(tariff));
  ipcMain.handle('tariffs:delete',    (_, id) => api.tariffDelete(id));
  ipcMain.handle('tariffs:getActive', () => api.tariffActive());

  // ── TAXI ──────────────────────────────────────────────────────────────────
  ipcMain.handle('taxi:start', (_, { userId, tariffId }) =>
    api.taxiStart(userId, tariffId));

  ipcMain.handle('taxi:pause',     (_, sessionId) => api.taxiPause(sessionId));
  ipcMain.handle('taxi:resume',    (_, sessionId) => api.taxiResume(sessionId));
  ipcMain.handle('taxi:stop',      (_, { sessionId, totalSeconds, totalFare }) =>
    api.taxiStop(sessionId, totalSeconds, totalFare));
  ipcMain.handle('taxi:getActive', (_, userId) => api.taxiActive(userId));

  // ── TRIPS ─────────────────────────────────────────────────────────────────
  ipcMain.handle('trips:add', (_, { userId, tripDate, amount, invoiceUrl, notes }) =>
    api.tripAdd(userId, tripDate, amount, invoiceUrl, notes));

  ipcMain.handle('trips:listMine',      (_, userId) => api.tripsMine(userId));
  ipcMain.handle('trips:listAll',       () => api.tripsAll());
  ipcMain.handle('trips:delete',        (_, tripId) => api.tripDelete(tripId));
  ipcMain.handle('trips:weeklyStats',   (_, userId) => api.tripsWeeklyStats(userId));
  ipcMain.handle('trips:monthlyStats',  (_, userId) => api.tripsMonthlyStats(userId));

  // ── PAYMENTS ──────────────────────────────────────────────────────────────
  ipcMain.handle('payments:listUser',      (_, userId) => api.paymentsUser(userId));
  ipcMain.handle('payments:listAll',       () => api.paymentsAll());
  ipcMain.handle('payments:markPaid',      (_, { paymentId, paidBy }) => api.paymentMarkPaid(paymentId, paidBy));
  ipcMain.handle('payments:create',        (_, { userId, weekStart, weekEnd, amount, notes }) =>
    api.paymentCreate(userId, weekStart, weekEnd, amount, notes));
  ipcMain.handle('payments:getCurrentWeek', (_, userId) => api.paymentCurrentWeek(userId));

  // ── HETI ZÁRÁS ────────────────────────────────────────────────────────────
  ipcMain.handle('closing:weekly', (_, weekStart) => {
    if (!currentUser || !['Igazgató', 'Operatív vezető'].includes(currentUser.rank)) {
      return { success: false, error: 'A heti zárást csak admin kérheti le.' };
    }
    return api.weeklyClosing(currentUser.id, weekStart);
  });
  ipcMain.handle('closing:post', async (_, weekStart) => {
    if (!currentUser || !['Igazgató', 'Operatív vezető'].includes(currentUser.rank)) {
      return { success: false, error: 'A heti zárást csak admin írhatja ki.' };
    }
    const queued = await api.closingPost(currentUser.id, weekStart);
    if (!queued?.success) return queued;
    return waitForBotPost(() => api.closingPostStatus(queued.id));
  });

  // ── VIZSGÁK, SZÁMLATÖMBÖK, KASSZA, FLOTTA ─────────────────────────────────
  // A jogosultságot a szerver ellenőrzi
  ipcMain.handle('exams:list',   () => api.examsList());
  ipcMain.handle('exams:save',   (_, exam) => api.examSave(exam));
  ipcMain.handle('exams:delete', (_, id) => api.examDelete(id));
  ipcMain.handle('exams:pdf',    (_, exam) => saveExamPdf(mainWindow, exam));

  ipcMain.handle('invoices:books',       () => api.invoiceBooksList());
  ipcMain.handle('invoices:addBook',     (_, { memberId, bookNumber }) => api.invoiceBookAdd(memberId, bookNumber));
  ipcMain.handle('invoices:archive',     (_, { id, archived }) => api.invoiceBookArchive(id, archived));
  ipcMain.handle('invoices:entries',     (_, bookId) => api.invoiceEntries(bookId));
  ipcMain.handle('invoices:addEntry',    (_, entry) => api.invoiceEntryAdd(entry));
  ipcMain.handle('invoices:deleteEntry', (_, id) => api.invoiceEntryDelete(id));

  ipcMain.handle('cash:list',   (_, { from, to }) => api.cashList(from, to));
  ipcMain.handle('cash:save',   (_, entry) => api.cashSave(entry));
  ipcMain.handle('cash:image',  (_, id) => api.cashImage(id));
  ipcMain.handle('cash:delete', (_, id) => api.cashDelete(id));

  ipcMain.handle('fleet:list',          () => api.fleetList());
  ipcMain.handle('fleet:save',          (_, vehicle) => api.fleetSave(vehicle));
  ipcMain.handle('fleet:delete',        (_, id) => api.fleetDelete(id));
  ipcMain.handle('fleet:addWarning',    (_, { vehicleId, reason }) => api.fleetWarningAdd(vehicleId, reason));
  ipcMain.handle('fleet:deleteWarning', (_, id) => api.fleetWarningDelete(id));
  ipcMain.handle('fleet:warningPosted', (_, id) => waitForBotPost(() => api.fleetWarningStatus(id)));

  // ── VONTATÁSI ÁRAK ────────────────────────────────────────────────────────
  ipcMain.handle('tow:pricesList', () => api.towPricesList());
  ipcMain.handle('tow:pricesSave', (_, prices) => {
    if (!currentUser || !['Igazgató', 'Operatív vezető'].includes(currentUser.rank)) {
      return { success: false, error: 'Vontatási árakat csak admin módosíthat.' };
    }
    if (!Array.isArray(prices)) return { success: false, error: 'Érvénytelen árlista.' };
    return api.towPricesSave(prices, currentUser.id);
  });

  // ── ÉLŐ TÉRKÉP ────────────────────────────────────────────────────────────
  const NOT_LOGGED_IN = { success: false, error: 'Jelentkezz be újra a szolgálathoz.' };

  ipcMain.handle('livemap:list', () => api.livemapList());
  ipcMain.handle('livemap:duty', async (_, { active, division }) => {
    if (!currentUser) return NOT_LOGGED_IN;
    const result = await api.livemapDuty(currentUser.id, Boolean(active), division);
    if (result?.success) onDuty = Boolean(active);
    return result;
  });
  ipcMain.handle('livemap:update', (_, { division, position }) => {
    if (!currentUser) return NOT_LOGGED_IN;
    return api.livemapUpdate(currentUser.id, division, position);
  });
  // A játékablak kiválasztásához: csak azonosító és cím, kép nélkül
  ipcMain.handle('livemap:sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 0, height: 0 },
    });
    const own = [mainWindow, overlayWindow]
      .filter((win) => win && !win.isDestroyed())
      .map((win) => win.getMediaSourceId());
    return sources
      .filter((source) => !own.includes(source.id))
      .map(({ id, name }) => ({ id, name, isScreen: id.startsWith('screen:') }));
  });

  // ── PAINTJOB ──────────────────────────────────────────────────────────────
  ipcMain.handle('paintjob:apply',         (_, { userId, monthYear }) => api.paintjobApply(userId, monthYear));
  ipcMain.handle('paintjob:listAll',       () => api.paintjobAll());
  ipcMain.handle('paintjob:listMine',      (_, userId) => api.paintjobMine(userId));
  ipcMain.handle('paintjob:updateStatus',  (_, { id, status, allocatedBy }) =>
    api.paintjobUpdateStatus(id, status, allocatedBy));

  // ── OVERLAY ───────────────────────────────────────────────────────────────
  ipcMain.handle('overlay:show', () => { overlayWindow?.show(); return true; });
  ipcMain.handle('overlay:hide', () => { overlayWindow?.hide(); return true; });
  ipcMain.handle('overlay:getBounds', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      throw new Error('Az overlay ablak nem érhető el.');
    }
    return overlayWindow.getBounds();
  });
  ipcMain.handle('overlay:resize', (_, { width, height }) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      throw new Error('Az overlay ablak nem érhető el.');
    }
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
      throw new Error('Érvénytelen overlay méret.');
    }
    const nextWidth = Math.max(320, Math.min(960, Math.round(width)));
    const nextHeight = Math.max(190, Math.min(640, Math.round(height)));
    overlayWindow.setSize(nextWidth, nextHeight);
    return { success: true };
  });

  ipcMain.on('overlay:update', (_, data) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('overlay:data', data);
    }
  });
}

module.exports = { setupIPC };
