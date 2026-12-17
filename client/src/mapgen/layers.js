// Шари поверх згенерованого рельєфу: річки, території фракцій, сітка, позначки.
// Усе малюється в координатах мапи W×H; кольори приходять готовими рядками з --map-*.
//
// Території — растр TW×TH (клітинка TR px), у клітинці id фракції (0 — нічия). На екрані
// заливка береться з растра, а межа — ізолінія 0.5 розмитого поля (marching squares),
// тож пензель дає плавні кордони. Шар обрізається маскою суші.

import { H, W } from './generate.js';

export const TR = 4;
export const TW = W / TR;
export const TH = H / TR;

export const LABEL_KINDS = [
  { id: 'capital', label: 'СТОЛИЦЯ' },
  { id: 'city', label: 'МІСТО' },
  { id: 'town', label: 'СЕЛИЩЕ' },
  { id: 'point', label: 'ТОЧКА' },
  { id: 'peak', label: 'ВЕРШИНА' },
  { id: 'water', label: 'ВОДОЙМА' },
  { id: 'region', label: 'РЕГІОН' },
];

// ---------------- території ----------------

export function paint(terr, x, y, r, value) {
  const i0 = Math.max(0, Math.floor((x - r) / TR));
  const i1 = Math.min(TW - 1, Math.floor((x + r) / TR));
  const j0 = Math.max(0, Math.floor((y - r) / TR));
  const j1 = Math.min(TH - 1, Math.floor((y + r) / TR));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) * TR - x;
      const dy = (j + 0.5) * TR - y;
      if (dx * dx + dy * dy <= r * r) terr[j * TW + i] = value;
    }
  }
}

// Відрізок між двома точками руху пензля — щоб швидкий рух не лишав проміжків.
export function paintStroke(terr, x0, y0, x1, y1, r, value) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(d / (r * 0.4)));
  for (let k = 0; k <= n; k++) paint(terr, x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, r, value);
}

export function clearFaction(terr, id) {
  for (let i = 0; i < terr.length; i++) if (terr[i] === id) terr[i] = 0;
}

// RLE для збереження: [значення, довжина, …].
export function encodeTerr(terr) {
  const out = [];
  let v = terr[0];
  let n = 0;
  for (let i = 0; i < terr.length; i++) {
    if (terr[i] === v) n++;
    else {
      out.push(v, n);
      v = terr[i];
      n = 1;
    }
  }
  out.push(v, n);
  return out;
}

export function decodeTerr(rle) {
  const terr = new Uint8Array(TW * TH);
  if (!Array.isArray(rle)) return terr;
  let p = 0;
  for (let k = 0; k + 1 < rle.length && p < terr.length; k += 2) {
    const end = Math.min(terr.length, p + rle[k + 1]);
    terr.fill(rle[k], p, end);
    p = end;
  }
  return terr;
}

function blurred(terr, id) {
  const a = new Float32Array(TW * TH);
  const b = new Float32Array(TW * TH);
  for (let j = 0; j < TH; j++) {
    for (let i = 0; i < TW; i++) {
      let s = 0;
      for (let d = -1; d <= 1; d++) {
        const ii = i + d;
        if (ii >= 0 && ii < TW && terr[j * TW + ii] === id) s++;
      }
      a[j * TW + i] = s;
    }
  }
  for (let j = 0; j < TH; j++) {
    for (let i = 0; i < TW; i++) {
      let s = 0;
      for (let d = -1; d <= 1; d++) {
        const jj = j + d;
        if (jj >= 0 && jj < TH) s += a[jj * TW + i];
      }
      b[j * TW + i] = s / 9;
    }
  }
  return b;
}

// Ізолінія поля F (w×h) на рівні T, зшита в ламані (масиви [x, y] у клітинках сітки), щоб
// пунктир ішов уздовж лінії, а не починався заново на кожному відрізку.
function isoLines(F, w, h, T) {
  const pts = [];
  const links = [];
  const at = new Map();
  const segs = [];
  const point = (x, y) => {
    const k = `${x.toFixed(4)},${y.toFixed(4)}`;
    let id = at.get(k);
    if (id === undefined) {
      id = pts.length;
      pts.push([x, y]);
      links.push([]);
      at.set(k, id);
    }
    return id;
  };
  const lerp = (a, b) => (b === a ? 0.5 : (T - a) / (b - a));
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const va = F[j * w + i];
      const vb = F[j * w + i + 1];
      const vc = F[(j + 1) * w + i + 1];
      const vd = F[(j + 1) * w + i];
      const c = (va >= T ? 8 : 0) | (vb >= T ? 4 : 0) | (vc >= T ? 2 : 0) | (vd >= T ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const e = [
        () => point(i + lerp(va, vb), j),
        () => point(i + 1, j + lerp(vb, vc)),
        () => point(i + lerp(vd, vc), j + 1),
        () => point(i, j + lerp(va, vd)),
      ];
      const pairs = {
        1: [[3, 2]], 14: [[3, 2]], 2: [[1, 2]], 13: [[1, 2]], 3: [[3, 1]], 12: [[3, 1]],
        4: [[0, 1]], 11: [[0, 1]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 9: [[0, 2]],
        7: [[3, 0]], 8: [[3, 0]], 10: [[0, 1], [2, 3]],
      }[c];
      for (const [p, q] of pairs) {
        const a = e[p]();
        const b = e[q]();
        if (a === b) continue;
        links[a].push(segs.length);
        links[b].push(segs.length);
        segs.push([a, b]);
      }
    }
  }
  const used = new Uint8Array(segs.length);
  const lines = [];
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const line = [segs[s0][0], segs[s0][1]];
    for (const fwd of [true, false]) {
      for (;;) {
        const end = fwd ? line[line.length - 1] : line[0];
        const next = links[end].find((k) => !used[k]);
        if (next === undefined) break;
        used[next] = 1;
        const other = segs[next][0] === end ? segs[next][1] : segs[next][0];
        if (fwd) line.push(other);
        else line.unshift(other);
      }
    }
    lines.push(line.map((k) => pts[k]));
  }
  return lines;
}

function strokeLines(ctx, lines, sx, sy, ox = 0, oy = 0, minLen = 2) {
  for (const line of lines) {
    if (line.length < minLen) continue;
    ctx.beginPath();
    ctx.moveTo((line[0][0] + ox) * sx, (line[0][1] + oy) * sy);
    for (let k = 1; k < line.length; k++) ctx.lineTo((line[k][0] + ox) * sx, (line[k][1] + oy) * sy);
    ctx.stroke();
  }
}

let overlay = null;
let small = null;
let landCanvas = null;
let landSrc = null;

function hexRgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return [0, 0, 0];
  return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
}

function landCanvasFor(land) {
  if (landSrc === land.data && landCanvas) return landCanvas;
  landCanvas = document.createElement('canvas');
  landCanvas.width = land.GW;
  landCanvas.height = land.GH;
  const img = landCanvas.getContext('2d').createImageData(land.GW, land.GH);
  for (let i = 0; i < land.data.length; i++) img.data[i * 4 + 3] = land.data[i] ? 255 : 0;
  landCanvas.getContext('2d').putImageData(img, 0, 0);
  landSrc = land.data;
  return landCanvas;
}

// Вигляд території: прозорість заливки, візерунок заливки, контур. Для фракцій і зон.
export const FILL_KINDS = [
  { id: 'solid', label: 'СУЦІЛЬНА' },
  { id: 'hatch', label: 'ШТРИХ' },
  { id: 'cross', label: 'СІТКА' },
  { id: 'dots', label: 'КРАПКИ' },
  { id: 'none', label: 'БЕЗ ЗАЛИВКИ' },
];
export const LINE_KINDS = [
  { id: 'solid', label: 'СУЦІЛЬНИЙ' },
  { id: 'dashed', label: 'ПУНКТИР' },
  { id: 'dotted', label: 'КРАПКИ' },
  { id: 'none', label: 'БЕЗ КОНТУРУ' },
];
export const FACTION_LOOK = { opacity: 35, fill: 'solid', line: 'solid', width: 3 };
export const ZONE_LOOK = { opacity: 55, fill: 'hatch', line: 'dashed', width: 3 };
const DASH = { solid: [], dashed: [16, 10], dotted: [1, 9] };

const patterns = new Map();
export function patternFor(ctx, kind, color) {
  const key = `${kind}|${color}`;
  if (patterns.has(key)) return ctx.createPattern(patterns.get(key), 'repeat');
  const n = 16;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d');
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 2.5;
  g.lineCap = 'square';
  const diag = (flip) => {
    g.beginPath();
    for (const o of [-n, 0, n]) {
      if (flip) { g.moveTo(o, 0); g.lineTo(o + n, n); } else { g.moveTo(o, n); g.lineTo(o + n, 0); }
    }
    g.stroke();
  };
  if (kind === 'hatch' || kind === 'cross') diag(false);
  if (kind === 'cross') diag(true);
  if (kind === 'dots') {
    g.beginPath();
    g.arc(n / 2, n / 2, 2.6, 0, Math.PI * 2);
    g.fill();
  }
  patterns.set(key, c);
  return ctx.createPattern(c, 'repeat');
}

let mask = null;
export function drawFactions(ctx, terr, factions, land, defaults = FACTION_LOOK) {
  if (!factions.length || !land) return;
  const byId = new Map(factions.map((f) => [f.id, f]));
  const present = new Set();
  for (let i = 0; i < terr.length; i++) if (terr[i] && byId.has(terr[i])) present.add(terr[i]);
  if (!present.size) return;

  if (!overlay) {
    overlay = document.createElement('canvas');
    overlay.width = W;
    overlay.height = H;
    mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    small = document.createElement('canvas');
    small.width = TW;
    small.height = TH;
  }
  const o = overlay.getContext('2d');
  const m = mask.getContext('2d');
  const sctx = small.getContext('2d');
  o.globalCompositeOperation = 'source-over';
  o.clearRect(0, 0, W, H);

  for (const id of present) {
    const f = byId.get(id);
    const st = { ...defaults, ...f.look };
    // Заливка: маска території (м'які краї з растра) → колір або візерунок усередині маски.
    if (st.fill !== 'none' && st.opacity > 0) {
      const img = sctx.createImageData(TW, TH);
      for (let i = 0; i < terr.length; i++) if (terr[i] === id) img.data[i * 4 + 3] = 255;
      sctx.putImageData(img, 0, 0);
      m.globalCompositeOperation = 'source-over';
      m.clearRect(0, 0, W, H);
      m.imageSmoothingEnabled = true;
      m.drawImage(small, 0, 0, W, H);
      m.globalCompositeOperation = 'source-in';
      m.fillStyle = st.fill === 'solid' ? f.color : patternFor(m, st.fill, f.color);
      m.fillRect(0, 0, W, H);
      o.globalAlpha = Math.max(0, Math.min(100, st.opacity)) / 100;
      o.drawImage(mask, 0, 0);
      o.globalAlpha = 1;
    }
    if (st.line !== 'none' && st.width > 0) {
      o.lineCap = 'round';
      o.lineJoin = 'round';
      o.lineWidth = st.width;
      o.setLineDash(DASH[st.line] || []);
      o.strokeStyle = f.color;
      strokeLines(o, isoLines(blurred(terr, id), TW, TH, 0.5), TR, TR, 0.5, 0.5);
      o.setLineDash([]);
    }
  }

  o.globalCompositeOperation = 'destination-in';
  o.drawImage(landCanvasFor(land), 0, 0, W, H);
  o.globalCompositeOperation = 'source-over';
  ctx.drawImage(overlay, 0, 0);
}

// ---------------- річки й сітка ----------------

export function drawRivers(ctx, rivers, color) {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const r of rivers) {
    for (let i = 0; i < r.x.length - 1; i++) {
      ctx.lineWidth = (r.w[i] + r.w[i + 1]) / 2;
      ctx.beginPath();
      ctx.moveTo(r.x[i], r.y[i]);
      ctx.lineTo(r.x[i + 1], r.y[i + 1]);
      ctx.stroke();
    }
  }
}

export function drawGrid(ctx, color, cols = 12, rows = 9) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 1; i < cols; i++) {
    const x = Math.round((i * W) / cols);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let j = 1; j < rows; j++) {
    const y = Math.round((j * H) / rows);
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
}

// ---------------- позначки ----------------

const SERIF = "'Cormorant Garamond', Georgia, serif";
const CAPS = "'Cinzel', Georgia, serif";

// Шрифти можна замінити стилем мапи: c.fonts = { serif, caps }.
const STYLE = {
  capital: { font: '700 30px SERIF', marker: 'capital' },
  city: { font: '700 25px SERIF', marker: 'city' },
  town: { font: '700 20px SERIF', marker: 'town' },
  point: { font: 'italic 600 17px SERIF', marker: 'dot' },
  peak: { font: '700 17px SERIF', marker: 'peak' },
  water: { font: 'italic 600 20px SERIF', center: true, water: true },
  region: { font: '600 32px CAPS', center: true, spacing: 6 },
};
const fontOf = (f, fonts) => f.replace('SERIF', fonts?.serif || SERIF).replace('CAPS', fonts?.caps || CAPS);

function marker(ctx, kind, x, y, c) {
  ctx.lineWidth = 2;
  ctx.strokeStyle = c.ink;
  ctx.fillStyle = c.halo;
  if (kind === 'capital' || kind === 'city' || kind === 'town') {
    const r = kind === 'capital' ? 8 : kind === 'city' ? 7 : 6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (kind !== 'town') {
      ctx.fillStyle = c.ink;
      ctx.beginPath();
      ctx.arc(x, y, kind === 'capital' ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (kind === 'capital') {
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    return kind === 'capital' ? 12 : r;
  }
  if (kind === 'dot') {
    ctx.fillStyle = c.ink;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    return 4;
  }
  if (kind === 'peak') {
    ctx.fillStyle = c.ink;
    ctx.beginPath();
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x + 8, y + 6);
    ctx.lineTo(x - 8, y + 6);
    ctx.closePath();
    ctx.fill();
    return 8;
  }
  return 0;
}

function textOut(ctx, text, x, y, fill, halo, haloW) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = haloW;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// Малює позначки, повертає рамки для влучання мишею: { id, x0, y0, x1, y1 }.
export function drawLabels(ctx, labels, c, selectedId) {
  const boxes = [];
  for (const l of labels) {
    const st = STYLE[l.kind] || STYLE.point;
    const name = c.upper ? (l.name || '').toUpperCase() : l.name || '';
    const sub = c.upper ? (l.sub || '').toUpperCase() : l.sub || '';
    ctx.save();
    ctx.translate(l.x, l.y);
    if (st.center && l.angle) ctx.rotate((l.angle * Math.PI) / 180);
    const mr = st.marker ? marker(ctx, st.marker, 0, 0, c) : 0;
    ctx.font = fontOf(st.font, c.fonts);
    if ('letterSpacing' in ctx) ctx.letterSpacing = st.spacing ? `${st.spacing}px` : c.upper ? '2px' : '0px';
    ctx.textBaseline = 'middle';
    const fill = st.water ? c.water : c.ink;
    const nameW = ctx.measureText(name).width;
    const size = parseFloat(st.font.match(/(\d+)px/)[1]);
    let bx0;
    let bx1;
    let by0;
    let by1;
    if (st.center) {
      ctx.textAlign = 'center';
      textOut(ctx, name, 0, 0, fill, c.halo, st.water ? 3 : 4);
      bx0 = -nameW / 2;
      bx1 = nameW / 2;
      by0 = -size * 0.6;
      by1 = size * 0.6;
    } else {
      ctx.textAlign = 'left';
      const tx = mr + 6;
      if (name) textOut(ctx, name, tx, 0, fill, c.halo, 4);
      bx0 = -mr;
      bx1 = name ? tx + nameW : mr;
      by0 = -Math.max(mr, size * 0.6);
      by1 = Math.max(mr, size * 0.6);
    }
    if (sub) {
      const sf = Math.round(size * 0.62);
      ctx.font = fontOf(`italic 600 ${sf}px SERIF`, c.fonts);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      const sw = ctx.measureText(sub).width;
      const sy = by1 + sf * 0.55;
      const sx = st.center ? 0 : mr + 6;
      textOut(ctx, sub, sx, sy, fill, c.halo, 3);
      if (st.center) {
        bx0 = Math.min(bx0, -sw / 2);
        bx1 = Math.max(bx1, sw / 2);
      } else {
        bx1 = Math.max(bx1, sx + sw);
      }
      by1 = sy + sf * 0.55;
    }
    if (selectedId === l.id) {
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = c.select;
      ctx.strokeRect(bx0 - 6, by0 - 6, bx1 - bx0 + 12, by1 - by0 + 12);
      ctx.setLineDash([]);
    }
    ctx.restore();
    // Рамка в координатах мапи (для поверненого підпису — описаний прямокутник).
    const a = st.center && l.angle ? (l.angle * Math.PI) / 180 : 0;
    const pts = [[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]].map(([px, py]) => [
      l.x + px * Math.cos(a) - py * Math.sin(a),
      l.y + px * Math.sin(a) + py * Math.cos(a),
    ]);
    boxes.push({
      id: l.id,
      x0: Math.min(...pts.map((p) => p[0])) - 4,
      x1: Math.max(...pts.map((p) => p[0])) + 4,
      y0: Math.min(...pts.map((p) => p[1])) - 4,
      y1: Math.max(...pts.map((p) => p[1])) + 4,
    });
  }
  return boxes;
}

export function hitLabel(boxes, x, y) {
  for (let k = boxes.length - 1; k >= 0; k--) {
    const b = boxes[k];
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return b.id;
  }
  return null;
}

// mark — дія пензля висот у центрі: raise «+», lower «−», flatten «=», smooth «~».
export function drawBrush(ctx, x, y, r, color, mark = null) {
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  if (mark) {
    const k = Math.min(9, r * 0.4);
    ctx.setLineDash([]);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (mark === 'raise' || mark === 'lower') {
      ctx.moveTo(x - k, y);
      ctx.lineTo(x + k, y);
      if (mark === 'raise') {
        ctx.moveTo(x, y - k);
        ctx.lineTo(x, y + k);
      }
    } else if (mark === 'flatten') {
      ctx.moveTo(x - k, y - k * 0.35);
      ctx.lineTo(x + k, y - k * 0.35);
      ctx.moveTo(x - k, y + k * 0.35);
      ctx.lineTo(x + k, y + k * 0.35);
    } else {
      ctx.moveTo(x - k, y);
      ctx.bezierCurveTo(x - k / 2, y - k * 0.8, x, y - k * 0.8, x, y);
      ctx.bezierCurveTo(x, y + k * 0.8, x + k / 2, y + k * 0.8, x + k, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------- назви фракцій ----------------

// Точка для назви — найглибша клітинка території на суші (найдальша від її краю, полюс
// недосяжності): у підковоподібній території центр мас може випасти за межі або у воду.
// Кеш за версією растра: під час руху миші не перераховуємо.
const centersCache = new Map();

export function factionCenters(terr, factions, land, version, slot = 'factions') {
  const key = `${version}|${factions.map((f) => f.id).join(',')}`;
  const hit = centersCache.get(slot);
  if (hit && hit.key === key && hit.land === land?.data) return hit.list;
  const list = [];
  const INF = 1e9;
  const d = new Float32Array(TW * TH);
  for (const f of factions) {
    let any = false;
    for (let j = 0; j < TH; j++) {
      for (let i = 0; i < TW; i++) {
        const k = j * TW + i;
        let inside = terr[k] === f.id;
        if (inside && land) {
          const gx = Math.min(land.GW - 1, Math.floor(((i + 0.5) * TR * land.GW) / W));
          const gy = Math.min(land.GH - 1, Math.floor(((j + 0.5) * TR * land.GH) / H));
          inside = land.data[gy * land.GW + gx] === 1;
        }
        d[k] = inside ? INF : 0;
        if (inside) any = true;
      }
    }
    if (!any) continue;
    // Фаскова відстань 3-4 у два проходи.
    for (let j = 0; j < TH; j++) {
      for (let i = 0; i < TW; i++) {
        const k = j * TW + i;
        if (d[k] === 0) continue;
        let v = d[k];
        if (i > 0) v = Math.min(v, d[k - 1] + 3);
        if (j > 0) {
          v = Math.min(v, d[k - TW] + 3);
          if (i > 0) v = Math.min(v, d[k - TW - 1] + 4);
          if (i < TW - 1) v = Math.min(v, d[k - TW + 1] + 4);
        } else v = Math.min(v, 3);
        if (i === 0) v = Math.min(v, 3);
        d[k] = v;
      }
    }
    let best = -1;
    let bv = 0;
    for (let j = TH - 1; j >= 0; j--) {
      for (let i = TW - 1; i >= 0; i--) {
        const k = j * TW + i;
        if (d[k] === 0) continue;
        let v = d[k];
        if (i < TW - 1) v = Math.min(v, d[k + 1] + 3);
        else v = Math.min(v, 3);
        if (j < TH - 1) {
          v = Math.min(v, d[k + TW] + 3);
          if (i < TW - 1) v = Math.min(v, d[k + TW + 1] + 4);
          if (i > 0) v = Math.min(v, d[k + TW - 1] + 4);
        } else v = Math.min(v, 3);
        d[k] = v;
        if (v > bv) { bv = v; best = k; }
      }
    }
    if (best < 0) continue;
    list.push({ id: f.id, x: ((best % TW) + 0.5) * TR, y: (Math.floor(best / TW) + 0.5) * TR, r: (bv / 3) * TR });
  }
  centersCache.set(slot, { key, land: land?.data, list });
  return list;
}

// Назва фракції в найглибшій точці території; розмір — від «товщини» території.
export function drawFactionNames(ctx, factions, centers, halo, fonts, ink) {
  const caps = fonts?.caps || CAPS;
  const byId = new Map(factions.map((f) => [f.id, f]));
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const c of centers) {
    const f = byId.get(c.id);
    const name = (f?.name || '').trim();
    if (!name) continue;
    let size = Math.max(16, Math.min(44, c.r * 0.5));
    ctx.font = `700 ${size}px ${caps}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(size * 0.18)}px`;
    const w = ctx.measureText(name).width;
    const room = Math.max(c.r * 3.2, 120);
    if (w > room) {
      size = Math.max(12, (size * room) / w);
      ctx.font = `700 ${size}px ${caps}`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(size * 0.18)}px`;
    }
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(3, size * 0.16);
    ctx.strokeText(name, c.x, c.y);
    ctx.fillStyle = ink || f.color;
    ctx.fillText(name, c.x, c.y);
  }
  ctx.restore();
}

// Пунктир уздовж берега на відстані dist пікселів мапи (простий стиль): ізолінія поля
// відстані від суші, зшита в ламані, щоб пунктир не рвався на кожному сегменті.
export function drawCoastDash(ctx, land, color, dist = 22) {
  if (!land || !color) return;
  const { data, GW, GH } = land;
  const n = GW * GH;
  const INF = 1e9;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = data[i] ? 0 : INF;
  const A = 1;
  const B = Math.SQRT2;
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      let v = f[i];
      if (x > 0) v = Math.min(v, f[i - 1] + A);
      if (y > 0) {
        v = Math.min(v, f[i - GW] + A);
        if (x > 0) v = Math.min(v, f[i - GW - 1] + B);
        if (x < GW - 1) v = Math.min(v, f[i - GW + 1] + B);
      }
      f[i] = v;
    }
  }
  for (let y = GH - 1; y >= 0; y--) {
    for (let x = GW - 1; x >= 0; x--) {
      const i = y * GW + x;
      let v = f[i];
      if (x < GW - 1) v = Math.min(v, f[i + 1] + A);
      if (y < GH - 1) {
        v = Math.min(v, f[i + GW] + A);
        if (x < GW - 1) v = Math.min(v, f[i + GW + 1] + B);
        if (x > 0) v = Math.min(v, f[i + GW - 1] + B);
      }
      f[i] = v;
    }
  }
  const sx = W / GW;
  const sy = H / GH;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([7, 6]);
  ctx.lineJoin = 'round';
  strokeLines(ctx, isoLines(f, GW, GH, dist / sx), sx, sy, 0, 0, 4);
  ctx.restore();
}

// Заливка багатокутника (точки в пікселях мапи) у растр територій: рядок за рядком,
// між парами перетинів зі сторонами.
export function fillPolygon(terr, pts, value) {
  if (pts.length < 3) return;
  const xs = [];
  for (let j = 0; j < TH; j++) {
    const y = (j + 0.5) * TR;
    xs.length = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] / TR - 0.5));
      const i1 = Math.min(TW - 1, Math.floor(xs[k + 1] / TR - 0.5));
      for (let i = i0; i <= i1; i++) terr[j * TW + i] = value;
    }
  }
}

// Контур, що малюється зараз (ласо або багатокутник), і лінія до курсора.
export function drawShapeDraft(ctx, pts, hover, color, closed) {
  if (!pts.length) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
  if (hover) ctx.lineTo(hover.x, hover.y);
  if (closed) ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  if (!closed) {
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
