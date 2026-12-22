import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Msg, Panel, useConfirm } from '../components/kit.jsx';
import {
  CITY_BIOMES, CITY_DEFAULTS, CITY_DISTRICTS, CITY_LOOKS, CITY_RINGS, CITY_TYPES, CITY_WATER, H, MAX_PORTS, W,
  biomeOf, cleanRivers, districtAt, drawCity, drawDistrictOverlay, drawRiverOverlay, generateCity, lookOf,
} from '../mapgen/city.js';
import { ColorField, MapsBar } from './gmmap/panels.jsx';

// TOOLS → МІСТА: генератор мап міст (план згори). Місто відтворюється з seed і
// параметрів (mapgen/city.js); зберігаються лише вони, стиль і власні кольори.
// Мапа — у user_maps (data.kind = 'city', лише для власника); чернетка — у localStorage; історія змін,
// автозбереження збереженої мапи, експорт PNG.

const STORE = 'ss-city';
const HISTORY_MAX = 100;
const MERGE_MS = 700;
const AUTOSAVE_MS = 1500;
const KEYS = ['seed', 'biome', 'type', 'size', 'density', 'water', 'walls', 'port', 'ring', 'districts', 'rivers', 'look', 'extrude', 'colors'];

const pad = (n) => String(n).padStart(2, '0');
const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const isField = (el) => !!el?.closest?.('input, textarea, select, [contenteditable="true"]');
const newSeed = () => Math.floor(Math.random() * 1e9);

function blank() {
  return { seed: newSeed(), ...CITY_DEFAULTS, districts: [], rivers: null, look: 'plan', extrude: false, colors: {} };
}

function fromData(d) {
  const b = blank();
  if (!d || d.kind !== 'city') return b;
  const s = { ...b };
  for (const k of KEYS) if (d[k] != null) s[k] = d[k];
  if (d.water == null && typeof d.river === 'boolean') s.water = d.river ? 'river' : 'none';
  s.biome = biomeOf(s.biome).id;
  if (!CITY_TYPES.some((t) => t.id === s.type)) s.type = CITY_DEFAULTS.type;
  if (!CITY_WATER.some((w) => w.id === s.water)) s.water = CITY_DEFAULTS.water;
  if (typeof s.port === 'boolean') s.port = s.port ? 1 : 0;
  s.port = Math.min(MAX_PORTS, Math.max(0, Math.round(Number(s.port) || 0)));
  if (!CITY_RINGS.some((w) => w.id === s.ring)) s.ring = CITY_DEFAULTS.ring;
  s.districts = Array.isArray(s.districts) ? s.districts.filter((v) => v && Number.isFinite(v.x) && Number.isFinite(v.y) && CITY_DISTRICTS.some((t) => t.id === v.t)) : [];
  s.rivers = cleanRivers(s.rivers);
  s.look = lookOf(s.look).id;
  if (!s.colors || typeof s.colors !== 'object') s.colors = {};
  return s;
}
const toData = (s) => ({ kind: 'city', v: 2, ...Object.fromEntries(KEYS.map((k) => [k, s[k]])) });

function loadDraft() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    d = null;
  }
  return { state: fromData(d), meta: { mapId: d?.mapId || null, title: d?.title || '' } };
}

// Палітра стилю з theme.css: клас .ss-city-look-<id> на тимчасовому елементі.
// Значення none — шар не малюється (порожній рядок для drawCity).
const PAL_KEYS = [
  'land', 'water', 'waterDeep', 'relief', 'cityGrid', 'park', 'tree', 'plaza', 'port', 'casing', 'street', 'streetScale', 'rail',
  'bank', 'main', 'mainScale', 'mainDash', 'ages', 'buildingEdge', 'buildingGlow', 'building', 'building2', 'tall',
  'accent', 'wall', 'coast', 'coastWidth', 'glow', 'grid', 'hud', 'roofs', 'hatch', 'waterLines', 'grain', 'gridLabel', 'dome', 'domeEdge', 'tunnel',
];
const cssName = (k) => `--city-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
const palettes = new Map();
function readPalette(look) {
  if (palettes.has(look)) return palettes.get(look);
  const probe = document.createElement('div');
  probe.className = `ss-city-look-${look}`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const pal = Object.fromEntries(PAL_KEYS.map((k) => {
    const v = cs.getPropertyValue(cssName(k)).trim();
    return [k, v === 'none' ? '' : v];
  }));
  probe.remove();
  palettes.set(look, pal);
  return pal;
}

// Кольори, які можна змінити поверх стилю.
// Показуються лише ті, що є у стилі (не none); у стилі ЕПОХИ будівлі мають кольори за віком.
const COLOR_KEYS = [
  { k: 'land', label: 'СУША' },
  { k: 'water', label: 'ВОДА' },
  { k: 'coast', label: 'БЕРЕГ' },
  { k: 'main', label: 'МАГІСТРАЛІ' },
  { k: 'street', label: 'ВУЛИЦІ' },
  { k: 'rail', label: 'ЗАЛІЗНИЦЯ' },
  { k: 'building', label: 'БУДІВЛІ' },
  { k: 'building2', label: 'ВЕЛИКІ БУДІВЛІ' },
  { k: 'tall', label: 'ВИСОТКИ' },
  { k: 'buildingEdge', label: 'КОНТУРИ БУДІВЕЛЬ' },
  { k: 'plaza', label: 'ПЛОЩА' },
  { k: 'park', label: 'ПАРКИ' },
  { k: 'wall', label: 'МУРИ' },
  { k: 'port', label: 'КОСМОПОРТ' },
  { k: 'dome', label: 'КУПОЛИ' },
  { k: 'accent', label: 'АКЦЕНТ' },
];
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');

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

export default function GmCitySection() {
  const initial = useMemo(loadDraft, []);
  const [state, setState] = useState(initial.state);
  const [meta, setMeta] = useState(initial.meta);
  const [tab, setTab] = useState('city');
  const [brush, setBrush] = useState('residential');
  const [sel, setSel] = useState(null);
  const [dragPts, setDragPts] = useState(null);
  const [seedText, setSeedText] = useState(String(initial.state.seed));
  const [maps, setMaps] = useState([]);
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const [dirtyTick, setDirtyTick] = useState(0);
  const [histInfo, setHistInfo] = useState({ u: 0, r: 0 });
  const [ask, confirmEl] = useConfirm();

  // Власний колір будівель замінює різнокольорові дахи стилю.
  const pal = useMemo(() => {
    const p = { ...readPalette(state.look), ...state.colors };
    if (state.colors.building) p.roofs = '';
    return p;
  }, [state.look, state.colors]);
  const city = useMemo(
    () => generateCity({
      seed: state.seed, biome: state.biome, type: state.type, size: state.size, density: state.density, water: state.water,
      walls: state.walls, port: state.port, ring: state.ring, districts: state.districts, rivers: state.rivers,
    }),
    [state.seed, state.biome, state.type, state.size, state.density, state.water, state.walls, state.port, state.ring, state.districts, state.rivers],
  );
  const canvasRef = useRef(null);
  const drag = useRef(null);
  const riverTab = tab === 'rivers';
  const rivers = dragPts || state.rivers || city.riverCtrl || [];
  const dirty = useRef(false);
  const skipDirty = useRef(true);
  const savingRef = useRef(false);
  const hist = useRef({ past: [], future: [], last: null, lastAt: 0, restoring: false });
  const live = useRef({});
  live.current = { state, meta, city, pal };

  // ---------- малювання ----------

  // Карта малюється в буфер; поверх — шари редакторів (перетягування точок не перемальовує місто).
  const base = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    drawCity(c.getContext('2d'), city, pal, { extrude: state.extrude });
    return c;
  }, [city, pal, state.extrude]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0);
    if (tab === 'districts') drawDistrictOverlay(ctx, city, pal.accent, brush === 'auto' ? null : brush);
    if (riverTab) drawRiverOverlay(ctx, rivers, pal.accent, pal.land, sel, W / (cv.clientWidth || W));
  }, [base, city, pal, tab, brush, riverTab, rivers, sel]);

  const renderFull = useCallback(() => {
    const L = live.current;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    drawCity(c.getContext('2d'), L.city, L.pal, { extrude: L.state.extrude });
    return c;
  }, []);

  const makePreview = useCallback(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 300;
    c.getContext('2d').drawImage(renderFull(), 0, 0, 400, 300);
    return c.toDataURL('image/jpeg', 0.75);
  }, [renderFull]);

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
    if (now - h.lastAt > MERGE_MS) {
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
    setSeedText(String(s.seed));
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
      setMaps(await api.listUserMaps('city'));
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
      const r = await api.saveUserMap({ id: L.meta.mapId, title: L.meta.title, data: toData(L.state), preview: makePreview() });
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
    setSeedText(String(st.seed));
    setMeta(m);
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
      const m = await api.getUserMap(id);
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
    const ok = await ask({ title: 'ВИДАЛИТИ МАПУ', question: `Видалити мапу «${meta.title}»?`, tone: 'danger', yesLabel: 'ВИДАЛИТИ' });
    if (!ok) return;
    try {
      await api.deleteUserMap(meta.mapId);
      load(blank(), { mapId: null, title: '' });
      refreshList();
    } catch (err) {
      setError(err.message);
    }
  };

  // ---------- зміни ----------

  const set = (patch) => setState((s) => ({ ...s, ...patch }));
  const applySeed = (v) => {
    const n = Math.floor(Math.abs(Number(v)));
    if (Number.isFinite(n)) set({ seed: n % 1e9 });
  };
  const rollSeed = () => {
    const n = newSeed();
    setSeedText(String(n));
    set({ seed: n });
  };
  // Редактор районів: клік по району задає йому обраний тип (АВТО — повертає автоматичний).
  const paintDistrict = (e) => {
    if (tab !== 'districts') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    const i = districtAt(city, x, y);
    if (i < 0) return;
    const sd = city.districts.seeds[i];
    const rest = state.districts.filter((v) => Math.hypot(v.x - sd.x, v.y - sd.y) > 1);
    set({ districts: brush === 'auto' ? rest : [...rest, { x: sd.x, y: sd.y, t: brush }] });
  };
  // Редактор рік: точки тягнуться; клік по ріці вставляє точку; клік поряд із вибраною
  // рікою — додає точку до ближчого кінця.
  const toMap = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * W, ((e.clientY - rect.top) / rect.height) * H, W / rect.width];
  };
  const commitRivers = (next) => set({ rivers: next.map((c) => c.map((p) => [Math.round(p[0]), Math.round(p[1])])) });
  const riverDown = (e) => {
    if (!riverTab) return;
    const [x, y, k] = toMap(e);
    const cur = rivers.map((c) => c.map((p) => [...p]));
    const hitR = 16 * k;
    let best = null;
    cur.forEach((c, ri) => c.forEach((p, pi) => {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < hitR && (!best || d < best.d)) best = { d, ri, pi };
    }));
    if (best) {
      setSel([best.ri, best.pi]);
      drag.current = { ri: best.ri, pi: best.pi, pts: cur, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    // Відрізок між контрольними точками.
    let seg = null;
    cur.forEach((c, ri) => {
      for (let i = 0; i < c.length - 1; i++) {
        const [ax, ay] = c[i];
        const [bx, by] = c[i + 1];
        const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2));
        const d = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y);
        if (d < 22 * k && (!seg || d < seg.d)) seg = { d, ri, i };
      }
    });
    if (seg) {
      cur[seg.ri].splice(seg.i + 1, 0, [x, y]);
      setSel([seg.ri, seg.i + 1]);
      drag.current = { ri: seg.ri, pi: seg.i + 1, pts: cur, moved: true };
      setDragPts(cur);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (sel && cur[sel[0]]) {
      const c = cur[sel[0]];
      const first = Math.hypot(c[0][0] - x, c[0][1] - y) < Math.hypot(c[c.length - 1][0] - x, c[c.length - 1][1] - y);
      if (first) c.unshift([x, y]);
      else c.push([x, y]);
      setSel([sel[0], first ? 0 : c.length - 1]);
      commitRivers(cur);
      return;
    }
    setSel(null);
  };
  const riverMove = (e) => {
    const dr = drag.current;
    if (!dr) return;
    const [x, y] = toMap(e);
    dr.pts[dr.ri][dr.pi] = [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];
    dr.moved = true;
    setDragPts(dr.pts.map((c) => c.slice()));
  };
  const riverUp = () => {
    const dr = drag.current;
    drag.current = null;
    if (dr?.moved) commitRivers(dr.pts);
    setDragPts(null);
  };
  const addRiver = () => {
    const cur = rivers.map((c) => c.map((p) => [...p]));
    const y = H * (0.3 + ((cur.length * 0.37) % 0.4));
    cur.push([[0, y], [W * 0.33, y - 60], [W * 0.66, y + 60], [W, y]]);
    setSel([cur.length - 1, null]);
    commitRivers(cur);
  };
  const delPoint = () => {
    if (!sel || sel[1] == null) return;
    const cur = rivers.map((c) => c.map((p) => [...p]));
    if (cur[sel[0]].length <= 2) return;
    cur[sel[0]].splice(sel[1], 1);
    setSel([sel[0], null]);
    commitRivers(cur);
  };
  const delRiver = () => {
    if (!sel) return;
    const cur = rivers.filter((_, i) => i !== sel[0]);
    setSel(null);
    commitRivers(cur);
  };
  const selRiver = sel && rivers[sel[0]];
  const canDelPoint = !!selRiver && sel[1] != null && sel[1] < selRiver.length && selRiver.length > 2;

  const districtTypes = CITY_DISTRICTS.filter((d) => state.type === 'modern' || d.old);

  const setColor = (k, v) => setState((s) => ({ ...s, colors: { ...s.colors, [k]: v } }));

  useEffect(() => {
    const key = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (riverTab && !mod && !isField(e.target) && (e.key === 'Delete' || e.key === 'Backspace') && canDelPoint) {
        e.preventDefault();
        delPoint();
        return;
      }
      if (mod && !isField(e.target) && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
        e.preventDefault();
        if (e.key === 'y' || e.shiftKey) redo();
        else undo();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });

  // ---------- експорт ----------

  const fileBase = () => meta.title.trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-') || 'city';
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
    { id: 'city', label: 'МІСТО' },
    { id: 'districts', label: 'РАЙОНИ' },
    { id: 'rivers', label: 'РІКИ' },
    { id: 'look', label: 'ОФОРМЛЕННЯ' },
  ];
  const curTab = tabs.some((t) => t.id === tab) ? tab : 'city';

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
        <Panel title={tabs.find((t) => t.id === curTab).label} className="ss-mapgen-side">
          <div className="ss-mapgen-tabs">
            <div className="ss-seg sm">
              {tabs.map((t) => (
                <button key={t.id} type="button" className={curTab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
              ))}
            </div>
          </div>

          {curTab === 'city' && (
            <div className="ss-mapgen-pad">
              <Field label="SEED">
                <input
                  className="ss-input sm num"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value.replace(/\D/g, ''))}
                  onBlur={() => applySeed(seedText)}
                  onKeyDown={(e) => { if (e.key === 'Enter') applySeed(seedText); }}
                  aria-label="SEED"
                />
                <button type="button" className="btn-ghost" onClick={rollSeed}>НОВИЙ</button>
              </Field>
              <Field label="БІОМ">
                <select
                  className="ss-select sm"
                  value={state.biome}
                  onChange={(e) => {
                    const b = biomeOf(e.target.value);
                    set({ biome: b.id, look: b.look, water: b.water, colors: {} });
                  }}
                  aria-label="БІОМ"
                >
                  {CITY_BIOMES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </select>
              </Field>
              <Field label="ТИП">
                <div className="ss-seg sm">
                  {CITY_TYPES.map((t) => (
                    <button key={t.id} type="button" className={state.type === t.id ? 'on' : ''} onClick={() => set({ type: t.id })}>{t.label}</button>
                  ))}
                </div>
              </Field>
              <Field label="РОЗМІР">
                <input type="range" min={1} max={5} step={1} value={state.size} onChange={(e) => set({ size: Number(e.target.value) })} aria-label="РОЗМІР" />
                <span className="num v">{state.size}</span>
              </Field>
              <Field label="ЩІЛЬНІСТЬ">
                <input type="range" min={0} max={100} step={5} value={state.density} onChange={(e) => set({ density: Number(e.target.value) })} aria-label="ЩІЛЬНІСТЬ" />
                <span className="num v">{state.density}</span>
              </Field>
              {state.biome !== 'ocean' && <Field label="ВОДА">
                <select className="ss-select sm" value={state.water} onChange={(e) => set({ water: e.target.value })} aria-label="ВОДА">
                  {CITY_WATER.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                </select>
              </Field>}
              <Field label="КІЛЬЦЕ">
                <select className="ss-select sm" value={state.ring} onChange={(e) => set({ ring: e.target.value })} aria-label="КІЛЬЦЕ">
                  {CITY_RINGS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                </select>
              </Field>
              {state.type === 'old' && <Check label="МУРИ" checked={state.walls} onChange={(v) => set({ walls: v })} />}
              {state.type === 'modern' && (
                <Field label="КОСМОПОРТИ">
                  <div className="ss-seg sm">
                    {Array.from({ length: MAX_PORTS + 1 }, (_, n) => (
                      <button key={n} type="button" className={state.port === n ? 'on' : ''} onClick={() => set({ port: n })}>{n}</button>
                    ))}
                  </div>
                </Field>
              )}
            </div>
          )}

          {tab === 'districts' && (
            <div className="ss-mapgen-pad">
              <div className="ss-seg sm wrap">
                {districtTypes.map((d) => (
                  <button key={d.id} type="button" className={brush === d.id ? 'on' : ''} onClick={() => setBrush(d.id)}>{d.label}</button>
                ))}
                <button type="button" className={brush === 'auto' ? 'on' : ''} onClick={() => setBrush('auto')}>АВТО</button>
              </div>
              <div className="acts">
                <button type="button" className="btn-ghost" disabled={!state.districts.length} onClick={() => set({ districts: [] })}>СКИНУТИ РАЙОНИ</button>
              </div>
            </div>
          )}

          {riverTab && (
            <div className="ss-mapgen-pad">
              <div className="acts">
                <button type="button" className="btn-ghost" onClick={addRiver}>НОВА РІКА</button>
                <button type="button" className="btn-ghost" disabled={!canDelPoint} onClick={delPoint}>ВИДАЛИТИ ТОЧКУ</button>
                <button type="button" className="btn-ghost" disabled={!selRiver} onClick={delRiver}>ВИДАЛИТИ РІКУ</button>
                <button type="button" className="btn-ghost" disabled={!state.rivers} onClick={() => { setSel(null); set({ rivers: null }); }}>СКИНУТИ РІКИ</button>
              </div>
            </div>
          )}

          {tab === 'look' && (
            <div className="ss-mapgen-pad">
              <Field label="СТИЛЬ">
                <select className="ss-select sm" value={state.look} onChange={(e) => set({ look: e.target.value, colors: {} })} aria-label="СТИЛЬ">
                  {CITY_LOOKS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
              </Field>
              <Check label="3D" checked={state.extrude} onChange={(v) => set({ extrude: v })} />
              <div className="ss-biome-group">
                <div className="gh">КОЛЬОРИ</div>
                <div className="ss-sector-colors">
                  {COLOR_KEYS.filter(({ k }) => isHex(pal[k])).map(({ k, label }) => (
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
        <Panel title="МІСТО">
          <div className="ss-mapgen-tools">
            <button type="button" className="btn-ghost" onClick={undo} disabled={!histInfo.u}>ВІДМІНИТИ</button>
            <button type="button" className="btn-ghost" onClick={redo} disabled={!histInfo.r}>ПОВТОРИТИ</button>
            <button type="button" className="btn" onClick={download}>ЕКСПОРТ PNG</button>
          </div>
          <div className="ss-mapgen-view">
            <canvas
              ref={canvasRef}
              className={tab === 'districts' ? 'paint' : riverTab ? 'paint edit' : ''}
              onClick={paintDistrict}
              onPointerDown={riverDown}
              onPointerMove={riverMove}
              onPointerUp={riverUp}
              onPointerCancel={riverUp}
            />
          </div>
        </Panel>
      </div>
      {confirmEl}
    </div>
  );
}
