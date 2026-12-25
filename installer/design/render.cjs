// A telepítő képeinek újragenerálása az art.html-ből:  npx electron installer/design/render.cjs
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const SCALES = [100, 125, 150, 200];
const outRoot = path.join(__dirname, '..', 'art');

function toBmp(png) {
  const image = nativeImage.createFromBuffer(png);
  const { width, height } = image.getSize();
  const bgra = image.toBitmap();
  const stride = Math.ceil((width * 3) / 4) * 4;
  const bmp = Buffer.alloc(54 + stride * height);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(width, 18);
  bmp.writeInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      bgra.copy(bmp, 54 + (height - 1 - y) * stride + x * 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return bmp;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, 'art.html'));
  const cdp = win.webContents.debugger;
  cdp.attach();
  const run = (code) => win.webContents.executeJavaScript(code);
  await run('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))).then(() => 1)');

  for (const scale of SCALES) {
    const dir = path.join(outRoot, String(scale));
    fs.mkdirSync(dir, { recursive: true });
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 800, height: 3000, deviceScaleFactor: scale / 100, mobile: false,
    });
    for (const hover of [false, true]) {
      const items = await run(`[...document.querySelectorAll('[data-art]')].map((el) => {
        el.classList.toggle('hover', ${hover} && 'hover' in el.dataset);
        const { x, y, width, height } = el.getBoundingClientRect();
        return { name: el.dataset.art, hover: 'hover' in el.dataset, clip: { x, y, width, height, scale: 1 } };
      })`);
      for (const item of items.filter((i) => !hover || i.hover)) {
        const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png', clip: item.clip, captureBeyondViewport: true });
        fs.writeFileSync(path.join(dir, `${item.name}${hover ? '-h' : ''}.bmp`), toBmp(Buffer.from(data, 'base64')));
      }
    }
  }
  app.quit();
}).catch((error) => { console.error(error); app.exit(1); });
