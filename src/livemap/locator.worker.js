import { createReference } from './locator.js';
import { createTracker } from './tracker.js';

// Külön szálon fut, hogy a keresés ne akassza meg a taxiórát és a felületet.

let reference = null;
let tracker = null;

async function loadReference(mapUrl) {
  const response = await fetch(mapUrl);
  const bitmap = await createImageBitmap(await response.blob());
  const size = bitmap.width;
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, size, size);
  const gray = new Uint8Array(size * size);
  const alpha = new Uint8Array(size * size);
  for (let i = 0; i < gray.length; i += 1) {
    gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    alpha[i] = data[i * 4 + 3];
  }
  return createReference(gray, alpha, size);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      reference = await loadReference(data.mapUrl);
      tracker = createTracker(reference, data.scale);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'seed') {
      tracker?.seed(data.x, data.y, Date.now());
    } else if (data.type === 'frame') {
      const { image, guesses } = data;
      const result = tracker.step(image.data, image.width, image.height, Date.now(), guesses);
      self.postMessage({ type: 'result', result });
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
};
