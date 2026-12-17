import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Msg, Panel, useConfirm } from '../components/kit.jsx';
import { HEX_H, HEX_W, ROUTE_STYLES, SECTOR_LOOKS, WORLD_KINDS, ZONES, canvasSize, drawSector, hexId, hitHex, lookOf, notesHeight } from '../mapgen/sector.js';
import { ColorField, MapsBar } from './gmmap/panels.jsx';

// ГМ-панель → ЗОРЯНІ МАПИ: редактор мапи сектора (лише ручне редагування).
// СВІТИ — клік по гексу виділяє його, у порожньому гексі можна додати світ; світ
// перетягується в інший порожній гекс. МАРШРУТИ — клік по світу, потім по другому.
// КОРДОНИ — фракції й пензель по гексах (межа малюється по ребрах гексів).
// СЕКТОР — розмір сітки й гексів, назви сусідніх секторів, нотатки під мапою.
// ОФОРМЛЕННЯ — стиль мапи й власні кольори поверх нього.
//
// Мапа — дані в gm_maps (data.kind = 'sector'), як і мапи континентів; чернетка — у
// localStorage. Історія змін, автозбереження збереженої мапи, експорт PNG.

const STORE = 'ss-sector';
const HISTORY_MAX = 100;
const MERGE_MS = 700;
const AUTOSAVE_MS = 1500;
const KEYS = ['cols', 'rows', 'hexW', 'hexH', 'look', 'colors', 'worlds', 'routes', 'factions', 'terr', 'edges', 'notes', 'show'];
const MAX_COLS = 32;
const MAX_ROWS = 40;

const uid = (p) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const pad = (n) => String(n).padStart(2, '0');
const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const isField = (el) => !!el?.closest?.('input, textarea, select, [contenteditable="true"]');
const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.round(Number(v) || a)));

function blank() {
  return {
    cols: 8,
    rows: 10,
    hexW: HEX_W.def,
    hexH: HEX_H.def,
    look: 'standard',
    colors: {},
    worlds: [],
    routes: [],
    factions: [],
    terr: new Array(80).fill(0),
    edges: { n: '', e: '', s: '', w: '' },
    notes: '',
    show: { routes: true, borders: true },
  };
}

function fromData(d) {
  const b = blank();
  if (!d || d.kind !== 'sector') return b;
  const s = { ...b };
  for (const k of KEYS) if (d[k] != null) s[k] = d[k];
  s.edges = { ...b.edges, ...d.edges };
  s.show = { ...b.show, ...d.show };
  s.cols = clampInt(s.cols, 2, MAX_COLS);
  s.rows = clampInt(s.rows, 2, MAX_ROWS);
  s.hexW = clampInt(s.hexW, HEX_W.min, HEX_W.max);
  s.hexH = clampInt(s.hexH, HEX_H.min, HEX_H.max);
  s.look = lookOf(s.look).id;
  if (!s.colors || typeof s.colors !== 'object') s.colors = {};
  if (!Array.isArray(s.terr) || s.terr.length !== s.cols * s.rows) s.terr = new Array(s.cols * s.rows).fill(0);
  return s;
}
const toData = (s) => ({ kind: 'sector', v: 1, ...Object.fromEntries(KEYS.map((k) => [k, s[k]])) });

function loadDraft() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    d = null;
  }
  return { state: fromData(d), meta: { mapId: d?.mapId || null, title: d?.title || '' } };
}

// Палітра стилю з theme.css: клас .ss-sector-look-<id> на тимчасовому елементі.
const palettes = new Map();
function readPalette(look) {
  if (palettes.has(look)) return palettes.get(look);
  const probe = document.createElement('div');
  probe.className = `ss-sector-look-${look}`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const v = (n) => cs.getPropertyValue(n).trim();
  const pal = {
    bg: v('--sector-bg'), field: v('--sector-field'), edge: v('--sector-edge'), hex: v('--sector-hex'), num: v('--sector-num'),
    ink: v('--sector-ink'), dim: v('--sector-dim'), note: v('--sector-note'), route: v('--sector-route'), amber: v('--sector-amber'),
    red: v('--sector-red'), capital: v('--sector-capital'), select: v('--sector-select'), hover: v('--sector-hover'),
    worlds: [1, 2, 3, 4, 5, 6].map((i) => v(`--sector-world-${i}`)),
    factions: [1, 2, 3, 4, 5, 6].map((i) => v(`--sector-faction-${i}`)),
  };
  probe.remove();
  palettes.set(look, pal);
  return pal;
}

// Кольори, які ГМ може змінити поверх стилю.
const COLOR_KEYS = [
  { k: 'bg', label: 'ФОН' },
  { k: 'field', label: 'ПОЛЕ' },
  { k: 'edge', label: 'РАМКА' },
  { k: 'hex', label: 'СІТКА' },
  { k: 'num', label: 'НОМЕРИ ГЕКСІВ' },
  { k: 'ink', label: 'ТЕКСТ' },
  { k: 'dim', label: 'ПРИНАЛЕЖНІСТЬ' },
  { k: 'note', label: 'НОТАТКИ' },
  { k: 'route', label: 'НОВІ МАРШРУТИ' },
  { k: 'amber', label: 'ЖОВТА ЗОНА' },
  { k: 'red', label: 'ЧЕРВОНА ЗОНА' },
  { k: 'capital', label: 'СТОЛИЦЯ' },
];

function Range({ label, value, min, max, step = 1, onChange }) {
  return (
    <div className="row">
      <span className="lbl">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <span className="num v">{value}</span>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="row">
      <span className="lbl">{label}</span>
      {children}
    </div>
  );
}

function Check({ label, checked, onChange }) {
  return (
    <label className="ss-colorf">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export default function GmSectorSection() {
  const initial = useMemo(loadDraft, []);
  const [state, setState] = useState(initial.state);
  const [meta, setMeta] = useState(initial.meta);
  const [tab, setTab] = useState('worlds');
  const [selected, setSelected] = useState(null); // { c, r }
  const [routeFrom, setRouteFrom] = useState(null);
  const [routeSel, setRouteSel] = useState(null);
  const [active, setActive] = useState(initial.state.factions[0]?.id ?? null);
  const [erase, setErase] = useState(false);
  const [maps, setMaps] = useState([]);
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const [dirtyTick, setDirtyTick] = useState(0);
  const [histInfo, setHistInfo] = useState({ u: 0, r: 0 });
  const [fontTick, setFontTick] = useState(0);
  const [ask, confirmEl] = useConfirm();

  const pal = useMemo(() => ({ ...readPalette(state.look), ...state.colors }), [state.look, state.colors]);
  const canvasRef = useRef(null);
  const hoverRef = useRef(null);
  const dragRef = useRef(null);
  const dirty = useRef(false);
  const skipDirty = useRef(true);
  const savingRef = useRef(false);
  const hist = useRef({ past: [], future: [], last: null, lastAt: 0, restoring: false });
  const live = useRef({});
  live.current = { state, meta, selected, routeFrom };

  const worldAt = useCallback((c, r) => state.worlds.find((w) => w.c === c && w.r === r) || null, [state.worlds]);
  const selWorld = selected ? worldAt(selected.c, selected.r) : null;

  // ---------- малювання ----------

  const sizeFor = useCallback((s) => {
    const probe = document.createElement('canvas').getContext('2d');
    return canvasSize(s, notesHeight(probe, s));
  }, []);

  const paint = useCallback((ctx, s, title, ui) => drawSector(ctx, s, pal, title, ui), [pal]);

  const redraw = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const L = live.current;
    const { W, H } = sizeFor(L.state);
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    paint(cv.getContext('2d'), L.state, L.meta.title, { selected: L.selected, hover: hoverRef.current, routeFrom: L.routeFrom });
  }, [paint, sizeFor]);

  useEffect(() => {
    redraw();
  }, [state, meta.title, selected, routeFrom, fontTick, redraw]);

  useEffect(() => {
    if (!document.fonts) return;
    Promise.all([document.fonts.load("13px 'Share Tech Mono'")])
      .then(() => setFontTick((n) => n + 1))
      .catch(() => {});
  }, []);

  const renderFull = useCallback(() => {
    const L = live.current;
    const { W, H } = sizeFor(L.state);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    paint(c.getContext('2d'), L.state, L.meta.title, null);
    return c;
  }, [paint, sizeFor]);

  const makePreview = useCallback(() => {
    const full = renderFull();
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 300;
    const ctx = c.getContext('2d');
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, 400, 300);
    const k = Math.min(400 / full.width, 300 / full.height);
    ctx.drawImage(full, (400 - full.width * k) / 2, (300 - full.height * k) / 2, full.width * k, full.height * k);
    return c.toDataURL('image/jpeg', 0.75);
  }, [renderFull, pal.bg]);

  // ---------- історія ----------

  const same = (a, b) => KEYS.every((k) => a[k] === b[k]);
  useEffect(() => {
    const h = hist.current;
    if (!h.last || h.restoring) {
      h.last = state;
      h.lastAt = 0;
      h.restoring = false;
      return;
    }
    if (same(state, h.last)) return;
    const now = Date.now();
    if (!dragRef.current && now - h.lastAt > MERGE_MS) {
      h.past.push(h.last);
      if (h.past.length > HISTORY_MAX) h.past.shift();
      h.future = [];
    }
    h.last = state;
    h.lastAt = now;
    setHistInfo({ u: h.past.length, r: h.future.length });
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const restore = (s) => {
    const h = hist.current;
    h.restoring = true;
    setState(s);
    setRouteFrom(null);
    setHistInfo({ u: h.past.length, r: h.future.length });
  };
  const undo = () => {
    const h = hist.current;
    if (!h.past.length) return;
    h.future.push(live.current.state);
    restore(h.past.pop());
  };
  const redo = () => {
    const h = hist.current;
    if (!h.future.length) return;
    h.past.push(live.current.state);
    restore(h.future.pop());
  };
  const resetHistory = () => {
    hist.current = { past: [], future: [], last: null, lastAt: 0, restoring: false };
    setHistInfo({ u: 0, r: 0 });
  };

  // ---------- чернетка й збереження ----------

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ ...toData(state), mapId: meta.mapId, title: meta.title }));
      } catch {
        /* переповнене сховище — мапа лишається в пам'яті */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [state, meta]);

  useEffect(() => {
    if (skipDirty.current) {
      skipDirty.current = false;
      return;
    }
    dirty.current = true;
    setDirtyTick((n) => n + 1);
  }, [state, meta.title]);

  const refreshList = useCallback(async () => {
    try {
      setMaps(await api.listGmMaps('sector'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    refreshList();
  }, [refreshList]);

  const saveNow = useCallback(async () => {
    if (savingRef.current) return null;
    const L = live.current;
    savingRef.current = true;
    setSaving(true);
    dirty.current = false;
    try {
      const r = await api.saveGmMap({ id: L.meta.mapId, title: L.meta.title, data: toData(L.state), preview: makePreview() });
      setError('');
      setSavedAt(clock());
      if (!L.meta.mapId) setMeta((m) => ({ ...m, mapId: r.id }));
      refreshList();
      return r;
    } catch (err) {
      dirty.current = true;
      setError(err.message);
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [makePreview, refreshList]);

  useEffect(() => {
    if (!meta.mapId || !dirty.current || saving) return undefined;
    const t = setTimeout(saveNow, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [dirtyTick, saving, meta.mapId, saveNow]);

  const load = (st, m) => {
    skipDirty.current = true;
    dirty.current = false;
    resetHistory();
    setState(st);
    setMeta(m);
    setSelected(null);
    setRouteFrom(null);
    setRouteSel(null);
    setActive(st.factions[0]?.id ?? null);
    setSavedAt(null);
    setError('');
  };

  const leaveCurrent = async () => {
    if (meta.mapId) {
      if (dirty.current) {
        const r = await saveNow();
        if (!r) return false;
      }
      return true;
    }
    if (!dirty.current) return true;
    return ask({ title: 'НЕЗБЕРЕЖЕНА МАПА', question: 'Поточну мапу не збережено. Відкинути її?', tone: 'danger', yesLabel: 'ВІДКИНУТИ' });
  };

  const openMap = async (id) => {
    if (id === meta.mapId) {
      setListOpen(false);
      return;
    }
    if (!(await leaveCurrent())) return;
    try {
      const m = await api.getGmMap(id);
      load(fromData(m.data), { mapId: m.id, title: m.title });
      setListOpen(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const newMap = async () => {
    if (!(await leaveCurrent())) return;
    load(blank(), { mapId: null, title: '' });
  };

  const deleteMap = async () => {
    if (!meta.mapId) return;
    const ok = await ask({ title: 'ВИДАЛИТИ МАПУ', question: `Видалити мапу «${meta.title}» для всіх ГМів?`, tone: 'danger', yesLabel: 'ВИДАЛИТИ' });
    if (!ok) return;
    try {
      await api.deleteGmMap(meta.mapId);
      load(blank(), { mapId: null, title: '' });
      refreshList();
    } catch (err) {
      setError(err.message);
    }
  };

  // ---------- зміни даних ----------

  const set = (patch) => setState((s) => ({ ...s, ...patch }));
  const addWorld = (c, r) => {
    const color = pal.worlds[state.worlds.length % pal.worlds.length];
    setState((s) => (s.worlds.some((w) => w.c === c && w.r === r) ? s : {
      ...s,
      worlds: [...s.worlds, { id: uid('w'), c, r, name: '', cls: '', kind: 'planet', color, tag: '', zone: 'none', gas: false, base: false, capital: false }],
    }));
  };
  const updWorld = (id, patch) => setState((s) => ({ ...s, worlds: s.worlds.map((w) => (w.id === id ? { ...w, ...patch } : w)) }));
  const delWorld = (id) => setState((s) => ({ ...s, worlds: s.worlds.filter((w) => w.id !== id), routes: s.routes.filter((rt) => rt.a !== id && rt.b !== id) }));

  const addRoute = (a, b) => {
    if (a === b || state.routes.some((rt) => (rt.a === a && rt.b === b) || (rt.a === b && rt.b === a))) return;
    const id = uid('r');
    setState((s) => ({ ...s, routes: [...s.routes, { id, a, b, style: 'solid', color: pal.route }] }));
    setRouteSel(id);
  };
  const updRoute = (id, patch) => setState((s) => ({ ...s, routes: s.routes.map((rt) => (rt.id === id ? { ...rt, ...patch } : rt)) }));
  const delRoute = (id) => setState((s) => ({ ...s, routes: s.routes.filter((rt) => rt.id !== id) }));

  const addFaction = () => {
    const used = new Set(state.factions.map((f) => f.id));
    let id = 1;
    while (used.has(id)) id++;
    const color = pal.factions[state.factions.length % pal.factions.length];
    setState((s) => ({ ...s, factions: [...s.factions, { id, name: '', color }] }));
    setActive(id);
    setErase(false);
  };
  const updFaction = (id, patch) => setState((s) => ({ ...s, factions: s.factions.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  const delFaction = async (f) => {
    const ok = await ask({ title: 'ВИДАЛИТИ ФРАКЦІЮ', question: `Видалити фракцію «${f.name || 'без назви'}» і її території?`, tone: 'danger', yesLabel: 'ВИДАЛИТИ' });
    if (!ok) return;
    setState((s) => ({ ...s, factions: s.factions.filter((x) => x.id !== f.id), terr: s.terr.map((v) => (v === f.id ? 0 : v)) }));
    if (active === f.id) setActive(null);
  };
  const paintHex = (c, r) => {
    const v = erase ? 0 : active;
    if (v == null) return;
    setState((s) => {
      const i = r * s.cols + c;
      if (s.terr[i] === v) return s;
      const terr = s.terr.slice();
      terr[i] = v;
      return { ...s, terr };
    });
  };

  // Розмір сітки: світи й кордони за межами нової сітки зникають (після підтвердження).
  const resize = async (cols, rows) => {
    cols = clampInt(cols, 2, MAX_COLS);
    rows = clampInt(rows, 2, MAX_ROWS);
    if (cols === state.cols && rows === state.rows) return;
    const lost = state.worlds.filter((w) => w.c >= cols || w.r >= rows);
    if (lost.length) {
      const ok = await ask({
        title: 'РОЗМІР СЕКТОРА',
        question: `Світи поза новою сіткою буде видалено: ${lost.map((w) => w.name || hexId(w.c, w.r)).join(', ')}.`,
        tone: 'danger',
        yesLabel: 'ЗМІНИТИ',
      });
      if (!ok) return;
    }
    setState((s) => {
      const terr = new Array(cols * rows).fill(0);
      for (let c = 0; c < Math.min(cols, s.cols); c++) {
        for (let r = 0; r < Math.min(rows, s.rows); r++) terr[r * cols + c] = s.terr[r * s.cols + c] || 0;
      }
      const gone = new Set(s.worlds.filter((w) => w.c >= cols || w.r >= rows).map((w) => w.id));
      return {
        ...s, cols, rows, terr,
        worlds: s.worlds.filter((w) => !gone.has(w.id)),
        routes: s.routes.filter((rt) => !gone.has(rt.a) && !gone.has(rt.b)),
      };
    });
    if (selected && (selected.c >= cols || selected.r >= rows)) setSelected(null);
  };

  // Стиль: власні кольори скидаються; кольори світів, маршрутів і фракцій зі старої палітри
  // переходять на відповідні кольори нової.
  const applyLook = (look) => {
    if (look === state.look && !Object.keys(state.colors).length) return;
    const a = { ...readPalette(state.look), ...state.colors };
    const b = readPalette(look);
    const swap = (col, from, to) => {
      const i = from.findIndex((x) => x.toLowerCase() === String(col).toLowerCase());
      return i < 0 ? col : to[i];
    };
    setState((s) => ({
      ...s,
      look,
      colors: {},
      worlds: s.worlds.map((w) => ({ ...w, color: swap(w.color, a.worlds, b.worlds) })),
      factions: s.factions.map((f) => ({ ...f, color: swap(f.color, a.factions, b.factions) })),
      routes: s.routes.map((rt) => ({ ...rt, color: swap(rt.color, [a.route], [b.route]) })),
    }));
  };
  const setColor = (k, v) => setState((s) => ({ ...s, colors: { ...s.colors, [k]: v } }));

  // ---------- миша ----------

  const toMap = (e) => {
    const cv = canvasRef.current;
    const b = cv.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * cv.width, y: ((e.clientY - b.top) / b.height) * cv.height };
  };
  const hexOf = (e) => {
    const p = toMap(e);
    return hitHex(state, p.x, p.y);
  };

  const onDown = (e) => {
    const h = hexOf(e);
    if (!h) return;
    if (tab === 'worlds') {
      setSelected(h);
      const w = worldAt(h.c, h.r);
      if (w) {
        dragRef.current = { id: w.id, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } else if (tab === 'routes') {
      const w = worldAt(h.c, h.r);
      if (!w) {
        setRouteFrom(null);
        return;
      }
      if (!routeFrom) setRouteFrom(w.id);
      else {
        addRoute(routeFrom, w.id);
        setRouteFrom(null);
      }
    } else if (tab === 'borders') {
      dragRef.current = { paint: true };
      e.currentTarget.setPointerCapture(e.pointerId);
      paintHex(h.c, h.r);
    }
  };
  const onMove = (e) => {
    const h = hexOf(e);
    const prev = hoverRef.current;
    if ((h?.c ?? -1) !== (prev?.c ?? -1) || (h?.r ?? -1) !== (prev?.r ?? -1)) {
      hoverRef.current = h;
      redraw();
    }
    const d = dragRef.current;
    if (!d || !h) return;
    if (d.paint) paintHex(h.c, h.r);
    else if (d.id && !worldAt(h.c, h.r)) {
      d.moved = true;
      updWorld(d.id, { c: h.c, r: h.r });
      setSelected(h);
    }
  };
  const onUp = () => {
    dragRef.current = null;
  };
  const onLeave = () => {
    hoverRef.current = null;
    redraw();
  };
  const onDouble = (e) => {
    if (tab !== 'worlds') return;
    const h = hexOf(e);
    if (h && !worldAt(h.c, h.r)) addWorld(h.c, h.r);
  };

  useEffect(() => {
    const key = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !isField(e.target) && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
        e.preventDefault();
        if (e.key === 'y' || e.shiftKey) redo();
        else undo();
        return;
      }
      if (isField(e.target)) return;
      if (e.key === 'Escape') setRouteFrom(null);
      if ((e.key === 'Delete' || e.key === 'Backspace') && tab === 'worlds' && selWorld) {
        e.preventDefault();
        delWorld(selWorld.id);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });

  // ---------- експорт ----------

  const fileBase = () => meta.title.trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-') || 'sector';
  const download = () => {
    renderFull().toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${fileBase()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  };

  // ---------- розмітка ----------

  const tabs = [
    { id: 'worlds', label: 'СВІТИ' },
    { id: 'routes', label: 'МАРШРУТИ' },
    { id: 'borders', label: 'КОРДОНИ' },
    { id: 'sector', label: 'СЕКТОР' },
    { id: 'look', label: 'ОФОРМЛЕННЯ' },
  ];
  const nameOf = (id) => {
    const w = state.worlds.find((x) => x.id === id);
    return w ? w.name || hexId(w.c, w.r) : '';
  };
  const sortedWorlds = [...state.worlds].sort((a, b) => a.c - b.c || a.r - b.r);

  return (
    <div className="ss-mapgen-wrap">
      <MapsBar
        title={meta.title}
        setTitle={(title) => setMeta((m) => ({ ...m, title }))}
        mapId={meta.mapId}
        saving={saving}
        savedAt={savedAt}
        onSave={saveNow}
        onNew={newMap}
        onDelete={deleteMap}
        maps={maps}
        listOpen={listOpen}
        setListOpen={setListOpen}
        onOpen={openMap}
      />
      {error && <Msg kind="err">{error}</Msg>}
      <div className="ss-mapgen">
        <Panel title={tabs.find((t) => t.id === tab).label} className="ss-mapgen-side">
          <div className="ss-mapgen-tabs">
            <div className="ss-seg sm">
              {tabs.map((t) => (
                <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} onClick={() => { setTab(t.id); setRouteFrom(null); }}>{t.label}</button>
              ))}
            </div>
          </div>

          {tab === 'worlds' && (
            <div className="ss-mapgen-pad">
              {selected && !selWorld && (
                <button type="button" className="btn" onClick={() => addWorld(selected.c, selected.r)}>+ СВІТ У {hexId(selected.c, selected.r)}</button>
              )}
              {selWorld && (
                <>
                  <Field label="ГЕКС"><span className="num v" style={{ textAlign: 'left' }}>{hexId(selWorld.c, selWorld.r)}</span></Field>
                  <Field label="НАЗВА">
                    <input className="ss-input sm" value={selWorld.name} onChange={(e) => updWorld(selWorld.id, { name: e.target.value })} aria-label="НАЗВА" />
                  </Field>
                  <Field label="КЛАС">
                    <input className="ss-input sm" maxLength={3} value={selWorld.cls} onChange={(e) => updWorld(selWorld.id, { cls: e.target.value.toUpperCase() })} aria-label="КЛАС" />
                  </Field>
                  <Field label="ТИП">
                    <select className="ss-select sm" value={selWorld.kind} onChange={(e) => updWorld(selWorld.id, { kind: e.target.value })} aria-label="ТИП">
                      {WORLD_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                  </Field>
                  <Field label="КОЛІР">
                    <input type="color" value={selWorld.color} onChange={(e) => updWorld(selWorld.id, { color: e.target.value })} aria-label="КОЛІР" />
                  </Field>
                  <Field label="ПРИНАЛЕЖНІСТЬ">
                    <input className="ss-input sm" maxLength={8} value={selWorld.tag} onChange={(e) => updWorld(selWorld.id, { tag: e.target.value })} aria-label="ПРИНАЛЕЖНІСТЬ" />
                  </Field>
                  <Field label="ЗОНА">
                    <select className="ss-select sm" value={selWorld.zone} onChange={(e) => updWorld(selWorld.id, { zone: e.target.value })} aria-label="ЗОНА">
                      {ZONES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                  </Field>
                  <Check label="ГАЗОВИЙ ГІГАНТ" checked={selWorld.gas} onChange={(v) => updWorld(selWorld.id, { gas: v })} />
                  <Check label="БАЗА" checked={selWorld.base} onChange={(v) => updWorld(selWorld.id, { base: v })} />
                  <Check label="СТОЛИЦЯ" checked={selWorld.capital} onChange={(v) => updWorld(selWorld.id, { capital: v })} />
                  <div className="acts">
                    <button type="button" className="btn-danger" onClick={() => delWorld(selWorld.id)}>ВИДАЛИТИ СВІТ</button>
                  </div>
                </>
              )}
              {sortedWorlds.length > 0 && (
                <div className="ss-biome-group">
                  <div className="gh">СВІТИ · {sortedWorlds.length}</div>
                  {sortedWorlds.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className={`ss-sector-item${selWorld?.id === w.id ? ' on' : ''}`}
                      onClick={() => setSelected({ c: w.c, r: w.r })}
                    >
                      <span className="num">{hexId(w.c, w.r)}</span>
                      <span>{w.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'routes' && (
            <div className="ss-mapgen-pad">
              {routeFrom && <div className="ss-sector-from">{nameOf(routeFrom)} →</div>}
              {state.routes.map((rt) => (
                <div key={rt.id} className={`ss-sector-route${routeSel === rt.id ? ' on' : ''}`}>
                  <button type="button" className="pick" onClick={() => setRouteSel(routeSel === rt.id ? null : rt.id)}>
                    {nameOf(rt.a)} — {nameOf(rt.b)}
                  </button>
                  {routeSel === rt.id && (
                    <div className="ss-biome-ed">
                      <Field label="ЛІНІЯ">
                        <select className="ss-select sm" value={rt.style} onChange={(e) => updRoute(rt.id, { style: e.target.value })} aria-label="ЛІНІЯ">
                          {ROUTE_STYLES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                        </select>
                      </Field>
                      <Field label="КОЛІР">
                        <input type="color" value={rt.color} onChange={(e) => updRoute(rt.id, { color: e.target.value })} aria-label="КОЛІР" />
                      </Field>
                      <div className="acts">
                        <button type="button" className="btn-danger" onClick={() => delRoute(rt.id)}>ВИДАЛИТИ</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'borders' && (
            <div className="ss-mapgen-pad">
              <div className="ss-seg sm">
                <button type="button" className={!erase ? 'on' : ''} onClick={() => setErase(false)}>ДОДАТИ</button>
                <button type="button" className={erase ? 'on' : ''} onClick={() => setErase(true)}>СТЕРТИ</button>
              </div>
              {state.factions.map((f) => (
                <div key={f.id} className={`ss-faction${active === f.id ? ' on' : ''}`}>
                  <input type="color" value={f.color} onChange={(e) => updFaction(f.id, { color: e.target.value })} aria-label="КОЛІР" />
                  <input className="ss-input sm" value={f.name} onChange={(e) => updFaction(f.id, { name: e.target.value })} aria-label="НАЗВА" />
                  <button type="button" className={active === f.id && !erase ? 'btn' : 'btn-ghost'} onClick={() => { setActive(f.id); setErase(false); }}>МАЛЮВАТИ</button>
                  <button type="button" className="btn-danger" onClick={() => delFaction(f)}>ВИДАЛИТИ</button>
                </div>
              ))}
              <button type="button" className="btn-ghost" onClick={addFaction}>+ ФРАКЦІЯ</button>
            </div>
          )}

          {tab === 'sector' && (
            <div className="ss-mapgen-pad">
              <Field label="КОЛОНОК">
                <select className="ss-select sm" value={state.cols} onChange={(e) => resize(e.target.value, state.rows)} aria-label="КОЛОНОК">
                  {Array.from({ length: MAX_COLS - 1 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field label="РЯДІВ">
                <select className="ss-select sm" value={state.rows} onChange={(e) => resize(state.cols, e.target.value)} aria-label="РЯДІВ">
                  {Array.from({ length: MAX_ROWS - 1 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Range label="ШИРИНА ГЕКСА" min={HEX_W.min} max={HEX_W.max} step={2} value={state.hexW} onChange={(v) => set({ hexW: v })} />
              <Range label="ВИСОТА ГЕКСА" min={HEX_H.min} max={HEX_H.max} step={2} value={state.hexH} onChange={(v) => set({ hexH: v })} />
              <Field label="ПІВНІЧ">
                <input className="ss-input sm" value={state.edges.n} onChange={(e) => set({ edges: { ...state.edges, n: e.target.value } })} aria-label="ПІВНІЧ" />
              </Field>
              <Field label="ПІВДЕНЬ">
                <input className="ss-input sm" value={state.edges.s} onChange={(e) => set({ edges: { ...state.edges, s: e.target.value } })} aria-label="ПІВДЕНЬ" />
              </Field>
              <Field label="ЗАХІД">
                <input className="ss-input sm" value={state.edges.w} onChange={(e) => set({ edges: { ...state.edges, w: e.target.value } })} aria-label="ЗАХІД" />
              </Field>
              <Field label="СХІД">
                <input className="ss-input sm" value={state.edges.e} onChange={(e) => set({ edges: { ...state.edges, e: e.target.value } })} aria-label="СХІД" />
              </Field>
              <span className="lbl">НОТАТКИ</span>
              <textarea className="ss-input" rows={6} value={state.notes} onChange={(e) => set({ notes: e.target.value })} aria-label="НОТАТКИ" />
            </div>
          )}

          {tab === 'look' && (
            <div className="ss-mapgen-pad">
              <Field label="СТИЛЬ">
                <select className="ss-select sm" value={state.look} onChange={(e) => applyLook(e.target.value)} aria-label="СТИЛЬ">
                  {SECTOR_LOOKS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
              </Field>
              <div className="ss-biome-group">
                <div className="gh">КОЛЬОРИ</div>
                <div className="ss-sector-colors">
                  {COLOR_KEYS.map(({ k, label }) => (
                    <ColorField key={k} label={label} value={pal[k]} onChange={(v) => setColor(k, v)} />
                  ))}
                </div>
              </div>
              <div className="acts">
                <button type="button" className="btn-ghost" disabled={!Object.keys(state.colors).length} onClick={() => set({ colors: {} })}>СКИНУТИ КОЛЬОРИ</button>
              </div>
            </div>
          )}
        </Panel>
        <Panel title="СЕКТОР">
          <div className="ss-mapgen-tools">
            <button type="button" className="btn-ghost" onClick={undo} disabled={!histInfo.u}>ВІДМІНИТИ</button>
            <button type="button" className="btn-ghost" onClick={redo} disabled={!histInfo.r}>ПОВТОРИТИ</button>
            <div className="ss-seg sm">
              <button type="button" className={state.show.routes ? 'on' : ''} onClick={() => set({ show: { ...state.show, routes: !state.show.routes } })}>МАРШРУТИ</button>
              <button type="button" className={state.show.borders ? 'on' : ''} onClick={() => set({ show: { ...state.show, borders: !state.show.borders } })}>КОРДОНИ</button>
            </div>
            <button type="button" className="btn" onClick={download}>ЕКСПОРТ PNG</button>
          </div>
          <div className="ss-mapgen-view sector">
            <canvas
              ref={canvasRef}
              className="tool"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onPointerLeave={onLeave}
              onDoubleClick={onDouble}
            />
          </div>
        </Panel>
      </div>
      {confirmEl}
    </div>
  );
}
