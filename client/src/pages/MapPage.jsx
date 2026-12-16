import { useCallback, useEffect, useRef, useState } from 'react';
import { PageHeader, PageShell, Panel } from '../components/kit.jsx';
import { BIOMES, DEFAULT_SHARES, patternCov } from '../mapgen/biomes.js';
import { H, W } from '../mapgen/generate.js';
import { rng, simplex } from '../mapgen/noise.js';

// Генератор континентів. Обчислення — у воркері (mapgen/worker.js); тут — частки біомів,
// seed і домальовування поверх растра: річки й сітка. Кольори — змінні --map-* з theme.css.
// Частки завжди в сумі 100: зміна одного біому пропорційно перерозподіляє решту.

const STORE = 'ss-mapgen';
const GRID_COLS = 12;
const GRID_ROWS = 9;

const ZERO = Object.fromEntries(BIOMES.map((b) => [b.id, 0]));

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (s && Number.isFinite(s.seed) && s.shares) return { seed: s.seed, shares: { ...ZERO, ...s.shares } };
  } catch {
    /* зіпсований запис — беремо типові */
  }
  return { seed: Math.floor(Math.random() * 1e9), shares: { ...ZERO, ...DEFAULT_SHARES } };
}

function rebalance(shares, id, value) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const others = BIOMES.filter((b) => b.id !== id && shares[b.id] > 0);
  const total = others.reduce((s, b) => s + shares[b.id], 0);
  if (total === 0) return { ...ZERO, [id]: 100 };
  const rest = 100 - v;
  const parts = others.map((b) => {
    const x = (shares[b.id] * rest) / total;
    return { id: b.id, n: Math.floor(x), f: x - Math.floor(x) };
  });
  let left = rest - parts.reduce((s, p) => s + p.n, 0);
  [...parts].sort((a, b) => b.f - a.f).forEach((p) => {
    if (left > 0) { p.n++; left--; }
  });
  const out = { ...ZERO, [id]: v };
  parts.forEach((p) => { out[p.id] = p.n; });
  return out;
}

function makeRgb() {
  const ctx = document.createElement('canvas').getContext('2d');
  const cs = getComputedStyle(document.documentElement);
  return (name) => {
    const raw = cs.getPropertyValue(name).trim();
    if (!raw) return null;
    ctx.fillStyle = '#000';
    ctx.fillStyle = raw;
    const f = ctx.fillStyle;
    if (f[0] === '#') return [1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16));
    return f.match(/[\d.]+/g).slice(0, 3).map(Number);
  };
}

function readPalette() {
  const rgb = makeRgb();
  const biomes = {};
  for (const b of BIOMES) {
    const v = (k) => rgb(`--map-b-${b.id}-${k}`);
    biomes[b.id] = { lo: v('lo'), mid: v('mid'), hi: v('hi'), ink: v('ink'), peak: v('peak') };
  }
  return {
    seaShallow: rgb('--map-sea-shallow'),
    seaDeep: rgb('--map-sea-deep'),
    lake: rgb('--map-lake'),
    coast: rgb('--map-coast'),
    mtn: [1, 2, 3, 4, 5].map((i) => rgb(`--map-mtn-${i}`)),
    biomes,
  };
}

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function drawMap(canvas, res) {
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(res.pixels, res.W, res.H), 0, 0);

  ctx.strokeStyle = cssVar('--map-river');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const r of res.rivers) {
    for (let i = 0; i < r.x.length - 1; i++) {
      ctx.lineWidth = (r.w[i] + r.w[i + 1]) / 2;
      ctx.beginPath();
      ctx.moveTo(r.x[i], r.y[i]);
      ctx.lineTo(r.x[i + 1], r.y[i + 1]);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = cssVar('--map-grid');
  ctx.lineWidth = 2;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 1; i < GRID_COLS; i++) {
    const x = Math.round((i * res.W) / GRID_COLS);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, res.H);
  }
  for (let j = 1; j < GRID_ROWS; j++) {
    const y = Math.round((j * res.H) / GRID_ROWS);
    ctx.moveTo(0, y);
    ctx.lineTo(res.W, y);
  }
  ctx.stroke();
}

const swatchNoise = simplex(rng(1));

function Swatch({ biome }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const rgb = makeRgb();
    const base = rgb(`--map-b-${biome.id}-mid`) || [0, 0, 0];
    const ink = rgb(`--map-b-${biome.id}-ink`) || base;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(c.width, c.height);
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const cov = biome.pattern ? patternCov(biome.pattern, x + 3, y + 3, swatchNoise) * 0.85 : 0;
        const o = (y * c.width + x) * 4;
        for (let k = 0; k < 3; k++) img.data[o + k] = base[k] + (ink[k] - base[k]) * cov;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [biome]);
  return <canvas ref={ref} className="sw" width={40} height={24} aria-hidden="true" />;
}

function BiomeRow({ biome, value, onChange }) {
  return (
    <div className={`ss-biome${value > 0 ? ' on' : ''}`}>
      <Swatch biome={biome} />
      <span className="nm">{biome.label}</span>
      <input type="range" min={0} max={100} step={1} value={value} onChange={(e) => onChange(biome.id, e.target.value)} aria-label={biome.label} />
      <input className="ss-input sm num" type="number" min={0} max={100} value={value} onChange={(e) => onChange(biome.id, e.target.value)} aria-label={biome.label} />
    </div>
  );
}

export default function MapPage() {
  const [state, setState] = useState(loadState);
  const [seedText, setSeedText] = useState(() => String(state.seed));
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef(null);
  const workerRef = useRef(null);
  const pending = useRef(null);
  const running = useRef(false);
  const reqId = useRef(0);

  const post = useCallback((req) => {
    if (running.current) {
      pending.current = req;
      return;
    }
    running.current = true;
    setBusy(true);
    workerRef.current.postMessage(req);
  }, []);

  useEffect(() => {
    const w = new Worker(new URL('../mapgen/worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (ev) => {
      running.current = false;
      if (ev.data.id === reqId.current && canvasRef.current) drawMap(canvasRef.current, ev.data);
      if (pending.current) {
        const next = pending.current;
        pending.current = null;
        post(next);
      } else {
        setBusy(false);
      }
    };
    workerRef.current = w;
    return () => {
      w.terminate();
      running.current = false;
      pending.current = null;
    };
  }, [post]);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(state));
    const t = setTimeout(() => {
      reqId.current += 1;
      post({ id: reqId.current, seed: state.seed, shares: state.shares, pal: readPalette() });
    }, 250);
    return () => clearTimeout(t);
  }, [state, post]);

  const setShare = useCallback((id, v) => setState((s) => ({ ...s, shares: rebalance(s.shares, id, v) })), []);

  const applySeed = () => {
    const n = Number.parseInt(seedText, 10);
    if (Number.isFinite(n) && n >= 0) setState((s) => ({ ...s, seed: n >>> 0 }));
    else setSeedText(String(state.seed));
  };

  const newSeed = () => {
    const n = Math.floor(Math.random() * 1e9);
    setSeedText(String(n));
    setState((s) => ({ ...s, seed: n }));
  };

  const download = () => {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `continent-${state.seed}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  };

  const groups = [
    { key: 'real', title: 'ПРИРОДНІ' },
    { key: 'lore', title: 'ЛОР' },
  ];

  return (
    <PageShell>
      <PageHeader section="ІНСТРУМЕНТИ" title="ГЕНЕРАТОР МАП" />
      <div className="ss-mapgen">
        <Panel title="БІОМИ" className="ss-mapgen-side">
          <div className="ss-mapgen-seed">
            <span className="lbl">SEED</span>
            <input
              className="ss-input sm num"
              type="text"
              inputMode="numeric"
              value={seedText}
              onChange={(e) => setSeedText(e.target.value.replace(/\D/g, ''))}
              onBlur={applySeed}
              onKeyDown={(e) => { if (e.key === 'Enter') applySeed(); }}
              aria-label="SEED"
            />
            <button type="button" className="btn-ghost" onClick={newSeed}>НОВИЙ</button>
          </div>
          {groups.map((g) => (
            <div key={g.key} className="ss-biome-group">
              <div className="gh">{g.title}</div>
              {BIOMES.filter((b) => b.group === g.key).map((b) => (
                <BiomeRow key={b.id} biome={b} value={state.shares[b.id] || 0} onChange={setShare} />
              ))}
            </div>
          ))}
        </Panel>
        <Panel title="КОНТИНЕНТ" right={<button type="button" className="btn" onClick={download} disabled={busy}>ЗБЕРЕГТИ PNG</button>}>
          <div className={`ss-mapgen-view${busy ? ' busy' : ''}`}>
            <canvas ref={canvasRef} width={W} height={H} />
          </div>
        </Panel>
      </div>
    </PageShell>
  );
}
