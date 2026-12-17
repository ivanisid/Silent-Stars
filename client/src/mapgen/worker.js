import {
  GH, GW, H, SCALE, W, assignBiomes, baseField, editsInto, heightGrid, landMask, placeMarks, preEdits, render, renderPatch, riverWiggle, rivers, terrain, withPaint,
} from './generate.js';

// Етапи генерації кешуються за ключами: рельєф (seed, форма, версія, ручні висоти), розподіл
// біомів, річки, значки. Зміна кольору перераховує лише растр, мазок — лише латку растру.
//
// Запити:
//   full   — уся мапа; quick: true — растр у половинній роздільності (швидкий перегляд).
//   stroke — латка під пензлем: rect у пікселях; edits — ручні висоти (пензель висот),
//            paint — растр біомів (пензель біомів). Річки, значки й вода (океан, озера)
//            лишаються з останнього full — їх перераховує full після мазка.
//   pick   — біом у точці (x, y) (піпетка): id біому або null для води.
let base = null;
let cache = null; // { key, T, grid, pre }
let bcache = null; // { key, B }
let rcache = null; // { key, riv }
let mcache = null; // { key, marks }
let stroke = null; // { key, T } — рельєф під час мазка висот

const climate = (defs) => JSON.stringify(defs.map((d) => [d.id, d.t, d.m, d.hw]));

function terrainFor(m) {
  const { seed, shape, gen, dry, edits, hkey } = m;
  const bkey = `${seed}|${shape}`;
  if (!base || base.key !== bkey) base = { key: bkey, field: baseField(seed, shape), pre: new Map() };
  const pkey = `${gen}|${dry ? 1 : 0}`;
  if (!base.pre.has(pkey)) base.pre.set(pkey, preEdits(seed, base.field, { version: gen, dry }));
  const pre = base.pre.get(pkey);
  const tkey = `${bkey}|${pkey}|${hkey}`;
  if (!cache || cache.key !== tkey) {
    const T = terrain(seed, shape, { version: gen, dry, edits, base: base.field, pre });
    cache = { key: tkey, T, grid: heightGrid(T), pre };
  }
  return cache;
}

function biomesFor(T, tkey, m) {
  const key = `${tkey}|${m.biomeSeed}|${JSON.stringify(m.shares)}|${climate(m.defs)}`;
  if (!bcache || bcache.key !== key) {
    const bseed = Number.isFinite(m.biomeSeed) ? m.biomeSeed >>> 0 : T.seed;
    bcache = { key, B: assignBiomes(bseed, T, m.shares, m.defs) };
  }
  return { key, B: withPaint(bcache.B, m.paint, m.defs, T.seed) };
}

function full(m) {
  const C = terrainFor(m);
  const { T } = C;
  stroke = null;
  const bio = biomesFor(T, C.key, m);
  const rkey = `${bio.key}|${m.pkey}|${JSON.stringify(m.paint?.ids || [])}|${JSON.stringify(m.defs.map((d) => d.rain))}`;
  // Швидкий перегляд бере річки й значки з попереднього разу — точні прийдуть із повною мапою.
  const reuse = m.quick && rcache && mcache;
  if (!reuse && (!rcache || rcache.key !== rkey)) rcache = { key: rkey, riv: rivers(T, bio.B.biomeAt, riverWiggle(T), m.defs) };
  const mk = m.marks || {};
  const mkey = `${rkey}|${JSON.stringify(mk)}|${JSON.stringify(m.defs)}`;
  if (!reuse && (!mcache || mcache.key !== mkey)) {
    mcache = { key: mkey, marks: mk.symbols || mk.mountains ? placeMarks(T, bio.B, m.defs, rcache.riv, mk) : new Float32Array(0) };
  }
  const pixels = render(T, bio.B, m.pal, m.defs, null, m.quick ? 2 : 1);
  const land = landMask(T);
  const grid = C.grid.slice();
  const marks = mcache.marks.slice();
  self.postMessage(
    { type: 'full', id: m.id, quick: !!m.quick, W, H, pixels, rivers: rcache.riv, actual: bio.B.actual, land, GW, GH, grid, marks },
    [pixels.buffer, land.buffer, grid.buffer, marks.buffer],
  );
}

function strokePatch(m) {
  if (!cache) return self.postMessage({ type: 'skip', id: m.id });
  let { T } = cache;
  if (m.edits) {
    // Висоти в прямокутнику під пензлем; вода й стік — з останнього повного рельєфу.
    if (!stroke || stroke.key !== cache.key) stroke = { key: cache.key, T: { ...T, e: Float32Array.from(T.e) } };
    const r = m.rect;
    const pad = 3;
    editsInto(stroke.T.e, cache.pre, m.edits, base.field.R,
      Math.floor(r.x / SCALE) - pad, Math.floor(r.y / SCALE) - pad, Math.ceil((r.x + r.w) / SCALE) + pad, Math.ceil((r.y + r.h) / SCALE) + pad);
    T = stroke.T;
  }
  const bio = biomesFor(cache.T, cache.key, m);
  const P = renderPatch(T, bio.B, m.pal, m.defs, m.rect);
  self.postMessage({ type: 'patch', id: m.id, ...P }, [P.pixels.buffer]);
}

function pick(m) {
  if (!cache) return self.postMessage({ type: 'pick', id: null });
  const { T } = cache;
  const gx = Math.min(GW - 1, Math.max(0, Math.floor(m.x / SCALE)));
  const gy = Math.min(GH - 1, Math.max(0, Math.floor(m.y / SCALE)));
  const i = gy * GW + gx;
  if (T.ocean[i] || T.lake[i] || T.e[i] <= T.sea) return self.postMessage({ type: 'pick', id: null });
  const bio = biomesFor(T, cache.key, m);
  const bi = bio.B.biomeAt(Math.round(m.x), Math.round(m.y));
  self.postMessage({ type: 'pick', id: m.defs[bi]?.id ?? null });
}

self.onmessage = (ev) => {
  const m = ev.data;
  if (m.type === 'stroke') strokePatch(m);
  else if (m.type === 'pick') pick(m);
  else full(m);
};
