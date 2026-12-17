// Мапа сектора: гекси з плоским верхом, колонки зверху вниз (0101 — лівий верхній, парні
// колонки зсунуті на півгекса вниз), світи в гексах, маршрути між світами, кордони фракцій
// по краях гексів, назви сусідніх секторів по краях, нотатки під мапою.
// Кольори — палітра з theme.css (--sector-*), яку читає редактор.

export const HEX = 60; // радіус гекса в px полотна
const M = 64; // поле навколо сітки для назв сусідів
const TITLE = 64;
const SQ3 = Math.sqrt(3);
const TAU = Math.PI * 2;
// Назви й нотатки пишуть українською: Rajdhani без кирилиці, тож — системний шрифт із кирилицею.
const SANS = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const NAME_FONT = `600 17px ${SANS}`;
const MONO = "'Share Tech Mono', monospace";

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

export function gridSize(cols, rows) {
  return { w: 1.5 * HEX * cols + 0.5 * HEX, h: SQ3 * HEX * (rows + 0.5) };
}

export function hexCenter(c, r) {
  return { x: M + HEX + c * 1.5 * HEX, y: TITLE + M + (SQ3 / 2) * HEX * (1 + 2 * r + (c & 1)) };
}

// Розмір полотна: сітка, поля, блок нотаток (висота залежить від тексту).
export function canvasSize(cols, rows, notesH) {
  const g = gridSize(cols, rows);
  return { W: Math.ceil(g.w + 2 * M), H: Math.ceil(TITLE + g.h + 2 * M + notesH) };
}

export function hitHex(x, y, cols, rows) {
  let best = null;
  let bd = HEX * HEX * 0.76;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const p = hexCenter(c, r);
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = { c, r };
      }
    }
  }
  return best;
}

function hexPath(ctx, x, y, s) {
  for (let k = 0; k <= 6; k++) {
    const a = (k * TAU) / 6;
    if (k) ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
    else ctx.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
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

const NOTE_FONT = `500 16px ${SANS}`;
const NOTE_LINE = 25;

// Висота блока нотаток і легенди фракцій під сіткою.
export function notesHeight(ctx, s) {
  const { w } = gridSize(s.cols, s.rows);
  ctx.font = NOTE_FONT;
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

function pill(ctx, text, x, y, c, vertical) {
  ctx.font = `700 14px ${SANS}`;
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
  const g = gridSize(cols, rows);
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
    ctx.font = `700 26px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.trim(), W / 2, TITLE / 2 + 6);
  }

  // Поле сітки.
  ctx.fillStyle = c.field;
  ctx.strokeStyle = c.edge;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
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
    ctx.globalAlpha = 0.14;
    for (let cc = 0; cc < cols; cc++) {
      for (let rr = 0; rr < rows; rr++) {
        const o = owner(cc, rr);
        if (!o || !fcolor.has(o)) continue;
        const p = hexCenter(cc, rr);
        ctx.fillStyle = fcolor.get(o);
        ctx.beginPath();
        hexPath(ctx, p.x, p.y, HEX);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Сітка й номери.
  ctx.strokeStyle = c.hex;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let cc = 0; cc < cols; cc++) {
    for (let rr = 0; rr < rows; rr++) {
      const p = hexCenter(cc, rr);
      hexPath(ctx, p.x, p.y, HEX);
    }
  }
  ctx.stroke();
  ctx.fillStyle = c.num;
  ctx.font = `13px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let cc = 0; cc < cols; cc++) {
    for (let rr = 0; rr < rows; rr++) {
      const p = hexCenter(cc, rr);
      ctx.fillText(hexId(cc, rr), p.x, p.y - HEX * 0.7);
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
        const p = hexCenter(cc, rr);
        ctx.strokeStyle = fcolor.get(o);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const [nc, nr] = neighbor(cc, rr, k);
          if (owner(nc, nr) === o) continue;
          const a0 = (k * TAU) / 6;
          const a1 = ((k + 1) * TAU) / 6;
          const q = HEX - 2;
          ctx.moveTo(p.x + Math.cos(a0) * q, p.y + Math.sin(a0) * q);
          ctx.lineTo(p.x + Math.cos(a1) * q, p.y + Math.sin(a1) * q);
        }
        ctx.stroke();
      }
    }
  }

  // Виділений і наведений гекс.
  const mark = (h, color, wd) => {
    if (!h) return;
    const p = hexCenter(h.c, h.r);
    ctx.strokeStyle = color;
    ctx.lineWidth = wd;
    ctx.beginPath();
    hexPath(ctx, p.x, p.y, HEX - 1);
    ctx.stroke();
  };
  if (ui) {
    mark(ui.hover, c.hover, 2);
    if (ui.selected) {
      const p = hexCenter(ui.selected.c, ui.selected.r);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = c.select;
      ctx.beginPath();
      hexPath(ctx, p.x, p.y, HEX - 1);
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
      const pa = hexCenter(a.c, a.r);
      const pb = hexCenter(b.c, b.r);
      ctx.strokeStyle = rt.color || c.route;
      ctx.setLineDash(rt.style === 'dashed' ? [12, 9] : []);
      ctx.shadowColor = rt.color || c.route;
      ctx.shadowBlur = 8;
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
        const pa = hexCenter(a.c, a.r);
        const pb = hexCenter(ui.hover.c, ui.hover.r);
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
    const p = hexCenter(w.c, w.r);
    const bx = p.x;
    const by = p.y + 2;
    if (w.zone === 'amber' || w.zone === 'red') {
      ctx.strokeStyle = w.zone === 'red' ? c.red : c.amber;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y + 2, HEX * 0.72, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = c.bg;
    ctx.beginPath();
    ctx.arc(bx, by, HEX * 0.25, 0, TAU);
    ctx.fill();
    ctx.fillStyle = w.color || c.ink;
    if (w.kind === 'belt') {
      for (const [dx, dy, rr] of [[-0.1, -0.1, 0.07], [0.1, -0.02, 0.06], [-0.04, 0.12, 0.065], [0.12, 0.15, 0.045]]) {
        ctx.beginPath();
        ctx.arc(bx + dx * HEX, by + dy * HEX, rr * HEX, 0, TAU);
        ctx.fill();
      }
    } else if (w.kind === 'station') {
      const q = HEX * 0.15;
      ctx.beginPath();
      ctx.moveTo(bx, by - q);
      ctx.lineTo(bx + q, by);
      ctx.lineTo(bx, by + q);
      ctx.lineTo(bx - q, by);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(bx, by, HEX * 0.17, 0, TAU);
      ctx.fill();
    }
    // Клас, газовий гігант, база.
    const ly = p.y - HEX * 0.36;
    ctx.fillStyle = c.ink;
    ctx.font = `700 19px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (w.cls) ctx.fillText(w.cls, p.x, ly);
    if (w.gas) {
      ctx.beginPath();
      ctx.arc(p.x + HEX * 0.24, ly + 1, HEX * 0.07, 0, TAU);
      ctx.fill();
    }
    if (w.base) star(ctx, p.x - HEX * 0.25, ly + 1, HEX * 0.1);
    if (w.capital) {
      ctx.fillStyle = c.capital;
      const tx = bx;
      const ty = by + HEX * 0.3;
      ctx.beginPath();
      ctx.moveTo(tx, ty - 6);
      ctx.lineTo(tx + 6, ty + 5);
      ctx.lineTo(tx - 6, ty + 5);
      ctx.closePath();
      ctx.fill();
    }
    if (w.tag) {
      ctx.fillStyle = c.dim;
      ctx.font = `13px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(w.tag, bx + HEX * 0.24, by + HEX * 0.17);
    }
    if (w.name) {
      ctx.font = NAME_FONT;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = c.bg;
      const ny = p.y + HEX * 0.58;
      ctx.strokeText(w.name, p.x, ny);
      ctx.fillStyle = w.capital ? c.capital : c.ink;
      ctx.fillText(w.name, p.x, ny);
    }
  }

  // Сусідні сектори.
  const lc = { bg: c.bg, edge: c.edge, ink: c.dim };
  if (s.edges.n.trim()) pill(ctx, s.edges.n.trim(), gx + g.w / 2, gy - 24, lc);
  if (s.edges.s.trim()) pill(ctx, s.edges.s.trim(), gx + g.w / 2, gy + g.h + 24, lc);
  if (s.edges.w.trim()) pill(ctx, s.edges.w.trim(), gx - 24, gy + g.h / 2, lc, true);
  if (s.edges.e.trim()) pill(ctx, s.edges.e.trim(), gx + g.w + 24, gy + g.h / 2, lc, true);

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
    ctx.beginPath();
    ctx.roundRect(gx - 24, y, g.w + 48, h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = c.note;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, gx - 8, y + 32 + i * NOTE_LINE));
  }
  ctx.restore();
}
