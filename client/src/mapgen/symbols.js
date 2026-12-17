// Векторні значки біомів і гір. Малюються поверх растра (базове полотно, легенда).
// c = { ink, fill } — колір ліній і світлої заливки; r — радіус значка в px; v — варіант 0..1.

const TAU = Math.PI * 2;

function tree(ctx, x, y, r, c, lw) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.35);
  ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - r * 0.15, r * 0.62, 0, TAU);
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.stroke();
}

function pine(ctx, x, y, r, c) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.55, y + r * 0.6);
  ctx.lineTo(x - r * 0.55, y + r * 0.6);
  ctx.closePath();
  ctx.fillStyle = c.ink;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.6);
  ctx.lineTo(x, y + r);
  ctx.stroke();
}

function jungle(ctx, x, y, r, c, lw) {
  ctx.fillStyle = c.fill;
  ctx.lineWidth = lw;
  for (const [dx, dy, k] of [[-0.42, 0.1, 0.5], [0.42, 0.12, 0.5], [0, -0.3, 0.58]]) {
    ctx.beginPath();
    ctx.arc(x + dx * r, y + dy * r, r * k, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.45);
  ctx.lineTo(x, y + r);
  ctx.stroke();
}

function palm(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x + r * 0.15, y + r);
  ctx.quadraticCurveTo(x + r * 0.25, y, x, y - r * 0.4);
  for (const a of [-2.7, -2.0, -1.1, -0.4]) {
    ctx.moveTo(x, y - r * 0.4);
    ctx.quadraticCurveTo(x + Math.cos(a) * r * 0.5, y - r * 0.4 + Math.sin(a) * r * 0.5 - r * 0.15, x + Math.cos(a) * r * 0.85, y - r * 0.4 + Math.sin(a) * r * 0.2 + r * 0.25);
  }
  ctx.stroke();
}

function acacia(ctx, x, y, r, c, lw) {
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.lineTo(x, y - r * 0.2);
  ctx.moveTo(x, y + r * 0.1);
  ctx.lineTo(x - r * 0.4, y - r * 0.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, y - r * 0.4, r * 0.85, r * 0.28, 0, 0, TAU);
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.stroke();
}

function grass(ctx, x, y, r) {
  ctx.beginPath();
  for (const a of [-0.55, 0, 0.55]) {
    ctx.moveTo(x + a * r * 0.3, y + r * 0.5);
    ctx.lineTo(x + Math.sin(a) * r * 0.9, y + r * 0.5 - Math.cos(a) * r);
  }
  ctx.stroke();
}

function moss(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.lineTo(x - r * 0.15, y);
  ctx.moveTo(x + r * 0.1, y + r * 0.45);
  ctx.lineTo(x + r, y + r * 0.45);
  ctx.moveTo(x - r * 0.5, y + r * 0.9);
  ctx.lineTo(x + r * 0.2, y + r * 0.9);
  ctx.stroke();
}

function reeds(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.5);
  ctx.lineTo(x + r, y + r * 0.5);
  ctx.moveTo(x - r * 0.6, y + r * 0.85);
  ctx.lineTo(x + r * 0.6, y + r * 0.85);
  for (const dx of [-0.45, 0, 0.45]) {
    ctx.moveTo(x + dx * r, y + r * 0.5);
    ctx.lineTo(x + dx * r * 1.1, y - r * (dx === 0 ? 0.8 : 0.4));
  }
  ctx.stroke();
}

function flowers(ctx, x, y, r, c) {
  ctx.fillStyle = c.ink;
  for (const [dx, dy] of [[0, -0.6], [0.6, 0.1], [-0.6, 0.1], [0, 0.7]]) {
    ctx.beginPath();
    ctx.arc(x + dx * r, y + dy * r, r * 0.3, 0, TAU);
    ctx.fill();
  }
}

function cactus(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.lineTo(x, y - r);
  ctx.moveTo(x, y + r * 0.2);
  ctx.lineTo(x - r * 0.5, y + r * 0.2);
  ctx.lineTo(x - r * 0.5, y - r * 0.4);
  ctx.moveTo(x, y - r * 0.05);
  ctx.lineTo(x + r * 0.5, y - r * 0.05);
  ctx.lineTo(x + r * 0.5, y - r * 0.6);
  ctx.stroke();
}

function mushroom(ctx, x, y, r, c, lw) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y + r * 0.05, r * 0.8, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.14, 0, TAU);
  ctx.arc(x + r * 0.25, y - r * 0.25, r * 0.12, 0, TAU);
  ctx.fill();
}

function tendril(ctx, x, y, r, c, lw, v) {
  const s = v > 0.5 ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.bezierCurveTo(x - s * r * 0.6, y + r * 0.2, x + s * r * 0.9, y - r * 0.3, x + s * r * 0.1, y - r * 0.8);
  ctx.arc(x + s * r * 0.3, y - r * 0.65, r * 0.25, Math.PI, Math.PI * (s > 0 ? 2.6 : 0.4), s < 0);
  ctx.stroke();
}

function dunes(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.2);
  ctx.quadraticCurveTo(x - r * 0.1, y - r * 0.6, x + r * 0.6, y + r * 0.1);
  ctx.moveTo(x - r * 0.35, y + r * 0.75);
  ctx.quadraticCurveTo(x + r * 0.35, y + r * 0.05, x + r, y + r * 0.6);
  ctx.stroke();
}

function rocks(ctx, x, y, r, c, lw) {
  ctx.fillStyle = c.fill;
  ctx.lineWidth = lw;
  for (const [dx, dy, k] of [[-0.35, 0.15, 0.65], [0.45, 0.35, 0.45]]) {
    const cx = x + dx * r;
    const cy = y + dy * r;
    const q = r * k;
    ctx.beginPath();
    ctx.moveTo(cx - q, cy + q * 0.6);
    ctx.lineTo(cx - q * 0.6, cy - q * 0.5);
    ctx.lineTo(cx + q * 0.2, cy - q * 0.8);
    ctx.lineTo(cx + q, cy + q * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function hills(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.4);
  ctx.quadraticCurveTo(x - r * 0.3, y - r * 0.6, x + r * 0.35, y + r * 0.2);
  ctx.moveTo(x - r * 0.05, y + r * 0.05);
  ctx.quadraticCurveTo(x + r * 0.5, y - r * 0.4, x + r, y + r * 0.4);
  ctx.stroke();
}

function poly(ctx, x, y, r, n, rot) {
  ctx.beginPath();
  for (let k = 0; k < n; k++) {
    const a = rot + (k * TAU) / n;
    if (k) ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    else ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

function salt(ctx, x, y, r) {
  poly(ctx, x, y, r * 0.8, 6, 0);
  ctx.stroke();
}

function snow(ctx, x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3 + Math.PI / 2;
    ctx.moveTo(x - Math.cos(a) * r * 0.8, y - Math.sin(a) * r * 0.8);
    ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
  }
  ctx.stroke();
}

function volcano(ctx, x, y, r, c, lw) {
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.6);
  ctx.lineTo(x - r * 0.25, y - r * 0.45);
  ctx.lineTo(x + r * 0.25, y - r * 0.45);
  ctx.lineTo(x + r, y + r * 0.6);
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.45);
  ctx.lineTo(x - r * 0.1, y + r * 0.1);
  ctx.moveTo(x - r * 0.15, y - r * 0.7);
  ctx.lineTo(x - r * 0.3, y - r);
  ctx.moveTo(x + r * 0.15, y - r * 0.7);
  ctx.lineTo(x + r * 0.3, y - r);
  ctx.stroke();
}

function cracks(ctx, x, y, r, c, lw, v) {
  ctx.beginPath();
  const n = 4;
  for (let k = 0; k < n; k++) {
    const a = v * TAU + (k * TAU) / n + (k & 1 ? 0.3 : 0);
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a + 0.35) * r * 0.5, y + Math.sin(a + 0.35) * r * 0.5);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.stroke();
}

function crystal(ctx, x, y, r, c, lw) {
  ctx.fillStyle = c.fill;
  ctx.lineWidth = lw;
  for (const [dx, h, w] of [[-0.4, 0.75, 0.22], [0.1, 1, 0.28], [0.5, 0.6, 0.2]]) {
    const cx = x + dx * r;
    ctx.beginPath();
    ctx.moveTo(cx, y - h * r);
    ctx.lineTo(cx + w * r, y + r * 0.2);
    ctx.lineTo(cx, y + r * 0.7);
    ctx.lineTo(cx - w * r, y + r * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function field(ctx, x, y, r, c, lw, v) {
  const rot = v > 0.5;
  ctx.strokeRect(x - r * 0.85, y - r * 0.6, r * 1.7, r * 1.2);
  ctx.beginPath();
  for (const k of [-0.33, 0, 0.33]) {
    if (rot) {
      ctx.moveTo(x + k * r * 1.7, y - r * 0.6);
      ctx.lineTo(x + k * r * 1.7, y + r * 0.6);
    } else {
      ctx.moveTo(x - r * 0.85, y + k * r * 1.2);
      ctx.lineTo(x + r * 0.85, y + k * r * 1.2);
    }
  }
  ctx.stroke();
}

function city(ctx, x, y, r, c) {
  ctx.fillStyle = c.ink;
  for (const [dx, dy, w, h] of [[-0.9, -0.8, 0.8, 0.7], [0.1, -0.8, 0.8, 0.7], [-0.9, 0.1, 0.8, 0.7], [0.1, 0.1, 0.8, 0.7]]) {
    ctx.fillRect(x + dx * r, y + dy * r, w * r, h * r);
  }
}

function dome(ctx, x, y, r, c, lw) {
  ctx.beginPath();
  ctx.arc(x, y + r * 0.5, r * 0.85, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - r * 0.85, y + r * 0.5);
  ctx.lineTo(x + r * 0.85, y + r * 0.5);
  ctx.moveTo(x, y + r * 0.5);
  ctx.lineTo(x, y - r * 0.35);
  ctx.stroke();
}

function tower(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r * 0.45, y + r);
  ctx.lineTo(x, y - r * 0.6);
  ctx.lineTo(x + r * 0.45, y + r);
  ctx.moveTo(x - r * 0.25, y + r * 0.3);
  ctx.lineTo(x + r * 0.25, y + r * 0.3);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - r * 0.6, r * 0.45, -2.4, -0.7);
  ctx.stroke();
}

function ruins(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r * 0.3, y - r * 0.8);
  ctx.lineTo(x - r * 0.8, y - r * 0.8);
  ctx.lineTo(x - r * 0.8, y + r * 0.8);
  ctx.lineTo(x + r * 0.2, y + r * 0.8);
  ctx.moveTo(x + r * 0.8, y + r * 0.3);
  ctx.lineTo(x + r * 0.8, y - r * 0.8);
  ctx.lineTo(x + r * 0.2, y - r * 0.8);
  ctx.stroke();
}

function crater(ctx, x, y, r, c) {
  ctx.beginPath();
  ctx.arc(x, y, r * 0.6, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k * TAU) / 6 + 0.3;
    ctx.moveTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.18, 0, TAU);
  ctx.fill();
}

function pit(ctx, x, y, r, c, lw, v) {
  const q = 0.55 + 0.45 * v;
  ctx.beginPath();
  ctx.arc(x, y, r * q, 0, TAU);
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + r * q * 0.15, y + r * q * 0.15, r * q * 0.62, Math.PI * 0.9, Math.PI * 1.8);
  ctx.stroke();
}

function wreck(ctx, x, y, r, c, lw, v) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((v - 0.5) * 1.2);
  ctx.beginPath();
  ctx.moveTo(-r, r * 0.3);
  ctx.lineTo(-r * 0.3, -r * 0.4);
  ctx.lineTo(r * 0.1, -r * 0.1);
  ctx.lineTo(r * 0.5, -r * 0.7);
  ctx.lineTo(r, r * 0.3);
  ctx.closePath();
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function cross(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r * 0.7, y - r * 0.7);
  ctx.lineTo(x + r * 0.7, y + r * 0.7);
  ctx.moveTo(x + r * 0.7, y - r * 0.7);
  ctx.lineTo(x - r * 0.7, y + r * 0.7);
  ctx.stroke();
}

function hazard(ctx, x, y, r, c, lw) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.95, y + r * 0.7);
  ctx.lineTo(x - r * 0.95, y + r * 0.7);
  ctx.closePath();
  ctx.fillStyle = c.fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.4);
  ctx.lineTo(x, y + r * 0.15);
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(x, y + r * 0.42, lw * 0.7, 0, TAU);
  ctx.fill();
}

function rings(ctx, x, y, r, c) {
  ctx.beginPath();
  ctx.arc(x, y, r * 0.9, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.12, 0, TAU);
  ctx.fill();
}

function dot(ctx, x, y, r, c) {
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.6, 0, TAU);
  ctx.fill();
}

const DRAW = {
  tree, pine, jungle, palm, acacia, grass, moss, reeds, flowers, cactus, mushroom, tendril, dunes, rocks, hills,
  salt, snow, volcano, cracks, crystal, field, city, dome, tower, ruins, crater, pit, wreck, cross, hazard, rings, dot,
};

export function drawSymbol(ctx, id, x, y, r, c, v = 0.5) {
  const f = DRAW[id];
  if (!f) return;
  const lw = Math.max(1, r * 0.24);
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = lw;
  f(ctx, x, y, r, c, lw, v);
}

// Гора: світлий і тіньовий схили, лінія хребта.
export function drawMountain(ctx, x, y, r, t, v, c) {
  const h = r * (1.05 + 0.55 * t);
  const px = x + (v - 0.5) * r * 0.3;
  const top = y - h * 0.6;
  const by = y + h * 0.4;
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r, by);
  ctx.lineTo(px, top);
  ctx.lineTo(px + r * 0.1, by);
  ctx.closePath();
  ctx.fillStyle = c.light;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(px, top);
  ctx.lineTo(x + r, by);
  ctx.lineTo(px + r * 0.1, by);
  ctx.closePath();
  ctx.fillStyle = c.shade;
  ctx.fill();
  ctx.strokeStyle = c.ink;
  ctx.beginPath();
  ctx.moveTo(x - r, by);
  ctx.lineTo(px, top);
  ctx.lineTo(x + r, by);
  ctx.stroke();
  ctx.lineJoin = 'miter';
}

// marks — Float32Array з генератора (x, y, біом, радіус, варіант); kinds[біом] = { symbol, ink, fill }.
export function drawMarks(ctx, marks, kinds, mtn) {
  if (!marks?.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let k = 0; k < marks.length; k += 5) {
    const bi = marks[k + 2];
    if (bi < 0) {
      if (mtn) drawMountain(ctx, marks[k], marks[k + 1], marks[k + 3], marks[k + 4], (marks[k] * 7.13) % 1, mtn);
      continue;
    }
    const kd = kinds[bi];
    if (kd?.symbol) drawSymbol(ctx, kd.symbol, marks[k], marks[k + 1], marks[k + 3], kd, marks[k + 4]);
  }
  ctx.restore();
}
