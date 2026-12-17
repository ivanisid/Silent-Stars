import { H, W, generate, terrain } from './generate.js';

// Рельєф і гідрологія залежать лише від seed і форми — тримаємо останній, щоб зміна біомів чи
// кольорів перераховувала тільки біоми, річки й растр.
let cache = null;

self.onmessage = (ev) => {
  const { id, seed, shape, shares, pal, defs, biomeSeed, paint } = ev.data;
  if (!cache || cache.seed !== seed || cache.shape !== shape) cache = terrain(seed, shape);
  const r = generate(cache, shares, pal, defs, { biomeSeed, paint });
  self.postMessage(
    { id, seed, W, H, pixels: r.pixels, rivers: r.rivers, actual: r.actual, land: r.land, GW: r.GW, GH: r.GH },
    [r.pixels.buffer, r.land.buffer],
  );
};
