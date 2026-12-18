// Біоми генератора мап. Типовий колір кожного біому — змінні з theme.css (низ, середина, верх
// рамки висот) і колір візерунка: --map-b-<id>-lo/-mid/-hi/-ink, для peaks ще -peak
// (власні вершини замість спільної гірської рамки). ГМ може перевизначити кольори й візерунок
// і створити власні біоми — це дані мапи, а не тема.
// climate: t — температура, m — вологість (0..1); null — біом без кліматичних переваг,
// розкладається плямами за шумом. hw — тяжіння до висоти (+ гори, − низини).
// rain — скільки води біом дає річкам.

export const BIOMES = [
  { id: 'grass', label: 'РІВНИНИ', group: 'real', t: 0.55, m: 0.45, rain: 1, pattern: null, symbol: null },
  { id: 'forest', label: 'ПОМІРНИЙ ЛІС', group: 'real', t: 0.5, m: 0.65, rain: 1.1, pattern: 'stipple', symbol: 'tree' },
  { id: 'steppe', label: 'СТЕП', group: 'real', t: 0.6, m: 0.25, rain: 0.6, pattern: 'tufts', symbol: 'grass' },
  { id: 'taiga', label: 'ТАЙГА', group: 'real', t: 0.25, m: 0.6, rain: 1, pattern: 'conifer', symbol: 'pine' },
  { id: 'tundra', label: 'ТУНДРА', group: 'real', t: 0.12, m: 0.4, rain: 0.6, pattern: 'dashes', symbol: 'moss' },
  { id: 'ice', label: 'ЛЬОДОВИК', group: 'real', t: 0.0, m: 0.5, hw: 0.8, rain: 0.3, pattern: 'icecracks', peaks: true, symbol: 'snow' },
  { id: 'desert', label: 'ПІЩАНА ПУСТЕЛЯ', group: 'real', t: 0.92, m: 0.05, rain: 0.12, pattern: 'dunes', symbol: 'dunes' },
  { id: 'badlands', label: "КАМ'ЯНИСТІ ПУСТКИ", group: 'real', t: 0.78, m: 0.18, hw: 0.4, rain: 0.25, pattern: 'hatch', symbol: 'rocks' },
  { id: 'salt', label: 'СОЛОНЧАКИ', group: 'real', t: 0.82, m: 0.1, hw: -1, rain: 0.15, pattern: 'polygons', symbol: 'salt' },
  { id: 'savanna', label: 'САВАНА', group: 'real', t: 0.8, m: 0.35, rain: 0.7, pattern: 'sparse', symbol: 'acacia' },
  { id: 'jungle', label: 'ДЖУНГЛІ', group: 'real', t: 0.9, m: 0.85, rain: 1.7, pattern: 'dense', symbol: 'jungle' },
  { id: 'swamp', label: 'БОЛОТА', group: 'real', t: 0.6, m: 0.92, hw: -1, rain: 1.5, pattern: 'marsh', symbol: 'reeds' },
  { id: 'volcanic', label: 'ВУЛКАНІЧНІ ЗЕМЛІ', group: 'real', t: null, m: null, hw: 1.2, rain: 0.6, pattern: 'lava', peaks: true, symbol: 'volcano' },

  { id: 'terra', label: 'ТЕРАФОРМОВАНІ УГІДДЯ', group: 'lore', t: null, m: null, rain: 1, pattern: 'fields', symbol: 'field' },
  { id: 'urban', label: 'МІСЬКА ЗАБУДОВА', group: 'lore', t: null, m: null, hw: -0.6, rain: 0.8, pattern: 'blocks', symbol: 'city' },
  { id: 'ruins', label: 'РУЇНИ', group: 'lore', t: null, m: null, rain: 0.8, pattern: 'ruins', symbol: 'ruins' },
  { id: 'warzone', label: 'ЗОНА БОЙОВИХ ДІЙ', group: 'lore', t: null, m: null, rain: 0.7, pattern: 'craters', symbol: 'crater' },
  { id: 'glassed', label: 'ОСКЛІНІЛІ ПУСТКИ', group: 'lore', t: null, m: null, rain: 0.2, pattern: 'glass', symbol: 'cracks' },
  { id: 'toxic', label: 'ТОКСИЧНІ ПУСТКИ', group: 'lore', t: null, m: null, rain: 0.5, pattern: 'crosses', symbol: 'hazard' },
  { id: 'crystal', label: 'КРИСТАЛІЧНІ ПОЛЯ', group: 'lore', t: null, m: null, hw: 0.4, rain: 0.4, pattern: 'triangles', peaks: true, symbol: 'crystal' },
  { id: 'fungal', label: 'ГРИБНІ ЛІСИ', group: 'lore', t: null, m: 0.75, rain: 1.2, pattern: 'blobs', symbol: 'mushroom' },
  { id: 'xeno', label: 'КСЕНОФЛОРА', group: 'lore', t: null, m: 0.7, rain: 1.3, pattern: 'xeno', symbol: 'tendril' },
  { id: 'paracausal', label: 'ПАРАКАУЗАЛЬНА АНОМАЛІЯ', group: 'lore', t: null, m: null, rain: 0.8, pattern: 'rings', symbol: 'rings' },

  { id: 'regolith', label: 'РЕГОЛІТ', group: 'space', t: null, m: null, rain: 0, pattern: 'sparse', symbol: 'pit', peaks: true },
  { id: 'maria', label: 'БАЗАЛЬТОВІ РІВНИНИ', group: 'space', t: null, m: null, hw: -1.2, rain: 0, pattern: null, symbol: null, peaks: true },
  { id: 'asteroid', label: 'АСТЕРОЇДНА ПОРОДА', group: 'space', t: null, m: null, hw: 0.6, rain: 0, pattern: 'hatch', symbol: 'rocks', peaks: true },
];

export const DEFAULT_SHARES = { grass: 80, forest: 20 };

// Пресети часток біомів під тип світу. Кожен у сумі 100; dry — світ без води.
export const WORLD_PRESETS = [
  { id: 'temperate', label: 'ПОМІРНИЙ', shares: { grass: 30, forest: 25, steppe: 10, taiga: 10, tundra: 8, desert: 5, savanna: 4, jungle: 4, swamp: 4 } },
  { id: 'desert', label: 'ПУСТЕЛЬНИЙ', shares: { desert: 45, badlands: 25, salt: 12, steppe: 8, savanna: 5, grass: 5 } },
  { id: 'ice', label: 'КРИЖАНИЙ', shares: { ice: 40, tundra: 35, taiga: 15, badlands: 5, salt: 5 } },
  { id: 'volcanic', label: 'ВУЛКАНІЧНИЙ', shares: { volcanic: 40, badlands: 25, glassed: 10, desert: 10, steppe: 10, toxic: 5 } },
  { id: 'jungle', label: 'ТРОПІЧНИЙ', shares: { jungle: 45, savanna: 20, swamp: 15, grass: 10, forest: 10 } },
  { id: 'swamp', label: 'БОЛОТЯНИЙ', shares: { swamp: 40, forest: 20, jungle: 15, fungal: 15, grass: 10 } },
  { id: 'steppe', label: 'СТЕПОВИЙ', shares: { steppe: 45, grass: 25, savanna: 15, badlands: 10, forest: 5 } },
  { id: 'terraform', label: 'ТЕРАФОРМОВАНИЙ', shares: { terra: 30, urban: 10, grass: 20, badlands: 20, desert: 10, tundra: 10 } },
  { id: 'urban', label: 'МІСТО-СВІТ', shares: { urban: 60, ruins: 15, terra: 10, grass: 15 } },
  { id: 'war', label: 'СПУСТОШЕНИЙ ВІЙНОЮ', shares: { warzone: 25, ruins: 20, glassed: 20, badlands: 15, toxic: 10, urban: 10 } },
  { id: 'moon', label: 'СУПУТНИК', dry: true, shares: { regolith: 50, maria: 30, asteroid: 10, ice: 10 } },
  { id: 'asteroid', label: 'АСТЕРОЇД', dry: true, shares: { asteroid: 55, regolith: 30, crystal: 10, ice: 5 } },
  { id: 'xeno', label: 'ЧУЖИЙ', shares: { xeno: 35, crystal: 20, fungal: 20, paracausal: 10, grass: 15 } },
];

export const PATTERNS = [
  { id: null, label: 'БЕЗ ВІЗЕРУНКА' },
  { id: 'stipple', label: 'КРАПКИ' },
  { id: 'dense', label: 'ГУСТІ КРАПКИ' },
  { id: 'sparse', label: 'РІДКІ КРАПКИ' },
  { id: 'xeno', label: 'НЕРІВНІ КРАПКИ' },
  { id: 'blobs', label: 'ПЛЯМИ' },
  { id: 'tufts', label: 'ТРАВА' },
  { id: 'conifer', label: 'ЯЛИНКИ' },
  { id: 'dashes', label: 'РИСКИ' },
  { id: 'marsh', label: 'ОСОКА' },
  { id: 'dunes', label: 'ДЮНИ' },
  { id: 'hatch', label: 'ШТРИХУВАННЯ' },
  { id: 'fields', label: 'ПОЛЯ' },
  { id: 'blocks', label: 'КВАРТАЛИ' },
  { id: 'ruins', label: 'РУЇНИ' },
  { id: 'crosses', label: 'ХРЕСТИКИ' },
  { id: 'triangles', label: 'ТРИКУТНИКИ' },
  { id: 'craters', label: 'ВИРВИ' },
  { id: 'rings', label: 'КІЛЬЦЯ' },
  { id: 'glass', label: 'ТРІЩИНИ' },
  { id: 'lava', label: 'ЛАВА' },
  { id: 'icecracks', label: 'КРИГА' },
  { id: 'polygons', label: 'ПОЛІГОНИ' },
];

// Значки біомів — векторні символи поверх заливки (mapgen/symbols.js малює, генератор
// розставляє). r — радіус у px мапи при розмірі 100 %, gap — відстань між значками в радіусах,
// veg — не ставиться на гірських смугах.
export const SYMBOLS = [
  { id: null, label: 'БЕЗ ЗНАЧКА' },
  { id: 'tree', label: 'ЛИСТЯНІ ДЕРЕВА', r: 5, gap: 2.1, veg: true },
  { id: 'pine', label: 'ХВОЙНІ ДЕРЕВА', r: 5.5, gap: 1.9, veg: true },
  { id: 'jungle', label: 'ГУСТІ ЗАРОСТІ', r: 6, gap: 1.8, veg: true },
  { id: 'palm', label: 'ПАЛЬМИ', r: 6, gap: 2.4, veg: true },
  { id: 'acacia', label: 'АКАЦІЇ', r: 5.5, gap: 3.4, veg: true },
  { id: 'grass', label: 'ТРАВА', r: 4, gap: 3.2, veg: true },
  { id: 'moss', label: 'МОХ', r: 4, gap: 3.2, veg: true },
  { id: 'reeds', label: 'ОЧЕРЕТ', r: 4.5, gap: 2.8, veg: true },
  { id: 'flowers', label: 'КВІТИ', r: 3.5, gap: 3, veg: true },
  { id: 'cactus', label: 'КАКТУСИ', r: 5, gap: 3.6, veg: true },
  { id: 'mushroom', label: 'ГРИБИ', r: 5, gap: 2.4, veg: true },
  { id: 'tendril', label: 'ПАГОНИ', r: 5, gap: 2.4, veg: true },
  { id: 'dunes', label: 'ДЮНИ', r: 7, gap: 2.4 },
  { id: 'rocks', label: 'КАМЕНІ', r: 5, gap: 3 },
  { id: 'hills', label: 'ПАГОРБИ', r: 7, gap: 2.2 },
  { id: 'salt', label: 'СОЛЬОВІ ПЛИТИ', r: 4.5, gap: 2.6 },
  { id: 'snow', label: 'СНІЖИНКИ', r: 4.5, gap: 3.4 },
  { id: 'volcano', label: 'ВУЛКАНИ', r: 7, gap: 3 },
  { id: 'cracks', label: 'ТРІЩИНИ', r: 6, gap: 2.8 },
  { id: 'crystal', label: 'КРИСТАЛИ', r: 6, gap: 2.6 },
  { id: 'field', label: 'ПОЛЯ', r: 6, gap: 2.1 },
  { id: 'city', label: 'КВАРТАЛИ', r: 6, gap: 1.9 },
  { id: 'dome', label: 'КУПОЛИ', r: 5.5, gap: 2.8 },
  { id: 'tower', label: 'ВЕЖІ', r: 6, gap: 3.4 },
  { id: 'ruins', label: 'РУЇНИ', r: 5.5, gap: 2.6 },
  { id: 'crater', label: 'ВИРВИ', r: 5.5, gap: 2.5 },
  { id: 'pit', label: 'КРАТЕРИ', r: 4.5, gap: 4.2 },
  { id: 'wreck', label: 'УЛАМКИ', r: 6, gap: 3.2 },
  { id: 'cross', label: 'ХРЕСТИ', r: 4, gap: 3 },
  { id: 'hazard', label: 'НЕБЕЗПЕКА', r: 5.5, gap: 3.4 },
  { id: 'rings', label: 'КІЛЬЦЯ', r: 6, gap: 3 },
  { id: 'dot', label: 'КРАПКИ', r: 2, gap: 4 },
];
export const SYMBOL_BY_ID = Object.fromEntries(SYMBOLS.filter((s) => s.id).map((s) => [s.id, s]));

// Рослинні візерунки не малюються на високих гірських смугах.
export const VEG_PATTERNS = new Set(['stipple', 'dense', 'sparse', 'xeno', 'blobs', 'tufts', 'conifer']);

// --- візерунки: покриття 0..1 в пікселі (x, y) ---

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function hash2(i, j, s = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function dot(x, y, s, r, hex) {
  const j = Math.floor(y / s);
  const ox = hex && j & 1 ? s / 2 : 0;
  const i = Math.floor((x - ox) / s);
  const dx = x - ox - (i + 0.5) * s;
  const dy = y - (j + 0.5) * s;
  return clamp01(r - Math.sqrt(dx * dx + dy * dy) + 0.5);
}

function jdot(x, y, s, r0, r1, p, salt) {
  const i = Math.floor(x / s);
  const j = Math.floor(y / s);
  if (hash2(i, j, salt) > p) return 0;
  const cx = (i + 0.25 + 0.5 * hash2(i, j, salt + 1)) * s;
  const cy = (j + 0.25 + 0.5 * hash2(i, j, salt + 2)) * s;
  const r = r0 + (r1 - r0) * hash2(i, j, salt + 3);
  const dx = x - cx;
  const dy = y - cy;
  return clamp01(r - Math.sqrt(dx * dx + dy * dy) + 0.5);
}

function line(v, s, th) {
  const m = ((v % s) + s) % s;
  return clamp01(th / 2 - Math.abs(m - s / 2) + 0.5);
}

function ring(x, y, s, r0, r1, p, th, salt) {
  const i = Math.floor(x / s);
  const j = Math.floor(y / s);
  if (hash2(i, j, salt) > p) return 0;
  const cx = (i + 0.3 + 0.4 * hash2(i, j, salt + 1)) * s;
  const cy = (j + 0.3 + 0.4 * hash2(i, j, salt + 2)) * s;
  const r = r0 + (r1 - r0) * hash2(i, j, salt + 3);
  const dx = x - cx;
  const dy = y - cy;
  const d = Math.sqrt(dx * dx + dy * dy);
  return { d, r, c: clamp01(th / 2 - Math.abs(d - r) + 0.5) };
}

// Крок візерунків за замовчуванням (щільність 100 %): елементи рідше, ніж у базових клітинках.
export const PATTERN_GAP = 1.5;

// noise — функція шуму (x, y) → -1..1, потрібна візерункам-тріщинам.
// g — множник кроку між елементами (більше — рідше); розмір елементів задає масштаб x, y.
export function patternCov(type, x, y, noise, g = PATTERN_GAP) {
  switch (type) {
    case 'stipple':
      return dot(x, y, 5 * g, 1.25, true);
    case 'dense':
      return dot(x, y, 4 * g, 1.2, true);
    case 'sparse':
      return jdot(x, y, 10 * g, 1.1, 1.7, 0.55, 11);
    case 'xeno':
      return jdot(x, y, 6 * g, 1, 1.9, 0.85, 13);
    case 'blobs':
      return jdot(x, y, 11 * g, 1.6, 3.6, 0.8, 17);
    case 'tufts': {
      const s = 9 * g;
      const j = Math.floor(y / s);
      const ox = j & 1 ? s / 2 : 0;
      const u = ((x - ox) % s + s) % s - s / 2;
      const v = (y % s + s) % s - s / 2;
      if (Math.abs(v) > 2) return 0;
      return clamp01(0.6 - Math.abs(Math.abs(u) - (2 - v) * 0.5) + 0.5) * (Math.abs(u) <= 2.2 ? 1 : 0);
    }
    case 'conifer': {
      const s = 7 * g;
      const j = Math.floor(y / s);
      const ox = j & 1 ? s / 2 : 0;
      const u = ((x - ox) % s + s) % s - s / 2;
      const v = (y % s + s) % s - s / 2;
      if (v < -2.5 || v > 2) return 0;
      return clamp01((v + 2.5) * 0.55 - Math.abs(u) + 0.5);
    }
    case 'dashes':
    case 'marsh': {
      const s = (type === 'marsh' ? 7 : 11) * g;
      const len = type === 'marsh' ? 4.5 : 3.5;
      const hy = s * 0.6;
      const j = Math.floor(y / hy);
      const ox = j & 1 ? s / 2 : 0;
      const u = ((x - ox) % s + s) % s - s / 2;
      const v = (y % hy + hy) % hy - hy / 2;
      if (Math.abs(u) > len / 2) return 0;
      return clamp01(0.6 - Math.abs(v) + 0.5);
    }
    case 'dunes':
      return line(y + 3 * Math.sin(x * 0.11 + Math.floor(y / (9 * g)) * 1.7), 9 * g, 1);
    case 'hatch':
      return line((x + y) * 0.7071, 6 * g, 0.9);
    case 'fields': {
      const s = 14 * g;
      return Math.max(line(x, s, 0.9), line(y, s, 0.9));
    }
    case 'blocks': {
      const s = 8;
      const i = Math.floor(x / s);
      const j = Math.floor(y / s);
      const u = x - i * s;
      const v = y - j * s;
      if (hash2(i, j, 5) < 1 - 0.8 / (g * g)) return 0;
      return u >= 1 && u < s - 1.5 && v >= 1 && v < s - 1.5 ? 0.7 : 0;
    }
    case 'ruins': {
      const s = 12 * g;
      const i = Math.floor(x / s);
      const j = Math.floor(y / s);
      let c = 0;
      if (hash2(i, j, 7) > 0.45) c = Math.max(c, line(x, s, 1));
      if (hash2(i, j, 8) > 0.45) c = Math.max(c, line(y, s, 1));
      return c;
    }
    case 'crosses': {
      const s = 12 * g;
      const j = Math.floor(y / s);
      const ox = j & 1 ? s / 2 : 0;
      const u = Math.abs(((x - ox) % s + s) % s - s / 2);
      const v = Math.abs((y % s + s) % s - s / 2);
      const a = (u < 2.8 && v < 0.7) || (v < 2.8 && u < 0.7);
      return a ? 1 : 0;
    }
    case 'triangles': {
      const s = 11 * g;
      const j = Math.floor(y / s);
      const ox = j & 1 ? s / 2 : 0;
      const u = ((x - ox) % s + s) % s - s / 2;
      const v = (y % s + s) % s - s / 2;
      if (v < -3 || v > 2.5) return 0;
      return clamp01((v + 3) * 0.5 - Math.abs(u) + 0.5);
    }
    case 'craters': {
      const r = ring(x, y, 20 * g, 2.5, 6.5, 0.75, 1.1, 21);
      if (!r) return 0;
      return Math.max(r.c, r.d < r.r ? 0.25 : 0);
    }
    case 'rings': {
      const r = ring(x, y, 24 * g, 5, 8, 0.8, 1, 31);
      if (!r) return 0;
      return Math.max(r.c, clamp01(0.5 - Math.abs(r.d - r.r * 0.5) + 0.5));
    }
    case 'glass':
      return noise ? clamp01((0.045 - Math.abs(noise((x * 0.025) / g, (y * 0.025) / g))) * 30) : 0;
    case 'lava':
      return noise ? clamp01((0.04 - Math.abs(noise((x * 0.018) / g + 40, (y * 0.018) / g))) * 30) : 0;
    case 'icecracks':
      return noise ? 0.6 * clamp01((0.03 - Math.abs(noise((x * 0.015) / g + 90, (y * 0.015) / g))) * 40) : 0;
    case 'polygons':
      return noise ? 0.8 * clamp01((0.05 - Math.abs(noise((x * 0.06) / g + 70, (y * 0.06) / g))) * 25) : 0;
    default:
      return 0;
  }
}
