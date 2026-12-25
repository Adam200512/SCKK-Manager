const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

// GPU crash workaround
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('in-process-gpu');

// Load .env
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

const { setupIPC } = require('./ipc.cjs');
const { setupUpdater } = require('./updater.cjs');

const isDev = process.env.NODE_ENV === 'development';
const VITE_URL = 'http://localhost:5173';

let mainWindow = null;
let overlayWindow = null;
let tray = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 600,
    backgroundColor: '#0f0f1a',
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Játék mögött / tálcán se lassítsa le a Chromium a taxióra időzítőjét
      backgroundThrottling: false,
    },
    icon: path.join(__dirname, '..', 'public', 'icon.ico'),
  });

  if (isDev) {
    mainWindow.loadURL(VITE_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

function createOverlayWindow() {
  overlayWindow = new BrowserWindow({
    width: 420,
    height: 230,
    x: 20,
    y: 20,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    resizable: true,
    minWidth: 320,
    minHeight: 190,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Játék mögött / tálcán se lassítsa le a Chromium a taxióra időzítőjét
      backgroundThrottling: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (isDev) {
    overlayWindow.loadURL(VITE_URL + '#/overlay');
  } else {
    overlayWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      hash: 'overlay',
    });
  }

  overlayWindow.hide();
  overlayWindow.on('closed', () => { overlayWindow = null; });
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'public', 'icon.ico');
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();

  tray = new Tray(icon);
  tray.setToolTip('SCKK Manager');

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Megnyitás', click: () => { if (mainWindow) mainWindow.show(); } },
    { label: 'Overlay mutatása', click: () => { if (overlayWindow) overlayWindow.show(); } },
    { type: 'separator' },
    { label: 'Kilépés', click: () => { app.quit(); } },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => { if (mainWindow) mainWindow.show(); });
}

// Window control IPC
ipcMain.on('win:minimize', () => mainWindow?.minimize());
ipcMain.on('win:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('win:close', () => mainWindow?.hide());

app.whenReady().then(async () => {
  createMainWindow();
  createOverlayWindow();
  createTray();
  setupIPC(mainWindow, overlayWindow);
  setupUpdater(mainWindow);

  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    // Keep running in tray
  }
});

app.on('before-quit', () => {
  globalShortcut.unregisterAll();
});
