import { fbm, rng, simplex } from './noise.js';

// Генератор мап міст (ГМ-панель → МІСТА). План згори; усе детерміновано від seed і параметрів.
//
// 1. Рельєф і вода — шум на сітці 4 px: узбережжя, острови або ріка.
// 2. Щільність — спадає від центру, з шумом; за нею місто закінчується нерівно.
// 3. Поле напрямків (тензорне поле): у кожній точці кут вулиці — суміш «сіток» районів
//    із власним поворотом, радіального поля центру, напрямку берега й шуму.
// 4. Дороги — лінії вздовж поля напрямків (дві родини: уздовж і поперек), спершу головні з
//    великим кроком, потім вулиці; лінія зупиняється біля паралельної лінії своєї родини,
//    біля води (головні дороги перетинають ріку мостом) і там, де місто закінчується.
// 5. Будівлі — прямокутники обабіч кожної вулиці, впритул, поки є місце (сітка зайнятості 2 px).
//
// type 'old' — старе місто: кривуваті густі вулиці, дрібна щільна забудова, мури з брамами.
// type 'modern' — сучасне: райони з власною сіткою, кільцеві магістралі, промзона, космопорт.

export const W = 1600;
export const H = 1200;

export const CITY_TYPES = [
  { id: 'old', label: 'СТАРЕ' },
  { id: 'modern', label: 'СУЧАСНЕ' },
];

export const CITY_WATER = [
  { id: 'none', label: 'НЕМАЄ' },
  { id: 'river', label: 'РІКА' },
  { id: 'coast', label: 'УЗБЕРЕЖЖЯ' },
  { id: 'islands', label: 'ОСТРОВИ' },
];

export const CITY_LOOKS = [
  { id: 'plan', label: 'ПЛАН' },
  { id: 'colony', label: 'КОЛОНІЯ' },
  { id: 'tactical', label: 'ТАКТИЧНИЙ' },
  { id: 'neon', label: 'НЕОН' },
  { id: 'night', label: 'НІЧ' },
  { id: 'epoch', label: 'ЕПОХИ' },
  { id: 'relief', label: 'РЕЛЬЄФ' },
  { id: 'blueprint', label: 'КРЕСЛЕННЯ' },
  { id: 'staff', label: 'ШТАБНА' },
  { id: 'cyber', label: 'КІБЕРПАНК' },
  { id: 'engraving', label: 'ГРАВЮРА' },
  { id: 'satellite', label: 'СУПУТНИК' },
  { id: 'winter', label: 'ЗИМА' },
  { id: 'mars', label: 'МАРС' },
  { id: 'thermal', label: 'ТЕПЛОВІЗОР' },
  { id: 'lunar', label: 'РЕГОЛІТ' },
  { id: 'desert', label: 'ПІСКИ' },
  { id: 'ocean', label: 'ОКЕАН' },
  { id: 'volcanic', label: 'ЛАВА' },
  { id: 'jungle', label: 'ДЖУНГЛІ' },
  { id: 'canyon', label: 'КАНЬЙОН' },
  { id: 'toxic', label: 'ТОКСИН' },
];
export const lookOf = (id) => CITY_LOOKS.find((l) => l.id === id) || CITY_LOOKS[0];

export const CITY_RINGS = [
  { id: 'auto', label: 'ВИПАДКОВО' },
  { id: 'none', label: 'НЕМАЄ' },
  { id: 'center', label: 'НАВКОЛО ЦЕНТРУ' },
  { id: 'city', label: 'НАВКОЛО МІСТА' },
  { id: 'both', label: 'ОБИДВА' },
];

// Типи міських районів. old: чи бувають у старому місті.
export const CITY_DISTRICTS = [
  { id: 'cbd', label: 'ДІЛОВИЙ ЦЕНТР', old: false },
  { id: 'residential', label: 'ЖИТЛОВИЙ', old: true },
  { id: 'blocks', label: 'СПАЛЬНИЙ', old: false },
  { id: 'suburb', label: 'ПЕРЕДМІСТЯ', old: true },
  { id: 'industry', label: 'ПРОМЗОНА', old: true },
  { id: 'park', label: 'ПАРК', old: true },
  { id: 'forest', label: 'ЛІС', old: true },
];
// Вплив району: sep — крок вулиць, k — розмір будівель, keep — щільність забудови,
// tall/big — частка висоток і великих будівель, rows — рядів углиб, green — без вулиць і будівель.
const DIST = {
  cbd: { sep: 0.85, k: 1.3, keep: 1.1, tall: 0.6, big: 0.3, rows: 2 },
  residential: { sep: 1, k: 1, keep: 1, tall: 0, big: 0.12, rows: 2 },
  blocks: { sep: 1.55, k: 1, keep: 0.95, tall: 0, big: 0, rows: 1, slab: true },
  suburb: { sep: 1.25, k: 0.6, keep: 0.6, tall: 0, big: 0, rows: 1, garden: true },
  industry: { sep: 1.8, k: 2.4, keep: 0.85, tall: 0, big: 1, rows: 1, ind: true },
  park: { green: 1 },
  forest: { green: 2 },
};
const DG = 8; // клітинка карти районів
const DGW = W / DG;
const DGH = H / DG;

// Номер району в точці (для ручного редагування).
export function districtAt(c, x, y) {
  if (!c.districts) return -1;
  const i = clamp(Math.floor(x / DG), 0, DGW - 1);
  const j = clamp(Math.floor(y / DG), 0, DGH - 1);
  return c.districts.active[j * DGW + i] ? c.districts.grid[j * DGW + i] : -1;
}

// Біоми: змінюють будову міста; look — стиль, який біом підставляє, water — вода за замовчуванням.
export const CITY_BIOMES = [
  { id: 'temperate', label: 'ПОМІРНИЙ', look: 'plan', water: 'river' },
  { id: 'moon', label: 'СУПУТНИК', look: 'lunar', water: 'none' },
  { id: 'tundra', label: 'ТУНДРА', look: 'winter', water: 'river' },
  { id: 'desert', label: 'ПУСТЕЛЯ', look: 'desert', water: 'none' },
  { id: 'mars', label: 'МАРС', look: 'mars', water: 'none' },
  { id: 'ocean', label: 'ОКЕАН', look: 'ocean', water: 'islands' },
  { id: 'volcanic', label: 'ВУЛКАН', look: 'volcanic', water: 'river' },
  { id: 'jungle', label: 'ДЖУНГЛІ', look: 'jungle', water: 'river' },
  { id: 'canyon', label: 'КАНЬЙОН', look: 'canyon', water: 'river' },
  { id: 'toxic', label: 'ТОКСИЧНИЙ СВІТ', look: 'toxic', water: 'coast' },
];
export const biomeOf = (id) => CITY_BIOMES.find((b) => b.id === id) || CITY_BIOMES[0];

export const CITY_DEFAULTS = { type: 'modern', size: 3, density: 70, water: 'river', walls: true, port: 1, ring: 'auto', biome: 'temperate' };
export const MAX_PORTS = 2;

const CS = 4; // клітинка рельєфу й щільності
const GW = W / CS;
const GH = H / CS;
const OC = 2; // клітинка сітки зайнятості
const OW = W / OC;
const OH = H / OC;

const PROFILE = {
  old: {
    mainSep: 95, streetSep: 17, mainW: 5, streetW: 1.6, noise: 0.9, grids: 2, radial: 0.8,
    bw: [5, 11], bd: [6, 11], gap: 0.6, setback: 0.8, rows: 2, minDens: 0.12,
  },
  modern: {
    mainSep: 120, streetSep: 23, mainW: 7, streetW: 2, noise: 0.25, grids: 5, radial: 0.35,
    bw: [8, 20], bd: [8, 18], gap: 2, setback: 2, rows: 2, minDens: 0.1,
  },
};

// ---------------- допоміжне ----------------

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function cellOf(field, x, y) {
  const i = clamp(Math.floor(x / CS), 0, GW - 1);
  const j = clamp(Math.floor(y / CS), 0, GH - 1);
  return field[j * GW + i];
}

function bilinear(field, x, y) {
  const gx = clamp(x / CS - 0.5, 0, GW - 1.001);
  const gy = clamp(y / CS - 0.5, 0, GH - 1.001);
  const i = gx | 0;
  const j = gy | 0;
  const fx = gx - i;
  const fy = gy - j;
  const k = j * GW + i;
  return (field[k] * (1 - fx) + field[k + 1] * fx) * (1 - fy) + (field[k + GW] * (1 - fx) + field[k + GW + 1] * fx) * fy;
}

// Просторовий хеш точок доріг: тег (родина 0/1 уздовж/поперек + рівень·2; 4 — каркас магістралей),
// напрямок дороги в точці (dx, dy) і номер дороги.
class Hash {
  constructor(cell) {
    this.cell = cell;
    this.map = new Map();
  }
  key(i, j) {
    return i * 4096 + j;
  }
  add(x, y, tag, dx = 0, dy = 0, id = -1) {
    const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell));
    let a = this.map.get(k);
    if (!a) this.map.set(k, (a = []));
    a.push(x, y, tag, dx, dy, id);
  }
  // Перший знайдений сусід у радіусі r, для якого test(tag, dx, dy, id) істинний.
  near(x, y, r, test) {
    return this.nearest(x, y, r, test, true) !== null;
  }
  nearest(x, y, r, test, any = false) {
    const c = this.cell;
    const i0 = Math.floor((x - r) / c);
    const i1 = Math.floor((x + r) / c);
    const j0 = Math.floor((y - r) / c);
    const j1 = Math.floor((y + r) / c);
    let best = null;
    let bd = r * r;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const a = this.map.get(this.key(i, j));
        if (!a) continue;
        for (let k = 0; k < a.length; k += 6) {
          const dx = a[k] - x;
          const dy = a[k + 1] - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bd && test(a[k + 2], a[k + 3], a[k + 4], a[k + 5], dx, dy)) {
            if (any) return [a[k], a[k + 1], a[k + 5]];
            bd = d2;
            best = [a[k], a[k + 1], a[k + 5]];
          }
        }
      }
    }
    return best;
  }
}

// Напрямок полілінії в точці i (одиничний вектор).
function dirAt(pts, i) {
  const a = pts[Math.max(0, i - 1)];
  const b = pts[Math.min(pts.length - 1, i + 1)];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
}

// ---------------- генерація ----------------

// Ріки: масив кривих, кожна — масив контрольних точок [x, y].
export function cleanRivers(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const c of v) {
    if (!Array.isArray(c)) continue;
    const pts = c
      .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map((p) => [clamp(Math.round(p[0]), 0, W), clamp(Math.round(p[1]), 0, H)]);
    if (pts.length >= 2) out.push(pts.slice(0, 40));
  }
  return out.slice(0, 6);
}

const toEdge = (p) => {
  const d = [p[0], W - p[0], p[1], H - p[1]];
  const m = Math.min(...d);
  if (m > 60) return p;
  const k = d.indexOf(m);
  return k === 0 ? [0, p[1]] : k === 1 ? [W, p[1]] : k === 2 ? [p[0], 0] : [p[0], H];
};

// Catmull-Rom через контрольні точки, крок ~12 px. Кінець на краю карти виходить за неї.
export function riverPath(ctrl) {
  const c = ctrl.map((p) => [p[0], p[1]]);
  const atEdge = (p) => p[0] <= 4 || p[0] >= W - 4 || p[1] <= 4 || p[1] >= H - 4;
  const ext = (a, b) => {
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    const L = Math.hypot(dx, dy) || 1;
    return [a[0] + (dx / L) * 220, a[1] + (dy / L) * 220];
  };
  if (atEdge(c[0])) c.unshift(ext(c[0], c[1]));
  if (atEdge(c[c.length - 1])) c.push(ext(c[c.length - 1], c[c.length - 2]));
  const out = [];
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[Math.max(0, i - 1)];
    const p1 = c[i];
    const p2 = c[i + 1];
    const p3 = c[Math.min(c.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 12));
    for (let s = 0; s < n; s++) {
      const t = s / n;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(c[c.length - 1]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of out) {
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  }
  out.bb = [x0, y0, x1, y1];
  return out;
}

export function generateCity(opts) {
  const o = { ...CITY_DEFAULTS, ...opts };
  if (!PROFILE[o.type]) o.type = 'modern';
  if (!CITY_WATER.some((w) => w.id === o.water)) o.water = 'river';
  if (!CITY_RINGS.some((w) => w.id === o.ring)) o.ring = 'auto';
  const P = PROFILE[o.type];
  const biome = biomeOf(o.biome).id;
  // Океан: місто на платформах серед води (пристані й пороми — як для островів).
  if (biome === 'ocean') o.water = 'islands';
  const seed = (Number(o.seed) || 1) >>> 0;
  const r = rng(seed);
  const nE = simplex(rng(seed + 1));
  const nW = simplex(rng(seed + 2));
  const nD = simplex(rng(seed + 3));
  const nA = simplex(rng(seed + 4));
  const nP = simplex(rng(seed + 5));
  const r2 = rng(seed + 6); // парки, залізниця, розв'язки, пристані, форми будівель
  const size = clamp(Number(o.size) || 3, 1, 5);
  const dens0 = clamp(Number(o.density) || 0, 0, 100) / 100;
  // Щільність не розширює місто: вона дрібнить будівлі, частішає вулиці й заповнює ділянки.
  const bS = 1.35 - dens0 * 0.7;
  const desert = o.biome === 'desert';
  const SS = P.streetSep * (1.25 - dens0 * 0.45) * (desert ? 0.85 : 1);
  const keepK = (0.6 + dens0 * 0.55) * (desert || o.biome === 'tundra' ? 1.25 : 1);
  const extraRow = dens0 > 0.6 ? 1 : 0;
  const R = (230 + size * 85) * (biome === 'tundra' ? 0.85 : 1);
  const cx = W / 2 + (r() - 0.5) * 120;
  const cy = H / 2 + (r() - 0.5) * 90;
  // Схема магістралей — своя для кожного міста (seed): сітка, одне чи два кільця, дуга,
  // промені від центру, головна вісь; у старого — радіальне, органічне або вздовж головної вулиці.
  const rL = rng(seed + 7);
  const pick = (list) => {
    let x = rL() * list.reduce((t, [, w]) => t + w, 0);
    for (const [id, w] of list) if ((x -= w) < 0) return id;
    return list[0][0];
  };
  const layout = o.type === 'modern'
    ? pick([['grid', 2], ['ring', 2], ['rings', 1.2], ['arc', 1.5], ['spokes', 1.5], ['axis', 1.8]])
    : pick([['radial', 3], ['organic', 3], ['linear', 2]]);
  const LAYOUT = {
    grid: { radial: 0.05, grids: [3, 6] },
    ring: { radial: 0.3, grids: [3, 5] },
    rings: { radial: 0.35, grids: [4, 6] },
    arc: { radial: 0.25, grids: [3, 6] },
    spokes: { radial: 0.7, grids: [2, 4] },
    axis: { radial: 0.1, grids: [2, 4] },
    radial: { radial: 0.8, grids: [1, 2], noise: 0.8 },
    organic: { radial: 0.2, grids: [2, 4], noise: 1.25 },
    linear: { radial: 0.1, grids: [2, 3], noise: 0.7 },
  }[layout];
  const radialK = LAYOUT.radial * (0.8 + rL() * 0.4);
  const gridsN = LAYOUT.grids[0] + Math.floor(rL() * (LAYOUT.grids[1] - LAYOUT.grids[0] + 1));
  const noiseK = LAYOUT.noise ?? P.noise;
  // Обрис міста: витягнутий еліпс під своїм кутом, іноді з районом-супутником.
  const a0 = rL() * Math.PI * 2;
  const stretch = layout === 'linear' || layout === 'axis' ? 1.3 + rL() * 0.5 : 1 + rL() * 0.45;
  const fu = [Math.cos(a0), Math.sin(a0)];
  const footD = (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const u = (dx * fu[0] + dy * fu[1]) / stretch;
    const v = (-dx * fu[1] + dy * fu[0]) * Math.sqrt(stretch);
    return Math.hypot(u, v) / R;
  };
  const lobeA = rL() * Math.PI * 2;
  const lobe = rL() < 0.35 ? { x: cx + Math.cos(lobeA) * R * (0.85 + rL() * 0.25), y: cy + Math.sin(lobeA) * R * (0.85 + rL() * 0.25), r: R * (0.4 + rL() * 0.15) } : null;
  // Радіус обрису в напрямку a (для мурів).
  const footR = (a) => 1 / Math.hypot(Math.cos(a - a0) / stretch, Math.sin(a - a0) * Math.sqrt(stretch));
  const wallK = 0.42 + rL() * 0.16;

  // 0. Біом: оболонки (куполи, соти, платформи), кратери, вулкан, каньйон, просіки.
  const rB = rng(seed + 11);
  const nB = simplex(rng(seed + 12));
  const domes = []; // { x, y, r }
  const craters = []; // [x, y, r]
  const platforms = []; // { x, y, r, n, rot }
  const links = []; // пари платформ, з'єднані мостами
  const clearings = []; // { x, y, r }
  const hexes = []; // { x, y, poly }
  let volcano = null;
  let canyon = null;
  const inMapM = (x, y, m) => x > m && y > m && x < W - m && y < H - m;
  if (biome === 'moon' || biome === 'mars') {
    domes.push({ x: cx, y: cy, r: R * (biome === 'moon' ? 0.42 : 0.38) });
    const nD2 = biome === 'moon' ? 2 + size : 1 + Math.floor(size / 2);
    for (let k = 0; k < 300 && domes.length < nD2 + 1; k++) {
      const a = rB() * Math.PI * 2;
      const d = R * (0.6 + rB() * 0.55);
      const rr = R * (0.15 + rB() * 0.13);
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d;
      if (!inMapM(x, y, rr + 30)) continue;
      if (domes.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + rr + 45)) continue;
      domes.push({ x, y, r: rr });
    }
    const nC = biome === 'moon' ? 14 + size * 3 : 6;
    for (let k = 0; k < 400 && craters.length < nC; k++) {
      const rr = 18 + rB() ** 2 * 110;
      const x = rB() * W;
      const y = rB() * H;
      if (domes.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + rr + 25)) continue;
      if (craters.some((q) => Math.hypot(q[0] - x, q[1] - y) < q[2] + rr)) continue;
      craters.push([x, y, rr]);
    }
  }
  if (biome === 'volcanic') {
    const a = rB() * Math.PI * 2;
    const vx = clamp(cx + Math.cos(a) * R * 1.3, 140, W - 140);
    const vy = clamp(cy + Math.sin(a) * R * 1.3, 140, H - 140);
    volcano = { x: vx, y: vy, r: 130 + size * 10 };
  }
  if (biome === 'canyon') {
    const ph = rB() * 6.28;
    const amp = 40 + rB() * 60;
    const ux = Math.cos(a0);
    const uy = Math.sin(a0);
    const axis = [];
    for (let t = -1500; t <= 1500; t += 12) {
      const w = amp * Math.sin(t / 300 + ph) + 40 * fbm(nB, t * 0.003, 2.1, 3);
      axis.push([cx + ux * t - uy * w, cy + uy * t + ux * w, t]);
    }
    canyon = { axis, half: R * 0.34, ux, uy };
  }
  if (biome === 'ocean') {
    const poly = (n) => (n === 24 ? 24 : n);
    platforms.push({ x: cx, y: cy, r: R * 0.36, n: 6 + 2 * Math.floor(rB() * 2), rot: rB() * 6.28 });
    const nPl = 5 + size * 2;
    for (let k = 0; k < 600 && platforms.length < nPl + 1; k++) {
      const p = platforms[Math.floor(rB() * platforms.length)];
      const a = rB() * Math.PI * 2;
      const rr = R * (0.12 + rB() * 0.12);
      const gap = 30 + rB() * 45;
      const d = p.r + rr + gap;
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      if (!inMapM(x, y, rr + 20)) continue;
      if (platforms.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + rr + 28)) continue;
      const n = [6, 8, 24, 4][Math.floor(rB() * 4)];
      platforms.push({ x, y, r: rr, n: poly(n), rot: rB() * 6.28 });
      links.push([p, platforms[platforms.length - 1]]);
    }
  }
  if (biome === 'jungle') {
    clearings.push({ x: cx, y: cy, r: R * 0.55 });
    for (let k = 0; k < 200 && clearings.length < 3 + size; k++) {
      const a = rB() * Math.PI * 2;
      const d = R * (0.55 + rB() * 0.6);
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d;
      const rr = R * (0.22 + rB() * 0.16);
      if (clearings.some((q) => Math.hypot(q.x - x, q.y - y) < (q.r + rr) * 0.8)) continue;
      clearings.push({ x, y, r: rr });
    }
  }
  // Радіус правильного многокутника (n сторін) у напрямку a.
  const polyR = (pl, a) => (pl.n >= 24 ? pl.r : pl.r * Math.cos(Math.PI / pl.n) / Math.cos((((a - pl.rot) % (2 * Math.PI / pl.n)) + 2 * Math.PI / pl.n) % (2 * Math.PI / pl.n) - Math.PI / pl.n));
  const platformSD = (x, y) => {
    let best = Infinity;
    for (const pl of platforms) {
      const d = Math.hypot(x - pl.x, y - pl.y) - polyR(pl, Math.atan2(y - pl.y, x - pl.x));
      if (d < best) best = d;
    }
    return best;
  };
  const inDome = (x, y, m = 0) => domes.some((q) => Math.hypot(x - q.x, y - q.y) < q.r + m);
  const canyonD = (x, y) => {
    let best = Infinity;
    let along = 0;
    for (let q = 0; q < canyon.axis.length; q += 2) {
      const dd = (canyon.axis[q][0] - x) ** 2 + (canyon.axis[q][1] - y) ** 2;
      if (dd < best) {
        best = dd;
        along = canyon.axis[q][2];
      }
    }
    return [Math.sqrt(best), along];
  };
  const canyonHalf = (x, y) => canyon.half * (1 + 0.25 * fbm(nB, x * 0.004, y * 0.004, 3));
  const clearAt = (x, y) => {
    let v = -1;
    for (const q of clearings) v = Math.max(v, 1 - Math.hypot(x - q.x, y - q.y) / q.r);
    return v + 0.35 * fbm(nB, x * 0.008, y * 0.008, 3);
  };
  // Рельєф біому: кратери, конус вулкана, стіни каньйону.
  const bElev = (x, y) => {
    let e = 0;
    for (const [qx, qy, qr] of craters) {
      const d = Math.hypot(x - qx, y - qy) / qr;
      if (d < 1) e -= 0.7 * (1 - d * d);
      else if (d < 1.35) e += 0.35 * Math.sin(((d - 1) / 0.35) * Math.PI);
    }
    if (volcano) {
      const d = Math.hypot(x - volcano.x, y - volcano.y) / volcano.r;
      if (d < 0.3) e += 1.4 - (0.3 - d) * 3;
      else if (d < 1.6) e += 1.4 * Math.exp(-((d - 0.3) ** 2) * 2.2);
    }
    if (canyon) {
      const [d] = canyonD(x, y);
      e += 1.2 * clamp((d - canyonHalf(x, y)) / 45, 0, 1);
    }
    return e;
  };

  // 1. Рельєф і вода. wet > 0 — вода (значення — «глибина» для плавного берега).
  const elev = new Float32Array(GW * GH);
  const wet = new Float32Array(GW * GH);
  const coastAng = r() * Math.PI * 2;
  const cdx = Math.cos(coastAng);
  const cdy = Math.sin(coastAng);
  let river = null;
  let riverW = 0;
  let riverCtrl = null;
  let riverLines = [];
  if (o.water === 'river') {
    const ang = (r() - 0.5) * 1.4 + (r() < 0.5 ? 0 : Math.PI / 2);
    const off = (r() - 0.5) * R * 0.5;
    const ph = r() * 6.28;
    const amp = 50 + r() * 80;
    riverW = 40 + size * 8;
    const user = cleanRivers(o.rivers);
    if (user) {
      riverCtrl = user;
    } else {
      // Авторіка: меандр, зведений до контрольних точок у межах карти.
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const raw = [];
      for (let t = -1300; t <= 1300; t += 12) {
        const w = off + amp * Math.sin(t / 260 + ph) + 30 * fbm(nW, t * 0.004, 7.3, 3);
        raw.push([cx + ux * t - uy * w, cy + uy * t + ux * w]);
      }
      const inMap = (p) => p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H;
      const vis = raw.filter(inMap);
      const ctrl = [];
      for (let q = 0; q < vis.length; q += 14) ctrl.push(vis[q]);
      if (vis.length && ctrl[ctrl.length - 1] !== vis[vis.length - 1]) ctrl.push(vis[vis.length - 1]);
      if (ctrl.length >= 2) {
        ctrl[0] = toEdge(ctrl[0]);
        ctrl[ctrl.length - 1] = toEdge(ctrl[ctrl.length - 1]);
      }
      riverCtrl = ctrl.length >= 2 ? [ctrl.map((p) => [Math.round(p[0]), Math.round(p[1])])] : [];
    }
  } else {
    // Інші типи води: ріки лише ті, що ГМ додав вручну.
    riverW = 40 + size * 8;
    riverCtrl = cleanRivers(o.rivers) || [];
  }
  // Вулкан: потік лави від кратера через карту. Каньйон: ріка по дну.
  if (o.water === 'river' && !cleanRivers(o.rivers)) {
    if (volcano) {
      const ang = Math.atan2(cy - volcano.y, cx - volcano.x) + (rB() < 0.5 ? 0.45 : -0.45);
      const ctrl = [[volcano.x, volcano.y]];
      let [x, y] = [volcano.x, volcano.y];
      for (let k = 1; k < 30; k++) {
        const a = ang + 0.35 * fbm(nB, k * 0.4, 3.3, 2);
        x += Math.cos(a) * 140;
        y += Math.sin(a) * 140;
        if (!inMapM(x, y, 0)) {
          ctrl.push(toEdge([clamp(x, 0, W), clamp(y, 0, H)]));
          break;
        }
        ctrl.push([x, y]);
      }
      riverCtrl = [ctrl.map((q) => [Math.round(q[0]), Math.round(q[1])])];
    } else if (canyon) {
      const vis = canyon.axis.filter((q) => inMapM(q[0], q[1], 0));
      const ctrl = [];
      for (let q = 0; q < vis.length; q += 14) ctrl.push([vis[q][0], vis[q][1]]);
      if (vis.length) ctrl.push([vis[vis.length - 1][0], vis[vis.length - 1][1]]);
      if (ctrl.length >= 2) {
        ctrl[0] = toEdge(ctrl[0]);
        ctrl[ctrl.length - 1] = toEdge(ctrl[ctrl.length - 1]);
        riverCtrl = [ctrl.map((q) => [Math.round(q[0]), Math.round(q[1])])];
      }
    }
  }
  if (biome === 'ocean') riverCtrl = [];
  if (biome === 'canyon' || biome === 'volcanic') riverW = 26 + size * 5;
  riverLines = riverCtrl.map((c) => riverPath(c));
  river = riverLines[0] || null;
  const sea = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
      const x = (i + 0.5) * CS;
      const y = (j + 0.5) * CS;
      const k = j * GW + i;
      elev[k] = fbm(nE, x * 0.0012, y * 0.0012, 4) + bElev(x, y);
      const d = Math.hypot(x - cx, y - cy) / R;
      let w = -1;
      if (o.water === 'coast') {
        const s = ((x - cx) * cdx + (y - cy) * cdy) / R;
        w = s - 0.55 + 0.45 * fbm(nW, x * 0.003, y * 0.003, 5);
      } else if (o.water === 'islands') {
        w = 0.05 - (fbm(nW, x * 0.0028, y * 0.0028, 5) + 0.55 * (1 - d * 0.9));
      }
      if (biome === 'ocean') w = platformSD(x, y) / 40;
      if (w > 0 && biome !== 'ocean') sea[k] = 1;
      if (riverLines.length) {
        let best = Infinity;
        for (const ln of riverLines) {
          const bb = ln.bb;
          if (x < bb[0] - 140 || x > bb[2] + 140 || y < bb[1] - 140 || y > bb[3] + 140) continue;
          for (let q = 0; q < ln.length; q += biome === 'volcanic' || biome === 'canyon' ? 1 : 2) {
            const dx = ln[q][0] - x;
            const dy = ln[q][1] - y;
            const dd = dx * dx + dy * dy;
            if (dd < best) best = dd;
          }
        }
        if (best < Infinity) {
          const half = riverW / 2 * (1 + 0.35 * fbm(nW, x * 0.006, y * 0.006, 2));
          w = Math.max(w, (half - Math.sqrt(best)) / 40);
        }
      }
      wet[k] = w;
    }
  }
  const isWet = (x, y) => bilinear(wet, x, y) > 0;
  // Море (узбережжя, острови) мостами не перетинається, ріка — так.
  const isSea = (x, y) => sea[clamp(Math.floor(y / CS), 0, GH - 1) * GW + clamp(Math.floor(x / CS), 0, GW - 1)] === 1;

  // 2. Щільність.
  const dens = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
      const x = (i + 0.5) * CS;
      const y = (j + 0.5) * CS;
      const k = j * GW + i;
      if (wet[k] > 0) continue;
      let d = footD(x, y);
      if (lobe) d = Math.min(d, (Math.hypot(x - lobe.x, y - lobe.y) / lobe.r) * 0.55 + 0.25);
      if (canyon) d = Math.abs(canyonD(x, y)[1]) / (R * 1.6);
      let v = 1.15 - d * 1.02 + 0.35 * fbm(nD, x * 0.004, y * 0.004, 4);
      if (domes.length) {
        let dv = 0;
        for (const q of domes) {
          const t = Math.hypot(x - q.x, y - q.y) / q.r;
          if (t < 1) dv = Math.max(dv, 1.05 - t * 0.45 + 0.2 * fbm(nD, x * 0.01, y * 0.01, 2));
        }
        v = biome === 'moon' ? dv : Math.max(dv, v * 0.4);
      }
      if (canyon) v *= clamp((canyonHalf(x, y) - canyonD(x, y)[0]) / 25, 0, 1);
      if (biome === 'ocean') v = Math.max(v, 0.5);
      if (biome === 'toxic' && v < 0.3) v = 0;
      dens[k] = clamp(v, 0, 1);
    }
  }
  // Токсичний світ: герметичні шестикутні сектори там, де місто щільне.
  const hexS = R * 0.24;
  const hexAt = (x, y) => {
    // Найближчий центр шестикутної сітки (гострі кути вгору).
    const qx = x - cx;
    const qy = y - cy;
    const q = ((Math.sqrt(3) / 3) * qx - qy / 3) / hexS;
    const rr = ((2 / 3) * qy) / hexS;
    let rx = Math.round(q);
    let ry = Math.round(rr);
    const rz = Math.round(-q - rr);
    const dx = Math.abs(rx - q);
    const dy = Math.abs(ry - rr);
    const dz = Math.abs(rz + q + rr);
    if (dx > dy && dx > dz) rx = -ry - rz;
    else if (dy > dz) ry = -rx - rz;
    return [rx, ry, cx + hexS * Math.sqrt(3) * (rx + ry / 2), cy + hexS * 1.5 * ry];
  };
  const hexInset = (x, y, h) => {
    // Відстань до межі шестикутника (додатна — всередині).
    const dx = Math.abs(x - h[2]);
    const dy = Math.abs(y - h[3]);
    const ap = (hexS * Math.sqrt(3)) / 2;
    return Math.min(ap - dx, ap - (dx * 0.5 + dy * (Math.sqrt(3) / 2)));
  };
  const hexOn = new Set();
  if (biome === 'toxic') {
    for (let j = -8; j <= 8; j++) {
      for (let i = -10; i <= 10; i++) {
        const hx = cx + hexS * Math.sqrt(3) * (i + j / 2);
        const hy = cy + hexS * 1.5 * j;
        if (!inMapM(hx, hy, hexS * 0.5)) continue;
        if (bilinear(dens, hx, hy) < 0.35 || bilinear(wet, hx, hy) > 0) continue;
        hexOn.add(`${i},${j}`);
        const poly = [];
        for (let k = 0; k < 6; k++) {
          const a = Math.PI / 6 + (k / 6) * Math.PI * 2;
          poly.push([hx + Math.cos(a) * hexS, hy + Math.sin(a) * hexS]);
        }
        hexes.push({ x: hx, y: hy, poly });
      }
    }
    for (let j = 0; j < GH; j++) {
      for (let i = 0; i < GW; i++) {
        const h = hexAt((i + 0.5) * CS, (j + 0.5) * CS);
        if (!hexOn.has(`${h[0]},${h[1]}`)) dens[j * GW + i] = 0;
      }
    }
  }
  const densAt = (x, y) => bilinear(dens, x, y);

  // Тундра: вигнуті стіни від вітру з навітряного боку, уступами.
  const windWalls = [];
  const windGrid = new Uint8Array(GW * GH);
  if (biome === 'tundra') {
    const wa = rB() * Math.PI * 2;
    for (const [k, span, segs] of [[0.6, 1.1, 5], [0.98, 1.5, 7]]) {
      for (let sgi = 0; sgi < segs; sgi++) {
        const t0 = -span + (sgi / segs) * span * 2 + 0.04;
        const t1 = t0 + (span * 2) / segs - 0.08;
        const line = [];
        for (let t = t0; t <= t1; t += 0.02) {
          const a = wa + t;
          const rr = R * k * footR(a) * (1 + 0.05 * Math.sin(t * 7)) + (sgi % 2 ? 10 : -10);
          line.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
        }
        windWalls.push(line);
      }
    }
    for (const line of windWalls) {
      for (const [x, y] of line) {
        const i0 = Math.floor(x / CS);
        const j0 = Math.floor(y / CS);
        for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = i0 - 2; i <= i0 + 2; i++) if (i >= 0 && j >= 0 && i < GW && j < GH) windGrid[j * GW + i] = 1;
      }
    }
  }
  const windAt = (x, y) => windGrid[clamp(Math.floor(y / CS), 0, GH - 1) * GW + clamp(Math.floor(x / CS), 0, GW - 1)] === 1;
  // Де можна прокладати дороги й ставити будівлі.
  const roadOk = (x, y) => (biome !== 'moon' || inDome(x, y, -3)) && (!canyon || canyonD(x, y)[0] < canyonHalf(x, y) - 6);
  const buildOk = (x, y) => {
    if (!roadOk(x, y)) return false;
    if (biome === 'mars' && !inDome(x, y, -4) && inDome(x, y, 8)) return false;
    if (biome === 'moon' && !inDome(x, y, -6)) return false;
    if (biome === 'ocean' && platformSD(x, y) > -5) return false;
    if (biome === 'toxic') {
      const h = hexAt(x, y);
      return hexOn.has(`${h[0]},${h[1]}`) && hexInset(x, y, h) > 7;
    }
    return true;
  };
  // Точки, з яких починаються вулиці (куполи, платформи, просіки, соти).
  const hubs = [...domes, ...platforms, ...clearings, ...hexes].map((q) => [q.x, q.y]);

  // 3. Поле напрямків: центри «сіток» районів з власним кутом.
  const grids = [];
  const baseAng = r() * Math.PI;
  for (let k = 0; k < gridsN; k++) {
    const a = r() * Math.PI * 2;
    const d = k === 0 ? 0 : R * (0.35 + r() * 0.6);
    grids.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, ang: baseAng + (k === 0 ? 0 : (r() - 0.5) * 1.4), s: R * (0.35 + r() * 0.25) });
  }
  const angAt = (x, y) => {
    let sx = 0;
    let sy = 0;
    for (const g of grids) {
      const dx = x - g.x;
      const dy = y - g.y;
      const w = Math.exp(-(dx * dx + dy * dy) / (g.s * g.s));
      sx += Math.cos(2 * g.ang) * w;
      sy += Math.sin(2 * g.ang) * w;
    }
    // Радіальне поле навколо центру (кільця й промені).
    const dx = x - cx;
    const dy = y - cy;
    const dr = Math.hypot(dx, dy) / R;
    const wr = radialK * Math.exp(-dr * dr * 2.2);
    const ar = Math.atan2(dy, dx);
    sx += Math.cos(2 * ar) * wr;
    sy += Math.sin(2 * ar) * wr;
    // Уздовж берега.
    const g1 = bilinear(wet, x + 8, y) - bilinear(wet, x - 8, y);
    const g2 = bilinear(wet, x, y + 8) - bilinear(wet, x, y - 8);
    const gl = Math.hypot(g1, g2);
    if (gl > 1e-4) {
      const near = Math.exp(-Math.max(0, -bilinear(wet, x, y)) * 4);
      const ac = Math.atan2(g2, g1) + Math.PI / 2;
      sx += Math.cos(2 * ac) * near * 1.2;
      sy += Math.sin(2 * ac) * near * 1.2;
    }
    if (sx === 0 && sy === 0) sx = 1;
    return Math.atan2(sy, sx) / 2 + noiseK * fbm(nA, x * 0.003, y * 0.003, 3);
  };

  // Космопорти (0–2): прямокутники на суші біля краю міста, повернуті за полем напрямків,
  // далеко один від одного.
  const ports = [];
  const nPorts = o.type === 'modern' ? clamp(Math.round(Number(o.port) || 0), 0, MAX_PORTS) : 0;
  for (let n = 0; n < nPorts; n++) {
    let port = null;
    for (let k = 0; k < 120 && !port; k++) {
      const a = r() * Math.PI * 2;
      const d = R * (k < 40 ? 0.7 + r() * 0.35 : 0.2 + r() * 0.9);
      const px = cx + Math.cos(a) * d;
      const py = cy + Math.sin(a) * d;
      const ang = angAt(px, py);
      const sc = k < 80 ? 1 : 0.7;
      const pw = (150 + size * 18) * sc;
      const ph = (110 + size * 14) * sc;
      if (ports.some((q) => Math.hypot(q.x - px, q.y - py) < (q.w + pw) * (k < 80 ? 1.2 : 0.75))) continue;
      if (inDome(px, py, Math.max(pw, ph) * 0.6 + 20)) continue;
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [px + ux * s * pw / 2 - uy * t * ph / 2, py + uy * s * pw / 2 + ux * t * ph / 2]);
      if (poly.some((q) => q[0] < 30 || q[1] < 30 || q[0] > W - 30 || q[1] > H - 30)) continue;
      let dry = true;
      for (let s = -1; s <= 1 && dry; s += 0.25) for (let t = -1; t <= 1 && dry; t += 0.25) if (isWet(px + ux * s * pw / 2 - uy * t * ph / 2, py + uy * s * pw / 2 + ux * t * ph / 2)) dry = false;
      if (dry) port = { x: px, y: py, ux, uy, w: pw, h: ph, poly };
    }
    if (port) ports.push(port);
  }
  const inPort = (x, y, m = 0) => ports.some((port) => {
    const dx = x - port.x;
    const dy = y - port.y;
    return Math.abs(dx * port.ux + dy * port.uy) < port.w / 2 + m && Math.abs(-dx * port.uy + dy * port.ux) < port.h / 2 + m;
  });

  // Тунелі: мінімальне дерево між куполами й космопортами (від краю до краю).
  const tunnels = [];
  {
    const nodes = [...domes.map((q) => ({ x: q.x, y: q.y, r: q.r })), ...(domes.length ? ports.map((q) => ({ x: q.x, y: q.y, r: Math.min(q.w, q.h) / 2 })) : [])];
    const inTree = nodes.map((_, i) => i === 0);
    for (let n = 1; n < nodes.length; n++) {
      let best = null;
      nodes.forEach((a, i) => {
        if (!inTree[i]) return;
        nodes.forEach((b, j) => {
          if (inTree[j]) return;
          const d = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
          if (!best || d < best.d) best = { d, i, j };
        });
      });
      if (!best) break;
      inTree[best.j] = true;
      const a = nodes[best.i];
      const b = nodes[best.j];
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / L;
      const uy = (b.y - a.y) / L;
      tunnels.push([[a.x + ux * (a.r - 6), a.y + uy * (a.r - 6)], [b.x - ux * (b.r - 6), b.y - uy * (b.r - 6)]]);
    }
  }

  // Площа в центрі.
  const plazaR = o.type === 'old' ? 22 + size * 3 : 30 + size * 4;
  let plaza = { x: cx, y: cy };
  // Площа — там, де навколо суша.
  const dryAround = (x, y, rad) => {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      if (isWet(x + Math.cos(a) * rad, y + Math.sin(a) * rad)) return false;
    }
    return !isWet(x, y);
  };
  for (let k = 0; k < 60 && !dryAround(plaza.x, plaza.y, plazaR + 12); k++) {
    const f = 0.3 + (k / 60) * 0.7;
    plaza = { x: cx + (r() - 0.5) * R * f, y: cy + (r() - 0.5) * R * f };
  }
  const inPlaza = (x, y, m = 0) => Math.hypot(x - plaza.x, y - plaza.y) < plazaR + m;

  // Мури старого міста: замкнене кільце навколо центру.
  let wall = null;
  if (o.type === 'old' && o.walls && !['moon', 'mars', 'ocean', 'toxic', 'canyon'].includes(biome)) {
    wall = [];
    const n = 90;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = R * wallK * footR(a) * (1 + 0.16 * fbm(nP, Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3 + 5, 3));
      wall.push([plaza.x + Math.cos(a) * rr, plaza.y + Math.sin(a) * rr]);
    }
  }

  // Великі парки: плями неправильної форми; вулиці їх оминають, головні дороги проходять крізь.
  const zones = [];
  const zoneR = (z, a) => z.r * (1 + 0.18 * Math.sin(3 * a + z.ph) + 0.1 * Math.sin(5 * a + z.ph2));
  const nZones = (o.type === 'old' ? 1 : 1 + Math.floor(size / 2)) + (biome === 'desert' ? 1 : 0) - (biome === 'moon' || biome === 'toxic' ? 1 : 0);
  for (let k = 0; zones.length < nZones && k < 80; k++) {
    const a = r2() * Math.PI * 2;
    const d = R * (0.25 + r2() * 0.55);
    const x = plaza.x + Math.cos(a) * d;
    const y = plaza.y + Math.sin(a) * d;
    const rad = (26 + size * 8) * (0.8 + r2() * 0.5) * (o.type === 'old' ? 0.75 : 1);
    if (x < rad || y < rad || x > W - rad || y > H - rad) continue;
    if (isWet(x, y) || densAt(x, y) < 0.3 || inPort(x, y, rad + 10) || inPlaza(x, y, rad + 20)) continue;
    if (!buildOk(x, y) || (domes.length && !inDome(x, y, -rad * 1.3))) continue;
    if (zones.some((z) => Math.hypot(z.x - x, z.y - y) < z.r + rad + 40)) continue;
    if (wall && wall.some((q) => Math.hypot(q[0] - x, q[1] - y) < rad + 10)) continue;
    const z = { x, y, r: rad, ph: r2() * 6.28, ph2: r2() * 6.28 };
    // Увесь парк — на суші.
    let dry = true;
    for (let q = 0; q < 24 && dry; q++) {
      const a2 = (q / 24) * Math.PI * 2;
      for (const f of [0.5, 1.15]) if (isWet(x + Math.cos(a2) * zoneR(z, a2) * f, y + Math.sin(a2) * zoneR(z, a2) * f)) dry = false;
    }
    if (dry) zones.push(z);
  }
  // Радіус парку — від 0.72r до 1.28r: далі за межею точно поза, ближче — точно всередині.
  const inZone = (x, y, m = 0) => zones.some((z) => {
    const dx = x - z.x;
    const dy = y - z.y;
    const d2 = dx * dx + dy * dy;
    const hi = z.r * 1.28 + m;
    if (d2 > hi * hi) return false;
    const lo = z.r * 0.72 + m;
    if (lo > 0 && d2 < lo * lo) return true;
    return Math.sqrt(d2) < zoneR(z, Math.atan2(dy, dx)) + m;
  });

  // Райони: клітини Вороного з викривленими межами; тип — автоматично за відстанню від центру
  // й випадково, або як задав ГМ (o.districts: [{ x, y, t }] — центр району й тип).
  const rD = rng(seed + 8);
  const nW2 = simplex(rng(seed + 9));
  const seeds = [];
  {
    const S = R * (o.type === 'old' ? 0.27 : 0.3);
    for (let gy = S / 2; gy < H; gy += S) {
      for (let gx = S / 2; gx < W; gx += S) {
        const x = gx + (rD() - 0.5) * S * 0.8;
        const y = gy + (rD() - 0.5) * S * 0.8;
        if (x < 0 || y < 0 || x >= W || y >= H || isWet(x, y) || densAt(x, y) < 0.06) continue;
        seeds.push({ x, y });
      }
    }
  }
  const indAng = rD() * Math.PI * 2;
  const inSector = (x, y) => {
    let da = Math.abs(Math.atan2(y - cy, x - cx) - indAng);
    if (da > Math.PI) da = 2 * Math.PI - da;
    return da < 0.6;
  };
  const allowed = (t) => DIST[t] && (o.type === 'modern' || CITY_DISTRICTS.find((d) => d.id === t).old);
  for (const sd of seeds) {
    const dd = densAt(sd.x, sd.y);
    const dc = Math.hypot(sd.x - plaza.x, sd.y - plaza.y) / R;
    const x = rD();
    let t;
    if (o.type === 'modern') {
      if (dc < 0.3) t = 'cbd';
      else if (inSector(sd.x, sd.y) && dc > 0.4) t = 'industry';
      else if (dd < 0.3) t = dd < 0.2 && x < 0.35 ? 'forest' : 'suburb';
      else if (x < 0.1) t = 'park';
      else t = x < 0.55 + (0.7 - dd) * 0.5 ? 'blocks' : 'residential';
    } else {
      const inWall = wall && dc < wallK * 1.05;
      if (inWall || dd > 0.55) t = x < 0.07 ? 'park' : 'residential';
      else if (dd < 0.3) t = x < 0.3 ? 'forest' : x < 0.42 ? 'industry' : 'suburb';
      else t = x < 0.15 ? 'industry' : x < 0.5 ? 'suburb' : 'residential';
    }
    sd.auto = t;
  }
  // Біом змінює автоматичні типи районів.
  const BIOME_SWAP = {
    moon: { forest: 'park', suburb: 'residential' },
    mars: { forest: 'industry' },
    desert: { forest: 'suburb', park: 'residential' },
    toxic: { forest: 'industry', suburb: 'blocks' },
    ocean: { forest: 'park', industry: 'residential' },
    volcanic: { forest: 'industry' },
  }[biome] || {};
  for (const sd of seeds) {
    let t = BIOME_SWAP[sd.auto] || sd.auto;
    if (biome === 'jungle' && clearAt(sd.x, sd.y) < 0.05) t = 'forest';
    if (biome === 'mars' && !inDome(sd.x, sd.y) && t !== 'industry') t = rD() < 0.6 ? 'industry' : 'suburb';
    sd.auto = allowed(t) ? t : 'residential';
  }
  for (const sd of seeds) sd.type = sd.auto;
  if (Array.isArray(o.districts)) {
    for (const ov of o.districts) {
      if (!ov || !allowed(ov.t)) continue;
      let best = null;
      let bd = (R * 0.15) ** 2;
      for (const sd of seeds) {
        const d = (sd.x - ov.x) ** 2 + (sd.y - ov.y) ** 2;
        if (d < bd) {
          bd = d;
          best = sd;
        }
      }
      if (best) best.type = ov.t;
    }
  }
  const dGrid = new Int16Array(DGW * DGH).fill(-1);
  for (let j = 0; j < DGH; j++) {
    for (let i = 0; i < DGW; i++) {
      const x = (i + 0.5) * DG;
      const y = (j + 0.5) * DG;
      const wx = x + 30 * fbm(nW2, x * 0.008, y * 0.008, 3);
      const wy = y + 30 * fbm(nW2, x * 0.008 + 7, y * 0.008, 3);
      let best = -1;
      let bd = Infinity;
      seeds.forEach((sd, k) => {
        const d = (sd.x - wx) ** 2 + (sd.y - wy) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      });
      dGrid[j * DGW + i] = best;
    }
  }
  const typeAt = (x, y) => {
    const k = dGrid[clamp(Math.floor(y / DG), 0, DGH - 1) * DGW + clamp(Math.floor(x / DG), 0, DGW - 1)];
    return k < 0 ? 'residential' : seeds[k].type;
  };
  const greenAt = (x, y) => !!DIST[typeAt(x, y)].green;

  // 4. Дороги.
  const hash = new Hash(16);
  const roads = []; // { pts, level, fam }
  const STEP = 4;
  // Мости: не ближче за minBridge один від одного.
  const bridgeAt = [];
  const minBridge = biome === 'ocean' ? 30 : R * 0.3;
  const bridgeNear = (x, y) => bridgeAt.some((q) => Math.hypot(q[0] - x, q[1] - y) < minBridge);
  // Паралельна дорога поруч (|cos| > 0.9) — нова дорога тут не потрібна.
  const parallelNear = (x, y, dx, dy, r, tags) => hash.near(x, y, r, (t, ex, ey) => tags(t) && Math.abs(ex * dx + ey * dy) > 0.9);

  const trace = (sx, sy, fam, level, sep) => {
    const out = [];
    for (const dirSign of [1, -1]) {
      let x = sx;
      let y = sy;
      let a = angAt(x, y) + (fam ? Math.PI / 2 : 0);
      let dx = Math.cos(a) * dirSign;
      let dy = Math.sin(a) * dirSign;
      const pts = [];
      let wetRun = 0;
      let wetFrom = null;
      for (let n = 0; n < 900; n++) {
        // Над водою — прямо (міст), без повороту за полем.
        a = wetRun ? Math.atan2(dy, dx) : angAt(x, y) + (fam ? Math.PI / 2 : 0);
        let nx = Math.cos(a);
        let ny = Math.sin(a);
        if (nx * dx + ny * dy < 0) {
          nx = -nx;
          ny = -ny;
        }
        // Плавний поворот (не різкіше за ~25° на крок).
        dx = dx * 0.55 + nx * 0.45;
        dy = dy * 0.55 + ny * 0.45;
        const L = Math.hypot(dx, dy) || 1;
        dx /= L;
        dy /= L;
        x += dx * STEP;
        y += dy * STEP;
        if (x < -20 || y < -20 || x > W + 20 || y > H + 20) break;
        const sepHere = sep * (1 + (1 - densAt(x, y)) * 1.2) * (level ? DIST[typeAt(x, y)].sep || 1 : 1);
        if (level === 1 && densAt(x, y) < P.minDens) break;
        if (level === 1 && greenAt(x, y)) break;
        if (level === 0 && densAt(x, y) < 0.02 && !isWet(x, y)) break;
        if (inPort(x, y, 6) || inPlaza(x, y, level ? 2 : -plazaR * 0.4)) break;
        if (level === 1 && inZone(x, y, 3)) break;
        if (!roadOk(x, y) || (level === 1 && windAt(x, y))) break;
        if (isWet(x, y)) {
          if (!wetRun && (level === 1 || bridgeNear(x, y))) break;
          if (!wetRun) wetFrom = [x, y];
          wetRun += STEP;
          if (level === 1 || isSea(x, y) || wetRun > riverW * 1.8) break;
        } else {
          if (wetRun && wetFrom) bridgeAt.push([(wetFrom[0] + x) / 2, (wetFrom[1] + y) / 2]);
          wetRun = 0;
        }
        if (hash.near(x, y, sepHere * 0.5, (t) => t === fam + level * 2)) break;
        // Не дублювати сусідню паралельну дорогу.
        if (level === 0 && parallelNear(x, y, dx, dy, P.mainSep * 0.4, (t) => t === 0 || t === 1 || t === 4)) break;
        if (level === 1 && parallelNear(x, y, dx, dy, SS * 0.45, () => true)) break;
        pts.push([x, y]);
      }
      // Обрізаємо хвіст у воді (міст, що нікуди не веде).
      while (pts.length && isWet(pts[pts.length - 1][0], pts[pts.length - 1][1])) pts.pop();
      if (dirSign === 1) out.push(...pts.reverse());
      else out.push(...pts);
      if (dirSign === 1) out.push([sx, sy]);
    }
    return out;
  };

  const addRoad = (pts, fam, level) => {
    const tag = fam === 2 ? 4 : fam + level * 2;
    pts.forEach((q, i) => {
      const [dx, dy] = dirAt(pts, i);
      hash.add(q[0], q[1], tag, dx, dy);
    });
    roads.push({ pts, level, fam });
  };

  // Каркас магістралей за схемою міста. Лінія рветься на воді (крім мосту через ріку),
  // біля космопорту й за краєм мапи.
  const addSkeleton = (line) => {
    let cur = [];
    let wetFrom = null;
    let wetLen = 0;
    const flush = () => {
      while (cur.length && isWet(cur[cur.length - 1][0], cur[cur.length - 1][1])) cur.pop();
      if (cur.length > 6) addRoad(cur, 2, 0);
      cur = [];
    };
    for (const [x, y] of line) {
      const out = x < -10 || y < -10 || x > W + 10 || y > H + 10;
      const wet = !out && isWet(x, y);
      if (out || inPort(x, y, 8) || inPlaza(x, y, -plazaR * 0.3) || (wet && isSea(x, y)) || !roadOk(x, y)) {
        flush();
        continue;
      }
      // Не починати дорогу у воді й не тягнути міст довше за ширину ріки.
      if (biome === 'ocean' && wet && !cur.length) continue;
      wetLen = wet ? wetLen + STEP : 0;
      if (biome === 'ocean' && wet && wetLen > riverW * 1.8) {
        flush();
        wetFrom = null;
        continue;
      }
      if (wet && !wetFrom) {
        if (bridgeNear(x, y)) {
          flush();
          continue;
        }
        wetFrom = [x, y];
      }
      if (!wet && wetFrom) {
        bridgeAt.push([(wetFrom[0] + x) / 2, (wetFrom[1] + y) / 2]);
        wetFrom = null;
      }
      cur.push([x, y]);
    }
    flush();
  };
  // Кільце навколо площі; follow — за обрисом міста (кільце навколо всього міста).
  const ringLine = (k, a0 = 0, span = Math.PI * 2, follow = false) => {
    const pts = [];
    const ex = follow ? 1 : 0.85 + rL() * 0.3;
    const ph = rL() * 9;
    const n = Math.ceil((span * R * k * (follow ? 1.4 : 1)) / STEP);
    for (let q = 0; q <= n; q++) {
      const a = a0 + (q / n) * span;
      const rr = R * k * (follow ? footR(a) : 1) * (1 + 0.12 * fbm(nP, Math.cos(a) * 1.5 + ph, Math.sin(a) * 1.5, 3));
      pts.push([(follow ? cx : plaza.x) + Math.cos(a) * rr * ex, (follow ? cy : plaza.y) + Math.sin(a) * rr / ex]);
    }
    return pts;
  };
  // Майже пряма лінія від точки (x, y) під кутом ang на довжину len, з легким вигином.
  const straightLine = (x, y, ang, len) => {
    const pts = [];
    const ph = rL() * 50;
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    for (let t = 0; t <= len; t += STEP) {
      const w = 25 * fbm(nA, t * 0.003 + ph, 1.3, 2);
      pts.push([x + ux * t - uy * w, y + uy * t + ux * w]);
    }
    return pts;
  };
  // Кільця: ВИПАДКОВО — за схемою міста, інакше — як обрано (НЕМАЄ, НАВКОЛО ЦЕНТРУ, НАВКОЛО МІСТА, ОБИДВА).
  let ringC = false;
  let ringO = false;
  if (o.ring === 'auto') {
    ringC = layout === 'ring' || layout === 'rings' || (layout !== 'arc' && rL() < 0.2);
    ringO = (layout === 'rings' && size >= 2) || (layout !== 'arc' && layout !== 'ring' && rL() < 0.2);
    if (layout === 'arc') addSkeleton(ringLine(0.4 + rL() * 0.35, a0, Math.PI * (0.7 + rL() * 0.6)));
  } else {
    ringC = o.ring === 'center' || o.ring === 'both';
    ringO = o.ring === 'city' || o.ring === 'both';
  }
  if (ringC) addSkeleton(ringLine(layout === 'ring' ? 0.45 + rL() * 0.3 : 0.32 + rL() * 0.12));
  if (ringO) addSkeleton(ringLine(0.78 + rL() * 0.12, 0, Math.PI * 2, true));
  if (layout === 'spokes' || (layout === 'radial' && rL() < 0.6)) {
    const n = 4 + Math.floor(rL() * 4);
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2 + (rL() - 0.5) * 0.4;
      addSkeleton(straightLine(plaza.x + Math.cos(a) * plazaR, plaza.y + Math.sin(a) * plazaR, a, R * (0.9 + rL() * 0.3)));
    }
  }
  if (layout === 'axis' || layout === 'linear') {
    const n = layout === 'axis' && rL() < 0.5 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const a = (n === 2 && k === 1 ? a0 + Math.PI / 2 + (rL() - 0.5) * 0.5 : a0);
      // Вісь повз центр, а не крізь площу.
      const off = plazaR * 1.6 * (rL() < 0.5 ? 1 : -1);
      const sx = plaza.x - Math.sin(a) * off - Math.cos(a) * R * 1.3;
      const sy = plaza.y + Math.cos(a) * off - Math.sin(a) * R * 1.3;
      addSkeleton(straightLine(sx, sy, a, R * 2.6));
    }
  }

  const runLevel = (level, sep) => {
    const queue = [];
    // Насіння: центр і кілька точок навколо.
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const d = k === 0 ? plazaR + 6 : R * 0.3 * r();
      queue.push([plaza.x + Math.cos(a) * d, plaza.y + Math.sin(a) * d, k % 2]);
    }
    for (const [hx, hy] of hubs) queue.push([hx + 3, hy + 3, 0], [hx - 3, hy - 3, 1]);
    for (const rd of roads) {
      for (let q = 0; q < rd.pts.length; q += Math.max(1, Math.round(sep / STEP))) queue.push([rd.pts[q][0], rd.pts[q][1], rd.fam === 0 ? 1 : 0]);
    }
    let guard = 0;
    while (queue.length && guard++ < 6000) {
      const [x, y, fam] = queue.shift();
      if (x < 0 || y < 0 || x > W || y > H || isWet(x, y) || inPort(x, y, 4) || inPlaza(x, y, 2)) continue;
      if (level === 1 && (inZone(x, y, 4) || greenAt(x, y))) continue;
      const dd = densAt(x, y);
      if (dd < (level ? P.minDens : 0.05)) continue;
      const sepHere = sep * (1 + (1 - dd) * 1.2) * (level ? DIST[typeAt(x, y)].sep || 1 : 1);
      if (hash.near(x, y, sepHere * 0.9, (t) => t === fam + level * 2)) continue;
      const pts = trace(x, y, fam, level, sep);
      if (pts.length * STEP < (level ? sep * 0.8 : sep)) continue;
      addRoad(pts, fam, level);
      const every = Math.max(1, Math.round(sepHere / STEP));
      for (let q = 0; q < pts.length; q += every) {
        const [px, py] = pts[q];
        const q2 = pts[Math.min(pts.length - 1, q + 1)];
        const q1 = pts[Math.max(0, q - 1)];
        let tx = q2[0] - q1[0];
        let ty = q2[1] - q1[1];
        const L = Math.hypot(tx, ty) || 1;
        tx /= L;
        ty /= L;
        queue.push([px - ty * sepHere, py + tx * sepHere, fam]);
        queue.push([px + ty * sepHere, py - tx * sepHere, fam]);
        queue.push([px, py, 1 - fam]);
      }
    }
  };
  // Океан: мости між сусідніми платформами.
  for (const [pa, pb] of links) {
    const pts = [];
    const L = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    for (let t = 0; t <= L; t += STEP) pts.push([pa.x + ((pb.x - pa.x) * t) / L, pa.y + ((pb.y - pa.y) * t) / L]);
    addSkeleton(pts);
  }
  runLevel(0, P.mainSep);
  runLevel(1, SS);

  // Дочистка доріг: вулиця, що не дійшла до сусідньої, дотягується до неї (Т-перехрестя);
  // короткі тупики обрізаються до останнього перехрестя; лінії згладжуються.
  const anchored = (x, y) => x < 6 || y < 6 || x > W - 6 || y > H - 6 || inPlaza(x, y, 8) || inPort(x, y, 10)
    || inZone(x, y, 8) || isWet(x + 8, y) || isWet(x - 8, y) || isWet(x, y + 8) || isWet(x, y - 8) || isWet(x, y);
  const indexRoads = () => {
    const h = new Hash(12);
    roads.forEach((rd, id) => rd.pts.forEach((q) => h.add(q[0], q[1], rd.level, 0, 0, id)));
    return h;
  };
  let h2 = indexRoads();
  roads.forEach((rd, id) => {
    const pts = rd.pts;
    if (pts.length < 3) return;
    const reach = rd.level ? SS * 1.4 : P.mainSep * 0.45;
    for (const end of [0, 1]) {
      const e = end ? pts[pts.length - 1] : pts[0];
      const back = end ? pts[Math.max(0, pts.length - 4)] : pts[Math.min(pts.length - 1, 3)];
      let dx = e[0] - back[0];
      let dy = e[1] - back[1];
      const L = Math.hypot(dx, dy) || 1;
      dx /= L;
      dy /= L;
      if (h2.near(e[0], e[1], 4.5, (t, a, b, other) => other !== id)) continue;
      const hit = h2.nearest(e[0], e[1], reach, (t, a, b, other, vx, vy) => {
        if (other === id) return false;
        const vl = Math.hypot(vx, vy) || 1;
        return (vx * dx + vy * dy) / vl > 0.64;
      });
      if (!hit) continue;
      const gap = Math.hypot(hit[0] - e[0], hit[1] - e[1]);
      const n = Math.max(1, Math.round(gap / STEP));
      const add = [];
      let ok = true;
      for (let k = 1; k <= n; k++) {
        const x = e[0] + ((hit[0] - e[0]) * k) / n;
        const y = e[1] + ((hit[1] - e[1]) * k) / n;
        if (isWet(x, y) || inPort(x, y, 2) || inPlaza(x, y, -2) || (rd.level && inZone(x, y))) {
          ok = false;
          break;
        }
        add.push([x, y]);
      }
      if (!ok) continue;
      if (end) pts.push(...add);
      else pts.unshift(...add.reverse());
    }
  });
  h2 = indexRoads();
  for (let id = 0; id < roads.length; id++) {
    const rd = roads[id];
    const pts = rd.pts;
    const junc = pts.map((q) => h2.near(q[0], q[1], 4.5, (t, a, b, other) => other !== id));
    const first = junc.indexOf(true);
    if (first < 0) {
      // Без жодного перехрестя: коротку вулицю прибираємо.
      if (rd.level && pts.length * STEP < SS * 2.5) rd.pts = [];
      continue;
    }
    const last = junc.lastIndexOf(true);
    const limit = (q) => (rd.level ? SS * (1 + (1 - densAt(q[0], q[1])) * 1.2) * 0.8 : P.mainSep * 0.3);
    let i0 = 0;
    let i1 = pts.length - 1;
    if (first > 0 && !anchored(pts[0][0], pts[0][1]) && first * STEP < limit(pts[0])) i0 = first;
    if (last < pts.length - 1 && !anchored(pts[i1][0], pts[i1][1]) && (pts.length - 1 - last) * STEP < limit(pts[i1])) i1 = last;
    rd.pts = pts.slice(i0, i1 + 1);
  }
  for (let k = roads.length - 1; k >= 0; k--) if (roads[k].pts.length < 2) roads.splice(k, 1);
  // Згладжування (кінці на місці; мости й так прямі).
  for (const rd of roads) {
    for (let pass = 0; pass < 2; pass++) {
      const p = rd.pts;
      const q = p.map((v) => v.slice());
      for (let i = 1; i < p.length - 1; i++) {
        q[i][0] = p[i - 1][0] * 0.25 + p[i][0] * 0.5 + p[i + 1][0] * 0.25;
        q[i][1] = p[i - 1][1] * 0.25 + p[i][1] * 0.5 + p[i + 1][1] * 0.25;
      }
      rd.pts = q;
    }
  }

  // Мости: відрізки доріг над водою.
  const bridges = [];
  for (const rd of roads) {
    let start = -1;
    for (let q = 0; q < rd.pts.length; q++) {
      const w = isWet(rd.pts[q][0], rd.pts[q][1]);
      if (w && start < 0) start = Math.max(0, q - 1);
      if (!w && start >= 0) {
        bridges.push({ pts: rd.pts.slice(start, q + 1), level: rd.level });
        start = -1;
      }
    }
  }

  // 5. Сітка зайнятості й будівлі.
  const occ = new Uint8Array(OW * OH);
  const stamp = (x, y, rad, v = 1) => {
    const i0 = Math.max(0, Math.floor((x - rad) / OC));
    const i1 = Math.min(OW - 1, Math.floor((x + rad) / OC));
    const j0 = Math.max(0, Math.floor((y - rad) / OC));
    const j1 = Math.min(OH - 1, Math.floor((y + rad) / OC));
    const r2 = rad * rad;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * OC - x;
        const dy = (j + 0.5) * OC - y;
        if (dx * dx + dy * dy <= r2) occ[j * OW + i] = v;
      }
    }
  };
  // Вода із запасом в одну клітинку — щоб будівлі не заходили за берег.
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) if (isWet((i + 0.5) * OC, (j + 0.5) * OC)) occ[j * OW + i] = 2;
  for (let j = 0; j < OH; j++) {
    for (let i = 0; i < OW; i++) {
      if (occ[j * OW + i]) continue;
      if ((i > 0 && occ[j * OW + i - 1] === 2) || (i < OW - 1 && occ[j * OW + i + 1] === 2) || (j > 0 && occ[(j - 1) * OW + i] === 2) || (j < OH - 1 && occ[(j + 1) * OW + i] === 2)) occ[j * OW + i] = 1;
    }
  }
  const roadW = (lv) => (lv ? P.streetW : P.mainW);
  for (const rd of roads) for (const q of rd.pts) stamp(q[0], q[1], roadW(rd.level) / 2 + P.setback);
  if (wall) for (let k = 0; k < wall.length; k++) {
    const a = wall[k];
    const b = wall[(k + 1) % wall.length];
    for (let t = 0; t <= 1; t += 0.2) stamp(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 7);
  }
  for (let j = 0; j < OH; j++) {
    for (let i = 0; i < OW; i++) {
      const x = (i + 0.5) * OC;
      const y = (j + 0.5) * OC;
      if (occ[j * OW + i]) continue;
      if (inPort(x, y, 6) || inPlaza(x, y) || inZone(x, y, 2) || !buildOk(x, y) || windAt(x, y)) occ[j * OW + i] = 1;
    }
  }

  const stampQuad = (q) => {
    const [a, b, , d] = q;
    const n1 = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / OC) * 2;
    const n2 = Math.ceil(Math.hypot(d[0] - a[0], d[1] - a[1]) / OC) * 2;
    for (let s1 = 0; s1 <= n1; s1++) {
      for (let t1 = 0; t1 <= n2; t1++) {
        const x = a[0] + ((b[0] - a[0]) * s1) / n1 + ((d[0] - a[0]) * t1) / n2;
        const y = a[1] + ((b[1] - a[1]) * s1) / n1 + ((d[1] - a[1]) * t1) / n2;
        const i = Math.floor(x / OC);
        const j = Math.floor(y / OC);
        if (i >= 0 && j >= 0 && i < OW && j < OH) occ[j * OW + i] = 1;
      }
    }
  };
  // Прямокутник уздовж напрямку (ux, uy): s — уздовж, t — поперек, від точки (x, y).
  const rect = (x, y, ux, uy, s0, s1, t0, t1) => [
    [x + ux * s0 - uy * t0, y + uy * s0 + ux * t0],
    [x + ux * s1 - uy * t0, y + uy * s1 + ux * t0],
    [x + ux * s1 - uy * t1, y + uy * s1 + ux * t1],
    [x + ux * s0 - uy * t1, y + uy * s0 + ux * t1],
  ];

  // Кругові розв'язки: перетини магістралей сучасного міста.
  const rounds = [];
  if (o.type === 'modern') {
    const segs = new Map();
    const cell = 40;
    const cross = [];
    roads.forEach((rd, ri) => {
      if (rd.level) return;
      for (let q = 0; q < rd.pts.length - 1; q++) {
        const a = rd.pts[q];
        const b = rd.pts[q + 1];
        const key = Math.floor((a[0] + b[0]) / 2 / cell) * 4096 + Math.floor((a[1] + b[1]) / 2 / cell);
        for (let di = -1; di <= 1; di++) {
          for (let dj = -1; dj <= 1; dj++) {
            const list = segs.get(key + di * 4096 + dj);
            if (!list) continue;
            for (const [rj, c, d] of list) {
              if (rj === ri) continue;
              const g = segCross(a, b, c, d);
              if (g) cross.push(g);
            }
          }
        }
        let list = segs.get(key);
        if (!list) segs.set(key, (list = []));
        list.push([ri, a, b]);
      }
    });
    const rr = 8 + size;
    for (const g of cross) {
      if (rounds.length >= 4 + size) break;
      if (r2() < 0.45) continue;
      if (isWet(g[0], g[1]) || inPlaza(g[0], g[1], 40) || inPort(g[0], g[1], 30) || densAt(g[0], g[1]) < 0.25) continue;
      if (rounds.some((q) => Math.hypot(q[0] - g[0], q[1] - g[1]) < 90)) continue;
      rounds.push([g[0], g[1], rr]);
      stamp(g[0], g[1], rr + P.mainW / 2 + P.setback + 2);
    }
  }

  // Залізниця (сучасне місто від розміру 2): плавна лінія повз центр, мости через ріку,
  // вокзал у найближчій до центру точці.
  let rail = null;
  const railBridges = [];
  let station = null;
  if (o.type === 'modern' && size >= 2 && !['moon', 'ocean', 'toxic'].includes(biome)) {
    for (let k = 0; k < 40 && !rail; k++) {
      const ang = r2() * Math.PI;
      const off = (0.22 + r2() * 0.25) * R * (r2() < 0.5 ? 1 : -1);
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const ph = r2() * 100;
      const pieces = [];
      let cur = [];
      let wetRun = 0;
      for (let t = -1500; t <= 1500; t += 8) {
        const w = off + 70 * fbm(nA, t * 0.0015 + ph, 3.7, 2);
        const x = cx + ux * t - uy * w;
        const y = cy + uy * t + ux * w;
        const inside = x > -10 && y > -10 && x < W + 10 && y < H + 10;
        const wet = inside && isWet(x, y);
        wetRun = wet ? wetRun + 8 : 0;
        const bad = !inside || inPort(x, y, 12) || inPlaza(x, y, 25) || (wet && (isSea(x, y) || wetRun > riverW * 1.6));
        if (bad) {
          if (cur.length) pieces.push(cur);
          cur = [];
        } else cur.push([x, y]);
      }
      if (cur.length) pieces.push(cur);
      let best = null;
      for (const pc of pieces) {
        while (pc.length && isWet(pc[pc.length - 1][0], pc[pc.length - 1][1])) pc.pop();
        while (pc.length && isWet(pc[0][0], pc[0][1])) pc.shift();
        if (!best || pc.length > best.length) best = pc;
      }
      if (best && best.length * 8 > R * 1.3) rail = best;
    }
    if (rail) {
      let start = -1;
      for (let q = 0; q < rail.length; q++) {
        const w = isWet(rail[q][0], rail[q][1]);
        if (w && start < 0) start = Math.max(0, q - 1);
        if (!w && start >= 0) {
          railBridges.push(rail.slice(start, q + 1));
          start = -1;
        }
      }
      for (const q of rail) stamp(q[0], q[1], 6);
      let bi = 0;
      let bd = Infinity;
      rail.forEach((q, i) => {
        const d = Math.hypot(q[0] - plaza.x, q[1] - plaza.y);
        if (i > 8 && i < rail.length - 9 && d < bd) {
          bd = d;
          bi = i;
        }
      });
      if (bi) {
        const a = rail[bi - 6];
        const b = rail[bi + 6];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const ux = (b[0] - a[0]) / L;
        const uy = (b[1] - a[1]) / L;
        const [x, y] = rail[bi];
        // Сторона вокзалу — до центру міста.
        const sd = -uy * (plaza.x - x) + ux * (plaza.y - y) > 0 ? 1 : -1;
        const platform = rect(x, y, ux, uy, -40, 40, sd * 4, sd * 9);
        const hall = rect(x, y, ux, uy, -26, 26, sd * 10, sd * 26);
        if (!hall.some((q) => isWet(q[0], q[1]))) {
          stampQuad(platform);
          stampQuad(hall);
          station = { platform, hall };
        }
      }
    }
  }

  // Пристані вздовж води й поромні переправи (узбережжя, острови).
  const piers = [];
  const ferries = [];
  if (o.water !== 'none' || riverLines.length) {
    const shore = [];
    for (let y = 12; y < H - 12; y += 10) {
      for (let x = 12; x < W - 12; x += 10) {
        if (isWet(x, y) || densAt(x, y) < 0.2) continue;
        const gx = bilinear(wet, x + 6, y) - bilinear(wet, x - 6, y);
        const gy = bilinear(wet, x, y + 6) - bilinear(wet, x, y - 6);
        const gl = Math.hypot(gx, gy);
        if (gl < 1e-4) continue;
        const ux = gx / gl;
        const uy = gy / gl;
        if (!isWet(x + ux * 10, y + uy * 10)) continue;
        shore.push([x, y, ux, uy, r2()]);
      }
    }
    shore.sort((a, b) => a[4] - b[4]);
    // Пристані: вузькі помости в воду, перпендикулярно до берега.
    const nPiers = o.water === 'river' || o.water === 'none' ? 3 + size : 5 + size * 2;
    for (const [x, y, ux, uy] of shore) {
      if (piers.length >= nPiers) break;
      if (piers.some((q) => Math.hypot(q.x - x, q.y - y) < 40) || inPort(x, y, 20)) continue;
      const len = !isSea(x + ux * 14, y + uy * 14) ? 10 + r2() * 6 : 16 + r2() * 18;
      let s0 = 0;
      while (s0 < 12 && !isWet(x + ux * s0, y + uy * s0)) s0 += 2;
      const tip = [x + ux * (s0 + len), y + uy * (s0 + len)];
      if (!isWet(tip[0], tip[1]) || !isWet(x + ux * (s0 + len + 8), y + uy * (s0 + len + 8))) continue;
      const pw = !isSea(x + ux * 14, y + uy * 14) ? 3 : 4 + r2() * 3;
      piers.push({ x, y, p: rect(x, y, ux, uy, 0, s0 + len, -pw / 2, pw / 2) });
    }
    // Пороми: від берега через воду до іншого берега.
    if (o.water === 'coast' || o.water === 'islands') {
      const nF = o.water === 'islands' ? 4 : 2;
      for (const [x, y, ux, uy] of shore) {
        if (ferries.length >= nF) break;
        if (densAt(x, y) < 0.35 || inPort(x, y, 20)) continue;
        if (ferries.some((f) => Math.hypot(f.a[0] - x, f.a[1] - y) < 160 || Math.hypot(f.b[0] - x, f.b[1] - y) < 160)) continue;
        for (const da of [0, 0.3, -0.3, 0.6, -0.6]) {
          const dx = ux * Math.cos(da) - uy * Math.sin(da);
          const dy = ux * Math.sin(da) + uy * Math.cos(da);
          let t = 8;
          let ok = false;
          while (t < 520) {
            const px = x + dx * t;
            const py = y + dy * t;
            if (px < 10 || py < 10 || px > W - 10 || py > H - 10) break;
            if (!isWet(px, py)) {
              ok = t > 90 && densAt(px, py) > 0.05;
              break;
            }
            t += 6;
          }
          if (!ok) continue;
          const b = [x + dx * t, y + dy * t];
          if (ferries.some((f) => segCross(f.a, f.b, [x, y], b))) continue;
          ferries.push({ a: [x + dx * 14, y + dy * 14], b: [b[0] - dx * 14, b[1] - dy * 14] });
          piers.push({ x, y, p: rect(x, y, dx, dy, 0, 16, -3, 3) });
          piers.push({ x: b[0], y: b[1], p: rect(b[0], b[1], -dx, -dy, 0, 16, -3, 3) });
          break;
        }
      }
    }
  }

  // Парки: плями шуму в межах міста.
  const parkAt = (x, y) => fbm(nP, x * 0.006 + 20, y * 0.006, 3) > (o.type === 'old' ? 0.42 : 0.3) && densAt(x, y) > 0.2 && typeAt(x, y) !== 'industry';
  const free = (poly) => {
    let xl = Infinity;
    let xh = -Infinity;
    let yl = Infinity;
    let yh = -Infinity;
    for (const q of poly) {
      if (q[0] < xl) xl = q[0];
      if (q[0] > xh) xh = q[0];
      if (q[1] < yl) yl = q[1];
      if (q[1] > yh) yh = q[1];
    }
    if (xl < 0 || yl < 0 || xh >= W || yh >= H) return false;
    if (poly.some((q) => isWet(q[0], q[1]))) return false;
    const [a, b, , d] = poly;
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    const nu = Math.max(1, Math.ceil(lu / OC));
    const nv = Math.max(1, Math.ceil(lv / OC));
    // Точки зі зсувом на 1 px усередину: сусідня будівля, що стоїть впритул, не заважає.
    const iu = Math.min(0.45, 1 / lu);
    const iv = Math.min(0.45, 1 / lv);
    for (let s = 0; s <= nu; s++) {
      for (let t = 0; t <= nv; t++) {
        const fs = iu + (1 - 2 * iu) * (s / nu);
        const ft = iv + (1 - 2 * iv) * (t / nv);
        const x = a[0] + ux * fs + vx * ft;
        const y = a[1] + uy * fs + vy * ft;
        if (occ[Math.floor(y / OC) * OW + Math.floor(x / OC)]) return false;
      }
    }
    return true;
  };
  const fill = (poly) => {
    const [a, b, , d] = poly;
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const nu = Math.max(1, Math.ceil(Math.hypot(ux, uy) / OC) * 2);
    const nv = Math.max(1, Math.ceil(Math.hypot(vx, vy) / OC) * 2);
    for (let s = 0; s <= nu; s++) {
      for (let t = 0; t <= nv; t++) {
        const x = a[0] + (ux * s) / nu + (vx * t) / nv;
        const y = a[1] + (uy * s) / nu + (vy * t) / nv;
        const i = Math.floor(x / OC);
        const j = Math.floor(y / OC);
        if (i >= 0 && j >= 0 && i < OW && j < OH) occ[j * OW + i] = 1;
      }
    }
  };

  const buildings = [];
  const parks = [];
  const order = [...roads].sort((p, q) => p.level - q.level);
  for (const rd of order) {
    const pts = rd.pts;
    const half = roadW(rd.level) / 2 + P.setback;
    for (const side of [1, -1]) {
      for (let row = 0; row < P.rows + extraRow; row++) {
        let q = 0;
        while (q < pts.length - 1) {
          const D = DIST[typeAt(pts[q][0], pts[q][1])];
          if (D.green || row >= D.rows + (D.rows > 1 ? extraRow : 0)) {
            q += 2;
            continue;
          }
          const ind = !!D.ind;
          const k = D.k * bS * (rd.level === 0 && !ind ? 1.3 : 1);
          // Спальний район: довгі вузькі панельні будинки з проміжками.
          let bw = (P.bw[0] + r() * (P.bw[1] - P.bw[0])) * k;
          let bd = (P.bd[0] + r() * (P.bd[1] - P.bd[0])) * k;
          if (D.slab) {
            bw = ((o.type === 'old' ? 22 : 30) + r() * 22) * (0.6 + bS * 0.4);
            bd = (7 + r() * 3) * (0.75 + bS * 0.25);
          }
          // Шукаємо точку на відстані bw уздовж лінії.
          let q2 = q;
          let len = 0;
          while (q2 < pts.length - 1 && len < bw) {
            len += Math.hypot(pts[q2 + 1][0] - pts[q2][0], pts[q2 + 1][1] - pts[q2][1]);
            q2++;
          }
          if (len < bw * 0.7) break;
          const a = pts[q];
          const b = pts[q2];
          let tx = b[0] - a[0];
          let ty = b[1] - a[1];
          const L = Math.hypot(tx, ty) || 1;
          tx /= L;
          ty /= L;
          const nx = -ty * side;
          const ny = tx * side;
          const off = half + OC * 1.5 + row * (P.bd[1] * k + P.gap) + (D.slab ? 4 : D.garden ? 2 + r() * 3 : 0);
          const p0 = [a[0] + nx * off, a[1] + ny * off];
          const shrink = P.gap / 2 + 0.5;
          const quad = (d, sh) => [
            [p0[0] + tx * sh, p0[1] + ty * sh],
            [p0[0] + tx * (L - sh), p0[1] + ty * (L - sh)],
            [p0[0] + tx * (L - sh) + nx * d, p0[1] + ty * (L - sh) + ny * d],
            [p0[0] + tx * sh + nx * d, p0[1] + ty * sh + ny * d],
          ];
          const [mx, my] = [p0[0] + tx * L / 2 + nx * bd / 2, p0[1] + ty * L / 2 + ny * bd / 2];
          const dd = densAt(mx, my);
          const keep = (row === 0 ? 0.3 + dd * 1.6 : dd * 1.5 - 0.15) * D.keep * keepK;
          if (parkAt(mx, my)) {
            if (row === 0 && r() < 0.5) parks.push(quad(bd, 0));
          } else if (r() < keep) {
            // Не влазить — пробуємо мілкішу будівлю, потім зсуваємося на крок.
            let bp = null;
            for (const d of [bd, bd * 0.65, P.bd[0] * 0.75 * bS]) {
              const t = quad(d, shrink);
              if (free(t)) {
                bp = t;
                break;
              }
            }
            if (!bp) {
              q++;
              continue;
            }
            fill(bp);
            const age = clamp(Math.hypot(mx - cx, my - cy) / (R * 1.1) + 0.25 * fbm(nD, mx * 0.01, my * 0.01, 2) + (r() - 0.5) * 0.25, 0, 0.999);
            const big = ind || r() < D.big || (rd.level === 0 && r() < 0.25);
            const tall = o.type === 'modern' && r() < D.tall;
            for (const sp of shapeOf(bp, { tall, big, ind, old: o.type === 'old', court: desert }, r2)) buildings.push({ p: sp, age, big, tall });
          }
          q = q2;
          // Між панельними будинками — проміжок.
          if (D.slab) q = Math.min(pts.length - 1, q + 3 + Math.floor(r() * 3));
        }
      }
    }
  }

  // Парки й дерева (дерева — лише там, де вільно).
  const trees = [];
  for (let k = 0; k < 9000; k++) {
    const x = r() * W;
    const y = r() * H;
    if (!parkAt(x, y) || occ[Math.floor(y / OC) * OW + Math.floor(x / OC)] || densAt(x, y) < 0.25) continue;
    trees.push([x, y, 1.5 + r() * 2]);
  }
  // Дерева районів: ліс — суцільно, парк — купами, передмістя — сади, спальні — у дворах.
  const greenMask = new Uint8Array(DGW * DGH);
  const active = new Uint8Array(DGW * DGH); // клітинки в межах міста (для редактора)
  for (let j = 0; j < DGH; j++) {
    for (let i = 0; i < DGW; i++) {
      const x = (i + 0.5) * DG;
      const y = (j + 0.5) * DG;
      const t = typeAt(x, y);
      if (isWet(x, y)) continue;
      const dd = densAt(x, y);
      if (dd >= 0.08) active[j * DGW + i] = 1;
      if (dd < (t === 'industry' ? 0.12 : 0.03)) continue;
      greenMask[j * DGW + i] = t === 'park' ? 1 : t === 'forest' ? 2 : t === 'industry' ? 3 : 0;
    }
  }
  for (let k = 0; k < 60000; k++) {
    const x = r2() * W;
    const y = r2() * H;
    const t = typeAt(x, y);
    const wild = biome === 'jungle' && clearAt(x, y) < 0.05;
    const chance = wild || t === 'forest' ? 1 : t === 'park' ? 0.35 : t === 'suburb' ? 0.12 : t === 'blocks' ? 0.1 : 0;
    if (!chance || r2() > chance) continue;
    if (isWet(x, y) || (!wild && densAt(x, y) < (t === 'forest' || t === 'park' ? 0.03 : 0.2)) || occ[Math.floor(y / OC) * OW + Math.floor(x / OC)]) continue;
    if (domes.length && !inDome(x, y, -4)) continue;
    if (t === 'park' && fbm(nP, x * 0.03, y * 0.03 + 9, 2) < -0.1) continue;
    trees.push([x, y, (t === 'forest' ? 2.2 : 1.6) + r2() * 2]);
  }

  // Геометрія великих парків: контур, ставок, доріжки, дерева.
  const parkZones = zones.map((z) => {
    const poly = [];
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const rr = zoneR(z, a);
      poly.push([z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr]);
    }
    let pond = null;
    if (r2() < (biome === 'desert' ? 2 : biome === 'volcanic' ? -1 : 0.6)) {
      const pa = r2() * Math.PI;
      const pr = z.r * (0.22 + r2() * 0.12);
      const po = [z.x + (r2() - 0.5) * z.r * 0.6, z.y + (r2() - 0.5) * z.r * 0.6];
      pond = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const w = 1 + 0.15 * Math.sin(3 * a + z.ph);
        const ex = Math.cos(a) * pr * 1.5 * w;
        const ey = Math.sin(a) * pr * w;
        pond.push([po[0] + ex * Math.cos(pa) - ey * Math.sin(pa), po[1] + ex * Math.sin(pa) + ey * Math.cos(pa)]);
      }
      // Ставок не під дорогою.
      if (roads.some((rd) => rd.pts.some((q) => Math.hypot(q[0] - po[0], q[1] - po[1]) < pr * 1.6 + 6))) pond = null;
    }
    const paths = [];
    const nPaths = 2 + (r2() < 0.5 ? 1 : 0);
    for (let k = 0; k < nPaths; k++) {
      const a1 = r2() * Math.PI * 2;
      const a2 = a1 + Math.PI * (0.6 + r2() * 0.8);
      const p1 = [z.x + Math.cos(a1) * zoneR(z, a1) * 0.98, z.y + Math.sin(a1) * zoneR(z, a1) * 0.98];
      const p2 = [z.x + Math.cos(a2) * zoneR(z, a2) * 0.98, z.y + Math.sin(a2) * zoneR(z, a2) * 0.98];
      const m = [z.x + (r2() - 0.5) * z.r * 0.8, z.y + (r2() - 0.5) * z.r * 0.8];
      const pts = [];
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const u = 1 - t;
        pts.push([u * u * p1[0] + 2 * u * t * m[0] + t * t * p2[0], u * u * p1[1] + 2 * u * t * m[1] + t * t * p2[1]]);
      }
      paths.push(pts);
    }
    const inPond = (x, y) => pond && pointIn(pond, x, y);
    const nearPath = (x, y) => paths.some((pp) => pp.some((q) => Math.hypot(q[0] - x, q[1] - y) < 4));
    const trees = [];
    const nT = Math.round((z.r * z.r) / 28);
    for (let k = 0; k < nT * 3 && trees.length < nT; k++) {
      const a = r2() * Math.PI * 2;
      const d = Math.sqrt(r2()) * zoneR(z, a) * 0.93;
      const x = z.x + Math.cos(a) * d;
      const y = z.y + Math.sin(a) * d;
      if (isWet(x, y) || inPond(x, y) || nearPath(x, y)) continue;
      // Галявини: дерева купами за шумом.
      if (fbm(nP, x * 0.03, y * 0.03 + 9, 2) < -0.15) continue;
      trees.push([x, y, 1.6 + r2() * 2.2]);
    }
    return { poly, pond, paths, trees };
  });

  // Брами: перетини головних доріг з мурами.
  const gates = [];
  if (wall) {
    for (const rd of roads) {
      if (rd.level) continue;
      for (let q = 0; q < rd.pts.length - 1; q++) {
        for (let k = 0; k < wall.length; k++) {
          const g = segCross(rd.pts[q], rd.pts[q + 1], wall[k], wall[(k + 1) % wall.length]);
          if (g) gates.push(g);
        }
      }
    }
  }

  // Майданчики космопорту.
  const pads = [];
  for (const port of ports) {
    const pr = 15 + size * 1.5;
    const nx = Math.max(1, Math.floor((port.w - 20) / (pr * 2.8)));
    const ny = Math.max(1, Math.floor((port.h - 40) / (pr * 2.8)));
    for (let a = 0; a < nx; a++) {
      for (let b = 0; b < ny; b++) {
        const s = (a + 0.5) / nx - 0.5;
        const t = (b + 0.5) / ny - 0.5;
        const x = port.x + port.ux * s * (port.w - 20) - port.uy * (t * (port.h - 40) + 12);
        const y = port.y + port.uy * s * (port.w - 20) + port.ux * (t * (port.h - 40) + 12);
        pads.push([x, y, pr]);
      }
    }
  }

  // Центр. Старе місто: неправильна площа з храмом-хрестом (неф і трансепт).
  // Сучасне: без площі — кілька висоток, повернутих за полем напрямків.
  const ca = angAt(plaza.x, plaza.y);
  const cu = [Math.cos(ca), Math.sin(ca)];
  const cv = [-cu[1], cu[0]];
  const at = (s, t) => [plaza.x + cu[0] * s + cv[0] * t, plaza.y + cu[1] * s + cv[1] * t];
  let plazaPoly = null;
  if (o.type === 'old') {
    plazaPoly = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + ca;
      const rr = plazaR * (0.9 + r() * 0.25);
      plazaPoly.push([plaza.x + Math.cos(a) * rr, plaza.y + Math.sin(a) * rr]);
    }
    const L = plazaR * 0.62;
    const nw = plazaR * 0.17;
    const tr = L * 0.3;
    const tw = plazaR * 0.42;
    const tp = [[-L, -nw], [tr - nw, -nw], [tr - nw, -tw], [tr + nw, -tw], [tr + nw, -nw], [L * 0.75, -nw], [L * 0.75, nw], [tr + nw, nw], [tr + nw, tw], [tr - nw, tw], [tr - nw, nw], [-L, nw]];
    const temple = tp.map(([s, t]) => at(s, t));
    if (!temple.some((q) => isWet(q[0], q[1]))) buildings.push({ p: temple, age: 0, big: true, tall: false });
  } else {
    const n = 2 + (r() < 0.5 ? 1 : 0);
    const cell = (plazaR * 1.7) / n;
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < 2; b++) {
        if (r() < 0.15) continue;
        const s0 = -plazaR * 0.85 + a * cell + cell * 0.12;
        const t0 = -plazaR * 0.8 + b * plazaR * 0.85 + plazaR * 0.08;
        const sw = cell * (0.6 + r() * 0.2);
        const th = plazaR * (0.55 + r() * 0.15);
        const tower = [at(s0, t0), at(s0 + sw, t0), at(s0 + sw, t0 + th), at(s0, t0 + th)];
        if (!tower.some((q) => isWet(q[0], q[1]))) buildings.push({ p: tower, age: 0, big: false, tall: true });
      }
    }
  }

  if (station) buildings.push({ p: station.hall, age: 0.35, big: true, tall: false });

  return {
    W, H, type: o.type, biome, domes, tunnels, hexes, windWalls, volcano, streetK: desert ? 0.75 : 1, layout, cx, cy, R, elev, wet, dens, river, riverCtrl, roads, bridges, buildings, parks, trees, wall, gates, ports, pads,
    plaza: { ...plaza, r: plazaR, poly: plazaPoly }, parkZones,
    districts: { seeds: seeds.map((sd) => ({ x: sd.x, y: sd.y, type: sd.type, auto: sd.auto })), grid: dGrid, green: greenMask, active }, rounds, rail, railBridges, station, piers, ferries,
  };
}

function pointIn(poly, x, y) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// Форма будівлі всередині ділянки bp (чотирикутник: 0–1 уздовж вулиці, 0–3 углиб).
// Повертає один або кілька контурів: прямокутник, Г, Т, П (двір), восьмикутна вежа, резервуари.
function shapeOf(bp, k, rnd) {
  const [a, b, , d] = bp;
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const vx = d[0] - a[0];
  const vy = d[1] - a[1];
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  const at = (u, v) => [a[0] + ux * u + vx * v, a[1] + uy * u + vy * v];
  const poly = (list) => list.map(([u, v]) => at(u, v));
  const ring = (cu, cv, ru, rv, n = 8) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * Math.PI * 2;
      out.push(at(cu + Math.cos(t) * ru, cv + Math.sin(t) * rv));
    }
    return out;
  };
  const x = rnd();
  if (lu < 9 || lv < 9) return [bp];
  // Будинок із внутрішнім двориком: чотири крила навколо.
  if (k.court && !k.tall && x < 0.55 && lu > 11 && lv > 11) {
    const w = Math.max(0.28, 3.5 / Math.min(lu, lv));
    return [
      poly([[0, 0], [1, 0], [1, w], [0, w]]),
      poly([[0, 1 - w], [1, 1 - w], [1, 1], [0, 1]]),
      poly([[0, w], [w, w], [w, 1 - w], [0, 1 - w]]),
      poly([[1 - w, w], [1, w], [1, 1 - w], [1 - w, 1 - w]]),
    ];
  }
  if (k.ind && x < 0.3 && lu > lv * 1.5) {
    // Резервуари: кола в ряд.
    const n = Math.max(2, Math.min(4, Math.floor(lu / lv)));
    const out = [];
    for (let i = 0; i < n; i++) out.push(ring((i + 0.5) / n, 0.5, 0.42 / n, 0.42, 12));
    return out;
  }
  if (k.tall) {
    if (x < 0.3 && lu / lv < 1.6 && lv / lu < 1.6) return [ring(0.5, 0.5, 0.5, 0.5)];
    if (x < 0.55) return [poly([[0, 0], [1, 0], [1, 0.55], [0.55, 0.55], [0.55, 1], [0, 1]])];
    return [bp];
  }
  if (k.old && k.big && x < 0.4 && lu > 16 && lv > 14) {
    const w = 0.3;
    return [poly([[0, 0], [1, 0], [1, 1], [1 - w, 1], [1 - w, 0.4], [w, 0.4], [w, 1], [0, 1]])];
  }
  const pL = k.old ? 0.22 : 0.18;
  if (x < pL) {
    const cu = 0.45 + rnd() * 0.2;
    const cv = 0.45 + rnd() * 0.2;
    return [rnd() < 0.5 ? poly([[0, 0], [1, 0], [1, cv], [cu, cv], [cu, 1], [0, 1]]) : poly([[0, 0], [1, 0], [1, 1], [1 - cu, 1], [1 - cu, cv], [0, cv]])];
  }
  if (!k.old && x < pL + 0.1 && lu > 14) {
    const c1 = 0.3;
    return [poly([[0, 0], [1, 0], [1, 0.5], [1 - c1, 0.5], [1 - c1, 1], [c1, 1], [c1, 0.5], [0, 0.5]])];
  }
  return [bp];
}

function segCross(a, b, c, d) {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + rx * t, a[1] + ry * t];
}

// ---------------- малювання ----------------

function hexRgb(h) {
  const m = /^#?([0-9a-f]{6})/i.exec(h || '');
  if (!m) return [0, 0, 0];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function lerpColor(stops, t) {
  if (!stops.length) return '#000000';
  const x = clamp(t, 0, 0.999) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = hexRgb(stops[i]);
  const b = hexRgb(stops[Math.min(stops.length - 1, i + 1)]);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
}

const rgbOf = (col) => (col && col[0] === '#' ? hexRgb(col) : (String(col).match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number));
const shade = (rgb, k) => `rgb(${Math.round(clamp(rgb[0] * k, 0, 255))},${Math.round(clamp(rgb[1] * k, 0, 255))},${Math.round(clamp(rgb[2] * k, 0, 255))})`;

// Висота будівлі (px): від типу, з розкидом за номером будівлі (той самий для того самого міста).
function heightOf(b, i, type) {
  const f = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296;
  if (b.tall) return 34 + f * 40;
  if (b.big) return type === 'old' ? 15 + f * 7 : 12 + f * 10;
  return type === 'old' ? 4 + f * 5 : (6 + f * 10) * (1 - b.age * 0.5);
}

// Псевдо-3D: дах зсунутий на висоту вгору й трохи праворуч, видимі стіни — темніші,
// тіні від світла зліва згори; малюємо від дальніх (вгорі) до ближніх.
const LEAN = [0.28, -0.72];
const SUN = [0.55, 0.4];
function convexHull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  lo.pop();
  up.pop();
  return lo.concat(up);
}

// Колір даху з переліку --city-roofs — стабільно для кожної будівлі.
const roofIdx = (b, n) => ((Math.imul(Math.round(b.p[0][0] * 10), 73856093) ^ Math.imul(Math.round(b.p[0][1] * 10), 19349663)) >>> 0) % n;
const listOf = (v) => (v ? v.split(/\s+/).filter(Boolean) : null);

// Шар ліній (штрихування, брижі на воді), обрізаний маскою.
function maskedLines(ctx, color, step, ang, width, clip) {
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const g = off.getContext('2d');
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const D = W + H;
  for (let t = -D; t < D; t += step) {
    const x = W / 2 - dy * t;
    const y = H / 2 + dx * t;
    g.moveTo(x - dx * D, y - dy * D);
    g.lineTo(x + dx * D, y + dy * D);
  }
  g.stroke();
  g.globalCompositeOperation = 'destination-in';
  clip(g);
  ctx.drawImage(off, 0, 0);
}

function drawBlocks(ctx, c, pal, ages) {
  const roofs = listOf(pal.roofs);
  const roofPolys = [];
  const list = c.buildings.map((b, i) => {
    let cy = 0;
    for (const q of b.p) cy += q[1];
    return { b, h: heightOf(b, i, c.type), y: cy / b.p.length };
  });
  list.sort((a, b) => a.y - b.y);

  // Тіні — окремим шаром (щоб тіні не темнішали там, де накладаються).
  const sh = document.createElement('canvas');
  sh.width = W;
  sh.height = H;
  const g = sh.getContext('2d');
  // Кожна тінь окремим контуром: один великий контур з тисяч частин браузер заливає в рази повільніше.
  g.fillStyle = '#000';
  for (const { b, h } of list) {
    const p = b.p;
    const dx = SUN[0] * h;
    const dy = SUN[1] * h;
    g.beginPath();
    if (p.length === 4) {
      const pts = [];
      for (const q of p) pts.push(q, [q[0] + dx, q[1] + dy]);
      const hull = convexHull(pts);
      g.moveTo(hull[0][0], hull[0][1]);
      for (let k = 1; k < hull.length; k++) g.lineTo(hull[k][0], hull[k][1]);
      g.closePath();
    } else {
      for (let k = 0; k < p.length; k++) {
        const a = p[k];
        const e = p[(k + 1) % p.length];
        g.moveTo(a[0], a[1]);
        g.lineTo(e[0], e[1]);
        g.lineTo(e[0] + dx, e[1] + dy);
        g.lineTo(a[0] + dx, a[1] + dy);
        g.closePath();
      }
    }
    g.fill('nonzero');
  }
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.drawImage(sh, 0, 0);
  ctx.restore();

  const edge = pal.buildingEdge;
  ctx.lineWidth = 0.8;
  for (const { b, h } of list) {
    const p = b.p;
    const col = ages ? lerpColor(ages, b.age) : roofs ? roofs[roofIdx(b, roofs.length)] : b.tall ? pal.tall || pal.building : b.big ? pal.building2 || pal.building : pal.building;
    const rgb = rgbOf(col);
    const ox = LEAN[0] * h;
    const oy = LEAN[1] * h;
    let area = 0;
    for (let k = 0; k < p.length; k++) {
      const a = p[k];
      const e = p[(k + 1) % p.length];
      area += a[0] * e[1] - e[0] * a[1];
    }
    const sgn = area > 0 ? 1 : -1;
    // Прямокутник: стіни одним контуром (опукла оболонка основи й даху) — удвічі швидше.
    if (p.length === 4) {
      const pts = [];
      for (const q of p) pts.push(q, [q[0] + ox, q[1] + oy]);
      const hull = convexHull(pts);
      ctx.beginPath();
      ctx.moveTo(hull[0][0], hull[0][1]);
      for (let k = 1; k < hull.length; k++) ctx.lineTo(hull[k][0], hull[k][1]);
      ctx.closePath();
      ctx.fillStyle = shade(rgb, 0.62);
      ctx.fill();
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.globalAlpha = 0.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    } else for (let k = 0; k < p.length; k++) {
      const a = p[k];
      const e = p[(k + 1) % p.length];
      // Зовнішня нормаль ребра; стіна видна, якщо дивиться проти нахилу даху.
      const nx = (e[1] - a[1]) * sgn;
      const ny = -(e[0] - a[0]) * sgn;
      const L = Math.hypot(nx, ny) || 1;
      const vis = (-nx * LEAN[0] - ny * LEAN[1]) / L;
      if (vis <= 0) continue;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(e[0], e[1]);
      ctx.lineTo(e[0] + ox, e[1] + oy);
      ctx.lineTo(a[0] + ox, a[1] + oy);
      ctx.closePath();
      ctx.fillStyle = shade(rgb, 0.55 + 0.25 * (nx / L > 0 ? 1 : 0.4));
      ctx.fill();
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.globalAlpha = 0.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    ctx.beginPath();
    ctx.moveTo(p[0][0] + ox, p[0][1] + oy);
    for (let k = 1; k < p.length; k++) ctx.lineTo(p[k][0] + ox, p[k][1] + oy);
    ctx.closePath();
    ctx.fillStyle = shade(rgb, 1.08);
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.stroke();
    }
    roofPolys.push(p.map((q) => [q[0] + ox, q[1] + oy]));
  }
  return roofPolys;
}

let grainN = null;
const grainNoise = () => (grainN ||= simplex(rng(424242)));

// Тло: суша (з тінню рельєфу, якщо pal.relief > 0) і вода — растром 800×600.
function drawGround(ctx, c, pal) {
  const S = 2;
  const w = W / S;
  const h = H / S;
  const img = ctx.createImageData(w, h);
  const land = hexRgb(pal.land);
  const water = hexRgb(pal.water);
  const deep = hexRgb(pal.waterDeep || pal.water);
  const rel = Number(pal.relief) || 0;
  const grain = Number(pal.grain) || 0;
  const nG = grain ? grainNoise() : null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = (x + 0.5) * S;
      const py = (y + 0.5) * S;
      const wv = bilinear(c.wet, px, py);
      const o = (y * w + x) * 4;
      let col;
      if (wv > 0) {
        const t = clamp(wv * 1.5, 0, 1);
        col = [water[0] + (deep[0] - water[0]) * t, water[1] + (deep[1] - water[1]) * t, water[2] + (deep[2] - water[2]) * t];
      } else if (rel) {
        const e0 = bilinear(c.elev, px, py);
        const ex = bilinear(c.elev, px + 6, py) - bilinear(c.elev, px - 6, py);
        const ey = bilinear(c.elev, px, py + 6) - bilinear(c.elev, px, py - 6);
        const sh = clamp((-ex - ey) * 14, -1, 1);
        const k = 1 + sh * 0.22 * rel + e0 * 0.12 * rel;
        col = [land[0] * k, land[1] * k, land[2] * k];
      } else col = land;
      if (grain && wv <= 0) {
        const hsh = (((Math.imul(x, 374761393) + Math.imul(y, 668265263)) ^ 0x5bd1e995) >>> 0) / 4294967296;
        const patch = fbm(nG, px * 0.012, py * 0.012, 3);
        const k = 1 + grain * ((hsh - 0.5) * 0.12 + patch * 0.22);
        col = [col[0] * k, col[1] * k, col[2] * k];
      }
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  off.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, W, H);
}

// Берегова лінія — ізолінія wet = 0 (marching squares на сітці 4 px).
function coastPath(ctx, c) {
  const f = c.wet;
  ctx.beginPath();
  for (let j = 0; j < GH - 1; j++) {
    for (let i = 0; i < GW - 1; i++) {
      const a = f[j * GW + i];
      const b = f[j * GW + i + 1];
      const d = f[(j + 1) * GW + i];
      const e = f[(j + 1) * GW + i + 1];
      const pts = [];
      const x0 = (i + 0.5) * CS;
      const y0 = (j + 0.5) * CS;
      if ((a > 0) !== (b > 0)) pts.push([x0 + (a / (a - b)) * CS, y0]);
      if ((b > 0) !== (e > 0)) pts.push([x0 + CS, y0 + (b / (b - e)) * CS]);
      if ((d > 0) !== (e > 0)) pts.push([x0 + (d / (d - e)) * CS, y0 + CS]);
      if ((a > 0) !== (d > 0)) pts.push([x0, y0 + (a / (a - d)) * CS]);
      if (pts.length >= 2) {
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
      }
      if (pts.length === 4) {
        ctx.moveTo(pts[2][0], pts[2][1]);
        ctx.lineTo(pts[3][0], pts[3][1]);
      }
    }
  }
}

function polyPath(ctx, p) {
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.closePath();
}

function linePath(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

// Накладка редактора районів: межі районів і підсвітка районів обраного типу.
export function drawDistrictOverlay(ctx, c, color, type) {
  if (!c.districts) return;
  const g = c.districts.grid;
  const seeds = c.districts.seeds;
  const m = document.createElement('canvas');
  m.width = DGW;
  m.height = DGH;
  const mc = m.getContext('2d');
  const img = mc.createImageData(DGW, DGH);
  const [cr, cg, cb] = hexRgb(color);
  for (let k = 0; k < DGW * DGH; k++) {
    if (g[k] < 0 || !c.districts.active[k] || seeds[g[k]].type !== type) continue;
    img.data[k * 4] = cr;
    img.data[k * 4 + 1] = cg;
    img.data[k * 4 + 2] = cb;
    img.data[k * 4 + 3] = 255;
  }
  mc.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(m, 0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let j = 0; j < DGH; j++) {
    for (let i = 0; i < DGW; i++) {
      const k = j * DGW + i;
      const act = c.districts.active;
      if (i < DGW - 1 && g[k] !== g[k + 1] && (act[k] || act[k + 1])) {
        ctx.moveTo((i + 1) * DG, j * DG);
        ctx.lineTo((i + 1) * DG, (j + 1) * DG);
      }
      if (j < DGH - 1 && g[k] !== g[k + DGW] && (act[k] || act[k + DGW])) {
        ctx.moveTo(i * DG, (j + 1) * DG);
        ctx.lineTo((i + 1) * DG, (j + 1) * DG);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

// view.extrude — псевдо-3D: будівлі коробками з тінню, вид згори під нахилом.
export function drawCity(ctx, c, pal, view = {}) {
  const num = (v, d) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : d;
  };
  const glow = num(pal.glow, 0);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawGround(ctx, c, pal);
  const wetMask = (g) => {
    const m = document.createElement('canvas');
    m.width = GW;
    m.height = GH;
    const mi = m.getContext('2d').createImageData(GW, GH);
    for (let k = 0; k < GW * GH; k++) mi.data[k * 4 + 3] = c.wet[k] > 0.15 ? 255 : 0;
    m.getContext('2d').putImageData(mi, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(m, 0, 0, W, H);
  };
  if (pal.waterLines) maskedLines(ctx, pal.waterLines, 5, 0, 0.8, wetMask);

  // Сітка всередині міста (стиль НЕОН): лише там, де є щільність.
  if (pal.cityGrid) {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const g = off.getContext('2d');
    g.strokeStyle = pal.cityGrid;
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x < W; x += 12) {
      g.moveTo(x + 0.5, 0);
      g.lineTo(x + 0.5, H);
    }
    for (let y = 0; y < H; y += 12) {
      g.moveTo(0, y + 0.5);
      g.lineTo(W, y + 0.5);
    }
    g.stroke();
    const m = document.createElement('canvas');
    m.width = GW;
    m.height = GH;
    const mi = m.getContext('2d').createImageData(GW, GH);
    for (let k = 0; k < GW * GH; k++) mi.data[k * 4 + 3] = c.dens[k] > 0.3 ? 255 : 0;
    m.getContext('2d').putImageData(mi, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingEnabled = true;
    g.drawImage(m, 0, 0, W, H);
    ctx.drawImage(off, 0, 0);
  }

  // Райони: парки й ліси — кольором парку, промзона — замощена (колір космопорту).
  if (c.districts) {
    const layer = (val, color, alpha) => {
      if (!color) return;
      const m = document.createElement('canvas');
      m.width = DGW;
      m.height = DGH;
      const mc = m.getContext('2d');
      const img = mc.createImageData(DGW, DGH);
      const [cr, cg, cb] = hexRgb(color);
      let any = false;
      for (let k = 0; k < DGW * DGH; k++) {
        if (c.districts.green[k] !== val) continue;
        any = true;
        img.data[k * 4] = cr;
        img.data[k * 4 + 1] = cg;
        img.data[k * 4 + 2] = cb;
        img.data[k * 4 + 3] = 255;
      }
      if (!any) return;
      mc.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(m, 0, 0, W, H);
      ctx.restore();
    };
    layer(3, pal.port, 0.6);
    layer(1, pal.park, 1);
    layer(2, pal.park, 1);
  }

  // Парки: великі (з ставками й доріжками) і малі вздовж вулиць.
  if (pal.park) {
    ctx.fillStyle = pal.park;
    ctx.beginPath();
    for (const p of c.parks) polyPath(ctx, p);
    for (const z of c.parkZones) polyPath(ctx, z.poly);
    ctx.fill();
    const ponds = c.parkZones.filter((z) => z.pond);
    if (ponds.length) {
      ctx.beginPath();
      for (const z of ponds) polyPath(ctx, z.pond);
      ctx.fillStyle = pal.water;
      ctx.fill();
      if (pal.coast) {
        ctx.strokeStyle = pal.coast;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    const path = pal.street || pal.main;
    if (path) {
      ctx.beginPath();
      for (const z of c.parkZones) for (const pp of z.paths) linePath(ctx, pp);
      ctx.strokeStyle = path;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (pal.tree) {
      ctx.fillStyle = pal.tree;
      ctx.beginPath();
      for (const [x, y, rr] of c.trees) {
        ctx.moveTo(x + rr, y);
        ctx.arc(x, y, rr, 0, Math.PI * 2);
      }
      for (const z of c.parkZones) {
        for (const [x, y, rr] of z.trees) {
          ctx.moveTo(x + rr, y);
          ctx.arc(x, y, rr, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
  }

  // Площа.
  if (pal.plaza && c.plaza.poly) {
    ctx.fillStyle = pal.plaza;
    ctx.beginPath();
    polyPath(ctx, c.plaza.poly);
    ctx.fill();
  }

  // Космопорт: поле, пунктирна межа, майданчики з літерами.
  if (c.ports.length) {
    ctx.beginPath();
    for (const p of c.ports) polyPath(ctx, p.poly);
    ctx.fillStyle = pal.port;
    ctx.fill();
  }

  // Соти токсичного світу: герметичні сектори (дороги проходять крізь шлюзи).
  if (c.hexes?.length) {
    ctx.beginPath();
    for (const h of c.hexes) polyPath(ctx, h.poly);
    if (pal.dome) {
      ctx.fillStyle = pal.dome;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = pal.domeEdge || pal.wall || pal.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  // Дороги: вулиці, потім головні; мости — з бортами.
  const roadPass = (level, color, width, dash) => {
    if (!color) return;
    ctx.beginPath();
    for (const rd of c.roads) if (rd.level === level && rd.pts.length > 1) linePath(ctx, rd.pts);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash || []);
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = glow * (level ? 0.6 : 1);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
  };
  const P = PROFILE[c.type] || PROFILE.modern;
  if (pal.casing) {
    roadPass(1, pal.casing, P.streetW + 1.6);
    roadPass(0, pal.casing, P.mainW + 2.2);
  }
  roadPass(1, pal.street, P.streetW * num(pal.streetScale, 1) * (c.streetK || 1));
  if (c.bridges.length && pal.bank) {
    ctx.beginPath();
    for (const br of c.bridges) linePath(ctx, br.pts);
    ctx.strokeStyle = pal.bank;
    ctx.lineWidth = P.mainW + 5;
    ctx.stroke();
  }
  roadPass(0, pal.main, P.mainW * num(pal.mainScale, 1));
  if (pal.mainDash) roadPass(0, pal.mainDash, 1.2, [6, 6]);

  // Кругові розв'язки: кільце дороги й острівець.
  if (c.rounds.length && pal.main) {
    const mw = P.mainW * num(pal.mainScale, 1);
    if (pal.casing) {
      ctx.beginPath();
      for (const [x, y, rr] of c.rounds) {
        ctx.moveTo(x + rr, y);
        ctx.arc(x, y, rr, 0, Math.PI * 2);
      }
      ctx.strokeStyle = pal.casing;
      ctx.lineWidth = P.mainW + 2.2;
      ctx.stroke();
    }
    ctx.beginPath();
    for (const [x, y, rr] of c.rounds) {
      ctx.moveTo(x + rr, y);
      ctx.arc(x, y, rr, 0, Math.PI * 2);
    }
    ctx.strokeStyle = pal.main;
    ctx.lineWidth = mw;
    if (glow) {
      ctx.shadowColor = pal.main;
      ctx.shadowBlur = glow;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    for (const [x, y, rr] of c.rounds) {
      const ir = Math.max(2, rr - mw / 2 - 0.5);
      ctx.moveTo(x + ir, y);
      ctx.arc(x, y, ir, 0, Math.PI * 2);
    }
    ctx.fillStyle = pal.park || pal.land;
    ctx.fill();
  }

  // Залізниця: мости, полотно зі шпалами, платформа вокзалу.
  if (c.rail && pal.rail) {
    if (c.railBridges.length && pal.bank) {
      ctx.beginPath();
      for (const br of c.railBridges) linePath(ctx, br);
      ctx.strokeStyle = pal.bank;
      ctx.lineWidth = 9;
      ctx.stroke();
    }
    if (c.station && pal.plaza) {
      ctx.beginPath();
      polyPath(ctx, c.station.platform);
      ctx.fillStyle = pal.plaza;
      ctx.fill();
    }
    ctx.beginPath();
    linePath(ctx, c.rail);
    ctx.strokeStyle = pal.rail;
    ctx.lineWidth = 4;
    ctx.lineCap = 'butt';
    if (glow) {
      ctx.shadowColor = pal.rail;
      ctx.shadowBlur = glow;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = pal.land;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
  }

  // Пристані й поромні переправи.
  const pierColor = pal.bank || pal.main;
  if (c.piers.length && pierColor) {
    ctx.beginPath();
    for (const q of c.piers) polyPath(ctx, q.p);
    ctx.fillStyle = pierColor;
    ctx.fill();
  }
  if (c.ferries.length && (pal.main || pal.accent)) {
    ctx.beginPath();
    for (const f of c.ferries) {
      ctx.moveTo(f.a[0], f.a[1]);
      ctx.lineTo(f.b[0], f.b[1]);
    }
    ctx.strokeStyle = pal.main || pal.accent;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 6]);
    if (glow) {
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = glow * 0.6;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
  }

  // Тунелі між куполами.
  if (c.tunnels?.length) {
    const tc = pal.tunnel || pal.main || pal.street;
    ctx.beginPath();
    for (const [a, b] of c.tunnels) {
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.lineCap = 'butt';
    ctx.strokeStyle = pal.casing || pal.wall || pal.land;
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.strokeStyle = tc;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.lineCap = 'round';
  }
  // Кратер вулкана.
  if (c.volcano && pal.water) {
    const v = c.volcano;
    ctx.save();
    ctx.fillStyle = pal.waterDeep || pal.water;
    ctx.shadowColor = pal.water;
    ctx.shadowBlur = 30;
    ctx.beginPath();
    ctx.arc(v.x, v.y, v.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Будівлі.
  const ages = pal.ages ? pal.ages.split(/\s+/).filter(Boolean) : null;
  const edge = pal.buildingEdge;
  const fillB = (filter, color) => {
    ctx.beginPath();
    for (const b of c.buildings) if (filter(b)) polyPath(ctx, b.p);
    if (color) {
      ctx.fillStyle = color;
      ctx.fill();
    }
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  };
  const roofs = listOf(pal.roofs);
  let roofPolys = null;
  if (view.extrude) {
    roofPolys = drawBlocks(ctx, c, pal, ages);
  } else if (ages) {
    const n = 24;
    for (let k = 0; k < n; k++) fillB((b) => Math.floor(b.age * n) === k, lerpColor(ages, (k + 0.5) / n));
  } else {
    if (glow && pal.buildingGlow) {
      ctx.shadowColor = pal.buildingGlow;
      ctx.shadowBlur = glow * 0.7;
    }
    if (roofs) {
      roofs.forEach((col, k) => fillB((b) => roofIdx(b, roofs.length) === k, col));
    } else {
      fillB((b) => !b.big && !b.tall, pal.building);
      fillB((b) => b.big && !b.tall, pal.building2 || pal.building);
      fillB((b) => b.tall, pal.tall || pal.building);
    }
    ctx.shadowBlur = 0;
  }
  // Гравюра: штрихування будівель.
  if (pal.hatch) {
    maskedLines(ctx, pal.hatch, 2.6, -Math.PI / 4, 0.7, (g) => {
      g.beginPath();
      for (const p of roofPolys || c.buildings.map((b) => b.p)) polyPath(g, p);
      g.fillStyle = '#000';
      g.fill();
    });
    if (edge) {
      ctx.beginPath();
      for (const p of roofPolys || c.buildings.map((b) => b.p)) polyPath(ctx, p);
      ctx.strokeStyle = edge;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  // Куполи: скло з відблиском.
  if (c.domes?.length) {
    const edgeC = pal.domeEdge || pal.accent;
    for (const d of c.domes) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      if (pal.dome) {
        ctx.fillStyle = pal.dome;
        ctx.globalAlpha = 0.14;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = edgeC;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r - 6, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r * 0.82, Math.PI * 1.08, Math.PI * 1.42);
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.35;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  // Стіни від вітру (тундра): проїзди там, де їх перетинають магістралі.
  if (c.windWalls?.length && pal.wall) {
    const mains = [];
    for (const rd of c.roads) if (rd.level === 0) for (const q of rd.pts) mains.push(q);
    ctx.strokeStyle = pal.wall;
    ctx.fillStyle = pal.wall;
    ctx.lineWidth = 5;
    const posts = [];
    for (const line of c.windWalls) {
      ctx.beginPath();
      let pen = false;
      line.forEach(([x, y], k) => {
        const gap = mains.some((q) => Math.abs(q[0] - x) < 9 && Math.abs(q[1] - y) < 9);
        if (gap) {
          pen = false;
          return;
        }
        if (pen) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        pen = true;
        if (k % 6 === 0) posts.push([x, y]);
      });
      ctx.stroke();
    }
    for (const [x, y] of posts) ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
  }

  if (c.ports.length) {
    ctx.save();
    ctx.setLineDash([8, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = pal.accent;
    if (glow) {
      ctx.shadowColor = pal.accent;
      ctx.shadowBlur = glow;
    }
    ctx.beginPath();
    for (const p of c.ports) polyPath(ctx, p.poly);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    ctx.font = `600 ${Math.round(c.pads[0]?.[2] * 0.7 || 11)}px 'Share Tech Mono', monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    c.pads.forEach(([x, y, rr], k) => {
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.fillText(LETTERS[k % LETTERS.length], x, y);
    });
    // Термінал уздовж одного боку.
    ctx.fillStyle = pal.building2 || pal.building;
    for (const p of c.ports) {
      const tw = p.w * 0.7;
      const th = 14;
      ctx.save();
      ctx.translate(p.x + p.uy * (p.h / 2 - th / 2 - 6), p.y - p.ux * (p.h / 2 - th / 2 - 6));
      ctx.rotate(Math.atan2(p.uy, p.ux));
      ctx.fillRect(-tw / 2, -th / 2, tw, th);
      ctx.restore();
    }
    ctx.restore();
  }

  // Мури з вежами; проїзди на брамах.
  if (c.wall && pal.wall) {
    const w = c.wall;
    const nearGate = (x, y) => c.gates.some((g) => Math.hypot(x - g[0], y - g[1]) < 9) || bilinear(c.wet, x, y) > 0;
    ctx.strokeStyle = pal.wall;
    ctx.lineWidth = 4;
    ctx.beginPath();
    let pen = false;
    for (let k = 0; k <= w.length; k++) {
      const a = w[k % w.length];
      const b = w[(k + 1) % w.length];
      for (let t = 0; t < 1; t += 0.25) {
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        if (nearGate(x, y)) {
          pen = false;
          continue;
        }
        if (pen) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        pen = true;
      }
    }
    ctx.stroke();
    ctx.fillStyle = pal.wall;
    for (let k = 0; k < w.length; k += 6) {
      if (nearGate(w[k][0], w[k][1])) continue;
      ctx.beginPath();
      ctx.arc(w[k][0], w[k][1], 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const g of c.gates) {
      ctx.beginPath();
      ctx.arc(g[0], g[1], 11, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Берег.
  if (pal.coast) {
    coastPath(ctx, c);
    ctx.strokeStyle = pal.coast;
    ctx.lineWidth = num(pal.coastWidth, 1.5);
    if (glow) {
      ctx.shadowColor = pal.coast;
      ctx.shadowBlur = glow;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Координатна сітка й рамка.
  if (pal.grid) {
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 100; x < W; x += 100) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
    }
    for (let y = 100; y < H; y += 100) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
    }
    ctx.stroke();
    if (pal.gridLabel) {
      ctx.font = "600 13px 'Share Tech Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tag = (t, x, y) => {
        const w = ctx.measureText(t).width + 8;
        ctx.fillStyle = pal.land;
        ctx.fillRect(x - w / 2, y - 9, w, 18);
        ctx.fillStyle = pal.gridLabel;
        ctx.fillText(t, x, y);
      };
      for (let x = 100, n = 0; x < W; x += 100, n++) tag(String(n + 10).padStart(2, '0'), x, 14);
      for (let y = 100, n = 0; y < H; y += 100, n++) tag(String(n + 40), 20, y);
    }
  }
  if (pal.hud) drawHud(ctx, pal.hud);
  ctx.restore();
}

// Рамка в стилі приладу: кутові скоби, засічки по краях, приціли.
function drawHud(ctx, color) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  const m = 18;
  const L = 60;
  ctx.beginPath();
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
    ctx.moveTo(x, y + sy * L);
    ctx.lineTo(x, y);
    ctx.lineTo(x + sx * L, y);
  }
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 40) {
    const t = x % 200 === 0 ? 14 : 7;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, t);
    ctx.moveTo(x, H);
    ctx.lineTo(x, H - t);
  }
  for (let y = 0; y <= H; y += 40) {
    const t = y % 200 === 0 ? 14 : 7;
    ctx.moveTo(0, y);
    ctx.lineTo(t, y);
    ctx.moveTo(W, y);
    ctx.lineTo(W - t, y);
  }
  ctx.stroke();
  ctx.lineWidth = 2;
  for (const [x, y] of [[70, H / 2], [W - 70, H / 2]]) {
    ctx.beginPath();
    ctx.arc(x, y, 18, 0, Math.PI * 2);
    ctx.moveTo(x - 30, y);
    ctx.lineTo(x + 30, y);
    ctx.moveTo(x, y - 30);
    ctx.lineTo(x, y + 30);
    ctx.stroke();
  }
}

// Редактор рік: криві та контрольні точки поверх карти. sel = [ріка, точка] або null.
export function drawRiverOverlay(ctx, rivers, color, bg, sel, scale = 1) {
  const k = Math.max(1, Math.min(4, scale));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  rivers.forEach((ctrl, ri) => {
    if (ctrl.length < 2) return;
    const active = sel && sel[0] === ri;
    const path = riverPath(ctrl);
    ctx.globalAlpha = active ? 0.95 : 0.6;
    ctx.strokeStyle = color;
    ctx.lineWidth = (active ? 3 : 2) * k;
    ctx.beginPath();
    path.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.stroke();
    ctx.setLineDash([6 * k, 6 * k]);
    ctx.lineWidth = 1.5 * k;
    ctx.beginPath();
    ctrl.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctrl.forEach((p, pi) => {
      const on = active && sel[1] === pi;
      ctx.fillStyle = on ? color : bg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.arc(p[0], p[1], (on ? 7 : 5.5) * k + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  });
  ctx.restore();
}
