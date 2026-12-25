// A játék radarjának képéből megkeresi, hogy a radarv4 térkép melyik pontján
// vagyunk. Tiszta számítás, nem függ a DOM-tól; a locator.worker.js futtatja.
//
// Egység: "u" = a radarv4.webp egy képpontja (a teljes térkép MAP_UNITS u széles).
//
// A SeeMTA radarja áttetsző: a földön átlátszik a játék képe, csak az utak
// rajzolódnak ki mindig fehéren (a kijelölt útvonal sárgán). Ezért nem a képet,
// hanem az útrajzolatot illesztjük. A színes ikonok alatti rész ismeretlen, az
// kimarad az összevetésből.

export const MAP_UNITS = 6655;

const COARSE = 8; // u / cella a durva keresésnél
const FINE = 4;   // u / cella a pontosításnál
const PAD_UNITS = 720;       // szegély, hogy a széleken se kelljen indexet ellenőrizni
const COARSE_REACH = 380;    // ennél távolabbi radarrészt a durva keresés nem használ
const FINE_REACH = 700;
const ROAD_WIDTH = 26;       // u, egy átlagos út a térképen

// Ismeretlen nagyításnál ezeket próbáljuk végig: a radar szélessége u-ban
const MIN_VIEW = 380;
const MAX_VIEW = 1500;
const SCALE_STEP = 1.12;
// A SeeMTA kétféle radart rajzol: felülnézetit (flat) és döntött, távlatosat
// (tilted). A döntött radar szögét és a nézőpont távolságát valódi képernyőképekre
// illesztettük; az u-ban mért távolság nem függ a képernyő felbontásától.
export const VIEWS = ['tilted', 'flat'];
const TILT_SIN = Math.sin(0.894);
const TILT_COS = Math.cos(0.894);
const TILT_EYE = 1990;

const ROTATIONS = 120;
const MAX_ZOOM_DRIFT = 0.1;  // a pontosítás ennél jobban nem léphet el a jelölt nagyításától
const TAU = Math.PI * 2;

const PROBE = 20;            // ennyi pontból dől el, érdemes-e végigszámolni
const PROBE_MIN = 0.12;      // a részleges korreláció négyzetének alsó határa

// Mikor fogadható el egy találat (mérés: docs/ELO-TERKEP.md). A gyengébbnek (sok takarás, kevés út) egyértelműen
// egyedülinek kell lennie: a téves találatoknak mindig akad hasonlóan jó vetélytársa.
const WEAK_GLOBAL = { score: 0.7, sure: 9, margin: 0.4 };
const WEAK_LOCAL = { score: 0.6, sure: 7, margin: 0.4 };
const STRONG = { score: 0.9, sure: 15, margin: 0.1 };
// Ennél biztosabb találathoz nem kell második képkocka
const CERTAIN = { score: 0.85, sure: 12, margin: 0.4 };

const reaches = (found, limits) => found.score >= limits.score && found.sure >= limits.sure && found.margin >= limits.margin;

const ramp = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)));

// gray: Uint8Array, alpha: Uint8Array, size x size; a teljes térkép képe
export function createReference(gray, alpha, size) {
  const level = (cell) => {
    const inner = Math.floor(MAP_UNITS / cell);
    const pad = Math.ceil(PAD_UNITS / cell) + 2;
    const width = inner + pad * 2;
    const data = new Float32Array(width * width);
    const land = new Uint8Array(width * width);
    const ratio = size / (MAP_UNITS / cell);
    for (let y = 0; y < inner; y += 1) {
      const y0 = Math.floor(y * ratio);
      const y1 = Math.min(size, Math.max(y0 + 1, Math.floor((y + 1) * ratio)));
      for (let x = 0; x < inner; x += 1) {
        const x0 = Math.floor(x * ratio);
        const x1 = Math.min(size, Math.max(x0 + 1, Math.floor((x + 1) * ratio)));
        let road = 0;
        let opaque = 0;
        for (let sy = y0; sy < y1; sy += 1) {
          for (let sx = x0; sx < x1; sx += 1) {
            const i = sy * size + sx;
            const a = alpha[i] / 255;
            road += ramp(gray[i], 180, 235) * a;
            opaque += a;
          }
        }
        const n = (y1 - y0) * (x1 - x0);
        const o = (y + pad) * width + x + pad;
        data[o] = road / n;
        land[o] = opaque / n > 0.05 ? 1 : 0;
      }
    }
    return { data, land, width, inner, pad, cell };
  };
  return { coarse: soften(level(COARSE)), fine: level(FINE) };
}

// Kis elmosás: így a durva rács két pontja közé eső találat sem csúszik át
function soften(level) {
  const { data, width } = level;
  const out = new Float32Array(data);
  for (let y = 1; y < width - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const o = y * width + x;
      let sum = 0;
      for (let dy = -width; dy <= width; dy += width) sum += data[o + dy - 1] + data[o + dy] + data[o + dy + 1];
      out[o] = sum / 9;
    }
  }
  return { ...level, data: out };
}

function integralOf(values, width, height) {
  const w1 = width + 1;
  const integral = new Float64Array(w1 * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += values[y * width + x];
      integral[(y + 1) * w1 + x + 1] = integral[y * w1 + x + 1] + row;
    }
  }
  return integral;
}

function boxSum(integral, width, height, cx, cy, half) {
  const w1 = width + 1;
  const x0 = Math.min(width - 1, Math.max(0, Math.round(cx - half)));
  const y0 = Math.min(height - 1, Math.max(0, Math.round(cy - half)));
  const x1 = Math.min(width, Math.max(x0 + 1, Math.round(cx + half)));
  const y1 = Math.min(height, Math.max(y0 + 1, Math.round(cy + half)));
  return integral[y1 * w1 + x1] - integral[y0 * w1 + x1] - integral[y1 * w1 + x0] + integral[y0 * w1 + x0];
}

// rgba: a radar kivágott képe (ImageData.data). Képpontonként megmondja, mennyire
// út (0..1), és hogy ismert-e (0: színes ikon takarja).
export function createTemplate(rgba, width, height) {
  const total = width * height;
  const light = new Float32Array(total);
  const known = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const route = r > 170 && g > 130 && r - g < 75 && g - b > 40;
    const colored = Math.max(r, g, b) - Math.min(r, g, b) > 75 && Math.max(r, g, b) > 110;
    known[i] = route || !colored ? 1 : 0;
    light[i] = known[i] * (route ? 255 : Math.min(r, g, b));
  }
  // Az út a környezeténél is világosabb: havas vagy nappali háttéren ez választja el
  const lightSum = integralOf(light, width, height);
  const knownSum = integralOf(known, width, height);
  const half = Math.min(width, height) * 0.13;
  const road = new Float32Array(total);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (!known[i]) continue;
      const around = boxSum(lightSum, width, height, x, y, half) / Math.max(1, boxSum(knownSum, width, height, x, y, half));
      road[i] = ramp(light[i], 150, 215) * ramp(light[i] - around, 12, 50);
    }
  }
  return {
    width,
    height,
    known: knownSum,
    road: integralOf(road, width, height),
  };
}

// Egy radarpont (u-ban, a középponttól) helye a térkép síkján
function toGround(tilted, sx, sy) {
  if (!tilted) return { x: sx, y: sy, depth: 1 };
  const up = (-sy * TILT_EYE) / (TILT_EYE * TILT_COS + sy * TILT_SIN);
  const depth = 1 + (up * TILT_SIN) / TILT_EYE; // 1-nél nagyobb: távolabb van, kisebbnek látszik
  return { x: sx * depth, y: -up, depth };
}

// A radar téglalapján egyenletesen elszórt mintapontok. A perem (elhalványul) és
// a közép (saját nyíl) kimarad. dx, dy: u-ban, a középponttól, forgatás nélkül.
function samplePoints(template, tilted, scale, reach, count, cell) {
  const { width, height } = template;
  const halfW = Math.min(reach / scale, width * 0.5 * 0.93);
  const halfH = Math.min(reach / scale, height * 0.5 * 0.9);
  const dx = new Float32Array(count);
  const dy = new Float32Array(count);
  const value = new Float32Array(count);
  const half = Math.max(0.5, cell / scale / 2);
  const hole = height * 0.045;
  let used = 0;
  let mean = 0;
  for (let i = 0; i < count * 1.6 && used < count; i += 1) {
    const x = (((i + 0.5) * 0.7548776662466927) % 1) * 2 - 1;
    const y = (((i + 0.5) * 0.5698402909980532) % 1) * 2 - 1;
    const px = x * halfW;
    const py = y * halfH;
    if (px * px + py * py < hole * hole) continue;
    const cx = width / 2 + px;
    const cy = height / 2 + py;
    const ground = toGround(tilted, px * scale, py * scale);
    if (Math.abs(ground.x) > reach || Math.abs(ground.y) > reach) continue;
    const box = Math.max(0.5, half / ground.depth);
    const seen = boxSum(template.known, width, height, cx, cy, box);
    if (seen < Math.max(1, box * box * 2)) continue;
    dx[used] = ground.x;
    dy[used] = ground.y;
    value[used] = boxSum(template.road, width, height, cx, cy, box) / seen;
    mean += value[used];
    used += 1;
  }
  if (used < PROBE * 2) return null;
  mean /= used;
  let norm = 0;
  for (let i = 0; i < used; i += 1) {
    value[i] -= mean;
    norm += value[i] * value[i];
  }
  // Alig van rajta út (kikapcsolt radar, belső tér): nincs mit illeszteni
  if (norm / used < 0.006) return null;
  norm = Math.sqrt(norm);
  for (let i = 0; i < used; i += 1) value[i] /= norm;
  return { dx, dy, value, count: used, reach: Math.sqrt(halfW * halfH) * scale };
}

// Kis kivágáson véletlenül is könnyű jól illeszkedő helyet találni, nagyon alig.
// Ezért a jelölteket nem a nyers korreláció, hanem a lefedett területtel súlyozott
// bizonyosság (Fisher-féle z) alapján rangsoroljuk.
const certainty = (score, points) => Math.atanh(Math.min(0.999, Math.max(0, score))) * (points.reach / ROAD_WIDTH);

function coarseSearch(reference, template, view, scale, area, results) {
  const { data, land, width, inner, pad, cell } = reference.coarse;
  const points = samplePoints(template, view === 'tilted', scale, COARSE_REACH, 170, cell * 3);
  if (!points) return;
  const { count, value } = points;
  const weight = points.reach / ROAD_WIDTH;
  const offsets = new Int32Array(count);
  let probeSum = 0;
  let probeNorm = 0;
  for (let i = 0; i < PROBE; i += 1) {
    probeSum += value[i];
    probeNorm += value[i] * value[i];
  }
  probeNorm -= (probeSum * probeSum) / PROBE;
  const toCell = (u) => Math.floor(u / cell);
  const x0 = Math.max(0, toCell(area.x - area.range));
  const x1 = Math.min(inner - 1, toCell(area.x + area.range));
  const y0 = Math.max(0, toCell(area.y - area.range));
  const y1 = Math.min(inner - 1, toCell(area.y + area.range));

  for (let r = 0; r < ROTATIONS; r += 1) {
    const angle = (r / ROTATIONS) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < count; i += 1) {
      const ox = Math.round((points.dx[i] * cos - points.dy[i] * sin) / cell);
      const oy = Math.round((points.dx[i] * sin + points.dy[i] * cos) / cell);
      offsets[i] = oy * width + ox;
    }
    for (let y = y0; y <= y1; y += 2) {
      for (let x = x0; x <= x1; x += 2) {
        const base = (y + pad) * width + x + pad;
        if (!land[base]) continue;
        let sum = 0;
        let sum2 = 0;
        let cross = 0;
        let i = 0;
        for (; i < PROBE; i += 1) {
          const v = data[base + offsets[i]];
          sum += v;
          sum2 += v * v;
          cross += v * value[i];
        }
        // A helyek többsége már néhány pontból kizárható
        const probe = cross - (sum * probeSum) / PROBE;
        if (probe < 0 || probe * probe < PROBE_MIN * (sum2 - (sum * sum) / PROBE) * probeNorm) continue;
        for (; i < count; i += 1) {
          const v = data[base + offsets[i]];
          sum += v;
          sum2 += v * v;
          cross += v * value[i];
        }
        const variance = sum2 - (sum * sum) / count;
        if (cross <= 0 || variance < count * 0.002) continue;
        const sure = Math.atanh(Math.min(0.999, cross / Math.sqrt(variance))) * weight;
        if (sure > results.floor) results.add(sure, (x + 0.5) * cell, (y + 0.5) * cell, angle, scale, view);
      }
    }
  }
}

// A legjobb jelöltek listája; egymáshoz közeli, hasonló állásúakból csak a jobbik marad
function createCandidates(limit) {
  const list = [];
  return {
    list,
    floor: 0,
    add(score, x, y, angle, scale, view) {
      const same = list.findIndex((c) => c.view === view && Math.abs(c.x - x) < 40 && Math.abs(c.y - y) < 40 &&
        Math.abs(Math.sin((c.angle - angle) / 2)) < 0.1 && Math.abs(Math.log(c.scale / scale)) < 0.05);
      if (same >= 0) {
        if (list[same].score >= score) return;
        list.splice(same, 1);
      }
      let at = list.findIndex((c) => c.score < score);
      if (at < 0) at = list.length;
      list.splice(at, 0, { score, x, y, angle, scale, view });
      if (list.length > limit) list.pop();
      if (list.length === limit) this.floor = list[limit - 1].score;
    },
  };
}

function fineScore(level, points, x, y, angle) {
  const { data, width, pad, cell } = level;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const last = width - 2;
  let sum = 0;
  let sum2 = 0;
  let cross = 0;
  for (let i = 0; i < points.count; i += 1) {
    let fx = (x + points.dx[i] * cos - points.dy[i] * sin) / cell + pad - 0.5;
    let fy = (y + points.dx[i] * sin + points.dy[i] * cos) / cell + pad - 0.5;
    fx = fx < 0 ? 0 : fx > last ? last : fx;
    fy = fy < 0 ? 0 : fy > last ? last : fy;
    const ix = fx | 0;
    const iy = fy | 0;
    const tx = fx - ix;
    const ty = fy - iy;
    const o = iy * width + ix;
    const v = (data[o] * (1 - tx) + data[o + 1] * tx) * (1 - ty) +
      (data[o + width] * (1 - tx) + data[o + width + 1] * tx) * ty;
    sum += v;
    sum2 += v * v;
    cross += v * points.value[i];
  }
  const variance = sum2 - (sum * sum) / points.count;
  return variance < points.count * 0.002 ? 0 : cross / Math.sqrt(variance);
}

const MOVES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// level: előbb az elmosott durva rácson csúszik a helyére, aztán a finomon pontosít
function refine(level, template, candidate, count, spread, start) {
  let { x, y, angle, scale } = candidate;
  const tilted = candidate.view === 'tilted';
  let points = samplePoints(template, tilted, scale, FINE_REACH, count, spread);
  if (!points) return { ...candidate, score: 0, sure: 0 };
  let score = fineScore(level, points, x, y, angle);
  let move = start;
  let turn = start / 400;
  let zoom = start / 400;
  for (let round = 0; round < 24 && move > 0.7; round += 1) {
    let improved = false;
    for (const [mx, my, ma] of MOVES) {
      const next = fineScore(level, points, x + mx * move, y + my * move, angle + ma * turn);
      if (next > score) {
        score = next;
        x += mx * move;
        y += my * move;
        angle += ma * turn;
        improved = true;
      }
    }
    for (const direction of [1, -1]) {
      const nextScale = scale * (1 + direction * zoom);
      if (Math.abs(Math.log(nextScale / candidate.scale)) > MAX_ZOOM_DRIFT) continue;
      const nextPoints = samplePoints(template, tilted, nextScale, FINE_REACH, count, spread);
      const next = nextPoints ? fineScore(level, nextPoints, x, y, angle) : 0;
      if (next > score) {
        score = next;
        scale = nextScale;
        points = nextPoints;
        improved = true;
      }
    }
    if (!improved) {
      move /= 2;
      turn /= 2;
      zoom /= 2;
    }
  }
  return { score, sure: certainty(score, points), x, y, angle, scale, view: candidate.view };
}

const bySureness = (a, b) => b.sure - a.sure;

// near:  { x, y, range } u-ban, ha tudjuk, merre keressünk
// scales: a radar lehetséges nagyításai (u / képpont); ha nincs, mindet végigpróbálja
// views: melyik radarnézetet próbálja
// Eredmény: null vagy { x, y (0..1), angle, scale, view, score, sure, margin, accepted, certain }
export function locate(reference, template, { near = null, scales: known = null, views = VIEWS } = {}) {
  const scales = known ? [...known] : [];
  if (!known) for (let view = MIN_VIEW; view <= MAX_VIEW; view *= SCALE_STEP) scales.push(view / template.width);

  const area = near || { x: MAP_UNITS / 2, y: MAP_UNITS / 2, range: MAP_UNITS };
  const candidates = createCandidates(near ? 16 : 120);
  for (const view of views) {
    for (const scale of scales) coarseSearch(reference, template, view, scale, area, candidates);
  }
  if (!candidates.list.length) return null;

  const refined = candidates.list
    .map((candidate) => refine(reference.coarse, template, candidate, 260, COARSE * 3, 12))
    .sort(bySureness)
    .slice(0, 8)
    .map((candidate) => refine(reference.fine, template, candidate, 900, FINE, 6))
    .sort(bySureness);
  const best = refined[0];
  // Mennyivel biztosabb a legjobb a tőle távoli második helyezettnél
  const rival = refined.find((c) => Math.hypot(c.x - best.x, c.y - best.y) > 80);
  const margin = best.sure ? 1 - (rival ? rival.sure / best.sure : 0) : 0;
  const found = {
    x: best.x / MAP_UNITS,
    y: best.y / MAP_UNITS,
    angle: best.angle,
    scale: best.scale,
    view: best.view,
    score: best.score,
    sure: best.sure,
    margin,
  };
  return {
    ...found,
    accepted: reaches(found, STRONG) || reaches(found, near ? WEAK_LOCAL : WEAK_GLOBAL),
    certain: reaches(found, CERTAIN),
  };
}
