import { rng } from './noise.js';

// Генератор мап міст (ГМ-панель → МІСТА). План згори: квартали, будівлі, площі, ріка, мури.
// Місто ділиться рекурсивно (BSP) опуклими многокутниками: кожен розріз лишає проміжок —
// вулицю; перші розрізи — головні дороги, глибші — вулиці. Квартали діляться на ряди
// ділянок, ділянки стискаються в будівлі. Усе детерміновано від seed і параметрів.
//
// type 'old' — старе місто: мури з брамами й вежами, кривуваті вулиці, щільні квартали з
// дворами, передмістя й поля за мурами. type 'modern' — сучасне: райони з власною
// повернутою сіткою, магістралі, промзона, парки, космопорт.

export const W = 1600;
export const H = 1200;

export const CITY_TYPES = [
  { id: 'old', label: 'СТАРЕ' },
  { id: 'modern', label: 'СУЧАСНЕ' },
];

export const CITY_LOOKS = [
  { id: 'plan', label: 'ПЛАН' },
  { id: 'analytic', label: 'АНАЛІТИЧНИЙ' },
  { id: 'blueprint', label: 'КРЕСЛЕННЯ' },
  { id: 'graphite', label: 'ГРАФІТ' },
];
export const lookOf = (id) => CITY_LOOKS.find((l) => l.id === id) || CITY_LOOKS[0];

// ---------------- геометрія опуклих многокутників ----------------

function area(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

function centroid(p) {
  let x = 0;
  let y = 0;
  for (const q of p) {
    x += q[0];
    y += q[1];
  }
  return [x / p.length, y / p.length];
}

// Лишає частину многокутника, де nx*x + ny*y <= c.
function clip(p, nx, ny, c) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const da = nx * a[0] + ny * a[1] - c;
    const db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

// Протяжність многокутника вздовж напрямку (ux, uy).
function extent(p, ux, uy) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const q of p) {
    const v = q[0] * ux + q[1] * uy;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

// Відрізок прямої nx*x + ny*y = c усередині многокутника.
function chord(p, nx, ny, c) {
  const pts = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const da = nx * a[0] + ny * a[1] - c;
    const db = nx * b[0] + ny * b[1] - c;
    if ((da <= 0 && db > 0) || (da > 0 && db <= 0)) {
      const t = da / (da - db);
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return pts.length >= 2 ? [pts[0], pts[1]] : null;
}

// Розріз з проміжком gap (вулиця); повертає дві частини й осьовий відрізок.
function split(p, nx, ny, c, gap) {
  return {
    a: clip(p, nx, ny, c - gap / 2),
    b: clip(p, -nx, -ny, -(c + gap / 2)),
    seg: chord(p, nx, ny, c),
  };
}

// Стискання опуклого многокутника на d (кожне ребро зсувається всередину).
function inset(p, d) {
  if (d <= 0) return p;
  let out = p;
  const ccw = signedArea(p) > 0;
  for (let i = 0; i < p.length && out.length >= 3; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const L = Math.hypot(ex, ey) || 1;
    // Зовнішня нормаль ребра.
    let nx = ey / L;
    let ny = -ex / L;
    if (!ccw) {
      nx = -nx;
      ny = -ny;
    }
    out = clip(out, nx, ny, nx * a[0] + ny * a[1] - d);
  }
  return out;
}

function signedArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

function segDist(px, py, a, b) {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const L2 = ex * ex + ey * ey || 1;
  let t = ((px - a[0]) * ex + (py - a[1]) * ey) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - a[0] - ex * t, py - a[1] - ey * t);
}

function edgeDist(p, x, y) {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) d = Math.min(d, segDist(x, y, p[i], p[(i + 1) % p.length]));
  return d;
}

function lineDist(line, x, y) {
  let d = Infinity;
  for (let i = 0; i < line.length - 1; i++) d = Math.min(d, segDist(x, y, line[i], line[i + 1]));
  return d;
}

function inside(p, x, y) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const v = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (v !== 0) {
      if (s === 0) s = Math.sign(v);
      else if (Math.sign(v) !== s) return false;
    }
  }
  return true;
}

// Перетин відрізків ab і cd (точка або null).
function cross(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---------------- параметри ----------------

export const CITY_DEFAULTS = { type: 'old', size: 3, density: 70, river: true, walls: true, port: true };

const PROFILE = {
  old: {
    gaps: [13, 10, 7, 5, 4],
    block: 7000,
    jitter: 0.55,
    lotDepth: 15,
    lotWidth: [7, 14],
    margin: 0.8,
    court: 15,
  },
  modern: {
    gaps: [24, 15, 10, 7, 6],
    block: 15000,
    jitter: 0.06,
    lotDepth: 26,
    lotWidth: [16, 34],
    margin: 2.5,
    court: 30,
  },
};

// ---------------- генерація ----------------

export function generateCity(opts) {
  const o = { ...CITY_DEFAULTS, ...opts };
  const P = PROFILE[o.type] || PROFILE.old;
  const r = rng((Number(o.seed) || 1) >>> 0);
  const cx = W / 2 + (r() - 0.5) * 80;
  const cy = H / 2 + (r() - 0.5) * 60;
  const size = Math.max(1, Math.min(5, Number(o.size) || 3));
  const R = o.type === 'old' ? 150 + size * 55 : 190 + size * 70;
  const dens = Math.max(0, Math.min(100, Number(o.density) || 0)) / 100;

  // Межа міста: мури старого міста; для сучасного — лише орієнтир щільності.
  const wallPts = [];
  const nW = 13 + Math.floor(r() * 5);
  for (let i = 0; i < nW; i++) {
    const a = (i / nW) * Math.PI * 2 + (r() - 0.5) * 0.25;
    const rr = R * (0.86 + r() * 0.24);
    wallPts.push([cx + Math.cos(a) * rr * 1.12, cy + Math.sin(a) * rr * 0.92]);
  }
  const wall = hull(wallPts);

  // Ріка: хвиляста лінія через усю мапу під випадковим кутом.
  let river = null;
  let riverW = 0;
  if (o.river) {
    const ang = (r() - 0.5) * 1.3;
    const off = (r() - 0.5) * R * 0.9;
    const ph = r() * 6.28;
    const amp = 30 + r() * 50;
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    river = [];
    for (let t = -1200; t <= 1200; t += 20) {
      const w = off + amp * Math.sin(t / 210 + ph) + 18 * Math.sin(t / 67 + ph * 2);
      river.push([cx + ux * t - uy * w, cy + uy * t + ux * w]);
    }
    riverW = o.type === 'old' ? 34 : 46;
  }

  // Особливі місця сучасного міста: космопорт і промзона — великі нерозрізані квартали.
  const ang0 = r() * Math.PI;
  const portAt = o.type === 'modern' && o.port ? polar(cx, cy, R * 0.95, r() * Math.PI * 2) : null;
  const indAt = o.type === 'modern' ? polar(cx, cy, R * 0.75, r() * Math.PI * 2) : null;

  const outer = [[-40, -40], [W + 40, -40], [W + 40, H + 40], [-40, H + 40]];
  const blocks = [];
  const roads = [];
  const stack = [{ p: outer, depth: 0, ang: ang0 }];
  while (stack.length) {
    const { p, depth, ang } = stack.pop();
    const A = area(p);
    if (p.length < 3 || A < 40) continue;
    const [mx, my] = centroid(p);
    const d = Math.hypot(mx - cx, my - cy);
    // Далі від центру — більші квартали (передмістя, поля).
    const far = Math.max(0, d / R - 0.85);
    let target = P.block * (1 + far * far * 6);
    if (portAt && Math.hypot(mx - portAt[0], my - portAt[1]) < R * 0.3) target = Math.max(target, 70000);
    if (indAt && Math.hypot(mx - indAt[0], my - indAt[1]) < R * 0.3) target = Math.max(target, 32000);
    if (A < target * (0.7 + r() * 0.6) && depth > 1) {
      blocks.push({ p, depth });
      continue;
    }
    // Напрям району: у сучасному місті нащадки тримають кут батька (сітка), лише
    // нові райони (глибина 1–2) отримують свій поворот.
    let a = ang;
    if (o.type === 'modern' ? depth === 1 || depth === 2 : true) a = ang + (r() - 0.5) * (o.type === 'modern' ? 1.2 : P.jitter * 2);
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const [ulo, uhi] = extent(p, ux, uy);
    const [vlo, vhi] = extent(p, -uy, ux);
    // Ріжемо поперек довшого виміру.
    let nx;
    let ny;
    let lo;
    let hi;
    if (uhi - ulo >= vhi - vlo) {
      nx = ux; ny = uy; lo = ulo; hi = uhi;
    } else {
      nx = -uy; ny = ux; lo = vlo; hi = vhi;
    }
    const c = lo + (hi - lo) * (0.5 + (r() - 0.5) * 0.36);
    const gap = P.gaps[Math.min(depth, P.gaps.length - 1)] * (d < R * 1.3 ? 1 : 1.2);
    const s = split(p, nx, ny, c, gap);
    if (s.seg) roads.push({ a: s.seg[0], b: s.seg[1], w: gap, depth });
    stack.push({ p: s.a, depth: depth + 1, ang: a });
    stack.push({ p: s.b, depth: depth + 1, ang: a });
  }

  // Квартали → ролі: площа, парк, космопорт, промзона, поля; решта — забудова.
  const out = { W, H, type: o.type, cx, cy, R, wall: o.type === 'old' && o.walls ? wall : null, river, riverW, roads, blocks: [], buildings: [], fields: [], pads: [], trees: [], gates: [], bridges: [] };
  const nearRiver = (x, y, m) => river && lineDist(river, x, y) < riverW / 2 + m;
  let plaza = null;
  let plazaD = Infinity;
  for (const b of blocks) {
    const [mx, my] = centroid(b.p);
    const dd = Math.hypot(mx - cx, my - cy);
    if (dd < plazaD && !nearRiver(mx, my, 20)) {
      plazaD = dd;
      plaza = b;
    }
  }

  // Космопорт — найбільший квартал біля обраного місця (або найбільший у межах міста).
  let port = null;
  if (portAt) {
    let best = -1;
    for (const b of blocks) {
      if (b === plaza) continue;
      const [mx, my] = centroid(b.p);
      if (Math.hypot(mx - cx, my - cy) > R * 1.4 || nearRiver(mx, my, 40)) continue;
      const A = area(b.p);
      const score = A - Math.hypot(mx - portAt[0], my - portAt[1]) * 40;
      if (A > 14000 && score > best) {
        best = score;
        port = b;
      }
    }
  }

  for (const b of blocks) {
    const [mx, my] = centroid(b.p);
    const d = Math.hypot(mx - cx, my - cy);
    const A = area(b.p);
    const inWall = inside(wall, mx, my);
    let role = 'urban';
    if (b === plaza) role = 'plaza';
    else if (b === port) role = 'port';
    else if (o.type === 'old') {
      if (!inWall) role = d < R * (1.25 + dens * 0.35) && r() < 0.35 + dens * 0.5 ? 'suburb' : 'field';
    } else {
      const reach = R * (1.05 + dens * 0.45);
      if (d > reach) role = r() < 0.5 ? 'field' : 'empty';
      else if (d > reach * 0.8 && r() > dens) role = 'empty';
      else if (indAt && Math.hypot(mx - indAt[0], my - indAt[1]) < R * 0.4) role = 'industry';
      else if (r() < 0.07) role = 'park';
    }
    if (role === 'urban' && nearRiver(mx, my, 0) && A < 3000) role = 'empty';
    out.blocks.push({ p: b.p, role });

    if (role === 'field') {
      out.fields.push({ p: b.p, ang: r() * Math.PI, step: 5 + Math.floor(r() * 4) });
      continue;
    }
    if (role === 'empty') continue;
    if (role === 'park') {
      const n = Math.floor(A / 260);
      for (let i = 0; i < n; i++) {
        const q = randIn(b.p, r);
        if (q && edgeDist(b.p, q[0], q[1]) > 5 && !nearRiver(q[0], q[1], 6)) out.trees.push([q[0], q[1], 2.5 + r() * 2.5]);
      }
      continue;
    }
    if (role === 'port') {
      const inner = inset(b.p, 18);
      const pr = Math.max(13, Math.min(26, Math.sqrt(area(inner)) / 7));
      const [ulo, uhi] = extent(inner, 1, 0);
      const [vlo, vhi] = extent(inner, 0, 1);
      for (let y = vlo + pr; y < vhi - pr; y += pr * 2.6) {
        for (let x = ulo + pr; x < uhi - pr; x += pr * 2.6) {
          if (inside(inner, x, y) && edgeDist(inner, x, y) > pr && !nearRiver(x, y, pr)) out.pads.push([x, y, pr]);
        }
      }
      // Термінал уздовж краю космопорту.
      const term = inset(b.p, 4);
      const [mx2, my2] = centroid(term);
      const e = longestEdge(term);
      const nx = -(e[1][1] - e[0][1]);
      const ny = e[1][0] - e[0][0];
      const L = Math.hypot(nx, ny) || 1;
      const k = (nx / L) * (mx2 - e[0][0]) + (ny / L) * (my2 - e[0][1]) > 0 ? 1 : -1;
      const c0 = (k * nx / L) * e[0][0] + (k * ny / L) * e[0][1];
      // Смуга до 12 px від найдовшого ребра (у бік кварталу).
      const strip = clip(term, k * nx / L, k * ny / L, c0 + 12);
      if (strip.length >= 3) out.buildings.push({ p: strip, tone: 2 });
      continue;
    }
    if (role === 'plaza') {
      // Площа з однією головною будівлею посередині.
      const core = inset(b.p, Math.sqrt(area(b.p)) * 0.3);
      if (core.length >= 3 && area(core) > 120) out.buildings.push({ p: core, tone: 2 });
      continue;
    }

    const big = role === 'industry';
    const lotDepth = big ? P.lotDepth * 2.2 : P.lotDepth;
    const lw = big ? [P.lotWidth[0] * 2.5, P.lotWidth[1] * 2.5] : P.lotWidth;
    const keep = role === 'suburb' ? 0.35 + dens * 0.4 : 1;
    for (const lot of lotsOf(b.p, lotDepth, lw, r)) {
      const [lx, ly] = centroid(lot);
      if (edgeDist(b.p, lx, ly) > lotDepth * 1.05 && !big) continue; // двір
      if (role === 'suburb' && edgeDist(b.p, lx, ly) > lotDepth * 0.7) continue;
      if (r() > keep) continue;
      const bp = inset(lot, P.margin * (big ? 2.5 : 1) + (o.type === 'modern' ? r() * 1.5 : r() * 0.4));
      if (bp.length < 3 || area(bp) < 14) continue;
      if (river && bp.some((q) => nearRiver(q[0], q[1], 2))) continue;
      if (out.wall && bp.some((q) => edgeDist(out.wall, q[0], q[1]) < 7)) continue;
      const tone = o.type === 'modern' ? (big ? 1 : Math.hypot(lx - cx, ly - cy) < R * 0.35 && r() < 0.6 ? 2 : 0) : r() < 0.06 ? 1 : 0;
      out.buildings.push({ p: bp, tone });
    }
  }

  // Брами — де головні дороги перетинають мури; мости — де дороги перетинають ріку.
  if (out.wall) {
    for (const rd of roads) {
      if (rd.depth > 2) continue;
      for (let i = 0; i < out.wall.length; i++) {
        const q = cross(rd.a, rd.b, out.wall[i], out.wall[(i + 1) % out.wall.length]);
        if (q && !nearRiver(q[0], q[1], 4)) out.gates.push([q[0], q[1], rd.w]);
      }
    }
  }
  if (river) {
    for (const rd of roads) {
      if (rd.depth > (o.type === 'old' ? 3 : 4)) continue;
      const [mx, my] = [(rd.a[0] + rd.b[0]) / 2, (rd.a[1] + rd.b[1]) / 2];
      if (Math.hypot(mx - cx, my - cy) > R * 1.8) continue;
      for (let i = 0; i < river.length - 1; i++) {
        const q = cross(rd.a, rd.b, river[i], river[i + 1]);
        if (!q) continue;
        const dx = rd.b[0] - rd.a[0];
        const dy = rd.b[1] - rd.a[1];
        const L = Math.hypot(dx, dy) || 1;
        out.bridges.push({ x: q[0], y: q[1], ux: dx / L, uy: dy / L, w: rd.w, len: riverW + 14 });
      }
    }
  }
  return out;
}

function polar(cx, cy, d, a) {
  return [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
}

function longestEdge(p) {
  let best = null;
  let bl = -1;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > bl) {
      bl = L;
      best = [a, b];
    }
  }
  return best;
}

function randIn(p, r) {
  const [xl, xh] = extent(p, 1, 0);
  const [yl, yh] = extent(p, 0, 1);
  for (let k = 0; k < 8; k++) {
    const x = xl + r() * (xh - xl);
    const y = yl + r() * (yh - yl);
    if (inside(p, x, y)) return [x, y];
  }
  return null;
}

// Квартал → ділянки: смуги глибиною ~depth уздовж найдовшого ребра, далі впоперек на
// ділянки шириною w[0]..w[1].
function lotsOf(block, depth, w, r) {
  const e = longestEdge(block);
  const ux = (e[1][0] - e[0][0]);
  const uy = (e[1][1] - e[0][1]);
  const L = Math.hypot(ux, uy) || 1;
  const dx = ux / L;
  const dy = uy / L;
  // Смуги: ріжемо паралельно найдовшому ребру, поки смуга глибша за 2·depth.
  const strips = [];
  const st = [block];
  while (st.length) {
    const p = st.pop();
    if (p.length < 3) continue;
    const [lo, hi] = extent(p, -dy, dx);
    if (hi - lo > depth * 2 && strips.length + st.length < 400) {
      const s = split(p, -dy, dx, (lo + hi) / 2, 0);
      st.push(s.a, s.b);
    } else strips.push(p);
  }
  const lots = [];
  for (const sp of strips) {
    const [lo, hi] = extent(sp, dx, dy);
    let rest = sp;
    let at = lo;
    let guard = 0;
    while (rest.length >= 3 && hi - at > w[1] * 1.2 && guard++ < 200) {
      const step = w[0] + r() * (w[1] - w[0]);
      at += step;
      lots.push(clip(rest, dx, dy, at));
      rest = clip(rest, -dx, -dy, -at);
    }
    if (rest.length >= 3) lots.push(rest);
  }
  return lots;
}

// ---------------- малювання ----------------

const path = (ctx, p) => {
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.closePath();
};

export function drawCity(ctx, c, pal, show = {}) {
  ctx.save();
  ctx.fillStyle = pal.road;
  ctx.fillRect(0, 0, W, H);

  // Поля: заливка й смуги.
  for (const f of c.fields) {
    ctx.save();
    ctx.beginPath();
    path(ctx, f.p);
    ctx.fillStyle = pal.field;
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = pal.fieldLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const ux = Math.cos(f.ang);
    const uy = Math.sin(f.ang);
    for (let t = -1500; t < 1500; t += f.step) {
      ctx.moveTo(c.cx + ux * t - uy * 1500, c.cy + uy * t + ux * 1500);
      ctx.lineTo(c.cx + ux * t + uy * 1500, c.cy + uy * t - ux * 1500);
    }
    ctx.stroke();
    ctx.restore();
  }

  for (const b of c.blocks) {
    if (b.role === 'field' || b.role === 'empty') continue;
    ctx.beginPath();
    path(ctx, b.p);
    ctx.fillStyle = b.role === 'plaza' ? pal.plaza : b.role === 'park' ? pal.park : b.role === 'port' ? pal.port : b.role === 'suburb' ? pal.ground : pal.block;
    ctx.fill();
  }

  // Космопорт: стартові майданчики.
  for (const [x, y, rr] of c.pads) {
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fillStyle = pal.road;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = pal.accent;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, rr * 0.55, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const [x, y, rr] of c.trees) {
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fillStyle = pal.tree;
    ctx.fill();
  }

  if (c.river) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(c.river[0][0], c.river[0][1]);
    for (const q of c.river) ctx.lineTo(q[0], q[1]);
    ctx.strokeStyle = pal.bank;
    ctx.lineWidth = c.riverW + 4;
    ctx.stroke();
    ctx.strokeStyle = pal.water;
    ctx.lineWidth = c.riverW;
    ctx.stroke();
    for (const br of c.bridges) {
      ctx.save();
      ctx.translate(br.x, br.y);
      ctx.rotate(Math.atan2(br.uy, br.ux));
      ctx.fillStyle = pal.road;
      ctx.fillRect(-br.len / 2, -br.w / 2 + 1, br.len, br.w - 2);
      ctx.strokeStyle = pal.bank;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-br.len / 2, -br.w / 2 + 1);
      ctx.lineTo(br.len / 2, -br.w / 2 + 1);
      ctx.moveTo(-br.len / 2, br.w / 2 - 1);
      ctx.lineTo(br.len / 2, br.w / 2 - 1);
      ctx.stroke();
      ctx.restore();
    }
  }

  const tones = [pal.building, pal.building2, pal.landmark];
  for (const b of c.buildings) {
    ctx.beginPath();
    path(ctx, b.p);
    ctx.fillStyle = tones[b.tone] || pal.building;
    ctx.fill();
    if (pal.edge) {
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = pal.edge;
      ctx.stroke();
    }
  }

  if (c.wall && show.walls !== false) drawWall(ctx, c, pal);
  ctx.restore();
}

function drawWall(ctx, c, pal) {
  const w = c.wall;
  const gateR = (g) => g[2] / 2 + 6;
  const near = (x, y) => c.gates.some((g) => Math.hypot(x - g[0], y - g[1]) < gateR(g)) || (c.river && lineDist(c.river, x, y) < c.riverW / 2 + 2);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = pal.wall;
  ctx.lineWidth = 6;
  for (let i = 0; i < w.length; i++) {
    const a = w[i];
    const b = w[(i + 1) % w.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / 3));
    ctx.beginPath();
    let pen = false;
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n;
      const y = a[1] + ((b[1] - a[1]) * k) / n;
      if (near(x, y)) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.stroke();
  }
  ctx.fillStyle = pal.wall;
  for (const q of w) {
    if (near(q[0], q[1])) continue;
    ctx.beginPath();
    ctx.arc(q[0], q[1], 7, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const g of c.gates) {
    // Брама: дві вежі обабіч проїзду.
    const i = w.reduce((best, q, k) => {
      const d = segDist(g[0], g[1], q, w[(k + 1) % w.length]);
      return d < best.d ? { d, k } : best;
    }, { d: Infinity, k: 0 }).k;
    const a = w[i];
    const b = w[(i + 1) % w.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / L;
    const uy = (b[1] - a[1]) / L;
    const r0 = gateR(g);
    for (const s of [-1, 1]) {
      const x = g[0] + ux * r0 * s;
      const y = g[1] + uy * r0 * s;
      if (c.river && lineDist(c.river, x, y) < c.riverW / 2) continue;
      ctx.beginPath();
      ctx.rect(x - 5.5, y - 5.5, 11, 11);
      ctx.fill();
    }
  }
}
