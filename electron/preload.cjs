const { contextBridge, ipcRenderer } = require('electron');
const taxiHotkeyListeners = new Map();
const overlayDataListeners = new Map();
const updateListeners = new Map();
const divisionListeners = new Map();
const expiredListeners = new Map();

contextBridge.exposeInMainWorld('electron', {
  // Auth
  login: () => ipcRenderer.invoke('auth:login'),
  getUser: () => ipcRenderer.invoke('auth:getUser'),
  logout: () => ipcRenderer.invoke('auth:logout'),

  // Lejárt vagy visszavont belépés
  onSessionExpired: (cb) => {
    const listener = (_, data) => cb(data);
    expiredListeners.set(cb, listener);
    ipcRenderer.on('auth:expired', listener);
  },
  offSessionExpired: (cb) => {
    const listener = expiredListeners.get(cb);
    if (listener) ipcRenderer.removeListener('auth:expired', listener);
    expiredListeners.delete(cb);
  },

  // Rang változás értesítés
  onRankChanged: (cb) => ipcRenderer.on('auth:rankChanged', (_, data) => cb(data)),
  offRankChanged: (cb) => ipcRenderer.removeListener('auth:rankChanged', cb),

  // Részleg (TAXI / VONTATÁS) változás értesítés
  onDivisionsChanged: (cb) => {
    const listener = (_, data) => cb(data);
    divisionListeners.set(cb, listener);
    ipcRenderer.on('auth:divisionsChanged', listener);
  },
  offDivisionsChanged: (cb) => {
    const listener = divisionListeners.get(cb);
    if (listener) ipcRenderer.removeListener('auth:divisionsChanged', listener);
    divisionListeners.delete(cb);
  },

  // Window controls
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close'),

  // App updates
  getAppVersion: () => ipcRenderer.invoke('updater:version'),
  getUpdateStatus: () => ipcRenderer.invoke('updater:status'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateEvent: (cb) => {
    const listener = (_, data) => cb(data);
    updateListeners.set(cb, listener);
    ipcRenderer.on('updater:event', listener);
  },
  offUpdateEvent: (cb) => {
    const listener = updateListeners.get(cb);
    if (listener) ipcRenderer.removeListener('updater:event', listener);
    updateListeners.delete(cb);
  },

  // Users
  listUsers: () => ipcRenderer.invoke('users:list'),
  updateUser: (userId, data) => ipcRenderer.invoke('users:update', { userId, data }),
  updatePermissions: (userId, permissions) => ipcRenderer.invoke('users:updatePermissions', { userId, permissions }),

  // Vehicles
  upsertVehicle: (userId, vehicleName, vehicleType, licensePlate) =>
    ipcRenderer.invoke('vehicles:upsert', { userId, vehicleName, vehicleType, licensePlate }),
  getVehicle: (userId) => ipcRenderer.invoke('vehicles:get', userId),

  // Tariffs
  listTariffs: () => ipcRenderer.invoke('tariffs:list'),
  saveTariff: (tariff) => ipcRenderer.invoke('tariffs:save', tariff),
  deleteTariff: (id) => ipcRenderer.invoke('tariffs:delete', id),
  getActiveTariff: () => ipcRenderer.invoke('tariffs:getActive'),

  // Taxi
  taxiStart: (userId, tariffId) => ipcRenderer.invoke('taxi:start', { userId, tariffId }),
  taxiPause: (sessionId) => ipcRenderer.invoke('taxi:pause', sessionId),
  taxiResume: (sessionId) => ipcRenderer.invoke('taxi:resume', sessionId),
  taxiStop: (sessionId, totalSeconds, totalFare) =>
    ipcRenderer.invoke('taxi:stop', { sessionId, totalSeconds, totalFare }),
  taxiGetActive: (userId) => ipcRenderer.invoke('taxi:getActive', userId),
  getTaxiHotkeys: () => ipcRenderer.invoke('taxi:hotkeys:get'),
  setTaxiHotkeys: (hotkeys) => ipcRenderer.invoke('taxi:hotkeys:set', hotkeys),
  onTaxiHotkey: (cb) => {
    const listener = (_, data) => cb(data);
    taxiHotkeyListeners.set(cb, listener);
    ipcRenderer.on('taxi:hotkey', listener);
  },
  offTaxiHotkey: (cb) => {
    const listener = taxiHotkeyListeners.get(cb);
    if (listener) ipcRenderer.removeListener('taxi:hotkey', listener);
    taxiHotkeyListeners.delete(cb);
  },

  // Trips
  addTrip: (userId, tripDate, amount, invoiceUrl, notes) =>
    ipcRenderer.invoke('trips:add', { userId, tripDate, amount, invoiceUrl, notes }),
  listMyTrips: (userId) => ipcRenderer.invoke('trips:listMine', userId),
  listAllTrips: () => ipcRenderer.invoke('trips:listAll'),
  deleteTrip: (tripId) => ipcRenderer.invoke('trips:delete', tripId),
  weeklyStats: (userId) => ipcRenderer.invoke('trips:weeklyStats', userId),
  monthlyStats: (userId) => ipcRenderer.invoke('trips:monthlyStats', userId),

  // Payments
  listMyPayments: (userId) => ipcRenderer.invoke('payments:listUser', userId),
  listAllPayments: () => ipcRenderer.invoke('payments:listAll'),
  markPaymentPaid: (paymentId, paidBy) => ipcRenderer.invoke('payments:markPaid', { paymentId, paidBy }),
  createPayment: (userId, weekStart, weekEnd, amount, notes) =>
    ipcRenderer.invoke('payments:create', { userId, weekStart, weekEnd, amount, notes }),
  getCurrentWeekPayment: (userId) => ipcRenderer.invoke('payments:getCurrentWeek', userId),

  // Heti zárás
  getWeeklyClosing: (weekStart) => ipcRenderer.invoke('closing:weekly', weekStart),
  postWeeklyClosing: (weekStart) => ipcRenderer.invoke('closing:post', weekStart),

  // Vizsgák
  listExams: () => ipcRenderer.invoke('exams:list'),
  saveExam: (exam) => ipcRenderer.invoke('exams:save', exam),
  deleteExam: (id) => ipcRenderer.invoke('exams:delete', id),
  saveExamPdf: (exam) => ipcRenderer.invoke('exams:pdf', exam),

  // Számlatömbök
  listInvoiceBooks: () => ipcRenderer.invoke('invoices:books'),
  addInvoiceBook: (memberId, bookNumber) => ipcRenderer.invoke('invoices:addBook', { memberId, bookNumber }),
  archiveInvoiceBook: (id, archived) => ipcRenderer.invoke('invoices:archive', { id, archived }),
  listInvoiceEntries: (bookId) => ipcRenderer.invoke('invoices:entries', bookId),
  addInvoiceEntry: (entry) => ipcRenderer.invoke('invoices:addEntry', entry),
  deleteInvoiceEntry: (id) => ipcRenderer.invoke('invoices:deleteEntry', id),

  // Kassza
  listCash: (from, to) => ipcRenderer.invoke('cash:list', { from, to }),
  saveCash: (entry) => ipcRenderer.invoke('cash:save', entry),
  getCashImage: (id) => ipcRenderer.invoke('cash:image', id),
  deleteCash: (id) => ipcRenderer.invoke('cash:delete', id),

  // Flotta
  listFleet: () => ipcRenderer.invoke('fleet:list'),
  saveFleetVehicle: (vehicle) => ipcRenderer.invoke('fleet:save', vehicle),
  deleteFleetVehicle: (id) => ipcRenderer.invoke('fleet:delete', id),
  addFleetWarning: (vehicleId, reason) => ipcRenderer.invoke('fleet:addWarning', { vehicleId, reason }),
  deleteFleetWarning: (id) => ipcRenderer.invoke('fleet:deleteWarning', id),
  waitFleetWarningPost: (id) => ipcRenderer.invoke('fleet:warningPosted', id),

  // Vontatás
  listTowPrices: () => ipcRenderer.invoke('tow:pricesList'),
  saveTowPrices: (prices) => ipcRenderer.invoke('tow:pricesSave', prices),

  // Élő térkép
  liveMapList: () => ipcRenderer.invoke('livemap:list'),
  liveMapDuty: (active, division) => ipcRenderer.invoke('livemap:duty', { active, division }),
  liveMapUpdate: (division, position) => ipcRenderer.invoke('livemap:update', { division, position }),
  liveMapSources: () => ipcRenderer.invoke('livemap:sources'),

  // Paintjob
  applyPaintjob: (userId, monthYear) => ipcRenderer.invoke('paintjob:apply', { userId, monthYear }),
  listAllPaintjobs: () => ipcRenderer.invoke('paintjob:listAll'),
  listMyPaintjobs: (userId) => ipcRenderer.invoke('paintjob:listMine', userId),
  updatePaintjobStatus: (id, status, allocatedBy) =>
    ipcRenderer.invoke('paintjob:updateStatus', { id, status, allocatedBy }),

  // Overlay
  showOverlay: () => ipcRenderer.invoke('overlay:show'),
  hideOverlay: () => ipcRenderer.invoke('overlay:hide'),
  getOverlayBounds: () => ipcRenderer.invoke('overlay:getBounds'),
  resizeOverlay: (width, height) => ipcRenderer.invoke('overlay:resize', { width, height }),
  sendOverlayData: (data) => ipcRenderer.send('overlay:update', data),
  onOverlayData: (cb) => {
    const listener = (_, data) => cb(data);
    overlayDataListeners.set(cb, listener);
    ipcRenderer.on('overlay:data', listener);
  },
  offOverlayData: (cb) => {
    const listener = overlayDataListeners.get(cb);
    if (listener) ipcRenderer.removeListener('overlay:data', listener);
    overlayDataListeners.delete(cb);
  },
});
