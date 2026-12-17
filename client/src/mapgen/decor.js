// Оформлення мапи: сітка різних типів із підписами, рамка, назва, легенда, масштаб, компас.
// Усе малюється поверх мапи в координатах W×H; кольори — з палітри стилю мапи.
import { patternCov } from './biomes.js';
import { H, W } from './generate.js';
import { patternFor } from './layers.js';
import { simplex, rng } from './noise.js';
import { drawMountain, drawSymbol } from './symbols.js';

export const DECOR = {
  fill: 'height', marks: 'symbols', size: 100, density: 100, mountains: false, edges: false,
  grid: 'square', cells: 12, gridAlpha: 100, gridLine: 'solid', gridLabels: 'none',
  frame: false, title: false, titlePos: 'top', legend: false, legendPos: 'bl',
  scale: false, km: 4000, scalePos: 'br', compass: false, compassPos: 'tr',
};

export const GRID_KINDS = [
  { id: 'square', label: 'КВАДРАТИ' },
  { id: 'hex', label: 'ГЕКСИ' },
  { id: 'hexv', label: 'ГЕКСИ ВЕРТИКАЛЬНІ' },
  { id: 'tri', label: 'ТРИКУТНИКИ' },
  { id: 'cross', label: 'ПЕРЕХРЕСТЯ' },
  { id: 'dots', label: 'ТОЧКИ' },
  { id: 'none', label: 'БЕЗ СІТКИ' },
];

const CAPS = "'Cinzel', Georgia, serif";
const SERIF = "'Cormorant Garamond', Georgia, serif";
const FRAME = 28;
const TAU = Math.PI * 2;

const colName = (i) => (i < 26 ? String.fromCharCode(65 + i) : colName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
const pad2 = (n) => String(n).padStart(2, '0');

function text(ctx, s, x, y, c, font, align = 'center') {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = c.halo;
  ctx.strokeText(s, x, y);
  ctx.fillStyle = c.ink;
  ctx.fillText(s, x, y);
}

// Геометрія сітки: клітинки (для підписів) і контур.
function gridGeom(kind, cells) {
  if (kind === 'hex' || kind === 'hexv') {
    const flat = kind === 'hex';
    const s = flat ? W / (cells * 1.5 + 0.5) : W / (cells * Math.sqrt(3));
    const hexes = [];
    if (flat) {
      const dy = Math.sqrt(3) * s;
      for (let i = 0; i <= cells + 1; i++) {
        for (let j = -1; j * dy < H + dy; j++) {
          hexes.push({ i, j, x: s + i * 1.5 * s, y: dy / 2 + j * dy + (i & 1 ? dy / 2 : 0) });
        }
      }
    } else {
      const dx = Math.sqrt(3) * s;
      for (let j = 0; j * 1.5 * s < H + s; j++) {
        for (let i = -1; i * dx < W + dx; i++) {
          hexes.push({ i, j, x: dx / 2 + i * dx + (j & 1 ? dx / 2 : 0), y: s + j * 1.5 * s });
        }
      }
    }
    return { hex: true, flat, s, hexes };
  }
  const c = W / cells;
  return { c, cols: cells, rows: Math.ceil(H / c - 0.01) };
}

function drawGridLines(ctx, kind, g) {
  ctx.beginPath();
  if (g.hex) {
    const rot = g.flat ? 0 : Math.PI / 6;
    for (const h of g.hexes) {
      for (let k = 0; k <= 6; k++) {
        const a = rot + (k * TAU) / 6;
        const x = h.x + Math.cos(a) * g.s;
        const y = h.y + Math.sin(a) * g.s;
        if (k) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
    return;
  }
  const { c } = g;
  if (kind === 'square') {
    for (let i = 1; i < g.cols; i++) { ctx.moveTo(Math.round(i * c), 0); ctx.lineTo(Math.round(i * c), H); }
    for (let j = 1; j * c < H - 1; j++) { ctx.moveTo(0, Math.round(j * c)); ctx.lineTo(W, Math.round(j * c)); }
    ctx.stroke();
  } else if (kind === 'tri') {
    const h = (c * Math.sqrt(3)) / 2;
    for (let j = 1; j * h < H; j++) { ctx.moveTo(0, j * h); ctx.lineTo(W, j * h); }
    const k = H / Math.sqrt(3);
    for (let x = -Math.ceil(k / c) * c; x < W + k; x += c) {
      ctx.moveTo(x, 0); ctx.lineTo(x + k, H);
      ctx.moveTo(x, 0); ctx.lineTo(x - k, H);
    }
    ctx.stroke();
  } else if (kind === 'cross' || kind === 'dots') {
    const q = Math.max(5, c * 0.09);
    for (let i = 1; i < g.cols; i++) {
      for (let j = 1; j * c < H - 1; j++) {
        const x = i * c;
        const y = j * c;
        if (kind === 'cross') {
          ctx.moveTo(x - q, y); ctx.lineTo(x + q, y);
          ctx.moveTo(x, y - q); ctx.lineTo(x, y + q);
        } else {
          ctx.moveTo(x + q * 0.35, y);
          ctx.arc(x, y, q * 0.35, 0, TAU);
        }
      }
    }
    if (kind === 'cross') ctx.stroke();
    else {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
  }
}

function drawGridLabels(ctx, kind, g, mode, c, frame) {
  const fs = Math.round(Math.max(12, Math.min(18, (g.c || g.s * 1.6) * 0.13)));
  const font = `600 ${fs}px ${c.fonts?.caps || CAPS}`;
  const e = frame ? FRAME / 2 : fs;
  if (g.hex) {
    if (mode === 'cell') {
      for (const h of g.hexes) {
        if (h.i < 0 || h.j < 0) continue;
        const y = h.y - (g.flat ? Math.sqrt(3) / 2 : 1) * g.s * 0.72;
        if (h.x < 10 || h.x > W - 10 || y < 10 || y > H - 10) continue;
        text(ctx, `${pad2(h.i + 1)}${pad2(h.j + 1)}`, h.x, y, c, `600 ${Math.max(11, fs - 3)}px ${c.fonts?.caps || CAPS}`);
      }
      return;
    }
    const seenC = new Set();
    const seenR = new Set();
    for (const h of g.hexes) {
      if (h.i >= 0 && !seenC.has(h.i) && h.x > e * 2 && h.x < W - e * 2) { seenC.add(h.i); text(ctx, pad2(h.i + 1), h.x, e, c, font); }
      if (h.j >= 0 && !seenR.has(h.j) && h.y > e * 2 && h.y < H - e * 2 && (g.flat ? h.i === 0 : h.i === 0)) { seenR.add(h.j); text(ctx, pad2(h.j + 1), e, h.y, c, font); }
    }
    return;
  }
  const { c: cs, cols } = g;
  const rows = Math.ceil(H / cs - 0.01);
  if (kind === 'tri') {
    if (mode !== 'edge') return;
  }
  if (mode === 'cell' && kind !== 'tri') {
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        text(ctx, `${colName(i)}${j + 1}`, i * cs + 6, j * cs + fs * 0.8, c, `600 ${Math.max(11, fs - 3)}px ${c.fonts?.caps || CAPS}`, 'left');
      }
    }
    return;
  }
  for (let i = 0; i < cols; i++) text(ctx, colName(i), (i + 0.5) * cs, e, c, font);
  for (let j = 0; j < rows; j++) {
    const y = (j + 0.5) * cs;
    if (y < H - e) text(ctx, String(j + 1), e, y, c, font);
  }
}

// part: 'lines' — лише лінії (під фракціями), 'labels' — лише підписи (поверх рамки).
export function drawGridX(ctx, d, c, part) {
  if (d.grid === 'none') return;
  const g = gridGeom(d.grid, Math.max(2, d.cells | 0));
  if (part === 'labels') {
    ctx.save();
    if (d.gridLabels !== 'none') drawGridLabels(ctx, d.grid, g, d.gridLabels, c, d.frame);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(100, d.gridAlpha)) / 100;
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 2;
  ctx.lineCap = 'butt';
  ctx.setLineDash(d.gridLine === 'dashed' ? [10, 8] : d.gridLine === 'dotted' ? [2, 6] : []);
  drawGridLines(ctx, d.grid, g);
  ctx.setLineDash([]);
  ctx.restore();
}

// Рамка: смуга з поділками по краях.
export function drawFrame(ctx, c) {
  ctx.save();
  ctx.fillStyle = c.halo;
  ctx.fillRect(0, 0, W, FRAME);
  ctx.fillRect(0, H - FRAME, W, FRAME);
  ctx.fillRect(0, 0, FRAME, H);
  ctx.fillRect(W - FRAME, 0, FRAME, H);
  ctx.fillStyle = c.ink;
  const t = 9;
  const step = 50;
  for (let x = FRAME, k = 0; x < W - FRAME; x += step, k++) {
    if (k & 1) continue;
    const w = Math.min(step, W - FRAME - x);
    ctx.fillRect(x, FRAME - t, w, t);
    ctx.fillRect(x, H - FRAME, w, t);
  }
  for (let y = FRAME, k = 0; y < H - FRAME; y += step, k++) {
    if (k & 1) continue;
    const h = Math.min(step, H - FRAME - y);
    ctx.fillRect(FRAME - t, y, t, h);
    ctx.fillRect(W - FRAME, y, t, h);
  }
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(FRAME - t, FRAME - t, W - 2 * (FRAME - t), H - 2 * (FRAME - t));
  ctx.strokeRect(FRAME, FRAME, W - 2 * FRAME, H - 2 * FRAME);
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
  ctx.restore();
}

function corner(pos, w, h, d) {
  const m = 22 + (d.frame ? FRAME : 0);
  const x = pos[1] === 'l' ? m : W - m - w;
  const y = pos[0] === 't' ? m : H - m - h;
  return [x, y];
}

function plate(ctx, x, y, w, h, c) {
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = c.halo;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
}

export function drawTitle(ctx, title, d, c) {
  const s = String(title || '').trim();
  if (!s) return;
  ctx.save();
  const font = `700 34px ${c.fonts?.caps || CAPS}`;
  ctx.font = font;
  const w = ctx.measureText(s).width + 70;
  const h = 62;
  const x = (W - w) / 2;
  const m = 22 + (d.frame ? FRAME : 0);
  const y = d.titlePos === 'bottom' ? H - m - h : m;
  plate(ctx, x, y, w, h, c);
  ctx.fillStyle = c.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, W / 2, y + h / 2 + 2);
  ctx.restore();
}

const swatchNoise = simplex(rng(1));
function textureSwatch(ctx, x, y, w, h, mid, ink, pattern) {
  const img = ctx.createImageData(w, h);
  const a = hex(mid);
  const b = hex(ink);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const cov = pattern ? patternCov(pattern, i + 3, j + 3, swatchNoise) * 0.85 : 0;
      const o = (j * w + i) * 4;
      for (let k = 0; k < 3; k++) img.data[o + k] = a[k] + (b[k] - a[k]) * cov;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, Math.round(x), Math.round(y));
}
function hex(h) {
  const s = String(h || '').replace('#', '');
  return [0, 2, 4].map((k) => parseInt(s.slice(k, k + 2), 16) || 0);
}

// items: { kind: 'biome', label, mid, ink, fill, symbol, pattern } | { kind: 'mtn', label, mtn }
// | { kind: 'area', label, color, fill, line, opacity }.
export function drawLegend(ctx, items, d, c, heading) {
  if (!items.length) return;
  ctx.save();
  const fs = 17;
  const font = `600 ${fs}px ${c.fonts?.serif || SERIF}`;
  const hfont = `700 15px ${c.fonts?.caps || CAPS}`;
  ctx.font = font;
  const sw = 40;
  const sh = 24;
  const row = 32;
  const tw = Math.max(...items.map((it) => ctx.measureText(it.label).width));
  ctx.font = hfont;
  const hw = ctx.measureText(heading).width;
  const w = Math.ceil(Math.max(tw + sw + 50, hw + 40));
  const h = 56 + items.length * row;
  const [x, y] = corner(d.legendPos, w, h, d);
  plate(ctx, x, y, w, h, c);
  ctx.fillStyle = c.ink;
  ctx.font = hfont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(heading, x + w / 2, y + 26);
  items.forEach((it, n) => {
    const sx = x + 18;
    const sy = y + 46 + n * row;
    if (it.kind === 'biome') {
      if (it.pattern && d.marks === 'texture') textureSwatch(ctx, sx, sy, sw, sh, it.mid, it.ink, it.pattern);
      else {
        ctx.fillStyle = it.mid;
        ctx.fillRect(sx, sy, sw, sh);
        if (it.symbol && d.marks === 'symbols') {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.rect(sx, sy, sw, sh);
          ctx.clip();
          drawSymbol(ctx, it.symbol, sx + sw / 2, sy + sh / 2, 7.5, { ink: it.ink, fill: it.fill }, 0.3);
          ctx.restore();
        }
      }
    } else if (it.kind === 'mtn') {
      ctx.fillStyle = it.mid;
      ctx.fillRect(sx, sy, sw, sh);
      drawMountain(ctx, sx + sw / 2, sy + sh / 2 + 1, 12, 0.3, 0.5, it.mtn);
    } else {
      ctx.globalAlpha = Math.max(0.2, Math.min(1, it.opacity / 100 + 0.15));
      ctx.fillStyle = it.fill === 'solid' || it.fill === 'none' ? it.color : patternFor(ctx, it.fill, it.color);
      if (it.fill !== 'none') ctx.fillRect(sx, sy, sw, sh);
      ctx.globalAlpha = 1;
      if (it.line !== 'none') {
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash(it.line === 'dashed' ? [7, 4] : it.line === 'dotted' ? [2, 4] : []);
        ctx.strokeRect(sx + 1.5, sy + 1.5, sw - 3, sh - 3);
        ctx.setLineDash([]);
      }
    }
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
    ctx.fillStyle = c.ink;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.fillText(it.label, sx + sw + 14, sy + sh / 2 + 1);
  });
  ctx.restore();
}

// Лінійка масштабу; km — ширина всієї мапи в кілометрах.
export function drawScale(ctx, d, c) {
  const km = Number(d.km);
  if (!(km > 0)) return;
  const perPx = km / W;
  const raw = 300 * perPx;
  const p = 10 ** Math.floor(Math.log10(raw));
  const nice = [5, 2, 1].map((k) => k * p).find((v) => v <= raw) || p;
  const len = nice / perPx;
  const fmt = (v) => (v >= 1 ? String(Math.round(v * 100) / 100) : String(v.toPrecision(2) * 1));
  ctx.save();
  const font = `600 15px ${c.fonts?.caps || CAPS}`;
  const w = len + 70;
  const h = 64;
  const [x, y] = corner(d.scalePos, w, h, d);
  plate(ctx, x, y, w, h, c);
  const bx = x + 35;
  const by = y + 36;
  const seg = len / 4;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = k & 1 ? c.halo : c.ink;
    ctx.fillRect(bx + k * seg, by, seg, 9);
  }
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, by, len, 9);
  ctx.fillStyle = c.ink;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('0', bx, by - 13);
  ctx.fillText(fmt(nice / 2), bx + len / 2, by - 13);
  ctx.fillText(`${fmt(nice)} КМ`, bx + len, by - 13);
  ctx.restore();
}

export function drawCompass(ctx, d, c) {
  const r = 52;
  const size = r * 2 + 40;
  const [x0, y0] = corner(d.compassPos, size, size + 10, d);
  const x = x0 + size / 2;
  const y = y0 + size / 2 + 14;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = c.halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.78, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.78, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.66, 0, TAU);
  ctx.stroke();
  const point = (a, len, wd) => {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tx = x + ca * len;
    const ty = y + sa * len;
    const lx = x - sa * wd;
    const ly = y + ca * wd;
    const rx = x + sa * wd;
    const ry = y - ca * wd;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.lineTo(lx, ly); ctx.closePath();
    ctx.fillStyle = c.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.lineTo(rx, ry); ctx.closePath();
    ctx.fillStyle = c.halo;
    ctx.fill();
    ctx.stroke();
  };
  for (let k = 0; k < 4; k++) point(-Math.PI / 4 + (k * Math.PI) / 2, r * 0.6, r * 0.1);
  for (let k = 0; k < 4; k++) point(-Math.PI / 2 + (k * Math.PI) / 2, r, r * 0.16);
  text(ctx, 'ПН', x, y - r - 13, c, `700 17px ${c.fonts?.caps || CAPS}`);
  ctx.restore();
}
