import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, useConfirm } from '../components/kit.jsx';
import { BIOMES, DEFAULT_SHARES } from '../mapgen/biomes.js';
import { H, W } from '../mapgen/generate.js';
import {
  clearFaction, decodeTerr, drawBrush, drawFactions, drawGrid, drawLabels, drawRivers, encodeTerr, hitLabel, paintStroke,
} from '../mapgen/layers.js';
import { BiomesPanel, FactionsPanel, LabelsPanel, WATER_KEYS, WaterPanel } from './gmmap/panels.jsx';

// ГМ-панель → МАПИ: генератор континентів і редактор шарів.
// Рельєф, біоми й вода рахуються у воркері (mapgen/worker.js) → базовий растр + річки.
// Поверх — шари ФРАКЦІЇ (території пензлем) і ПОЗНАЧКИ (міста, точки, підписи), сітка.
// Типові кольори — змінні --map-* з theme.css; правки ГМа (кольори біомів, власні біоми,
// вода, фракції) — дані мапи. Усе зберігається в localStorage.
// Частки біомів завжди в сумі 100: зміна одного пропорційно перерозподіляє решту.

const STORE = 'ss-mapgen';

let colorCtx = null;
function toHex(raw) {
  if (!colorCtx) colorCtx = document.createElement('canvas').getContext('2d');
  colorCtx.fillStyle = '#000';
  colorCtx.fillStyle = raw;
  const f = colorCtx.fillStyle;
  if (f[0] === '#') return f;
  const m = f.match(/[\d.]+/g) || [0, 0, 0];
  return `#${m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const varHex = (name) => {
  const v = cssVar(name);
  return v ? toHex(v) : null;
};
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function defaultStyle(b) {
  const v = (k) => varHex(`--map-b-${b.id}-${k}`);
  const hi = v('hi') || '#ffffff';
  return { lo: v('lo') || hi, mid: v('mid') || hi, hi, ink: v('ink') || '#000000', peak: v('peak') || hi, pattern: b.pattern, peaks: !!b.peaks };
}

function loadState() {
  let s = null;
  try {
    s = JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    s = null;
  }
  const base = {
    seed: Math.floor(Math.random() * 1e9),
    shares: { ...DEFAULT_SHARES },
    styles: {},
    custom: [],
    water: {},
    factions: [],
    labels: [],
    show: { factions: true, labels: true },
  };
  if (!s || !Number.isFinite(s.seed)) return { state: base, terr: decodeTerr(null) };
  const { terr, ...rest } = s;
  return { state: { ...base, ...rest, show: { ...base.show, ...rest.show } }, terr: decodeTerr(terr) };
}

function rebalance(shares, ids, id, value) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const others = ids.filter((k) => k !== id && shares[k] > 0);
  const total = others.reduce((s, k) => s + shares[k], 0);
  if (total === 0) return { [id]: 100 };
  const rest = 100 - v;
  const parts = others.map((k) => {
    const x = (shares[k] * rest) / total;
    return { k, n: Math.floor(x), f: x - Math.floor(x) };
  });
  let left = rest - parts.reduce((s, p) => s + p.n, 0);
  [...parts].sort((a, b) => b.f - a.f).forEach((p) => {
    if (left > 0) { p.n++; left--; }
  });
  const out = { [id]: v };
  parts.forEach((p) => { if (p.n > 0) out[p.k] = p.n; });
  return out;
}

const uid = (p) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export default function GmMapSection() {
  const initial = useMemo(loadState, []);
  const [state, setState] = useState(initial.state);
  const terrRef = useRef(initial.terr);
  const [terrTick, setTerrTick] = useState(0);
  const [seedText, setSeedText] = useState(() => String(initial.state.seed));
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('biomes');
  const [tool, setTool] = useState('brush');
  const [brush, setBrush] = useState(40);
  const [active, setActive] = useState(initial.state.factions[0]?.id ?? null);
  const [kind, setKind] = useState('city');
  const [selected, setSelected] = useState(null);
  const [fontTick, setFontTick] = useState(0);
  const [ask, confirmEl] = useConfirm();

  const canvasRef = useRef(null);
  const baseRef = useRef(null);
  const landRef = useRef(null);
  const boxesRef = useRef([]);
  const hoverRef = useRef(null);
  const dragRef = useRef(null);
  const workerRef = useRef(null);
  const pending = useRef(null);
  const running = useRef(false);
  const reqId = useRef(0);

  // ---------- біоми й вода ----------

  const defaults = useMemo(() => Object.fromEntries(BIOMES.map((b) => [b.id, defaultStyle(b)])), []);
  const waterDefaults = useMemo(() => Object.fromEntries(WATER_KEYS.map((w) => [w.k, varHex(w.v)])), []);
  const water = useMemo(() => ({ ...waterDefaults, ...state.water }), [waterDefaults, state.water]);

  const biomes = useMemo(() => {
    const custom = state.custom.map((c) => {
      const src = BIOMES.find((b) => b.id === c.base) || BIOMES[0];
      return { ...src, id: c.id, label: c.label, group: 'custom', base: src.id };
    });
    return [...BIOMES, ...custom];
  }, [state.custom]);

  const styleOf = useCallback(
    (id) => {
      const b = biomes.find((x) => x.id === id);
      const def = defaults[id] || defaults[b?.base] || defaults.grass;
      return { ...def, ...state.styles[id] };
    },
    [biomes, defaults, state.styles],
  );

  const biomeApi = useMemo(
    () => ({
      setStyle: (id, patch) => setState((s) => ({ ...s, styles: { ...s.styles, [id]: { ...s.styles[id], ...patch } } })),
      reset: (id) => setState((s) => {
        const styles = { ...s.styles };
        delete styles[id];
        return { ...s, styles };
      }),
      rename: (id, label) => setState((s) => ({ ...s, custom: s.custom.map((c) => (c.id === id ? { ...c, label } : c)) })),
      setBase: (id, base) => setState((s) => ({ ...s, custom: s.custom.map((c) => (c.id === id ? { ...c, base } : c)) })),
      duplicate: (id) => {
        const src = biomes.find((b) => b.id === id) || BIOMES[0];
        const nid = uid('c');
        const style = styleOf(src.id);
        setState((s) => ({
          ...s,
          custom: [...s.custom, { id: nid, label: `${src.label} 2`, base: src.base || src.id }],
          styles: { ...s.styles, [nid]: { ...style } },
        }));
        return nid;
      },
      remove: (id) => setState((s) => {
        const styles = { ...s.styles };
        delete styles[id];
        const shares = { ...s.shares };
        const freed = shares[id] || 0;
        delete shares[id];
        const next = { ...s, custom: s.custom.filter((c) => c.id !== id), styles, shares };
        if (freed > 0) {
          const ids = Object.keys(shares).filter((k) => shares[k] > 0);
          if (ids.length) next.shares = rebalance(shares, ids, ids[0], shares[ids[0]] + freed);
          else next.shares = { ...DEFAULT_SHARES };
        }
        return next;
      }),
    }),
    [biomes, styleOf],
  );

  const setShare = useCallback(
    (id, v) => setState((s) => ({ ...s, shares: rebalance(s.shares, biomes.map((b) => b.id), id, v) })),
    [biomes],
  );

  // ---------- воркер ----------

  const post = useCallback((req) => {
    if (running.current) {
      pending.current = req;
      return;
    }
    running.current = true;
    setBusy(true);
    workerRef.current.postMessage(req);
  }, []);

  const live = useRef({});
  live.current = { state, selected, tab, tool, brush, active, water };

  const compose = useCallback((ctx, exportMode = false) => {
    const L = live.current;
    if (!baseRef.current) return;
    ctx.drawImage(baseRef.current, 0, 0);
    if (L.state.show.factions) drawFactions(ctx, terrRef.current, L.state.factions, landRef.current);
    drawGrid(ctx, cssVar('--map-grid'));
    if (L.state.show.labels) {
      const c = {
        ink: cssVar('--map-label-ink'),
        halo: cssVar('--map-label-halo'),
        water: cssVar('--map-label-water'),
        select: cssVar('--map-select'),
      };
      const boxes = drawLabels(ctx, L.state.labels, c, exportMode || L.tab !== 'labels' ? null : L.selected);
      if (!exportMode) boxesRef.current = boxes;
    } else if (!exportMode) {
      boxesRef.current = [];
    }
    const h = hoverRef.current;
    if (!exportMode && h && L.tab === 'factions') drawBrush(ctx, h.x, h.y, L.brush, cssVar('--map-select'));
  }, []);

  const frame = useRef(0);
  const redraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const c = canvasRef.current;
      if (c) compose(c.getContext('2d'));
    });
  }, [compose]);

  useEffect(() => {
    const w = new Worker(new URL('../mapgen/worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (ev) => {
      running.current = false;
      const res = ev.data;
      if (res.id === reqId.current) {
        const base = baseRef.current || document.createElement('canvas');
        base.width = res.W;
        base.height = res.H;
        const bctx = base.getContext('2d');
        bctx.putImageData(new ImageData(res.pixels, res.W, res.H), 0, 0);
        drawRivers(bctx, res.rivers, live.current.water.river);
        baseRef.current = base;
        landRef.current = { data: res.land, GW: res.GW, GH: res.GH };
        redraw();
      }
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
  }, [post, redraw]);

  const genKey = JSON.stringify([state.seed, state.shares, state.styles, state.custom, state.water]);
  useEffect(() => {
    const t = setTimeout(() => {
      const pal = {
        seaShallow: hexRgb(water.seaShallow),
        seaDeep: hexRgb(water.seaDeep),
        lake: hexRgb(water.lake),
        coast: hexRgb(water.coast),
        mtn: [1, 2, 3, 4, 5].map((i) => hexRgb(varHex(`--map-mtn-${i}`))),
        biomes: {},
      };
      const defs = biomes.map((b) => {
        const s = styleOf(b.id);
        pal.biomes[b.id] = { lo: hexRgb(s.lo), mid: hexRgb(s.mid), hi: hexRgb(s.hi), ink: hexRgb(s.ink), peak: hexRgb(s.peak || s.hi) };
        return { id: b.id, t: b.t, m: b.m, hw: b.hw, rain: b.rain, pattern: s.pattern, peaks: s.peaks };
      });
      reqId.current += 1;
      post({ id: reqId.current, seed: state.seed, shares: state.shares, pal, defs });
    }, 250);
    return () => clearTimeout(t);
  }, [genKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- збереження й перемальовування шарів ----------

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ ...state, terr: encodeTerr(terrRef.current) }));
      } catch {
        /* переповнене сховище — мапа лишається в пам'яті */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [state, terrTick]);

  useEffect(() => {
    redraw();
  }, [state.factions, state.labels, state.show, selected, terrTick, fontTick, tab, brush, redraw]);

  useEffect(() => {
    if (!document.fonts) return;
    Promise.all([
      document.fonts.load("700 25px 'Cormorant Garamond'"),
      document.fonts.load("italic 600 20px 'Cormorant Garamond'"),
      document.fonts.load("600 32px 'Cinzel'"),
    ]).then(() => setFontTick((n) => n + 1)).catch(() => {});
  }, []);

  // ---------- seed ----------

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

  // ---------- фракції ----------

  const factionApi = useMemo(
    () => ({
      add: () => {
        const used = new Set(state.factions.map((f) => f.id));
        let id = 1;
        while (used.has(id) && id < 255) id++;
        if (used.has(id)) return;
        const n = state.factions.length;
        const color = varHex(`--map-faction-${(n % 8) + 1}`) || '#000000';
        setState((s) => ({ ...s, factions: [...s.factions, { id, name: `ФРАКЦІЯ ${n + 1}`, color }] }));
        setActive(id);
        setTool('brush');
      },
      update: (id, patch) => setState((s) => ({ ...s, factions: s.factions.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
      remove: async (f) => {
        const ok = await ask({ title: 'ВИДАЛИТИ ФРАКЦІЮ', question: `Видалити «${f.name}» разом із її територією?`, tone: 'danger', yesLabel: 'ВИДАЛИТИ' });
        if (!ok) return;
        clearFaction(terrRef.current, f.id);
        setTerrTick((n) => n + 1);
        setState((s) => ({ ...s, factions: s.factions.filter((x) => x.id !== f.id) }));
        if (active === f.id) setActive(null);
      },
    }),
    [state.factions, ask, active],
  );

  // ---------- позначки ----------

  const labelApi = useMemo(
    () => ({
      update: (id, patch) => setState((s) => ({ ...s, labels: s.labels.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),
      remove: (id) => {
        setState((s) => ({ ...s, labels: s.labels.filter((l) => l.id !== id) }));
        setSelected(null);
      },
    }),
    [],
  );

  // ---------- миша / дотик на мапі ----------

  const toMap = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
  };

  const onDown = (e) => {
    if (e.button !== 0) return;
    const p = toMap(e);
    if (tab === 'factions') {
      const value = tool === 'erase' ? 0 : active;
      if (value == null || (value && !state.factions.some((f) => f.id === value))) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { kind: 'paint', value, x: p.x, y: p.y };
      paintStroke(terrRef.current, p.x, p.y, p.x, p.y, brush, value);
      redraw();
    } else if (tab === 'labels') {
      // Без цього mousedown забирає фокус із поля НАЗВА, яке щойно отримало його.
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const hit = state.show.labels ? hitLabel(boxesRef.current, p.x, p.y) : null;
      if (hit) {
        const l = state.labels.find((x) => x.id === hit);
        setSelected(hit);
        dragRef.current = { kind: 'label', id: hit, dx: l.x - p.x, dy: l.y - p.y };
      } else {
        const id = uid('l');
        setState((s) => ({ ...s, show: { ...s.show, labels: true }, labels: [...s.labels, { id, kind, name: '', sub: '', x: p.x, y: p.y, angle: 0 }] }));
        setSelected(id);
        dragRef.current = { kind: 'label', id, dx: 0, dy: 0 };
      }
    }
  };

  const onMove = (e) => {
    const p = toMap(e);
    const d = dragRef.current;
    if (tab === 'factions') {
      hoverRef.current = p;
      if (d?.kind === 'paint') {
        paintStroke(terrRef.current, d.x, d.y, p.x, p.y, brush, d.value);
        d.x = p.x;
        d.y = p.y;
      }
      redraw();
    } else if (d?.kind === 'label') {
      labelApi.update(d.id, { x: Math.max(0, Math.min(W, p.x + d.dx)), y: Math.max(0, Math.min(H, p.y + d.dy)) });
    }
  };

  const onUp = () => {
    if (dragRef.current?.kind === 'paint') setTerrTick((n) => n + 1);
    dragRef.current = null;
  };

  const onLeave = () => {
    hoverRef.current = null;
    redraw();
  };

  // Delete / Backspace поза полями вводу видаляє вибрану позначку.
  useEffect(() => {
    const key = (e) => {
      if (tab !== 'labels' || !selected) return;
      if (e.target.closest?.('input, textarea, select')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        labelApi.remove(selected);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [tab, selected, labelApi]);

  // ---------- експорт ----------

  const download = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    compose(c.getContext('2d'), true);
    c.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `continent-${state.seed}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  };

  const toggle = (k) => setState((s) => ({ ...s, show: { ...s.show, [k]: !s.show[k] } }));
  const overridden = (id) => !!state.styles[id];
  const waterChanged = Object.keys(state.water).length > 0;
  const tabs = [
    { id: 'biomes', label: 'БІОМИ' },
    { id: 'water', label: 'ВОДА' },
    { id: 'factions', label: 'ФРАКЦІЇ' },
    { id: 'labels', label: 'ПОЗНАЧКИ' },
  ];
  const interactive = tab === 'factions' || tab === 'labels';

  return (
    <div className="ss-mapgen">
      <Panel title={tabs.find((t) => t.id === tab).label} className="ss-mapgen-side">
        <div className="ss-mapgen-tabs">
          <div className="ss-seg sm">
            {tabs.map((t) => (
              <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>
        </div>
        {tab === 'biomes' && (
          <BiomesPanel
            seedText={seedText}
            setSeedText={setSeedText}
            applySeed={applySeed}
            newSeed={newSeed}
            biomes={biomes}
            styleOf={styleOf}
            overridden={overridden}
            shares={state.shares}
            setShare={setShare}
            api={biomeApi}
          />
        )}
        {tab === 'water' && (
          <WaterPanel
            water={water}
            changed={waterChanged}
            setWater={(k, v) => setState((s) => ({ ...s, water: { ...s.water, [k]: v } }))}
            reset={() => setState((s) => ({ ...s, water: {} }))}
          />
        )}
        {tab === 'factions' && (
          <FactionsPanel
            factions={state.factions}
            active={active}
            setActive={setActive}
            tool={tool}
            setTool={setTool}
            brush={brush}
            setBrush={setBrush}
            api={factionApi}
          />
        )}
        {tab === 'labels' && (
          <LabelsPanel labels={state.labels} kind={kind} setKind={setKind} selected={selected} setSelected={setSelected} api={labelApi} />
        )}
      </Panel>
      <Panel
        title="КОНТИНЕНТ"
        right={
          <>
            <div className="ss-seg sm">
              <button type="button" className={state.show.factions ? 'on' : ''} onClick={() => toggle('factions')}>ФРАКЦІЇ</button>
              <button type="button" className={state.show.labels ? 'on' : ''} onClick={() => toggle('labels')}>ПОЗНАЧКИ</button>
            </div>
            <button type="button" className="btn" onClick={download} disabled={busy}>ЗБЕРЕГТИ PNG</button>
          </>
        }
      >
        <div className={`ss-mapgen-view${busy ? ' busy' : ''}`}>
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            className={interactive ? 'tool' : ''}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={onLeave}
          />
        </div>
      </Panel>
      {confirmEl}
    </div>
  );
}

