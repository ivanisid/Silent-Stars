// Генератор континенту. Чиста функція від seed і часток біомів — працює у воркері.
//
// 1. Рельєф на грубій сітці GW×GH (пів роздільності): fbm із викривленням координат,
//    еліпс континенту, гребені гір. Рівень моря — квантиль, лишається найбільший материк.
// 2. Гідрологія: priority-flood від океану заповнює западини (глибокі — озера),
//    стік за найкрутішим спуском, накопичення води → річки.
// 3. Біоми: клітинки ~32px отримують біом так, щоб частки збігались із заданими
//    (ціна на біом підбирається ітеративно), межі клітинок викривлені шумом.
// 4. Растр W×H: смуги висот, колір біому, візерунок, вода, лінія берега.

import { PATTERN_GAP, SYMBOL_BY_ID, VEG_PATTERNS, hash2, patternCov } from './biomes.js';
import { fbm, rng, simplex } from './noise.js';

// Версія генератора, з якою збережено мапу (data.gen). Якщо алгоритм рельєфу зміниться,
// старі мапи з тим самим seed виглядатимуть інакше — тоді версію треба підняти й зберегти
// старий алгоритм для мап із попередньою версією.
export const GEN_VERSION = 2;

export const W = 1600;
export const SCALE = 2; // пікселів растру на клітинку грубої сітки
export const H = 1200;
const S = SCALE;
const GW = W / S;
const GH = H / S;
const N = GW * GH;
const LAND_FRACTION = 0.5;
const CS = 16; // клітинка біому в координатах грубої сітки
const CW = Math.ceil(GW / CS);
const CH = Math.ceil(GH / CS);

// Межі смуг висот (частка від найвищої точки). Смуги 0–5 — колір біому, 6–10 — гори.
const BANDS = [0.03, 0.08, 0.15, 0.23, 0.32, 0.42, 0.53, 0.64, 0.76, 0.88];
const VEG_MAX_BAND = 6;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const NB8X = [-1, 0, 1, -1, 1, -1, 0, 1];
const NB8Y = [-1, -1, -1, 0, 0, 1, 1, 1];

class Heap {
  constructor(n) {
    this.k = new Float64Array(n);
    this.v = new Int32Array(n);
    this.n = 0;
  }
  push(key, val) {
    let i = this.n++;
    const { k, v } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop() {
    const { k, v } = this;
    const top = v[0];
    const n = --this.n;
    if (n > 0) {
      const key = k[n];
      const val = v[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = key;
      v[i] = val;
    }
    return top;
  }
}

// ---------------- рельєф і гідрологія (залежать лише від seed) ----------------

// Форми суші. 'continent' — початковий алгоритм, його не можна змінювати (збережені мапи).
export const SHAPES = [
  { id: 'continent', label: 'КОНТИНЕНТ' },
  { id: 'chaotic', label: 'ХАОТИЧНА СУША' },
  { id: 'multi', label: 'КІЛЬКА КОНТИНЕНТІВ' },
  { id: 'archipelago', label: 'АРХІПЕЛАГ' },
];

// Параметри форм: викривлення, частота й вага шуму, вага форми, частка суші,
// мінімальний розмір острова, що лишається (у пікселях грубої сітки).
const SHAPE_CFG = {
  continent: { warp: 0.22, freq: 2, wBase: 0.4, wShape: 0.75, land: LAND_FRACTION, minComp: Infinity },
  chaotic: { warp: 0.34, freq: 2.4, wBase: 0.7, wShape: 0.55, land: 0.44, minComp: 400 },
  multi: { warp: 0.3, freq: 2.4, wBase: 0.55, wShape: 0.6, land: 0.4, minComp: 1500 },
  archipelago: { warp: 0.3, freq: 3.2, wBase: 0.45, wShape: 0.7, land: 0.22, minComp: 30 },
};

// Еліпси-ядра для кількох континентів і архіпелагу. Окремий генератор, щоб не зсувати
// послідовність шумів основного рельєфу.
function blobs(seed, shape) {
  const r = rng((seed ^ 0x9e3779b9) >>> 0);
  const aspect = GW / GH;
  const multi = shape === 'multi';
  const count = multi ? 3 + Math.floor(r() * 3) : 14 + Math.floor(r() * 11);
  const list = [];
  for (let k = 0; k < count; k++) {
    const size = multi ? 0.12 + 0.08 * r() : 0.035 + 0.07 * r();
    const stretch = 0.65 + 0.7 * r();
    const a = r() * Math.PI;
    const m = size * 1.1 + 0.08; // відступ від краю, щоб суша не впиралась у рамку
    let best = null;
    // Із кількох кандидатів беремо найвіддаленіший від уже поставлених.
    for (let t = 0; t < 24; t++) {
      const c = { x: m + (aspect - 2 * m) * r(), y: m + (1 - 2 * m) * r() };
      let d = Infinity;
      for (const b of list) d = Math.min(d, Math.hypot(b.x - c.x, b.y - c.y));
      if (!best || d > best.d) best = { ...c, d };
    }
    list.push({ x: best.x, y: best.y, rx: size * Math.sqrt(stretch), ry: size / Math.sqrt(stretch), cos: Math.cos(a), sin: Math.sin(a) });
  }
  return list;
}

function blobShape(list, u, v) {
  let m = -Infinity;
  for (const b of list) {
    const px = u - b.x;
    const py = v - b.y;
    const dx = (px * b.cos + py * b.sin) / b.rx;
    const dy = (py * b.cos - px * b.sin) / b.ry;
    const s = 1 - (dx * dx + dy * dy);
    if (s > m) m = s;
  }
  return m;
}

// Поле висот до гідрології: форма суші, рівень моря, найбільший материк / острови.
export function baseField(seed, shapeId = 'continent') {
  const cfg = SHAPE_CFG[shapeId] || SHAPE_CFG.continent;
  const cores = shapeId === 'multi' || shapeId === 'archipelago' ? blobs(seed, shapeId) : null;
  const r = rng(seed);
  const nBase = simplex(r);
  const nWarp = simplex(r);
  const nRidge = simplex(r);
  const nMask = simplex(r);
  const e = new Float32Array(N);
  const sc = 1 / GH;
  const cx = (GW * sc) / 2;

  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const u = x * sc;
      const v = y * sc;
      const wx = fbm(nWarp, u * 1.6 + 3.1, v * 1.6 + 7.7, 4);
      const wy = fbm(nWarp, u * 1.6 + 11.3, v * 1.6 + 2.9, 4);
      const uu = u + cfg.warp * wx;
      const vv = v + cfg.warp * wy;
      const base = fbm(nBase, uu * cfg.freq, vv * cfg.freq, 6);
      let shape;
      if (cores) shape = blobShape(cores, uu, vv);
      else {
        const dx = (uu - cx) / (shapeId === 'chaotic' ? 0.62 : 0.56);
        const dy = (vv - 0.5) / (shapeId === 'chaotic' ? 0.42 : 0.38);
        shape = 1 - (dx * dx + dy * dy);
      }
      let ridge = 1 - Math.abs(fbm(nRidge, uu * 3.4, vv * 3.4, 4) * 1.6);
      ridge = ridge < 0 ? 0 : ridge * ridge * ridge;
      const mm = smooth(-0.15, 0.4, fbm(nMask, uu * 1.5, vv * 1.5, 3));
      const edge = Math.min(x, GW - 1 - x, y, GH - 1 - y) / (GH * 0.07);
      const fade = edge < 1 ? (1 - edge) * 0.8 : 0;
      e[y * GW + x] = cfg.wShape * shape + cfg.wBase * base + 0.45 * ridge * mm * clamp01(shape * 2) - fade;
    }
  }

  const sorted = Float32Array.from(e).sort();
  const sea = sorted[Math.floor(N * (1 - cfg.land))];

  // Континент — лише найбільша зв'язна суша; інші форми — усі острови, не дрібніші за minComp.
  const comp = new Int32Array(N).fill(-1);
  const sizes = [];
  const queue = new Int32Array(N);
  let best = -1;
  let bestSize = 0;
  let label = 0;
  for (let i = 0; i < N; i++) {
    if (e[i] <= sea || comp[i] >= 0) continue;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    comp[i] = label;
    while (qh < qt) {
      const c = queue[qh++];
      const x = c % GW;
      const y = (c / GW) | 0;
      if (x > 0 && comp[c - 1] < 0 && e[c - 1] > sea) { comp[c - 1] = label; queue[qt++] = c - 1; }
      if (x < GW - 1 && comp[c + 1] < 0 && e[c + 1] > sea) { comp[c + 1] = label; queue[qt++] = c + 1; }
      if (y > 0 && comp[c - GW] < 0 && e[c - GW] > sea) { comp[c - GW] = label; queue[qt++] = c - GW; }
      if (y < GH - 1 && comp[c + GW] < 0 && e[c + GW] > sea) { comp[c + GW] = label; queue[qt++] = c + GW; }
    }
    sizes.push(qt);
    if (qt > bestSize) {
      bestSize = qt;
      best = label;
    }
    label++;
  }
  let maxE = sea;
  let minE = sea;
  for (let i = 0; i < N; i++) {
    if (e[i] > sea && comp[i] !== best && sizes[comp[i]] < cfg.minComp) e[i] = sea - 0.01;
    if (e[i] > maxE) maxE = e[i];
    if (e[i] < minE) minE = e[i];
  }
  const R = maxE - sea;
  return { seed, shape: shapeId, e, sea, R, minE };
}

// Рельєф і гідрологія. opts.version — версія алгоритму висот (1 — перша, лишається для
// збережених мап), opts.edits — ручні зміни висот, opts.base — готовий baseField,
// opts.shaped — готові висоти версії (shapedHeights), щоб не рахувати їх на кожен мазок;
// opts.dry — світ без води.
export function terrain(seed, shapeId = 'continent', opts = {}) {
  const b = opts.base || baseField(seed, shapeId);
  let e = opts.pre || preEdits(seed, b, opts);
  if (opts.edits) e = applyEdits(e, opts.edits, b.R);
  if (opts.dry) return dryWorld(seed, shapeId, e, b.R);
  return hydrology(seed, shapeId, e, b.sea, b.R);
}

// Висоти до ручних змін (на них лягають правки пензля висот).
export function preEdits(seed, b, opts = {}) {
  let e = opts.shaped || b.e;
  if (!opts.shaped && (opts.version || 1) >= 2) e = reshapeHeights(seed, e, b.sea, b.R);
  if (opts.dry) e = craters(seed, e, b.sea, b.R);
  return e;
}

// Світ без води (супутник, астероїд): западини стають низинами, поверхня всіяна кратерами.
function craters(seed, e0, sea, R) {
  const e = new Float32Array(N);
  for (let i = 0; i < N; i++) e[i] = e0[i] > sea ? e0[i] : sea - (sea - e0[i]) * 0.35;
  const r = rng((seed ^ 0x2c1b3c6d) >>> 0);
  const count = 70;
  for (let n = 0; n < count; n++) {
    const u = r();
    const rad = 3 + 46 * u * u * u;
    const cx = r() * GW;
    const cy = r() * GH;
    const depth = R * (0.06 + 0.22 * Math.sqrt(rad / 49));
    const rim = depth * 0.45;
    const ext = rad * 1.7;
    const x0 = Math.max(0, Math.floor(cx - ext));
    const x1 = Math.min(GW - 1, Math.ceil(cx + ext));
    const y0 = Math.max(0, Math.floor(cy - ext));
    const y1 = Math.min(GH - 1, Math.ceil(cy + ext));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = Math.hypot(x - cx, y - cy) / rad;
        let d = 0;
        if (t < 1) d = -depth * (1 - t * t) + rim * t ** 6;
        else if (t < 1.7) d = rim * (1 - (t - 1) / 0.7) ** 2;
        else continue;
        e[y * GW + x] += d;
      }
    }
  }
  return e;
}

function dryWorld(seed, shapeId, e, R0) {
  let minE = Infinity;
  let maxE = -Infinity;
  for (let i = 0; i < N; i++) {
    if (e[i] < minE) minE = e[i];
    if (e[i] > maxE) maxE = e[i];
  }
  const sea = minE - R0 * 0.002;
  const zero = new Uint8Array(N);
  return {
    seed, shape: shapeId, e, sea, R: maxE - sea, minE: sea, dry: true,
    ocean: zero, lake: zero, lakeField: new Float32Array(N), LT: 1, order: new Int32Array(0), dir: new Int32Array(N).fill(-1),
  };
}

// Висоти версії 2: берег і суша лишаються ті самі, але висоти всередині вже не спадають
// від центру до берега. Гірські пасма лягають за власним шумом будь-де (і біля моря),
// рівнини піднімаються від берега на невелику відстань, пагорби — дрібним шумом.
function reshapeHeights(seed, e0, sea, R) {
  const r = rng((seed ^ 0x51ed270b) >>> 0);
  const nRange = simplex(r);
  const nMask = simplex(r);
  const nHill = simplex(r);
  const nPlate = simplex(r);
  const nWarp = simplex(r);
  // Відстань до води (у клітинках грубої сітки).
  const d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = e0[i] > sea ? 1e9 : 0;
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - GW] + 1);
        if (x > 0) v = Math.min(v, d[i - GW - 1] + 1.4142);
        if (x < GW - 1) v = Math.min(v, d[i - GW + 1] + 1.4142);
      }
      d[i] = v;
    }
  }
  for (let y = GH - 1; y >= 0; y--) {
    for (let x = GW - 1; x >= 0; x--) {
      const i = y * GW + x;
      let v = d[i];
      if (x < GW - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < GH - 1) {
        v = Math.min(v, d[i + GW] + 1);
        if (x < GW - 1) v = Math.min(v, d[i + GW + 1] + 1.4142);
        if (x > 0) v = Math.min(v, d[i + GW - 1] + 1.4142);
      }
      d[i] = v;
    }
  }
  const e = new Float32Array(N);
  const sc = 1 / GH;
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      if (e0[i] <= sea) {
        e[i] = e0[i];
        continue;
      }
      const u = x * sc;
      const v = y * sc;
      const uu = u + 0.15 * fbm(nWarp, u * 2 + 1.7, v * 2 + 4.1, 3);
      const vv = v + 0.15 * fbm(nWarp, u * 2 + 8.3, v * 2 + 0.6, 3);
      const dn = 1 - Math.exp(-d[i] / 26);
      const h0 = (e0[i] - sea) / R;
      const ridgeRaw = clamp01(1 - Math.abs(fbm(nRange, uu * 2, vv * 2, 5) * 1.4));
      const ridge = ridgeRaw ** 2.5;
      const mask = smooth(-0.05, 0.5, fbm(nMask, uu * 1.3 + 5.2, vv * 1.3 + 9.1, 3));
      const hills = fbm(nHill, uu * 6, vv * 6, 4) * 0.5 + 0.5;
      const plate = smooth(-0.3, 0.5, fbm(nPlate, uu * 1.6 + 2.2, vv * 1.6 + 7.4, 3));
      const h = 0.03 + 0.12 * dn + 0.1 * h0 + 0.14 * hills * dn + 0.22 * plate * dn
        + mask * smooth(0, 0.3, dn) * (0.72 * ridge + 0.18 * ridgeRaw);
      e[i] = sea + R * Math.max(0.004, h);
    }
  }
  return e;
}

// Ручні зміни висот: растр Int8 EDIT_W×EDIT_H, крок — R/40, між клітинками — білінійно.
export const EDIT_W = 200;
export const EDIT_H = 150;
export const EDIT_STEP = 40;
function applyEdits(e0, edits, R) {
  let any = false;
  for (let i = 0; i < edits.length && !any; i++) if (edits[i]) any = true;
  if (!any) return e0;
  const e = Float32Array.from(e0);
  editsInto(e, e0, edits, R, 0, 0, GW, GH);
  return e;
}

// Правки висот у прямокутнику грубої сітки [x0, x1) × [y0, y1): e = e0 + правки.
export function editsInto(e, e0, edits, R, x0, y0, x1, y1) {
  const kx = EDIT_W / GW;
  const ky = EDIT_H / GH;
  for (let y = Math.max(0, y0); y < Math.min(GH, y1); y++) {
    let gy = (y + 0.5) * ky - 0.5;
    if (gy < 0) gy = 0;
    if (gy > EDIT_H - 1.001) gy = EDIT_H - 1.001;
    const ey = gy | 0;
    const fy = gy - ey;
    for (let x = Math.max(0, x0); x < Math.min(GW, x1); x++) {
      let gx = (x + 0.5) * kx - 0.5;
      if (gx < 0) gx = 0;
      if (gx > EDIT_W - 1.001) gx = EDIT_W - 1.001;
      const ex = gx | 0;
      const fx = gx - ex;
      const a = ey * EDIT_W + ex;
      const v = edits[a] * (1 - fx) * (1 - fy) + edits[a + 1] * fx * (1 - fy)
        + edits[a + EDIT_W] * (1 - fx) * fy + edits[a + EDIT_W + 1] * fx * fy;
      const i = y * GW + x;
      e[i] = v ? e0[i] + (v * R) / EDIT_STEP : e0[i];
    }
  }
}

// Висоти для редактора (EDIT_W×EDIT_H, у частках R від рівня моря): щоб ВИРІВНЯТИ й
// ЗГЛАДИТИ знали поточний рельєф.
export function heightGrid(T) {
  const out = new Float32Array(EDIT_W * EDIT_H);
  const kx = GW / EDIT_W;
  const ky = GH / EDIT_H;
  for (let j = 0; j < EDIT_H; j++) {
    for (let i = 0; i < EDIT_W; i++) {
      const x = Math.min(GW - 1, Math.floor((i + 0.5) * kx));
      const y = Math.min(GH - 1, Math.floor((j + 0.5) * ky));
      out[j * EDIT_W + i] = (T.e[y * GW + x] - T.sea) / T.R;
    }
  }
  return out;
}

export function shapedHeights(seed, b, version) {
  return version >= 2 ? reshapeHeights(seed, b.e, b.sea, b.R) : b.e;
}

function hydrology(seed, shapeId, e, sea, R) {
  const queue = new Int32Array(N);
  let minE = sea;
  for (let i = 0; i < N; i++) if (e[i] < minE) minE = e[i];

  // Океан — вода, з'єднана з краєм мапи.
  const ocean = new Uint8Array(N);
  let qh = 0;
  let qt = 0;
  for (let x = 0; x < GW; x++) {
    for (const y of [0, GH - 1]) {
      const i = y * GW + x;
      if (!ocean[i] && e[i] <= sea) { ocean[i] = 1; queue[qt++] = i; }
    }
  }
  for (let y = 0; y < GH; y++) {
    for (const x of [0, GW - 1]) {
      const i = y * GW + x;
      if (!ocean[i] && e[i] <= sea) { ocean[i] = 1; queue[qt++] = i; }
    }
  }
  while (qh < qt) {
    const c = queue[qh++];
    const x = c % GW;
    const y = (c / GW) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + NB8X[k];
      const ny = y + NB8Y[k];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const n = ny * GW + nx;
      if (!ocean[n] && e[n] <= sea) { ocean[n] = 1; queue[qt++] = n; }
    }
  }

  // Priority-flood: заповнені висоти, порядок зростання для накопичення стоку.
  const filled = new Float64Array(N);
  const done = new Uint8Array(N);
  const heap = new Heap(N);
  const eps = R * 1e-5;
  for (let i = 0; i < N; i++) {
    if (!ocean[i]) continue;
    filled[i] = e[i];
    done[i] = 1;
    const x = i % GW;
    const y = (i / GW) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + NB8X[k];
      const ny = y + NB8Y[k];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      if (!ocean[ny * GW + nx]) { heap.push(e[i], i); break; }
    }
  }
  const order = new Int32Array(N);
  let on = 0;
  while (heap.n > 0) {
    const c = heap.pop();
    if (!ocean[c]) order[on++] = c;
    const x = c % GW;
    const y = (c / GW) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + NB8X[k];
      const ny = y + NB8Y[k];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const n = ny * GW + nx;
      if (done[n]) continue;
      done[n] = 1;
      filled[n] = Math.max(e[n], filled[c] + eps);
      heap.push(filled[n], n);
    }
  }

  const dir = new Int32Array(N).fill(-1);
  for (let k = 0; k < on; k++) {
    const i = order[k];
    const x = i % GW;
    const y = (i / GW) | 0;
    let bi = -1;
    let bv = filled[i];
    for (let q = 0; q < 8; q++) {
      const nx = x + NB8X[q];
      const ny = y + NB8Y[q];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const n = ny * GW + nx;
      const d = q === 0 || q === 2 || q === 5 || q === 7 ? 1.4142 : 1;
      const v = filled[i] - (filled[i] - filled[n]) / d;
      if (filled[n] < filled[i] && v < bv) { bv = v; bi = n; }
    }
    dir[i] = bi;
  }

  // Озера — западини, глибші за поріг і не надто дрібні.
  const LT = R * 0.016;
  const lake = new Uint8Array(N);
  const lakeField = new Float32Array(N);
  const seen = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (ocean[i]) continue;
    lakeField[i] = filled[i] - e[i];
  }
  for (let i = 0; i < N; i++) {
    if (ocean[i] || seen[i] || lakeField[i] <= LT) continue;
    let h0 = 0;
    let t0 = 0;
    queue[t0++] = i;
    seen[i] = 1;
    while (h0 < t0) {
      const c = queue[h0++];
      const x = c % GW;
      const y = (c / GW) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = x + NB8X[k];
        const ny = y + NB8Y[k];
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const n = ny * GW + nx;
        if (!seen[n] && !ocean[n] && lakeField[n] > LT) { seen[n] = 1; queue[t0++] = n; }
      }
    }
    const keep = t0 >= 120;
    for (let q = 0; q < t0; q++) {
      if (keep) lake[queue[q]] = 1;
      else lakeField[queue[q]] = 0;
    }
  }

  return { seed, shape: shapeId, e, sea, R, minE, ocean, lake, lakeField, LT, order: order.subarray(0, on), dir };
}

// ---------------- біоми ----------------

export function assignBiomes(seed, T, shares, defs) {
  const r = rng((seed ^ 0x9e3779b9) >>> 0);
  const nBlob = simplex(r);
  const nT = simplex(r);
  const nM = simplex(r);
  const nW = simplex(r);
  const NC = CW * CH;
  const sx = new Float32Array(NC);
  const sy = new Float32Array(NC);
  for (let j = 0; j < CH; j++) {
    for (let i = 0; i < CW; i++) {
      const c = j * CW + i;
      sx[c] = (i + 0.15 + 0.7 * r()) * CS;
      sy[c] = (j + 0.15 + 0.7 * r()) * CS;
    }
  }

  const nearest = (gx, gy) => {
    const ci = Math.floor(gx / CS);
    const cj = Math.floor(gy / CS);
    let best = 0;
    let bd = Infinity;
    for (let dj = -1; dj <= 1; dj++) {
      const j = cj + dj;
      if (j < 0 || j >= CH) continue;
      for (let di = -1; di <= 1; di++) {
        const i = ci + di;
        if (i < 0 || i >= CW) continue;
        const c = j * CW + i;
        const dx = sx[c] - gx;
        const dy = sy[c] - gy;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = c; }
      }
    }
    return best;
  };
  // Координати повної роздільності → клітинка біому, з викривленими межами.
  const cellAt = (px, py) => {
    const gx = px / S;
    const gy = py / S;
    const wx = gx + 7 * nW(gx * 0.03, gy * 0.03) + 2.5 * nW(gx * 0.11 + 30, gy * 0.11);
    const wy = gy + 7 * nW(gx * 0.03 + 60, gy * 0.03) + 2.5 * nW(gx * 0.11 + 90, gy * 0.11);
    return nearest(wx, wy);
  };

  const land = (i) => !T.ocean[i] && !T.lake[i];
  const weight = new Float64Array(NC);
  let landTotal = 0;
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      if (!land(i)) continue;
      weight[nearest(x + 0.5, y + 0.5)]++;
      landTotal++;
    }
  }

  const active = [];
  let sum = 0;
  defs.forEach((b, bi) => {
    const v = Math.max(0, Number(shares[b.id]) || 0);
    if (v > 0) { active.push({ bi, b, share: v }); sum += v; }
  });
  if (!active.length) {
    active.push({ bi: 0, b: defs[0], share: 1 });
    sum = 1;
  }
  const K = active.length;
  const target = active.map((a) => (a.share / sum) * landTotal);

  const aff = new Float32Array(NC * K);
  const landCells = [];
  for (let c = 0; c < NC; c++) {
    if (weight[c] <= 0) continue;
    landCells.push(c);
    const gx = Math.min(GW - 1, Math.max(0, Math.round(sx[c])));
    const gy = Math.min(GH - 1, Math.max(0, Math.round(sy[c])));
    const h = Math.max(0, (T.e[gy * GW + gx] - T.sea) / T.R);
    const u = sx[c] / GH;
    const v = sy[c] / GH;
    const t = 0.05 + 0.9 * v + 0.22 * fbm(nT, u * 2, v * 2, 3) - 0.6 * h;
    const m = 0.5 + 0.8 * fbm(nM, u * 1.8 + 5, v * 1.8, 4);
    for (let k = 0; k < K; k++) {
      const { b, bi } = active[k];
      let a = 0;
      if (b.t != null) a -= 5 * (t - b.t) * (t - b.t);
      if (b.m != null) a -= 5 * (m - b.m) * (m - b.m);
      if (b.hw) a += b.hw * (h - 0.25) * 2.5;
      a += 0.9 * fbm(nBlob, u * 2.6 + bi * 17.3, v * 2.6 + bi * 5.1, 3);
      aff[c * K + k] = a;
    }
  }

  // Ціни біомів: клітинка бере argmax(спорідненість − ціна); ціни тягнуть частки до цілі.
  const price = new Float64Array(K);
  const pick = new Int32Array(NC).fill(-1);
  const counts = new Float64Array(K);
  const ITER = 600;
  for (let it = 0; it < ITER; it++) {
    counts.fill(0);
    for (const c of landCells) {
      let bk = 0;
      let bv = -Infinity;
      for (let k = 0; k < K; k++) {
        const v = aff[c * K + k] - price[k];
        if (v > bv) { bv = v; bk = k; }
      }
      pick[c] = bk;
      counts[bk] += weight[c];
    }
    const lr = 3 * (1 - it / ITER) + 0.05;
    for (let k = 0; k < K; k++) price[k] += (lr * (counts[k] - target[k])) / landTotal;
  }

  // Морські клітинки — біом найближчої суходільної (для берегових пікселів).
  const q = [];
  for (const c of landCells) q.push(c);
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    const i = c % CW;
    const j = (c / CW) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= CW || nj >= CH) continue;
      const n = nj * CW + ni;
      if (pick[n] < 0) { pick[n] = pick[c]; q.push(n); }
    }
  }
  const cellBiome = new Int32Array(NC);
  for (let c = 0; c < NC; c++) cellBiome[c] = active[Math.max(0, pick[c])].bi;

  const actual = {};
  active.forEach((a, k) => { actual[a.b.id] = landTotal ? (counts[k] / landTotal) * 100 : 0; });

  return { biomeAt: (px, py) => cellBiome[cellAt(px, py)], actual };
}

// ---------------- річки ----------------

export function rivers(T, biomeAt, wiggle, defs) {
  const acc = new Float32Array(N);
  let landCount = 0;
  for (let k = 0; k < T.order.length; k++) {
    const i = T.order[k];
    const x = i % GW;
    const y = (i / GW) | 0;
    acc[i] = defs[biomeAt(x * S + 1, y * S + 1)].rain ?? 1;
    if (!T.lake[i]) landCount++;
  }
  for (let k = T.order.length - 1; k >= 0; k--) {
    const i = T.order[k];
    const d = T.dir[i];
    if (d >= 0) acc[d] += acc[i];
  }
  const thr = Math.max(60, landCount * 0.0018);
  const visited = new Uint8Array(N);
  const out = [];
  for (let k = T.order.length - 1; k >= 0; k--) {
    const i = T.order[k];
    if (acc[i] < thr || visited[i] || T.lake[i]) continue;
    const path = [i];
    visited[i] = 1;
    let j = T.dir[i];
    while (j >= 0) {
      path.push(j);
      if (T.ocean[j] || T.lake[j] || visited[j]) break;
      visited[j] = 1;
      j = T.dir[j];
    }
    if (path.length < 5) continue;
    let pts = path.map((c, n) => {
      const x = (c % GW) * S + 1;
      const y = ((c / GW) | 0) * S + 1;
      // Зсув у просторі однаковий для всіх річок — злиття не розходяться; кінці на місці.
      const k = n === 0 || n === path.length - 1 ? 0 : 2.2;
      return [x + k * wiggle(x * 0.035, y * 0.035), y + k * wiggle(x * 0.035 + 50, y * 0.035), acc[c]];
    });
    for (let s = 0; s < 2; s++) {
      const nx = [pts[0]];
      for (let p = 0; p < pts.length - 1; p++) {
        const a = pts[p];
        const b = pts[p + 1];
        nx.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]]);
        nx.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]);
      }
      nx.push(pts[pts.length - 1]);
      pts = nx;
    }
    const xs = new Float32Array(pts.length);
    const ys = new Float32Array(pts.length);
    const ws = new Float32Array(pts.length);
    pts.forEach((p, n) => {
      xs[n] = p[0];
      ys[n] = p[1];
      ws[n] = Math.min(4.5, 1 + 1.1 * Math.log2(p[2] / thr + 1));
    });
    out.push({ x: xs, y: ys, w: ws });
  }
  return out;
}

// ---------------- растр ----------------

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rampFor(pal, b) {
  const c = pal.biomes[b.id];
  const out = [];
  for (let k = 0; k <= 5; k++) out.push(k === 0 ? c.lo : mix(c.mid, c.hi, (k - 1) / 4));
  for (let k = 0; k < 5; k++) out.push(b.peaks && c.peak ? mix(c.hi, c.peak, (k + 1) / 5) : pal.mtn[k]);
  return out;
}

// Поля-ділянки (pal.parcels): у викривлених квадратах 64 px — ділянки зі смугами під своїм кутом.
// Повертає силу лінії (0..1); parcelTone — відтінок ділянки (-0.25..0.25), parcelDark — темна ділянка.
const PARCEL = 64;
const PARCEL_SLOPE = 0.009;
let parcelTone = 0;
let parcelDark = false;
function parcelLine(x, y, warp) {
  const wx = x + 16 * warp(x * 0.004, y * 0.004);
  const wy = y + 16 * warp(x * 0.004 + 40, y * 0.004);
  const ci = Math.floor(wx / PARCEL);
  const cj = Math.floor(wy / PARCEL);
  const lx = wx - ci * PARCEL;
  const ly = wy - cj * PARCEL;
  const a = hash2(ci, cj, 301) * Math.PI;
  const per = 5 + Math.floor(hash2(ci, cj, 302) * 7);
  const u = wx * Math.cos(a) + wy * Math.sin(a);
  const v = -wx * Math.sin(a) + wy * Math.cos(a);
  const pv = per * (3 + Math.floor(hash2(ci, cj, 303) * 4));
  const strip = Math.floor(v / pv);
  const ht = hash2(ci * 31 + strip, cj, 304);
  parcelDark = ht < 0.1;
  parcelTone = (ht - 0.5) * 0.5;
  if (lx < 1 || ly < 1) return 1;
  const mv = ((v % pv) + pv) % pv;
  if (mv < 0.8) return 0.8;
  const mu = ((u % per) + per) % per;
  return mu < 0.7 ? 0.45 : 0;
}

// win — вікно растру { x, y, w, h } (типово вся мапа); на краях вікна берег, межі й ізолінії
// неточні, тож вікно для латки беруть із запасом і обрізають (renderPatch).
// step 2 — швидкий перегляд: один піксель на квадрат 2×2.
export function render(T, biomes, pal, defs, win = null, step = 1) {
  const X0 = win ? win.x : 0;
  const Y0 = win ? win.y : 0;
  const RW = win ? win.w : W;
  const RH = win ? win.h : H;
  const RN = RW * RH;
  const flat = pal.flat || null;
  // Простий стиль: суша однієї заливки (з домішкою кольору біому), без смуг і візерунків,
  // рельєф і глибини — тонкими ізолініями.
  const ramps = flat
    ? defs.map((b) => {
      const c = mix(flat.land, pal.biomes[b.id].mid, flat.biome);
      return BANDS.map(() => c).concat([c]);
    })
    : defs.map((b) => rampFor(pal, b));
  const lvl = flat ? new Uint8Array(RN) : null; // смуга висоти/глибини для ізоліній
  // pal.marks: 'texture' — растрові візерунки; 'symbols'/'none' — без них (значки малює клієнт).
  const texture = !pal.marks || pal.marks === 'texture';
  // pal.fill 'biome': суша кольору біому з тінями схилів замість смуг висоти.
  const byBiome = !flat && pal.fill === 'biome';
  const flatCol = byBiome ? defs.map((b) => pal.biomes[b.id].mid) : null;
  // Світ без води — тіні схилів і за висотою: без берегів кратери видно лише так.
  const shade = byBiome || T.dry ? hillshade(T, T.dry ? 1.8 : 1) : null;
  const bix = pal.edges ? new Uint8Array(RN).fill(255) : null;
  const inks = defs.map((b) => pal.biomes[b.id].ink);
  const veg = defs.map((b) => VEG_PATTERNS.has(b.pattern));
  const crackNoise = simplex(rng((T.seed + 5) >>> 0));
  // Візерунки: pal.patternSize — розмір елементів, pal.patternGap — крок між ними.
  const pSize = pal.patternSize > 0 ? pal.patternSize : 1;
  const pGap = pal.patternGap > 0 ? pal.patternGap : PATTERN_GAP;
  // Густі ізолінії (pal.contourStep — крок у частках висоти R) замість смуг BANDS.
  const cstep = flat && pal.contourStep > 0 ? pal.contourStep : 0;
  const parcels = flat && pal.parcels ? pal.parcels : null;
  const parcelDarkCol = pal.parcelDark || [0, 0, 0];
  const px = new Uint8ClampedArray(RN * 4);
  const cls = new Uint8Array(RN); // 0 суша, 1 океан, 2 озеро
  const { e, sea, R, minE, ocean, lake, lakeField, LT } = T;
  const deep = sea - minE;

  for (let ly = 0; ly < RH; ly++) {
    if (step > 1 && ly & 1) continue;
    const y = Y0 + ly;
    let gy = (y + 0.5) / S - 0.5;
    if (gy < 0) gy = 0;
    if (gy > GH - 1.001) gy = GH - 1.001;
    const y0 = gy | 0;
    const fy = gy - y0;
    for (let lx = 0; lx < RW; lx++) {
      if (step > 1 && lx & 1) continue;
      const x = X0 + lx;
      let gx = (x + 0.5) / S - 0.5;
      if (gx < 0) gx = 0;
      if (gx > GW - 1.001) gx = GW - 1.001;
      const x0 = gx | 0;
      const fx = gx - x0;
      const i00 = y0 * GW + x0;
      const i10 = i00 + 1;
      const i01 = i00 + GW;
      const i11 = i01 + 1;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const ev = e[i00] * w00 + e[i10] * w10 + e[i01] * w01 + e[i11] * w11;
      const p = ly * RW + lx;
      const o = p * 4;
      let col;
      if (ev <= sea) {
        const near = fx < 0.5 ? (fy < 0.5 ? i00 : i01) : fy < 0.5 ? i10 : i11;
        if (ocean[near]) {
          cls[p] = 1;
          const dd = (sea - ev) / deep;
          col = dd < 0.16 ? pal.seaShallow : pal.seaDeep;
          if (lvl) lvl[p] = 100 + Math.min(20, Math.floor(dd / 0.14));
        } else {
          cls[p] = 2;
          col = pal.lake;
        }
      } else {
        const lf = lakeField[i00] * w00 + lakeField[i10] * w10 + lakeField[i01] * w01 + lakeField[i11] * w11;
        if (lf > LT && (lake[i00] | lake[i10] | lake[i01] | lake[i11])) {
          cls[p] = 2;
          col = pal.lake;
        } else {
          const h = (ev - sea) / R;
          let band = 0;
          while (band < BANDS.length && h > BANDS[band]) band++;
          const bi = biomes.biomeAt(x, y);
          if (bix) bix[p] = bi;
          col = ramps[bi][band];
          if (shade) {
            const sv = shade[i00] * w00 + shade[i10] * w10 + shade[i01] * w01 + shade[i11] * w11;
            const base = byBiome ? flatCol[bi] : col;
            col = sv > 0 ? mix(base, [255, 255, 255], sv * 0.35) : mix(base, [0, 0, 0], -sv * (T.dry ? 0.45 : 0.3));
          }
          const b = defs[bi];
          if (lvl) {
            lvl[p] = cstep ? 1 + Math.min(98, Math.floor(h / cstep)) : 1 + band;
            if (parcels && h < 0.5) {
              const sl = (Math.abs(e[i10] - e[i00]) + Math.abs(e[i01] - e[i00])) / R;
              if (sl < PARCEL_SLOPE) {
                const pl = parcelLine(x, y, crackNoise);
                if (parcelDark) col = mix(col, parcelDarkCol, 0.55);
                else if (parcelTone > 0) col = mix(col, parcels, parcelTone);
                else col = mix(col, [0, 0, 0], -parcelTone * 0.4);
                if (pl > 0) col = mix(col, parcels, pl);
              }
            }
          } else if (texture && b.pattern && (!veg[bi] || band <= VEG_MAX_BAND)) {
            const cov = patternCov(b.pattern, x / pSize, y / pSize, crackNoise, pGap);
            if (cov > 0) col = mix(col, inks[bi], cov * 0.85);
          }
        }
      }
      px[o] = col[0];
      px[o + 1] = col[1];
      px[o + 2] = col[2];
      px[o + 3] = 255;
    }
  }
  if (step > 1) {
    for (let ly = 0; ly < RH; ly++) {
      for (let lx = 0; lx < RW; lx++) {
        if (!((lx | ly) & 1)) continue;
        const p = ly * RW + lx;
        const q = (ly & ~1) * RW + (lx & ~1);
        px[p * 4] = px[q * 4];
        px[p * 4 + 1] = px[q * 4 + 1];
        px[p * 4 + 2] = px[q * 4 + 2];
        px[p * 4 + 3] = 255;
        cls[p] = cls[q];
        if (lvl) lvl[p] = lvl[q];
        if (bix) bix[p] = bix[q];
      }
    }
  }

  if (lvl) {
    for (let y = 0; y < RH - 1; y++) {
      for (let x = 0; x < RW - 1; x++) {
        const p = y * RW + x;
        const a = lvl[p];
        if (!a) continue;
        const r = lvl[p + 1];
        const d = lvl[p + RW];
        const edge = (r && r !== a && (r < 100) === (a < 100)) || (d && d !== a && (d < 100) === (a < 100));
        if (!edge) continue;
        const c = a < 100 ? flat.contour : flat.seaContour;
        if (!c) continue;
        const o = p * 4;
        px[o] = c[0];
        px[o + 1] = c[1];
        px[o + 2] = c[2];
      }
    }
  }

  // Межі біомів: тонка лінія там, де сусідній піксель суші належить іншому біому.
  if (bix) {
    const ec = pal.edgeColor || pal.coast;
    for (let y = 0; y < RH - 1; y++) {
      for (let x = 0; x < RW - 1; x++) {
        const p = y * RW + x;
        const a = bix[p];
        if (a === 255) continue;
        const r = bix[p + 1];
        const d = bix[p + RW];
        if ((r !== 255 && r !== a) || (d !== 255 && d !== a)) {
          const o = p * 4;
          px[o] = px[o] + (ec[0] - px[o]) * 0.6;
          px[o + 1] = px[o + 1] + (ec[1] - px[o + 1]) * 0.6;
          px[o + 2] = px[o + 2] + (ec[2] - px[o + 2]) * 0.6;
        }
      }
    }
  }

  // Лінія берега: водний піксель поруч із сушею; pal.coastWidth — товщина в пікселях.
  const edge = new Uint8Array(RN);
  for (let y = 1; y < RH - 1; y++) {
    for (let x = 1; x < RW - 1; x++) {
      const p = y * RW + x;
      if (cls[p] === 0) continue;
      if (!cls[p - 1] || !cls[p + 1] || !cls[p - RW] || !cls[p + RW] || !cls[p - RW - 1] || !cls[p - RW + 1] || !cls[p + RW - 1] || !cls[p + RW + 1]) edge[p] = 1;
    }
  }
  const cw = Math.max(1, Math.min(4, Math.round(pal.coastWidth || 1)));
  for (let k = 2; k <= cw; k++) {
    for (let y = 1; y < RH - 1; y++) {
      for (let x = 1; x < RW - 1; x++) {
        const p = y * RW + x;
        if (cls[p] === 0 || edge[p]) continue;
        if (edge[p - 1] === k - 1 || edge[p + 1] === k - 1 || edge[p - RW] === k - 1 || edge[p + RW] === k - 1) edge[p] = k;
      }
    }
  }
  for (let p = 0; p < RN; p++) {
    if (!edge[p]) continue;
    const o = p * 4;
    px[o] = pal.coast[0];
    px[o + 1] = pal.coast[1];
    px[o + 2] = pal.coast[2];
  }

  // Екранні стилі: зорі (pal.stars), пікселізація (pal.pixel — розмір блока), зерно (pal.noise).
  if (pal.stars) {
    for (let p = 0; p < RN; p++) {
      const hv = hash2(X0 + (p % RW), Y0 + ((p / RW) | 0), 71);
      if (hv > 0.0022) continue;
      const t = 0.35 + 0.65 * (hv / 0.0022);
      const o = p * 4;
      for (let k = 0; k < 3; k++) px[o + k] += (pal.stars[k] - px[o + k]) * t;
    }
  }
  const blk = Math.round(pal.pixel || 0);
  if (blk > 1) {
    for (let by = 0; by < RH; by += blk) {
      for (let bx = 0; bx < RW; bx += blk) {
        const c = (Math.min(RH - 1, by + (blk >> 1)) * RW + Math.min(RW - 1, bx + (blk >> 1))) * 4;
        const r = px[c];
        const g = px[c + 1];
        const b = px[c + 2];
        for (let y = by; y < Math.min(RH, by + blk); y++) {
          for (let x = bx; x < Math.min(RW, bx + blk); x++) {
            const o = (y * RW + x) * 4;
            px[o] = r;
            px[o + 1] = g;
            px[o + 2] = b;
          }
        }
      }
    }
  }
  if (pal.noise > 0) {
    const a = pal.noise * 255;
    for (let p = 0; p < RN; p++) {
      const d = (hash2(X0 + (p % RW), Y0 + ((p / RW) | 0), 93) - 0.5) * a;
      const o = p * 4;
      px[o] += d;
      px[o + 1] += d;
      px[o + 2] += d;
    }
  }
  return px;
}

// Латка растру для прямокутника r (пікселі): рендер вікна з запасом, вирівняного під
// пікселізацію, обрізаний до r (теж вирівняного) — латка збігається з повним рендером.
export function renderPatch(T, biomes, pal, defs, r) {
  const A = Math.max(1, Math.round(pal.pixel || 0));
  const lo = (v) => Math.max(0, Math.floor(v / A) * A);
  const hi = (v, max) => Math.min(max, Math.ceil(v / A) * A);
  const cx0 = lo(r.x);
  const cy0 = lo(r.y);
  const cx1 = hi(r.x + r.w, W);
  const cy1 = hi(r.y + r.h, H);
  const m = 8 + 2 * A;
  const wx0 = lo(cx0 - m);
  const wy0 = lo(cy0 - m);
  const wx1 = hi(cx1 + m, W);
  const wy1 = hi(cy1 + m, H);
  const win = { x: wx0, y: wy0, w: wx1 - wx0, h: wy1 - wy0 };
  const full = render(T, biomes, pal, defs, win);
  const w = cx1 - cx0;
  const h = cy1 - cy0;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((cy0 - wy0 + y) * win.w + (cx0 - wx0)) * 4;
    out.set(full.subarray(from, from + w * 4), y * w * 4);
  }
  return { x: cx0, y: cy0, w, h, pixels: out };
}

export const riverWiggle = (T) => simplex(rng((T.seed + 9) >>> 0));
export { GW, GH };

// Тінь схилів на грубій сітці (-1..1), світло з північного заходу.
function hillshade(T, gain = 1) {
  const { e, R } = T;
  const out = new Float32Array(N);
  const k = (16 * gain) / R;
  const D = 2;
  for (let y = D; y < GH - D; y++) {
    for (let x = D; x < GW - D; x++) {
      const i = y * GW + x;
      const v = (e[i - D * GW - D] + e[i - D] + e[i - D * GW] - e[i + D * GW + D] - e[i + D] - e[i + D * GW]) * k * 0.5;
      out[i] = v < -1 ? -1 : v > 1 ? 1 : v;
    }
  }
  return out;
}

// Розстановка значків біомів і гір. Повертає Float32Array по 5 чисел на значок:
// x, y, номер біому (-1 — гора), радіус, варіант 0..1 (для гори — відносна висота).
// Значки не стають на межу біому, берег, річку і не накладаються один на одного.
export function placeMarks(T, biomes, defs, riv, o) {
  const { e, sea, R, ocean, lake } = T;
  const size = o.size ?? 1;
  const dens = o.density ?? 1;
  const blocked = new Uint8Array(N);
  for (const r of riv) {
    for (let n = 0; n < r.x.length; n++) {
      const cx = (r.x[n] / S) | 0;
      const cy = (r.y[n] / S) | 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const xx = cx + dx;
          const yy = cy + dy;
          if (xx >= 0 && yy >= 0 && xx < GW && yy < GH) blocked[yy * GW + xx] = 1;
        }
      }
    }
  }
  const hAt = (px, py) => {
    const x = (px / S) | 0;
    const y = (py / S) | 0;
    if (x < 1 || y < 1 || x >= GW - 1 || y >= GH - 1) return -1;
    const i = y * GW + x;
    if (ocean[i] || lake[i] || blocked[i] || e[i] <= sea) return -1;
    return (e[i] - sea) / R;
  };
  const MTN = BANDS[6];
  const out = [];
  const B = 32;
  const BW = Math.ceil(W / B);
  const bucket = new Map();
  const free = (x, y, r) => {
    const bx = (x / B) | 0;
    const by = (y / B) | 0;
    for (let j = by - 1; j <= by + 1; j++) {
      for (let i = bx - 1; i <= bx + 1; i++) {
        const l = bucket.get(j * BW + i);
        if (!l) continue;
        for (let k = 0; k < l.length; k += 3) {
          const dx = l[k] - x;
          const dy = l[k + 1] - y;
          const m = r + l[k + 2];
          if (dx * dx + dy * dy < m * m) return false;
        }
      }
    }
    return true;
  };
  const take = (x, y, r) => {
    const key = ((x / B) | 0) + ((y / B) | 0) * BW;
    if (!bucket.has(key)) bucket.set(key, []);
    bucket.get(key).push(x, y, r);
  };
  const STEP = 6;
  const cands = [];
  for (let j = 0; j < H / STEP; j++) {
    for (let i = 0; i < W / STEP; i++) cands.push([i, j, hash2(i, j, T.seed + 3)]);
  }
  cands.sort((a, b) => a[2] - b[2]);
  const RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  // Спершу гори: вони більші й задають рисунок хребтів.
  if (o.mountains) {
    for (const [i, j] of cands) {
      const x = (i + 0.15 + 0.7 * hash2(i, j, T.seed + 4)) * STEP;
      const y = (j + 0.15 + 0.7 * hash2(i, j, T.seed + 5)) * STEP;
      const h = hAt(x, y);
      if (h < MTN) continue;
      const t = Math.min(1, (h - MTN) / (1 - MTN));
      const r = (7 + 7 * t) * size;
      if (hAt(x - r, y) < MTN * 0.85 || hAt(x + r, y) < MTN * 0.85) continue;
      const gap = (r * 0.95) / Math.sqrt(dens);
      if (!free(x, y, gap)) continue;
      take(x, y, gap);
      out.push(x, y, -1, r, t);
    }
  }
  if (o.symbols) {
    const meta = defs.map((d) => (d.symbol ? SYMBOL_BY_ID[d.symbol] : null));
    for (const [i, j] of cands) {
      const x = (i + 0.15 + 0.7 * hash2(i, j, T.seed + 6)) * STEP;
      const y = (j + 0.15 + 0.7 * hash2(i, j, T.seed + 7)) * STEP;
      const h = hAt(x, y);
      if (h < 0) continue;
      const bi = biomes.biomeAt(x | 0, y | 0);
      const m = meta[bi];
      if (!m) continue;
      if (h > MTN && (m.veg || o.mountains)) continue;
      const r = m.r * size;
      const gap = (r * m.gap) / 2 / Math.sqrt(dens);
      let ok = true;
      for (const [dx, dy] of RING) {
        const sx = x + dx * r * 1.3;
        const sy = y + dy * r * 1.3;
        if (hAt(sx, sy) < 0 || biomes.biomeAt(sx | 0, sy | 0) !== bi) { ok = false; break; }
      }
      if (!ok || !free(x, y, gap)) continue;
      take(x, y, gap);
      out.push(x, y, bi, r, hash2(i, j, T.seed + 8));
    }
  }
  // Порядок малювання — згори донизу, щоб нижні значки перекривали верхні.
  const n = out.length / 5;
  const idx = Array.from({ length: n }, (_, k) => k).sort((a, b) => out[a * 5 + 1] - out[b * 5 + 1]);
  const res = new Float32Array(out.length);
  idx.forEach((k, m) => { for (let q = 0; q < 5; q++) res[m * 5 + q] = out[k * 5 + q]; });
  return res;
}

// Маска суші на грубій сітці (1 — суша): обрізає шар фракцій по берегу.
export function landMask(T) {
  const m = new Uint8Array(N);
  for (let i = 0; i < N; i++) m[i] = T.ocean[i] || T.lake[i] || T.e[i] <= T.sea ? 0 : 1;
  return m;
}

// Біоми, намальовані вручну: растр PW×PH (клітинка PR px), значення — номер у списку ids + 1.
// Межі мазків трохи викривлені шумом, щоб не було видно квадратів растра.
const PR = 4;
const PW = W / PR;
const PH = H / PR;
export function withPaint(base, paint, defs, seed) {
  if (!paint?.raster || !paint.ids?.length) return base;
  const idx = paint.ids.map((id) => defs.findIndex((d) => d.id === id));
  const { raster } = paint;
  let any = false;
  for (let i = 0; i < raster.length && !any; i++) if (raster[i] && idx[raster[i] - 1] >= 0) any = true;
  if (!any) return base;
  const nz = simplex(rng((seed + 77) >>> 0));
  return {
    actual: base.actual,
    biomeAt: (px, py) => {
      const wx = px + 6 * nz(px / 23, py / 23);
      const wy = py + 6 * nz(px / 23 + 31.7, py / 23 + 11.3);
      const ci = Math.min(PW - 1, Math.max(0, Math.floor(wx / PR)));
      const cj = Math.min(PH - 1, Math.max(0, Math.floor(wy / PR)));
      const v = raster[cj * PW + ci];
      const k = v ? idx[v - 1] : -1;
      return k >= 0 ? k : base.biomeAt(px, py);
    },
  };
}

// defs — біоми в порядку списку: { id, t, m, hw, rain, pattern, peaks }; pal.biomes — кольори за id.
// opts.biomeSeed — інше розміщення біомів на тому самому рельєфі; opts.paint — ручні мазки;
// opts.marks — { symbols, mountains, size, density }: розставити значки.
export function generate(T, shares, pal, defs, opts = {}) {
  const bseed = Number.isFinite(opts.biomeSeed) ? opts.biomeSeed >>> 0 : T.seed;
  const biomes = withPaint(assignBiomes(bseed, T, shares, defs), opts.paint, defs, T.seed);
  const riv = rivers(T, biomes.biomeAt, riverWiggle(T), defs);
  const pixels = render(T, biomes, pal, defs);
  const mk = opts.marks || {};
  const marks = mk.symbols || mk.mountains ? placeMarks(T, biomes, defs, riv, mk) : new Float32Array(0);
  return { pixels, rivers: riv, actual: biomes.actual, land: landMask(T), GW, GH, marks };
}
