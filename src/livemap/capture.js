import mapUrl from '../assets/live-map.webp';

// A játékablak képéből a radar kivágása és elküldése a helymeghatározó szálnak.
// A képek a gépen maradnak: az appból csak a kiszámolt x, y pont megy ki.

const FRAME_INTERVAL_MS = 1500;
const WINDOW_RETRY_MS = 5000;
const NORMAL_HEIGHT = 1080; // minden képet erre az ablakmagasságra méretez, így a radar nagyítása is állandó

// A SeeMTA radarjának alaphelye egy 1080 képpont magas ablakban (bal alsó sarok)
const RADAR = { left: 22, top: 832, width: 376, height: 232 };

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// A mentett ablakcím az első, utána a játék szokásos címei
export function pickSource(sources, savedName) {
  return sources.find((s) => s.name === savedName) ||
    sources.find((s) => !s.isScreen && /san andreas/i.test(s.name)) ||
    sources.find((s) => !s.isScreen && /\bmta\b|seemta/i.test(s.name)) ||
    null;
}

async function openVideo(source) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: source.id,
        maxWidth: 3840,
        maxHeight: 2160,
        maxFrameRate: 2,
      },
    },
  });
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = stream;
  await video.play();
  return {
    video,
    ended: () => stream.getVideoTracks().every((track) => track.readyState === 'ended'),
    close: () => {
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    },
  };
}

// Egyetlen állókép a beállításhoz
export async function takeSnapshot(source) {
  const capture = await openVideo(source);
  try {
    await wait(700); // az első kocka néha még üres
    const canvas = document.createElement('canvas');
    canvas.width = capture.video.videoWidth;
    canvas.height = capture.video.videoHeight;
    canvas.getContext('2d').drawImage(capture.video, 0, 0);
    return canvas;
  } finally {
    capture.close();
  }
}

// A radar szokásos helye az ablakhoz képest (0..1)
export function defaultRegion(windowWidth, windowHeight) {
  const width = windowWidth * (NORMAL_HEIGHT / windowHeight);
  return {
    x: RADAR.left / width,
    y: RADAR.top / NORMAL_HEIGHT,
    w: RADAR.width / width,
    h: RADAR.height / NORMAL_HEIGHT,
  };
}

// Melyik képrészeken keresse a radart. A kézzel rajzolt keret ritkán pontos, ezért ha
// a szokásos helyre mutat, a pontosan kimért kerettel kezd.
function regionsToTry(video, chosen) {
  const usual = defaultRegion(video.videoWidth, video.videoHeight);
  if (!chosen) return [usual];
  const offX = Math.abs(chosen.x + chosen.w / 2 - usual.x - usual.w / 2) * video.videoWidth;
  const offY = Math.abs(chosen.y + chosen.h / 2 - usual.y - usual.h / 2) * video.videoHeight;
  return Math.hypot(offX, offY) < 0.05 * video.videoHeight ? [usual, chosen] : [chosen, usual];
}

function grabRadar(video, region, canvas) {
  const width = region.w * video.videoWidth;
  const height = region.h * video.videoHeight;
  const resize = NORMAL_HEIGHT / video.videoHeight;
  canvas.width = Math.max(1, Math.round(width * resize));
  canvas.height = Math.max(1, Math.round(height * resize));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(video, region.x * video.videoWidth, region.y * video.videoHeight, width, height,
    0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

// settings: { sourceName?, region?: { x, y, w, h } (0..1 az ablakhoz képest), zoom? (tanult nagyítás) }
// onState: { state: 'no-window' | 'error' | a tracker állapotai, x?, y?, scale?, message? }
export function startRadarCapture(settings, onState) {
  const worker = new Worker(new URL('./locator.worker.js', import.meta.url), { type: 'module' });
  const canvas = document.createElement('canvas');
  let stopped = false;
  let capture = null;
  let settle = null;
  let attempt = 0; // sikertelen keresésenként a másik képrészre vált

  // A szál egyszerre egy kérésen dolgozik
  const ask = (message, transfer) => new Promise((resolve, reject) => {
    settle = { resolve, reject };
    worker.postMessage(message, transfer || []);
  });
  worker.onmessage = ({ data }) => {
    if (data.type === 'error') settle?.reject(new Error(data.message));
    else settle?.resolve(data.result);
  };
  worker.onerror = (event) => settle?.reject(new Error(event.message || 'A helymeghatározó szál nem indult el.'));

  const report = (state) => { if (!stopped) onState(state); };

  async function run() {
    await ask({ type: 'init', mapUrl: new URL(mapUrl, window.location.href).href, scale: settings.zoom || null });
    while (!stopped) {
      try {
        if (!capture || capture.ended()) {
          capture?.close();
          capture = null;
          const source = pickSource(await window.electron.liveMapSources(), settings.sourceName);
          if (stopped) return;
          if (!source) {
            report({ state: 'no-window' });
            await wait(WINDOW_RETRY_MS);
            continue;
          }
          capture = await openVideo(source);
          if (stopped) { capture.close(); return; }
        }
        if (capture.video.videoWidth) {
          const { video } = capture;
          const regions = regionsToTry(video, settings.region);
          const image = grabRadar(video, regions[attempt % regions.length], canvas);
          // Szokatlan képaránynál a játék a szélességhez is igazíthatja a radart
          const guesses = [(2 * 1920 * video.videoHeight) / (video.videoWidth * NORMAL_HEIGHT)];
          const result = await ask({ type: 'frame', image, guesses }, [image.data.buffer]);
          if (result.failedSearch) attempt += 1;
          report(result);
        }
        await wait(FRAME_INTERVAL_MS);
      } catch (error) {
        report({ state: 'error', message: error.message });
        capture?.close();
        capture = null;
        await wait(WINDOW_RETRY_MS);
      }
    }
  }
  run().catch((error) => report({ state: 'error', message: error.message }));

  return {
    seed: (x, y) => worker.postMessage({ type: 'seed', x, y }),
    stop: () => {
      stopped = true;
      capture?.close();
      worker.terminate();
    },
  };
}
