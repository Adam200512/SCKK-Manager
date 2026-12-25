import { MAP_UNITS, VIEWS, createTemplate, locate } from './locator.js';

// Képkockáról képkockára követi a helyzetet. Amíg megvan az előző hely, csak annak
// környékén keres, különben a teljes térképen.

const MAX_SPEED = 110;          // u / mp, ennél gyorsabban senki sem halad
const LOST_AFTER = 3;           // ennyi sikertelen kocka után keres a teljes térképen is
const DOUBT_AFTER = 8;          // ennyi sikertelen teljes keresés után a nagyítást is felülvizsgálja
const GLOBAL_RETRY_MS = 2000;   // a teljes keresés drága, játék közben nem futhat folyton
const GLOBAL_RETRY_MAX_MS = 8000;
const NEARBY_REACH = 1500;     // u, legfeljebb ekkora körben keres az utolsó ismert hely körül
const NORMAL_ZOOM = 2;          // u / képpont egy 1080 képpont magas ablakban
const SAME_ZOOM = 0.04;         // ennél közelebbi nagyításokat felesleges külön végigpróbálni

// Szokatlan nagyításnál (pl. átméretezett radar) ezeket is sorra veszi
const OTHER_ZOOMS = [1.8, 2.2, 1.6, 2.45, 1.45, 2.7, 1.3, 3, 1.15, 3.35];

export function createTracker(reference, learnedScale = null) {
  let scale = learnedScale;
  let proven = false;     // ebben a futásban már bizonyított-e a nagyítás
  let last = null;        // { x, y, at, confirmed, range, view }
  let misses = 0;
  let searches = 0;       // egymás utáni sikertelen teljes keresések
  let nextGlobalAt = 0;

  // Az ajánlott hely (pl. kézzel megadott) közelében kezdje a keresést
  const seed = (x, y, now) => {
    last = { x: x * MAP_UNITS, y: y * MAP_UNITS, at: now, confirmed: false, range: 500, view: null };
    misses = 0;
  };

  const knownScales = (guesses) => {
    if (proven) return [scale];
    const scales = [];
    for (const value of [scale, NORMAL_ZOOM, ...guesses]) {
      if (value && !scales.some((s) => Math.abs(s / value - 1) < SAME_ZOOM)) scales.push(value);
    }
    return scales;
  };

  const accept = (found, now, confirmed) => {
    last = { x: found.x * MAP_UNITS, y: found.y * MAP_UNITS, at: now, confirmed, range: 150, view: found.view };
    misses = 0;
    searches = 0;
    nextGlobalAt = 0;
    if (!confirmed) return { state: 'searching' };
    scale = found.scale;
    proven = true;
    return { state: 'tracking', x: found.x, y: found.y, scale, score: found.score };
  };

  const searchNearby = (template, now, scales) => {
    const range = Math.min(NEARBY_REACH, last.range + (MAX_SPEED * (now - last.at)) / 1000);
    const near = { x: last.x, y: last.y, range };
    if (!last.view) return locate(reference, template, { near, scales });
    // A játék menet közben is válthat a felülnézeti és a döntött radar között
    const found = locate(reference, template, { near, scales, views: [last.view] });
    if (found?.accepted) return found;
    return locate(reference, template, { near, scales, views: VIEWS.filter((view) => view !== last.view) });
  };

  // now: a képkocka ideje ezredmásodpercben; guesses: a radar további lehetséges nagyításai
  // Eredmény: { state, x?, y?, scale?, failedSearch? }, ahol state:
  // 'tracking' (friss helyzet) | 'holding' (egy-két kocka kimaradt) | 'searching' | 'lost'
  const step = (rgba, width, height, now, guesses = []) => {
    const template = createTemplate(rgba, width, height);

    if (last) {
      const found = searchNearby(template, now, last.confirmed ? [scale] : knownScales(guesses));
      // Hosszabb kimaradás után a környéken talált helyet is igazolnia kell egy második kockának
      if (found?.accepted) return accept(found, now, misses < LOST_AFTER || found.certain);
      misses += 1;
      if (misses < LOST_AFTER) return { state: last.confirmed ? 'holding' : 'searching' };
      if (!last.confirmed) last = null;
    }

    if (now < nextGlobalAt) return { state: 'lost' };
    // Közben a fenti kör tovább keres az utolsó ismert hely körül
    const unusual = !proven && searches % 3 === 2;
    const scales = unusual
      ? [OTHER_ZOOMS[Math.floor(searches / 6) % OTHER_ZOOMS.length]]
      : knownScales(guesses);
    const found = locate(reference, template, { scales });
    // A kevésbé biztos találatot egy második képkocka igazolja, csak utána megy ki a helyzet
    if (found?.accepted) return accept(found, now, found.certain);
    searches += 1;
    if (searches >= DOUBT_AFTER) proven = false;
    nextGlobalAt = now + Math.min(GLOBAL_RETRY_MAX_MS, GLOBAL_RETRY_MS * searches);
    return { state: 'lost', failedSearch: true };
  };

  return { step, seed };
}
