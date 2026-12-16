import { H, W, generate, terrain } from './generate.js';

// Рельєф і гідрологія залежать лише від seed — тримаємо останній, щоб зміна часток
// біомів перераховувала тільки біоми, річки й растр.
let cache = null;

self.onmessage = (ev) => {
  const { id, seed, shares, pal } = ev.data;
  if (!cache || cache.seed !== seed) cache = terrain(seed);
  const r = generate(cache, shares, pal);
  self.postMessage({ id, seed, W, H, pixels: r.pixels, rivers: r.rivers, actual: r.actual }, [r.pixels.buffer]);
};
