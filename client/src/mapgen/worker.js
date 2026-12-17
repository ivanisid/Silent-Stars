import { H, W, baseField, generate, heightGrid, shapedHeights, terrain } from './generate.js';

// Рельєф і гідрологія залежать лише від seed, форми, версії висот і ручних змін висот —
// тримаємо останні, щоб зміна біомів чи кольорів перераховувала тільки біоми, річки й растр.
let base = null;
let cache = null;

self.onmessage = (ev) => {
  const { id, seed, shape, gen, dry, edits, hkey, shares, pal, defs, biomeSeed, paint, marks } = ev.data;
  const bkey = `${seed}|${shape}`;
  if (!base || base.key !== bkey) base = { key: bkey, field: baseField(seed, shape), shaped: new Map() };
  if (!base.shaped.has(gen)) base.shaped.set(gen, shapedHeights(seed, base.field, gen));
  const tkey = `${bkey}|${gen}|${hkey}|${dry ? 1 : 0}`;
  if (!cache || cache.key !== tkey) {
    const T = terrain(seed, shape, { version: gen, dry, edits, base: base.field, shaped: base.shaped.get(gen) });
    cache = { key: tkey, T, grid: heightGrid(T) };
  }
  const r = generate(cache.T, shares, pal, defs, { biomeSeed, paint, marks });
  const grid = cache.grid.slice();
  self.postMessage(
    { id, seed, W, H, pixels: r.pixels, rivers: r.rivers, actual: r.actual, land: r.land, GW: r.GW, GH: r.GH, grid, marks: r.marks },
    [r.pixels.buffer, r.land.buffer, grid.buffer, r.marks.buffer],
  );
};
