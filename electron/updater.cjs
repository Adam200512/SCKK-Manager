const { app, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const INITIAL_CHECK_DELAY_MS = 15 * 1000;

let mainWindow = null;
let checkInProgress = false;
let updateFeedUrl = null;
let status = {
  state: 'idle',
  currentVersion: app.getVersion(),
  updateVersion: null,
  percent: 0,
  message: '',
};

function emitStatus(nextStatus) {
  status = { ...status, ...nextStatus, currentVersion: app.getVersion() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:event', { ...status });
  }
  return { ...status };
}

function validateUpdateUrl(value) {
  if (!value) return null;

  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Az UPDATE_SERVER_URL csak HTTPS címet tartalmazhat, felhasználónév, jelszó, query és hash nélkül.');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.toString();
}

async function checkForUpdates() {
  if (!app.isPackaged || process.platform !== 'win32') {
    return { success: false, error: 'A frissítés csak a telepített Windows alkalmazásban érhető el.' };
  }
  if (!updateFeedUrl) {
    return { success: false, error: 'Nincs beállítva az UPDATE_SERVER_URL.' };
  }
  if (checkInProgress) return { success: true, status: { ...status } };

  checkInProgress = true;
  emitStatus({ state: 'checking', message: 'Frissítések keresése...' });
  try {
    await autoUpdater.checkForUpdates();
    return { success: true };
  } catch (error) {
    console.error('[Updater] Update check failed:', error);
    emitStatus({ state: 'error', message: error.message });
    return { success: false, error: error.message };
  } finally {
    checkInProgress = false;
  }
}

function setupUpdater(window) {
  mainWindow = window;

  ipcMain.handle('updater:version', () => app.getVersion());
  ipcMain.handle('updater:status', () => ({
    ...status,
    currentVersion: app.getVersion(),
    supported: app.isPackaged && process.platform === 'win32',
    configured: Boolean(updateFeedUrl),
  }));
  ipcMain.handle('updater:check', checkForUpdates);
  ipcMain.handle('updater:download', async () => {
    if (status.state !== 'available') {
      return { success: false, error: 'Jelenleg nincs letölthető frissítés.' };
    }
    try {
      emitStatus({ state: 'downloading', percent: 0, message: 'Frissítés letöltése...' });
      await autoUpdater.downloadUpdate();
      return { success: true };
    } catch (error) {
      console.error('[Updater] Update download failed:', error);
      emitStatus({ state: 'error', message: error.message });
      return { success: false, error: error.message };
    }
  });
  ipcMain.handle('updater:install', () => {
    if (status.state !== 'downloaded') {
      return { success: false, error: 'Még nincs telepítésre kész frissítés.' };
    }
    autoUpdater.quitAndInstall();
    return { success: true };
  });

  let updateUrl;
  try {
    updateUrl = validateUpdateUrl(process.env.UPDATE_SERVER_URL?.trim());
    updateFeedUrl = updateUrl;
  } catch (error) {
    emitStatus({ state: 'error', message: error.message });
    return;
  }

  if (!updateUrl) {
    emitStatus({ state: 'not-configured', message: 'A frissítési szerver még nincs beállítva.' });
    return;
  }
  if (!app.isPackaged || process.platform !== 'win32') {
    emitStatus({ state: 'unsupported', message: 'A frissítés a telepített Windows alkalmazásban érhető el.' });
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.setFeedURL({ provider: 'generic', url: updateUrl });

  autoUpdater.on('checking-for-update', () => {
    emitStatus({ state: 'checking', message: 'Frissítések keresése...' });
  });
  autoUpdater.on('update-available', (info) => {
    emitStatus({
      state: 'available',
      updateVersion: info.version,
      percent: 0,
      message: `Elérhető a(z) ${info.version} verzió.`,
    });
  });
  autoUpdater.on('update-not-available', () => {
    emitStatus({ state: 'up-to-date', updateVersion: null, percent: 0, message: 'Az alkalmazás naprakész.' });
  });
  autoUpdater.on('download-progress', (progress) => {
    emitStatus({
      state: 'downloading',
      percent: Math.max(0, Math.min(100, Math.round(progress.percent))),
      message: `Frissítés letöltése: ${Math.round(progress.percent)}%`,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    emitStatus({
      state: 'downloaded',
      updateVersion: info.version,
      percent: 100,
      message: `A(z) ${info.version} frissítés telepítésre kész.`,
    });
  });
  autoUpdater.on('error', (error) => {
    console.error('[Updater] Auto-update error:', error);
    emitStatus({ state: 'error', message: error.message });
  });

  const initialCheck = setTimeout(() => { checkForUpdates(); }, INITIAL_CHECK_DELAY_MS);
  initialCheck.unref();
  const periodicCheck = setInterval(() => { checkForUpdates(); }, CHECK_INTERVAL_MS);
  periodicCheck.unref();
}

module.exports = { setupUpdater };
