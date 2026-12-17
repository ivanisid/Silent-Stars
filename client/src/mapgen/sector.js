// Мапа сектора: гекси з плоским верхом, колонки зверху вниз (0101 — лівий верхній, парні
// колонки зсунуті на півгекса вниз), світи в гексах, маршрути між світами, кордони фракцій
// по краях гексів, назви сусідніх секторів по краях, нотатки під мапою.
// Кольори — палітра стилю з theme.css (--sector-*) з правками ГМа поверх, її збирає редактор.

export const HEX_W = { min: 70, max: 220, def: 120 }; // ширина гекса (між кутами), px полотна
export const HEX_H = { min: 60, max: 200, def: 104 }; // висота гекса (між гранями), px полотна
const M = 64; // поле навколо сітки для назв сусідів
const TITLE = 64;
const SQ3 = Math.sqrt(3);
const TAU = Math.PI * 2;
// Назви й нотатки пишуть українською: Rajdhani без кирилиці, тож — системні шрифти з кирилицею.
const FONTS = {
  sans: "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', 'DejaVu Serif', serif",
  mono: "Consolas, 'DejaVu Sans Mono', 'Courier New', monospace",
};
const MONO = "'Share Tech Mono', monospace";

// Стилі мапи: кольори — класи .ss-sector-look-<id> у theme.css, тут — решта вигляду.
// frame — штрих рамки поля (порожній — суцільна), glow — світіння маршрутів і кордонів,
// grid — товщина ліній сітки, fill — прозорість заливки територій.
export const SECTOR_LOOKS = [
  { id: 'standard', label: 'СТАНДАРТ', font: 'sans', frame: [4, 4], glow: true, grid: 1.2, fill: 0.14 },
  { id: 'print', label: 'ДРУК', font: 'serif', frame: [], glow: false, grid: 1, fill: 0.18 },
  { id: 'blueprint', label: 'КРЕСЛЕННЯ', font: 'sans', frame: [10, 6], glow: false, grid: 1, fill: 0.16 },
  { id: 'terminal', label: 'ТЕРМІНАЛ', font: 'mono', frame: [2, 5], glow: true, grid: 1, fill: 0.12 },
  { id: 'imperial', label: 'ІМПЕРІЯ', font: 'serif', frame: [], glow: false, grid: 1.4, fill: 0.16 },
];
export const lookOf = (id) => SECTOR_LOOKS.find((l) => l.id === id) || SECTOR_LOOKS[0];

export const WORLD_KINDS = [
  { id: 'planet', label: 'ПЛАНЕТА' },
  { id: 'belt', label: 'ПОЯС АСТЕРОЇДІВ' },
  { id: 'station', label: 'СТАНЦІЯ' },
];
export const ZONES = [
  { id: 'none', label: 'БЕЗ ЗОНИ' },
  { id: 'amber', label: 'ЖОВТА' },
  { id: 'red', label: 'ЧЕРВОНА' },
];
export const ROUTE_STYLES = [
  { id: 'solid', label: 'СУЦІЛЬНИЙ' },
  { id: 'dashed', label: 'ПУНКТИР' },
];

export const hexId = (c, r) => `${String(c + 1).padStart(2, '0')}${String(r + 1).padStart(2, '0')}`;

// Геометрія гекса: hw — половина ширини (центр–кут), hh — половина висоти (центр–грань),
// u — радіус правильного гекса, що вміщається, k — масштаб значків і шрифтів відносно гекса 60px.
export function geom(s) {
  const hw = (s.hexW || HEX_W.def) / 2;
  const hh = (s.hexH || HEX_H.def) / 2;
  const u = Math.min(hw, (hh * 2) / SQ3);
  return { hw, hh, u, k: u / 60 };
}

export function gridSize(s) {
  const { hw, hh } = geom(s);
  return { w: 1.5 * hw * s.cols + 0.5 * hw, h: hh * (2 * s.rows + 1) };
}

export function hexCenter(G, c, r) {
  return { x: M + G.hw + c * 1.5 * G.hw, y: TITLE + M + G.hh * (1 + 2 * r + (c & 1)) };
}

// Розмір полотна: сітка, поля, блок нотаток (висота залежить від тексту).
export function canvasSize(s, notesH) {
  const g = gridSize(s);
  return { W: Math.ceil(g.w + 2 * M), H: Math.ceil(TITLE + g.h + 2 * M + notesH) };
}

export function hitHex(s, x, y) {
  const G = geom(s);
  const ry = (G.hh * 2) / SQ3;
  let best = null;
  let bd = 0.76;
  for (let c = 0; c < s.cols; c++) {
    for (let r = 0; r < s.rows; r++) {
      const p = hexCenter(G, c, r);
      const d = ((p.x - x) / G.hw) ** 2 + ((p.y - y) / ry) ** 2;
      if (d < bd) {
        bd = d;
        best = { c, r };
      }
    }
  }
  return best;
}

// Кут k гекса з відступом inset усередину.
function corner(G, x, y, k, inset = 0) {
  const a = (k * TAU) / 6;
  return [x + Math.cos(a) * (G.hw - inset), y + ((Math.sin(a) * 2) / SQ3) * (G.hh - inset)];
}

function hexPath(ctx, G, x, y, inset = 0) {
  for (let k = 0; k <= 6; k++) {
    const [px, py] = corner(G, x, y, k, inset);
    if (k) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
}

// Сусід через ребро k (між вершинами k і k+1): напрям 60k + 30 градусів.
function neighbor(c, r, k) {
  const odd = c & 1;
  const dirs = odd
    ? [[1, 1], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, 0]]
    : [[1, 0], [0, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  return [c + dirs[k][0], r + dirs[k][1]];
}

function wrap(ctx, text, width) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) {
      if (!w) continue;
      const t = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(t).width > width) {
        out.push(line);
        line = w;
      } else line = t;
    }
    out.push(line);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

const NOTE_LINE = 25;
const noteFont = (s) => `500 16px ${FONTS[lookOf(s.look).font]}`;

// Висота блока нотаток і легенди фракцій під сіткою.
export function notesHeight(ctx, s) {
  const { w } = gridSize(s);
  ctx.font = noteFont(s);
  const lines = s.notes.trim() ? wrap(ctx, s.notes, w - 32).length : 0;
  const named = s.factions.filter((f) => f.name.trim()).length;
  let h = 0;
  if (named) h += 40;
  if (lines) h += 52 + lines * NOTE_LINE;
  return h ? h + 16 : 0;
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const q = k & 1 ? r * 0.45 : r;
    if (k) ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    else ctx.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  ctx.closePath();
  ctx.fill();
}

function pill(ctx, text, x, y, c, vertical, font) {
  ctx.font = `700 14px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (vertical) {
    const chars = [...text];
    const h = chars.length * 19 + 16;
    ctx.fillStyle = c.bg;
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 15, y - h / 2, 30, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = c.ink;
    chars.forEach((ch, i) => ctx.fillText(ch, x, y - h / 2 + 18 + i * 19));
    return;
  }
  const w = ctx.measureText(text).width + 26;
  ctx.fillStyle = c.bg;
  ctx.strokeStyle = c.edge;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 14, w, 28, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.fillText(text, x, y + 1);
}

// s — стан мапи; c — палітра; ui — { selected: {c, r}, hover: {c, r}, routeFrom: worldId } або null.
export function drawSector(ctx, s, c, title, ui) {
  const { cols, rows } = s;
  const G = geom(s);
  const { hw, hh, u } = G;
  const L = lookOf(s.look);
  const FONT = FONTS[L.font];
  const NOTE_FONT = noteFont(s);
  const fs = (n) => Math.max(10, Math.round(n * G.k));
  const at = (cc, rr) => hexCenter(G, cc, rr);
  const g = gridSize(s);
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.save();
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, W, H);
  const gx = M;
  const gy = TITLE + M;

  // Назва.
  if (title.trim()) {
    ctx.fillStyle = c.ink;
    ctx.font = `700 26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.trim(), W / 2, TITLE / 2 + 6);
  }

  // Поле сітки.
  ctx.fillStyle = c.field;
  ctx.strokeStyle = c.edge;
  ctx.lineWidth = 1.5;
  ctx.setLineDash(L.frame);
  ctx.beginPath();
  ctx.roundRect(gx - 24, gy - 24, g.w + 48, g.h + 48, 12);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  const idx = (cc, rr) => rr * cols + cc;
  const owner = (cc, rr) => (cc < 0 || rr < 0 || cc >= cols || rr >= rows ? 0 : s.terr[idx(cc, rr)] || 0);
  const fcolor = new Map(s.factions.map((f) => [f.id, f.color]));

  // Території: м'яка заливка.
  if (s.show.borders) {
    ctx.globalAlpha = L.fill;
    for (let cc = 0; cc < cols; cc++) {
      for (let rr = 0; rr < rows; rr++) {
        const o = owner(cc, rr);
        if (!o || !fcolor.has(o)) continue;
        const p = at(cc, rr);
        ctx.fillStyle = fcolor.get(o);
        ctx.beginPath();
        hexPath(ctx, G, p.x, p.y);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Сітка й номери.
  ctx.strokeStyle = c.hex;
  ctx.lineWidth = L.grid;
  ctx.beginPath();
  for (let cc = 0; cc < cols; cc++) {
    for (let rr = 0; rr < rows; rr++) {
      const p = at(cc, rr);
      hexPath(ctx, G, p.x, p.y);
    }
  }
  ctx.stroke();
  ctx.fillStyle = c.num;
  ctx.font = `${fs(13)}px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let cc = 0; cc < cols; cc++) {
    for (let rr = 0; rr < rows; rr++) {
      const p = at(cc, rr);
      ctx.fillText(hexId(cc, rr), p.x, p.y - hh * 0.8);
    }
  }

  // Кордони: ребра між гексами різних власників.
  if (s.show.borders) {
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    for (let cc = 0; cc < cols; cc++) {
      for (let rr = 0; rr < rows; rr++) {
        const o = owner(cc, rr);
        if (!o || !fcolor.has(o)) continue;
        const p = at(cc, rr);
        ctx.strokeStyle = fcolor.get(o);
        if (L.glow) {
          ctx.shadowColor = fcolor.get(o);
          ctx.shadowBlur = 6;
        }
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const [nc, nr] = neighbor(cc, rr, k);
          if (owner(nc, nr) === o) continue;
          ctx.moveTo(...corner(G, p.x, p.y, k, 2));
          ctx.lineTo(...corner(G, p.x, p.y, k + 1, 2));
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    }
  }

  // Виділений і наведений гекс.
  const mark = (h, color, wd) => {
    if (!h) return;
    const p = at(h.c, h.r);
    ctx.strokeStyle = color;
    ctx.lineWidth = wd;
    ctx.beginPath();
    hexPath(ctx, G, p.x, p.y, 1);
    ctx.stroke();
  };
  if (ui) {
    mark(ui.hover, c.hover, 2);
    if (ui.selected) {
      const p = at(ui.selected.c, ui.selected.r);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = c.select;
      ctx.beginPath();
      hexPath(ctx, G, p.x, p.y, 1);
      ctx.fill();
      ctx.globalAlpha = 1;
      mark(ui.selected, c.select, 3);
    }
  }

  // Маршрути.
  const byId = new Map(s.worlds.map((w) => [w.id, w]));
  if (s.show.routes) {
    ctx.lineCap = 'round';
    for (const rt of s.routes) {
      const a = byId.get(rt.a);
      const b = byId.get(rt.b);
      if (!a || !b) continue;
      const pa = at(a.c, a.r);
      const pb = at(b.c, b.r);
      ctx.strokeStyle = rt.color || c.route;
      ctx.setLineDash(rt.style === 'dashed' ? [12, 9] : []);
      if (L.glow) {
        ctx.shadowColor = rt.color || c.route;
        ctx.shadowBlur = 8;
      }
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.setLineDash([]);
    if (ui?.routeFrom && ui.hover) {
      const a = byId.get(ui.routeFrom);
      if (a) {
        const pa = at(a.c, a.r);
        const pb = at(ui.hover.c, ui.hover.r);
        ctx.strokeStyle = c.select;
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // Світи.
  for (const w of s.worlds) {
    const p = at(w.c, w.r);
    const bx = p.x;
    const by = p.y + 2;
    if (w.zone === 'amber' || w.zone === 'red') {
      ctx.strokeStyle = w.zone === 'red' ? c.red : c.amber;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 2, hw * 0.72, hh * 0.8, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = c.bg;
    ctx.beginPath();
    ctx.arc(bx, by, u * 0.25, 0, TAU);
    ctx.fill();
    ctx.fillStyle = w.color || c.ink;
    if (w.kind === 'belt') {
      for (const [dx, dy, rr] of [[-0.1, -0.1, 0.07], [0.1, -0.02, 0.06], [-0.04, 0.12, 0.065], [0.12, 0.15, 0.045]]) {
        ctx.beginPath();
        ctx.arc(bx + dx * u, by + dy * u, rr * u, 0, TAU);
        ctx.fill();
      }
    } else if (w.kind === 'station') {
      const q = u * 0.15;
      ctx.beginPath();
      ctx.moveTo(bx, by - q);
      ctx.lineTo(bx + q, by);
      ctx.lineTo(bx, by + q);
      ctx.lineTo(bx - q, by);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(bx, by, u * 0.17, 0, TAU);
      ctx.fill();
    }
    // Клас, газовий гігант, база.
    const ly = p.y - hh * 0.42;
    ctx.fillStyle = c.ink;
    ctx.font = `700 ${fs(19)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (w.cls) ctx.fillText(w.cls, p.x, ly);
    if (w.gas) {
      ctx.beginPath();
      ctx.arc(p.x + u * 0.24, ly + 1, u * 0.07, 0, TAU);
      ctx.fill();
    }
    if (w.base) star(ctx, p.x - u * 0.25, ly + 1, u * 0.1);
    if (w.capital) {
      ctx.fillStyle = c.capital;
      const tx = bx;
      const ty = by + u * 0.3;
      const q = 6 * G.k;
      ctx.beginPath();
      ctx.moveTo(tx, ty - q);
      ctx.lineTo(tx + q, ty + q * 0.85);
      ctx.lineTo(tx - q, ty + q * 0.85);
      ctx.closePath();
      ctx.fill();
    }
    if (w.tag) {
      ctx.fillStyle = c.dim;
      ctx.font = `${fs(13)}px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(w.tag, bx + u * 0.24, by + u * 0.17);
    }
    if (w.name) {
      ctx.font = `600 ${fs(17)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = c.bg;
      const ny = p.y + hh * 0.67;
      ctx.strokeText(w.name, p.x, ny);
      ctx.fillStyle = w.capital ? c.capital : c.ink;
      ctx.fillText(w.name, p.x, ny);
    }
  }

  // Сусідні сектори.
  const lc = { bg: c.bg, edge: c.edge, ink: c.dim };
  if (s.edges.n.trim()) pill(ctx, s.edges.n.trim(), gx + g.w / 2, gy - 24, lc, false, FONT);
  if (s.edges.s.trim()) pill(ctx, s.edges.s.trim(), gx + g.w / 2, gy + g.h + 24, lc, false, FONT);
  if (s.edges.w.trim()) pill(ctx, s.edges.w.trim(), gx - 24, gy + g.h / 2, lc, true, FONT);
  if (s.edges.e.trim()) pill(ctx, s.edges.e.trim(), gx + g.w + 24, gy + g.h / 2, lc, true, FONT);

  // Фракції й нотатки.
  let y = gy + g.h + M;
  const named = s.factions.filter((f) => f.name.trim());
  if (named.length) {
    let x = gx;
    ctx.font = NOTE_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const f of named) {
      ctx.fillStyle = f.color;
      ctx.fillRect(x, y + 8, 22, 14);
      ctx.fillStyle = c.ink;
      ctx.fillText(f.name.trim(), x + 30, y + 16);
      x += 30 + ctx.measureText(f.name.trim()).width + 28;
    }
    y += 40;
  }
  if (s.notes.trim()) {
    ctx.font = NOTE_FONT;
    const lines = wrap(ctx, s.notes, g.w - 32);
    const h = 40 + lines.length * NOTE_LINE;
    ctx.fillStyle = c.field;
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(L.frame);
    ctx.beginPath();
    ctx.roundRect(gx - 24, y, g.w + 48, h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = c.note;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, gx - 8, y + 32 + i * NOTE_LINE));
  }
  ctx.restore();
}
