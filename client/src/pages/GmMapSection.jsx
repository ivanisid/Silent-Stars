import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Msg, Panel, useConfirm } from '../components/kit.jsx';
import { BIOMES, DEFAULT_SHARES, PATTERN_GAP } from '../mapgen/biomes.js';
import { EDIT_H, EDIT_STEP, EDIT_W, GEN_VERSION, H, W } from '../mapgen/generate.js';
import {
  FACTION_LOOK, TH, TR, TW, ZONE_LOOK, clearFaction, decodeTerr, drawBrush, drawCoastDash, drawShapeDraft, fillPolygon, drawFactionNames, drawFactions, drawLabels, drawRivers, encodeTerr,
  factionCenters, hitLabel, paintStroke,
} from '../mapgen/layers.js';
import { makeZip } from '../mapgen/zip.js';
import { DECOR, drawCompass, drawFrame, drawGridX, drawLegend, drawScale, drawTitle } from '../mapgen/decor.js';
import { drawMarks } from '../mapgen/symbols.js';
import { BiomesPanel, DecorPanel, FactionsPanel, LOOKS, ReliefPanel, LabelsPanel, MapsBar, WATER_KEYS, WaterPanel } from './gmmap/panels.jsx';

// ГМ-панель → МАПИ: генератор континентів і редактор шарів.
// Рельєф, біоми й вода рахуються у воркері (mapgen/worker.js) → базовий растр + річки.
// Поверх — шари ФРАКЦІЇ і ЗОНИ (території пензлем із власним виглядом: прозорість, візерунок
// заливки, контур; назва в найглибшій точці території), ПОЗНАЧКИ (міста, точки, підписи), сітка.
// Біоми можна перемішати (biomeSeed) і домалювати пензлем (растр bio + paintIds).
// Території — пензель, ласо, полігон. РЕЛЬЄФ — пензель висот (растр height, кроки R/40);
// state.gen — версія алгоритму висот (1 лишається для старих мап до ОНОВИТИ РЕЛЬЄФ).
// ОФОРМЛЕННЯ (state.decor): заливка суші за висотою чи біомом, значки біомів і гір
// (розставляє воркер, малює mapgen/symbols.js), межі біомів, сітка різних типів із підписами,
// рамка, назва, легенда, масштаб, компас (mapgen/decor.js).
// ЕКСПОРТ ШАРІВ — ZIP: рельєф, прозорі PNG фракцій, зон, позначок і оформлення, map.json.
//
// Мапа — це дані, а не картинка: seed і параметри генератора, кольори/візерунки біомів,
// власні біоми, вода, фракції, растр територій, позначки. Вони зберігаються в gm_maps
// (Supabase) і відкриваються знову для редагування; PNG — лише експорт. Чернетка поточної
// мапи живе в localStorage, тож незбережене не губиться при перезавантаженні. Збережена
// мапа далі зберігається сама (як документи ГМів).
//
// Історія змін (ВІДМІНИТИ / ПОВТОРИТИ, Ctrl+Z / Ctrl+Shift+Z): знімок даних мапи на кожну
// зміну; мазок пензля й перетягування позначки — один крок, швидкі зміни поспіль (повзунок,
// набір тексту) зливаються в один.
//
// Типові кольори — змінні --map-* з theme.css. Частки біомів завжди в сумі 100.

const STORE = 'ss-mapgen';
const EDIT_KEYS = ['seed', 'shape', 'gen', 'look', 'shares', 'styles', 'custom', 'water', 'factions', 'zones', 'labels', 'biomeSeed', 'paintIds', 'decor', 'dry'];
const pickEdit = (s) => Object.fromEntries(EDIT_KEYS.map((k) => [k, s[k]]));
const HISTORY_MAX = 100;
const MERGE_MS = 700;
const AUTOSAVE_MS = 1500;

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
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgbHex = (c) => `#${c.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('')}`;

// Тонування кольору біому стилем мапи: насиченість і світлота в HSL, потім домішка тону.
function tone(hex, t, ink) {
  if (!t) return hex;
  let [r, g, b] = hexRgb(hex).map((n) => n / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (mx + mn) / 2;
  const d = mx - mn;
  if (d > 0) {
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  s = Math.min(1, s * t.sat);
  l = Math.min(1, Math.max(0, l * (ink ? t.ink : t.light)));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (k) => {
    let x = h + k;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  [r, g, b] = [ch(1 / 3), ch(0), ch(-1 / 3)];
  const tint = hexRgb(t.tint);
  return rgbHex([r, g, b].map((v, i) => v * 255 * (1 - t.amt) + tint[i] * t.amt));
}

// Повна палітра стилю мапи: змінні --map-* із theme.css, перекриті класом .ss-mapstyle-<id>.
let probe = null;
function readLook(look) {
  if (!probe) {
    probe = document.createElement('div');
    probe.style.display = 'none';
    document.body.appendChild(probe);
  }
  probe.className = look && look !== 'standard' ? `ss-mapstyle-${look}` : '';
  const cs = getComputedStyle(probe);
  const raw = (n) => cs.getPropertyValue(n).trim();
  const hex = (n) => {
    const v = raw(n);
    return v ? toHex(v) : null;
  };
  const num = (n, d) => {
    const v = parseFloat(raw(n));
    return Number.isFinite(v) ? v : d;
  };
  const t = raw('--map-tone-sat')
    ? { sat: num('--map-tone-sat', 1), light: num('--map-tone-light', 1), ink: num('--map-tone-ink', 1), tint: hex('--map-tone-tint') || '#ffffff', amt: num('--map-tone-amount', 0) }
    : null;
  const biomes = {};
  for (const b of BIOMES) {
    const v = (k) => hex(`--map-b-${b.id}-${k}`);
    const hi = v('hi') || '#ffffff';
    const c = { lo: v('lo') || hi, mid: v('mid') || hi, hi, ink: v('ink') || '#000000', peak: v('peak') || hi };
    biomes[b.id] = {
      lo: tone(c.lo, t), mid: tone(c.mid, t), hi: tone(c.hi, t), ink: tone(c.ink, t, true), peak: tone(c.peak, t),
      pattern: b.pattern, symbol: b.symbol, peaks: !!b.peaks,
    };
  }
  return {
    biomes,
    water: Object.fromEntries(WATER_KEYS.map((w) => [w.k, hex(w.v)])),
    mtn: [1, 2, 3, 4, 5].map((i) => hex(`--map-mtn-${i}`)),
    factions: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => hex(`--map-faction-${i}`) || '#000000'),
    flat: raw('--map-flat-land')
      ? { land: hex('--map-flat-land'), biome: num('--map-flat-biome', 0), contour: hex('--map-flat-contour'), seaContour: hex('--map-flat-sea-contour') }
      : null,
    coastDash: raw('--map-coast-dash') || null,
    coastWidth: num('--map-coast-width', 1),
    stars: hex('--map-sea-stars'),
    pixel: num('--map-pixel', 0),
    noise: num('--map-noise', 0),
    contourStep: num('--map-contour-step', 0),
    parcels: hex('--map-parcels'),
    parcelDark: hex('--map-parcel-dark'),
    symbolInk: raw('--map-symbol-ink') || null,
    fonts: raw('--map-font-serif') ? { serif: raw('--map-font-serif'), caps: raw('--map-font-caps') || raw('--map-font-serif') } : null,
    upper: num('--map-label-upper', 0) > 0,
    factionInk: raw('--map-faction-ink') || null,
    grid: raw('--map-grid'),
    ink: raw('--map-label-ink'),
    halo: raw('--map-label-halo'),
    labelWater: raw('--map-label-water'),
    select: raw('--map-select'),
  };
}

// Кольори значка гори зі стилю мапи; у простих стилях — заливка суші й колір ізоліній.
function mountainColors(look) {
  if (look.flat) {
    const ink = toHex(look.symbolInk || look.ink);
    return { light: look.flat.land, shade: rgbHex(mixRgb(hexRgb(look.flat.land), hexRgb(ink), 0.35)), ink };
  }
  return { light: look.mtn[0], shade: look.mtn[2], ink: look.mtn[4] };
}

const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Як біом виглядає на мапі: колір суші (у простих стилях — домішка біому до заливки суші),
// колір і світла заливка значка.
function biomeFace(look, s) {
  if (!look.flat) return { mid: s.mid, ink: s.ink, fill: s.hi };
  const mid = rgbHex(mixRgb(hexRgb(look.flat.land), hexRgb(s.mid), look.flat.biome));
  return { mid, ink: toHex(look.symbolInk || look.ink), fill: mid };
}

// Рядки легенди: біоми на мапі (за часткою), гори, видимі фракції й зони з назвою.
function legendItems(L, want, actual) {
  const d = L.state.decor;
  const out = [];
  L.biomes
    .filter((b) => (actual[b.id] || 0) >= 0.5 || L.state.paintIds.includes(b.id))
    .sort((a, b) => (actual[b.id] || 0) - (actual[a.id] || 0))
    .forEach((b) => {
      const s = L.styleOf(b.id);
      const f = biomeFace(L.look, s);
      out.push({ kind: 'biome', label: b.label, ...f, symbol: s.symbol, pattern: L.look.flat ? null : s.pattern });
    });
  if (d.mountains) out.push({ kind: 'mtn', label: 'ГОРИ', mid: L.look.flat ? L.look.flat.land : L.look.mtn[1], mtn: mountainColors(L.look) });
  const areas = (list, def) => list.filter((f) => f.name.trim()).forEach((f) => {
    const st = { ...def, ...f.look };
    out.push({ kind: 'area', label: f.name.trim(), color: f.color, fill: st.fill, line: st.line, opacity: st.opacity });
  });
  if (want('factions')) areas(L.state.factions, FACTION_LOOK);
  if (want('zones')) areas(L.state.zones, ZONE_LOOK);
  return out;
}

// Пресет налаштувань: усе, що задає вигляд і генерацію, без seed і ручних правок.
const PRESET_KEYS = ['shape', 'look', 'shares', 'styles', 'custom', 'water', 'decor', 'dry'];
function presetOf(st) {
  const out = { kind: 'preset' };
  for (const k of PRESET_KEYS) out[k] = st[k];
  return JSON.parse(JSON.stringify(out));
}
// Власні біоми, якими вже домальовано мапу, лишаються, навіть якщо їх немає в пресеті.
function withPreset(st, p) {
  const next = { ...st };
  const base = blankState();
  for (const k of PRESET_KEYS) next[k] = p[k] != null ? JSON.parse(JSON.stringify(p[k])) : base[k];
  next.decor = { ...DECOR, ...next.decor };
  if (!LOOKS.some((l) => l.id === next.look)) next.look = 'standard';
  const have = new Set(next.custom.map((c) => c.id));
  for (const c of st.custom) {
    if (have.has(c.id) || !st.paintIds.includes(c.id)) continue;
    next.custom = [...next.custom, c];
    if (st.styles[c.id]) next.styles = { ...next.styles, [c.id]: st.styles[c.id] };
  }
  return next;
}

function blankState() {
  return {
    seed: Math.floor(Math.random() * 1e9),
    shape: 'continent',
    gen: GEN_VERSION,
    look: 'standard',
    shares: { ...DEFAULT_SHARES },
    styles: {},
    custom: [],
    water: {},
    factions: [],
    zones: [],
    labels: [],
    biomeSeed: null,
    paintIds: [],
    decor: { ...DECOR },
    dry: false,
    show: { factions: true, zones: true, labels: true, decor: true },
  };
}

// Дані мапи (з бази чи чернетки) → стан редактора.
function fromData(d) {
  const base = blankState();
  if (!d || !Number.isFinite(d.seed)) return { state: base, terr: decodeRas(null) };
  // Мапи без версії збережені першим генератором висот.
  const state = { ...base, gen: 1, show: { ...base.show, ...d.show } };
  for (const k of EDIT_KEYS) if (d[k] != null) state[k] = d[k];
  state.decor = { ...DECOR, ...d.decor };
  if (!LOOKS.some((l) => l.id === state.look)) state.look = 'standard';
  return { state, terr: decodeRas(d) };
}

// Растри шарів 400×300: території фракцій, зон і біоми, намальовані вручну.
// Ручні зміни висот: Float32 EDIT_W×EDIT_H у кроках R/40; у даних — Int8 у base64.
function decodeHeight(b64) {
  const out = new Float32Array(EDIT_W * EDIT_H);
  if (typeof b64 !== 'string' || !b64) return out;
  try {
    const bin = atob(b64);
    for (let i = 0; i < out.length && i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  } catch {
    /* пошкоджені дані — без змін висот */
  }
  return out;
}
function encodeHeight(h) {
  let any = false;
  let bin = '';
  for (let i = 0; i < h.length; i++) {
    const v = Math.max(-127, Math.min(127, Math.round(h[i])));
    if (v) any = true;
    bin += String.fromCharCode(v & 255);
  }
  return any ? btoa(bin) : null;
}

function decodeRas(d) {
  return { factions: decodeTerr(d?.terr), zones: decodeTerr(d?.zterr), bio: decodeTerr(d?.bio), height: decodeHeight(d?.hgt) };
}
const cloneRas = (r) => ({ factions: r.factions.slice(), zones: r.zones.slice(), bio: r.bio.slice(), height: r.height.slice() });

function toData(state, ras) {
  return {
    v: 2,
    ...pickEdit(state),
    show: state.show,
    terr: encodeTerr(ras.factions),
    zterr: encodeTerr(ras.zones),
    bio: encodeTerr(ras.bio),
    hgt: encodeHeight(ras.height),
  };
}

function loadDraft() {
  let s = null;
  try {
    s = JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    s = null;
  }
  const { state, terr } = fromData(s);
  return { state, terr, meta: { mapId: s?.mapId || null, title: s?.title || '' } };
}

// Частки біомів — незалежні ваги 0–100; площа біома = вага / сума ваг.
function setWeight(shares, id, value) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const out = { ...shares };
  if (v > 0) out[id] = v;
  else delete out[id];
  return out;
}

const uid = (p) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const pad = (n) => String(n).padStart(2, '0');
const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const isField = (el) => !!el?.closest?.('input, textarea, select, [contenteditable="true"]');

// Прямокутники латок (пікселі мапи).
function unionRect(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
// Відрізок мазка від (x0, y0) до (x1, y1) пензлем радіуса r із запасом pad.
function segRect(x0, y0, x1, y1, r, pad) {
  const k = r + pad;
  const x = Math.max(0, Math.floor(Math.min(x0, x1) - k));
  const y = Math.max(0, Math.floor(Math.min(y0, y1) - k));
  return { x, y, w: Math.min(W, Math.ceil(Math.max(x0, x1) + k)) - x, h: Math.min(H, Math.ceil(Math.max(y0, y1) + k)) - y };
}
// Запас латки: біоми — викривлення меж мазка (6 px) і клітинка растру (4 px);
// висоти — клітинка растру висот (8 px) з білінійним згладжуванням і тінь схилів.
const BIO_PAD = 14;
const HEIGHT_PAD = 28;

// Маска пензлів біомів і рельєфу: растр TW×TH (клітинка TR px), 0…255. Пензель і гумка
// редагують лише маску (миттєво, без перерахунку мапи); ЗАСТОСУВАТИ переносить її на мапу.
const maskShown = (L) => (L.tab === 'biomes' && L.bioTool !== 'off') || L.tab === 'relief';
const MASK_ALPHA = 0.55;
const RELIEF_FLOW = 90; // скільки додає один мазок м'якого пензля рельєфу (з 255)

export default function GmMapSection() {
  const initial = useMemo(loadDraft, []);
  const [state, setState] = useState(initial.state);
  const [meta, setMeta] = useState(initial.meta);
  const terrRef = useRef(initial.terr);
  const [terrTick, setTerrTick] = useState(0);
  const [bioTick, setBioTick] = useState(0);
  const [bioTool, setBioTool] = useState('off'); // off | brush | lasso | poly — малювання маски біомів
  const [bioErase, setBioErase] = useState(false);
  const [bioBrush, setBioBrush] = useState('grass');
  const [zoneActive, setZoneActive] = useState(initial.state.zones[0]?.id ?? null);
  const [seedText, setSeedText] = useState(() => String(initial.state.seed));
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('biomes');
  const [tool, setTool] = useState('brush');
  const [erase, setErase] = useState(false);
  const [hTool, setHTool] = useState('raise');
  const [hPower, setHPower] = useState(5);
  const [heightTick, setHeightTick] = useState(0);
  const [brush, setBrush] = useState(40);
  const [active, setActive] = useState(initial.state.factions[0]?.id ?? null);
  const [kind, setKind] = useState('city');
  const [selected, setSelected] = useState(null);
  const [fontTick, setFontTick] = useState(0);
  const [maps, setMaps] = useState([]);
  const [listOpen, setListOpen] = useState(false);
  const [presets, setPresets] = useState([]);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const [dirtyTick, setDirtyTick] = useState(0);
  const [histInfo, setHistInfo] = useState({ u: 0, r: 0 });
  const [ask, confirmEl] = useConfirm();

  const canvasRef = useRef(null);
  const baseRef = useRef(null); // растр рельєфу й біомів (латки мазків пишуться сюди)
  const overlayRef = useRef(null); // річки, пунктир берега, значки — прозорий шар над растром
  const landRef = useRef(null);
  const boxesRef = useRef([]);
  const hoverRef = useRef(null);
  const dragRef = useRef(null);
  const workerRef = useRef(null);
  const pending = useRef({ full: null, stroke: null, pick: null });
  const running = useRef(false);
  const reqId = useRef(0);
  const lastReq = useRef(null); // останній повний запит: палітра, біоми, частки — для латок
  const fastRef = useRef(false); // мазок завершено — повна мапа без затримки
  // Масштаб і зсув полотна (CSS-пікселі): колесо миші — масштаб, пробіл або середня кнопка
  // з перетягуванням — пересування.
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const stageRef = useRef(null);
  const panRef = useRef(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const dirty = useRef(false);
  const skipDirty = useRef(true);
  const savingRef = useRef(false);
  const hist = useRef({ past: [], future: [], last: null, lastAt: 0, barrier: false, restoring: false });
  const gridRef = useRef(null);
  const marksRef = useRef(new Map()); // кольори значків до кожного запиту воркера: id → { kinds, mtn }
  const shownId = useRef(0); // номер запиту, чия мапа зараз показана
  const actualRef = useRef({});
  const draftRef = useRef({ pts: [], kind: null });

  // ---------- біоми й вода ----------

  const look = useMemo(() => readLook(state.look), [state.look]);
  const defaults = look.biomes;
  const waterDefaults = look.water;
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
        delete shares[id];
        const left = Object.keys(shares).some((k) => shares[k] > 0);
        return { ...s, custom: s.custom.filter((c) => c.id !== id), styles, shares: left ? shares : { ...DEFAULT_SHARES } };
      }),
    }),
    [biomes, styleOf],
  );

  // Зміна стилю: фракції з типовими кольорами попереднього стилю беруть кольори нового.
  const setLook = useCallback((id) => {
    const from = readLook(state.look).factions;
    const to = readLook(id).factions;
    setState((s) => ({
      ...s,
      look: id,
      factions: s.factions.map((f) => {
        const k = from.indexOf(f.color);
        return k >= 0 ? { ...f, color: to[k] } : f;
      }),
    }));
  }, [state.look]);

  const setShare = useCallback(
    (id, v) => setState((s) => ({ ...s, shares: setWeight(s.shares, id, v) })),
    [],
  );

  // ---------- малювання ----------

  const live = useRef({});
  live.current = { biomes, styleOf, state, selected, tab, tool, erase, hTool, brush, active, zoneActive, bioTool, bioErase, bioBrush, water, look, terrTick, bioTick, heightTick, meta };

  const compose = useCallback((ctx, exportMode = false) => {
    const L = live.current;
    if (!baseRef.current) return;
    const layers = exportMode === true ? null : exportMode;
    const want = (k) => (layers ? layers.includes(k) : L.state.show[k]);
    const ras = terrRef.current;
    const d = L.state.decor;
    const dc = { ink: L.look.ink, halo: L.look.halo, grid: L.look.grid, fonts: L.look.fonts };
    if (!layers || layers.includes('base')) {
      ctx.drawImage(baseRef.current, 0, 0);
      if (overlayRef.current) ctx.drawImage(overlayRef.current, 0, 0);
    }
    if (want('decor')) drawGridX(ctx, d, dc, 'lines');
    if (want('factions')) drawFactions(ctx, ras.factions, L.state.factions, landRef.current, FACTION_LOOK);
    if (want('zones')) drawFactions(ctx, ras.zones, L.state.zones, landRef.current, ZONE_LOOK);
    const halo = L.look.halo;
    if (want('factions') && L.state.factions.length) {
      const centers = factionCenters(ras.factions, L.state.factions, landRef.current, L.terrTick, 'factions');
      drawFactionNames(ctx, L.state.factions, centers, halo, L.look.fonts, L.look.factionInk);
    }
    if (want('zones') && L.state.zones.length) {
      const centers = factionCenters(ras.zones, L.state.zones, landRef.current, L.terrTick, 'zones');
      drawFactionNames(ctx, L.state.zones, centers, halo, L.look.fonts, L.look.factionInk);
    }
    if (want('labels')) {
      const c = { ink: L.look.ink, halo, water: L.look.labelWater, select: L.look.select, fonts: L.look.fonts, upper: L.look.upper };
      const boxes = drawLabels(ctx, L.state.labels, c, exportMode || L.tab !== 'labels' ? null : L.selected);
      if (!exportMode) boxesRef.current = boxes;
    } else if (!exportMode) {
      boxesRef.current = [];
    }
    if (want('decor')) {
      if (d.frame) drawFrame(ctx, dc);
      drawGridX(ctx, d, dc, 'labels');
      if (d.title) drawTitle(ctx, L.meta.title, d, dc);
      if (d.legend) drawLegend(ctx, legendItems(L, want, actualRef.current), d, dc, 'ЛЕГЕНДА');
      if (d.scale) drawScale(ctx, d, dc);
      if (d.compass) drawCompass(ctx, d, dc);
    }
    const h = hoverRef.current;
    const territory = L.tab === 'factions' || L.tab === 'zones';
    const painting = (territory && L.tool === 'brush') || L.tab === 'relief' || (L.tab === 'biomes' && L.bioTool === 'brush');
    const mk = !exportMode && maskShown(L) ? maskCanvasRef.current : null;
    if (mk) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(mk, 0, 0, W, H);
      ctx.restore();
    }
    if (!exportMode && h && painting) drawBrush(ctx, h.x, h.y, L.brush, L.look.select, L.tab === 'relief' ? L.hTool : null);
    const dr = draftRef.current;
    if (!exportMode && (territory || L.tab === 'biomes') && dr.pts.length) drawShapeDraft(ctx, dr.pts, dr.kind === 'poly' ? h : null, L.look.select, dr.kind === 'lasso');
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

  const renderFull = useCallback(() => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    compose(c.getContext('2d'), true);
    return c;
  }, [compose]);

  const makePreview = useCallback(() => {
    if (!baseRef.current) return null;
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 300;
    c.getContext('2d').drawImage(renderFull(), 0, 0, 400, 300);
    return c.toDataURL('image/jpeg', 0.75);
  }, [renderFull]);

  // ---------- воркер ----------

  // Черга: щонайбільше один повний запит і одна латка мазка чекають, поки воркер зайнятий;
  // латки, що чекають, зливаються в одну (прямокутники об'єднуються), повний — першим.
  const send = useCallback((req) => {
    running.current = true;
    if (req.type !== 'stroke') setBusy(true);
    workerRef.current.postMessage(req);
  }, []);
  const post = useCallback((req) => {
    const q = pending.current;
    if (!running.current) {
      send(req);
      return;
    }
    if (req.type === 'stroke') q.stroke = q.stroke ? { ...req, rect: unionRect(q.stroke.rect, req.rect) } : req;
    else if (req.type === 'pick') q.pick = req;
    else q.full = req;
  }, [send]);

  // Латка растру після ЗАСТОСУВАТИ маски — видно одразу, повна мапа (річки, значки) — слідом.
  const sendStroke = useCallback((rect, heights) => {
    const base = lastReq.current;
    if (!base || !rect) return;
    post({
      type: 'stroke', id: base.id, rect, seed: base.seed, shares: base.shares, biomeSeed: base.biomeSeed, pal: base.pal, defs: base.defs,
      paint: { raster: terrRef.current.bio.slice(), ids: live.current.state.paintIds },
      edits: heights ? terrRef.current.height.slice() : null,
    });
  }, [post]);

  useEffect(() => {
    const w = new Worker(new URL('../mapgen/worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (ev) => {
      running.current = false;
      const res = ev.data;
      if (res.type === 'patch' && baseRef.current) {
        baseRef.current.getContext('2d').putImageData(new ImageData(res.pixels, res.w, res.h), res.x, res.y);
        redraw();
      } else if (res.type === 'full' && res.id > shownId.current) {
        // Показуємо будь-яку новішу за показану: під час безперервних змін (повзунок)
        // кожна відповідь уже має новішу в черзі, але все одно ближча до поточного стану.
        shownId.current = res.id;
        const base = baseRef.current || document.createElement('canvas');
        base.width = res.W;
        base.height = res.H;
        base.getContext('2d').putImageData(new ImageData(res.pixels, res.W, res.H), 0, 0);
        const over = overlayRef.current || document.createElement('canvas');
        over.width = res.W;
        over.height = res.H;
        const octx = over.getContext('2d');
        drawRivers(octx, res.rivers, live.current.water.river);
        drawCoastDash(octx, { data: res.land, GW: res.GW, GH: res.GH }, live.current.look.coastDash);
        const mk = marksRef.current.get(res.id);
        for (const k of marksRef.current.keys()) if (k <= res.id) marksRef.current.delete(k);
        if (mk) drawMarks(octx, res.marks, mk.kinds, mk.mtn);
        actualRef.current = res.actual || {};
        baseRef.current = base;
        overlayRef.current = over;
        landRef.current = { data: res.land, GW: res.GW, GH: res.GH };
        gridRef.current = res.grid;
        redraw();
      }
      if (res.type === 'pick' && res.id) {
        setBioBrush(res.id);
        setBioTool((t) => (t === 'off' ? 'brush' : t));
        setBioErase(false);
      }
      const q = pending.current;
      const slot = ['full', 'stroke', 'pick'].find((k) => q[k]);
      if (slot) {
        const next = q[slot];
        q[slot] = null;
        send(next);
      } else {
        setBusy(false);
      }
    };
    workerRef.current = w;
    return () => {
      w.terminate();
      running.current = false;
      pending.current = { full: null, stroke: null, pick: null };
    };
  }, [send, redraw]);

  const genKey = JSON.stringify([state.seed, state.shape, state.look, state.shares, state.styles, state.custom, state.water, state.biomeSeed, state.paintIds, bioTick, state.gen, heightTick, state.dry,
    state.decor.fill, state.decor.marks, state.decor.edges, state.decor.mountains, state.decor.size, state.decor.density]);
  useEffect(() => {
    const build = (quick) => {
      const pal = {
        seaShallow: hexRgb(water.seaShallow),
        seaDeep: hexRgb(water.seaDeep),
        lake: hexRgb(water.lake),
        coast: hexRgb(water.coast),
        coastWidth: look.coastWidth,
        stars: look.stars && hexRgb(look.stars),
        pixel: look.pixel,
        noise: look.noise,
        contourStep: look.contourStep,
        parcels: look.parcels && hexRgb(look.parcels),
        parcelDark: look.parcelDark && hexRgb(look.parcelDark),
        mtn: look.mtn.map(hexRgb),
        flat: look.flat && {
          land: hexRgb(look.flat.land),
          biome: look.flat.biome,
          contour: look.flat.contour && hexRgb(look.flat.contour),
          seaContour: look.flat.seaContour && hexRgb(look.flat.seaContour),
        },
        biomes: {},
        fill: state.decor.fill,
        marks: state.decor.marks,
        edges: state.decor.edges,
        patternSize: state.decor.size / 100,
        patternGap: PATTERN_GAP / Math.sqrt(state.decor.density / 100),
      };
      const defs = biomes.map((b) => {
        const s = styleOf(b.id);
        pal.biomes[b.id] = { lo: hexRgb(s.lo), mid: hexRgb(s.mid), hi: hexRgb(s.hi), ink: hexRgb(s.ink), peak: hexRgb(s.peak || s.hi) };
        return { id: b.id, t: b.t, m: b.m, hw: b.hw, rain: b.rain, pattern: s.pattern, peaks: s.peaks, symbol: s.symbol || null };
      });
      reqId.current += 1;
      const d = state.decor;
      marksRef.current.set(reqId.current, {
        kinds: biomes.map((b) => {
          const s = styleOf(b.id);
          return { symbol: s.symbol, ...biomeFace(look, s) };
        }),
        mtn: mountainColors(look),
      });
      const marks = { symbols: d.marks === 'symbols', mountains: d.mountains, size: d.size / 100, density: d.density / 100 };
      const paint = { raster: terrRef.current.bio.slice(), ids: state.paintIds };
      const req = {
        type: 'full', quick, id: reqId.current, seed: state.seed, shape: state.shape, gen: state.gen, dry: state.dry, edits: terrRef.current.height.slice(), hkey: heightTick,
        pkey: bioTick, shares: state.shares, pal, defs, biomeSeed: state.biomeSeed, paint, marks,
      };
      lastReq.current = req;
      post(req);
    };
    // Після мазка — одразу повна мапа. Інакше — швидкий перегляд (пів роздільності) одразу
    // (черга воркера тримає лише останній), повна — коли зміни (повзунок, колір) на мить припиняться.
    if (fastRef.current || !baseRef.current) {
      fastRef.current = false;
      build(false);
      return undefined;
    }
    build(true);
    const t = setTimeout(() => build(false), 250);
    return () => clearTimeout(t);
  }, [genKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    redraw();
  }, [state.factions, state.zones, state.labels, state.show, state.decor, meta.title, selected, terrTick, fontTick, tab, brush, bioTool, redraw]);

  useEffect(() => {
    if (!document.fonts) return;
    Promise.all([
      document.fonts.load("700 25px 'Cormorant Garamond'"),
      document.fonts.load("italic 600 20px 'Cormorant Garamond'"),
      document.fonts.load("600 32px 'Cinzel'"),
      document.fonts.load("700 32px 'Cinzel'"),
    ]).then(() => setFontTick((n) => n + 1)).catch(() => {});
  }, []);

  // ---------- історія змін ----------

  const snap = () => ({ state: pickEdit(live.current.state), terr: cloneRas(terrRef.current), tick: `${live.current.terrTick}:${live.current.bioTick}:${live.current.heightTick}` });
  const same = (a, b) => a.tick === b.tick && EDIT_KEYS.every((k) => a.state[k] === b.state[k]);

  const editDeps = [
    state.seed, state.shape, state.look, state.shares, state.styles, state.custom, state.water,
    state.factions, state.zones, state.labels, state.biomeSeed, state.paintIds, state.gen, state.decor, state.dry, terrTick, bioTick, heightTick,
  ];
  useEffect(() => {
    const h = hist.current;
    const cur = snap();
    if (!h.last || h.restoring) {
      h.last = cur;
      h.lastAt = 0;
      h.restoring = false;
      h.barrier = false;
      return;
    }
    if (same(cur, h.last)) return;
    const now = Date.now();
    if (h.barrier || (!dragRef.current && now - h.lastAt > MERGE_MS)) {
      h.past.push(h.last);
      if (h.past.length > HISTORY_MAX) h.past.shift();
      h.future = [];
      h.barrier = false;
    }
    h.last = cur;
    h.lastAt = now;
    setHistInfo({ u: h.past.length, r: h.future.length });
  }, editDeps); // eslint-disable-line react-hooks/exhaustive-deps

  const restore = (s) => {
    const h = hist.current;
    h.restoring = true;
    setState((st) => ({ ...st, ...s.state }));
    terrRef.current = cloneRas(s.terr);
    setTerrTick((n) => n + 1);
    setBioTick((n) => n + 1);
    setHeightTick((n) => n + 1);
    setSeedText(String(s.state.seed));
    setSelected((id) => (s.state.labels.some((l) => l.id === id) ? id : null));
    setHistInfo({ u: h.past.length, r: h.future.length });
  };
  const undo = () => {
    const h = hist.current;
    if (!h.past.length) return;
    h.future.push(snap());
    restore(h.past.pop());
  };
  const redo = () => {
    const h = hist.current;
    if (!h.future.length) return;
    h.past.push(snap());
    restore(h.future.pop());
  };
  const undoRef = useRef({ undo, redo });
  undoRef.current = { undo, redo };

  const resetHistory = () => {
    hist.current = { past: [], future: [], last: null, lastAt: 0, barrier: false, restoring: false };
    setHistInfo({ u: 0, r: 0 });
  };

  // ---------- чернетка, збереження в базі ----------

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ ...toData(state, terrRef.current), mapId: meta.mapId, title: meta.title }));
      } catch {
        /* переповнене сховище — мапа лишається в пам'яті */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [state, terrTick, bioTick, heightTick, meta]);

  useEffect(() => {
    if (skipDirty.current) {
      skipDirty.current = false;
      return;
    }
    dirty.current = true;
    setDirtyTick((n) => n + 1);
  }, [...editDeps, state.show, meta.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshList = useCallback(async () => {
    try {
      setMaps(await api.listGmMaps());
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    refreshList();
  }, [refreshList]);

  const refreshPresets = useCallback(async () => {
    try {
      setPresets(await api.listGmMaps('preset'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    refreshPresets();
  }, [refreshPresets]);

  const savePreset = async () => {
    const title = presetName.trim();
    if (!title) {
      setError('Вкажіть назву пресету.');
      return;
    }
    const same = presets.find((p) => p.title.trim().toLowerCase() === title.toLowerCase());
    if (same) {
      const ok = await ask({ title: 'ПЕРЕЗАПИСАТИ ПРЕСЕТ', question: `Пресет «${same.title}» уже є. Перезаписати його?`, tone: 'danger', yesLabel: 'ПЕРЕЗАПИСАТИ' });
      if (!ok) return;
    }
    try {
      await api.saveGmMap({ id: same?.id ?? null, title, data: presetOf(live.current.state), preview: makePreview() });
      setError('');
      setPresetName('');
      refreshPresets();
    } catch (err) {
      setError(err.message);
    }
  };

  const applyPreset = async (id) => {
    try {
      const p = await api.getGmMap(id);
      setState((s) => withPreset(s, p.data));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  const deletePreset = async (p) => {
    const ok = await ask({ title: 'ВИДАЛИТИ ПРЕСЕТ', question: `Видалити пресет «${p.title}» для всіх ГМів?`, tone: 'danger', yesLabel: 'ВИДАЛИТИ' });
    if (!ok) return;
    try {
      await api.deleteGmMap(p.id);
      refreshPresets();
    } catch (err) {
      setError(err.message);
    }
  };

  const saveNow = useCallback(async () => {
    if (savingRef.current) return null;
    const L = live.current;
    savingRef.current = true;
    setSaving(true);
    dirty.current = false;
    try {
      const r = await api.saveGmMap({
        id: L.meta.mapId,
        title: L.meta.title,
        data: toData(L.state, terrRef.current),
        preview: makePreview(),
      });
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

  // Автозбереження збереженої мапи: після паузи й коли растр уже перемальований (для прев'ю).
  useEffect(() => {
    if (!meta.mapId || !dirty.current || busy || saving) return undefined;
    const t = setTimeout(saveNow, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [dirtyTick, busy, saving, meta.mapId, saveNow]);

  const load = ({ state: st, terr }, m) => {
    skipDirty.current = true;
    dirty.current = false;
    resetHistory();
    terrRef.current = terr;
    setState(st);
    setMeta(m);
    setTerrTick((n) => n + 1);
    setBioTick((n) => n + 1);
    setHeightTick((n) => n + 1);
    setZoneActive(st.zones[0]?.id ?? null);
    setSeedText(String(st.seed));
    setSelected(null);
    setActive(st.factions[0]?.id ?? null);
    setSavedAt(null);
    setError('');
    resetMasks();
  };

  // Перед відкриттям іншої мапи: збережена — дописати зміни; не збережена — спитати.
  const leaveCurrent = async () => {
    if (meta.mapId) {
      if (dirty.current) {
        const r = await saveNow();
        if (!r) return false;
      }
      return true;
    }
    if (!dirty.current) return true;
    return ask({
      title: 'НЕЗБЕРЕЖЕНА МАПА',
      question: 'Поточну мапу не збережено. Відкинути її?',
      tone: 'danger',
      yesLabel: 'ВІДКИНУТИ',
    });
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
    load(fromData(null), { mapId: null, title: '' });
  };

  const deleteMap = async () => {
    if (!meta.mapId) return;
    const ok = await ask({ title: 'ВИДАЛИТИ МАПУ', question: `Видалити мапу «${meta.title}» для всіх ГМів?`, tone: 'danger', yesLabel: 'ВИДАЛИТИ' });
    if (!ok) return;
    try {
      await api.deleteGmMap(meta.mapId);
      load(fromData(null), { mapId: null, title: '' });
      refreshList();
    } catch (err) {
      setError(err.message);
    }
  };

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

  // ---------- фракції й зони (однакові шари територій) ----------

  const territoryApi = (key, current, setCurrent, title, what, shift = 0) => ({
    add: () => {
      const list = state[key];
      const used = new Set(list.map((f) => f.id));
      let id = 1;
      while (used.has(id) && id < 255) id++;
      if (used.has(id)) return;
      const color = look.factions[(list.length + shift) % 8];
      setState((s) => ({ ...s, [key]: [...s[key], { id, name: '', color }] }));
      setCurrent(id);
      setErase(false);
    },
    update: (id, patch) => setState((s) => ({ ...s, [key]: s[key].map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
    setLook: (id, patch) => setState((s) => ({ ...s, [key]: s[key].map((f) => (f.id === id ? { ...f, look: { ...f.look, ...patch } } : f)) })),
    resetLook: (id) => setState((s) => ({
      ...s,
      [key]: s[key].map((f) => {
        if (f.id !== id) return f;
        const { look: _drop, ...rest } = f;
        return rest;
      }),
    })),
    remove: async (f) => {
      const name = f.name.trim();
      const ok = await ask({
        title,
        question: name ? `Видалити «${name}» разом із ${what}?` : `Видалити разом із ${what}?`,
        tone: 'danger',
        yesLabel: 'ВИДАЛИТИ',
      });
      if (!ok) return;
      hist.current.barrier = true;
      clearFaction(terrRef.current[key], f.id);
      setTerrTick((n) => n + 1);
      setState((s) => ({ ...s, [key]: s[key].filter((x) => x.id !== f.id) }));
      if (current === f.id) setCurrent(null);
    },
  });
  const factionApi = territoryApi('factions', active, setActive, 'ВИДАЛИТИ ФРАКЦІЮ', 'її територією');
  const zoneApi = territoryApi('zones', zoneActive, setZoneActive, 'ВИДАЛИТИ ЗОНУ', 'її територією', 3);

  // ---------- біоми вручну ----------

  const reshuffle = () => setState((s) => ({ ...s, biomeSeed: Math.floor(Math.random() * 1e9) }));
  const clearPaint = () => {
    hist.current.barrier = true;
    terrRef.current.bio.fill(0);
    setState((s) => ({ ...s, paintIds: [] }));
    setBioTick((n) => n + 1);
  };
  // Номер біому в растрі мазків (1…255); новий біом дописується до списку paintIds.
  const paintValue = (id) => {
    const ids = live.current.state.paintIds;
    const k = ids.indexOf(id);
    if (k >= 0) return k + 1;
    if (ids.length >= 255) return null;
    const next = [...ids, id];
    live.current.state = { ...live.current.state, paintIds: next };
    setState((s) => ({ ...s, paintIds: next }));
    return next.length;
  };

  // ---------- позначки ----------

  const labelApi = useMemo(
    () => ({
      update: (id, patch) => setState((s) => ({ ...s, labels: s.labels.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),
      remove: (id) => {
        hist.current.barrier = true;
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

  // Ласо / багатокутник → растр поточного шару.
  // Значення для фігури (ласо, полігон) у поточній вкладці: маска біомів — 255 / 0 (СТЕРТИ),
  // фракції й зони — номер активної або 0 (СТЕРТИ).
  const shapeValue = () => {
    if (tab === 'biomes') return bioErase ? 0 : 255;
    return erase ? 0 : (tab === 'zones' ? zoneActive : active);
  };
  const finishShape = (value) => {
    const pts = draftRef.current.pts;
    draftRef.current = { kind: null, pts: [] };
    if (pts.length >= 3 && live.current.tab === 'biomes') {
      fillPolygon(maskRef.current.biomes, pts, value);
      paintMaskImage();
      updMaskHas('biomes');
    } else if (pts.length >= 3) {
      hist.current.barrier = true;
      fillPolygon(terrRef.current[live.current.tab], pts, value);
      setTerrTick((n) => n + 1);
    }
    redraw();
  };

  // ---------- висоти пензлем ----------

  const maskRef = useRef({ biomes: new Uint8Array(TW * TH), relief: new Uint8Array(TW * TH) });
  const maskCanvasRef = useRef(null);
  const [maskHas, setMaskHas] = useState({ biomes: false, relief: false });
  const [reliefMaskTool, setReliefMaskTool] = useState('brush');
  const maskTab = tab === 'relief' ? 'relief' : 'biomes';

  // Колір маски: колір біому, який буде нанесено, або колір виділення.
  const maskColor = () => {
    const L = live.current;
    const hex = L.tab === 'biomes' && L.bioBrush ? L.styleOf(L.bioBrush).mid : L.look.select;
    return hexRgb(toHex(hex));
  };
  // Зображення маски (TW×TH) для поточної вкладки; r — лише змінений прямокутник клітинок.
  const paintMaskImage = (r = null) => {
    const L = live.current;
    const m = maskRef.current[L.tab === 'relief' ? 'relief' : 'biomes'];
    let c = maskCanvasRef.current;
    if (!c) {
      c = document.createElement('canvas');
      c.width = TW;
      c.height = TH;
      maskCanvasRef.current = c;
    }
    const x0 = r ? r.x0 : 0;
    const y0 = r ? r.y0 : 0;
    const w = r ? r.x1 - r.x0 : TW;
    const h = r ? r.y1 - r.y0 : TH;
    if (w <= 0 || h <= 0) return;
    const [cr, cg, cb] = maskColor();
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = m[(y0 + y) * TW + x0 + x];
        const o = (y * w + x) * 4;
        img.data[o] = cr;
        img.data[o + 1] = cg;
        img.data[o + 2] = cb;
        img.data[o + 3] = v * MASK_ALPHA;
      }
    }
    c.getContext('2d').putImageData(img, x0, y0);
  };
  useEffect(() => {
    paintMaskImage();
    redraw();
  }, [tab, bioBrush, look, state.styles]); // eslint-disable-line react-hooks/exhaustive-deps

  const updMaskHas = (key) => {
    const has = maskRef.current[key].some((v) => v > 0);
    setMaskHas((o) => (o[key] === has ? o : { ...o, [key]: has }));
  };
  // Мазок по масці від (x0, y0) до (x1, y1): erase — гумка; біоми — повна маска в колі,
  // рельєф — м'який пензель, що накопичується від повторних мазків.
  const maskStroke = (x0, y0, x1, y1, erase) => {
    const key = live.current.tab === 'relief' ? 'relief' : 'biomes';
    const m = maskRef.current[key];
    const rad = brush / TR;
    const soft = key === 'relief' && !erase;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(dist / Math.max(2, brush / 4)));
    const box = { x0: TW, y0: TH, x1: 0, y1: 0 };
    for (let s = dist ? 1 : 0; s <= n; s++) {
      const ci = (x0 + ((x1 - x0) * s) / n) / TR - 0.5;
      const cj = (y0 + ((y1 - y0) * s) / n) / TR - 0.5;
      const i0 = Math.max(0, Math.floor(ci - rad));
      const i1 = Math.min(TW - 1, Math.ceil(ci + rad));
      const j0 = Math.max(0, Math.floor(cj - rad));
      const j1 = Math.min(TH - 1, Math.ceil(cj + rad));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const q = Math.hypot(i - ci, j - cj) / rad;
          if (q >= 1) continue;
          const c = j * TW + i;
          if (erase) m[c] = 0;
          else if (soft) m[c] = Math.min(255, m[c] + RELIEF_FLOW * (1 - q * q) ** 2);
          else m[c] = 255;
        }
      }
      box.x0 = Math.min(box.x0, i0);
      box.y0 = Math.min(box.y0, j0);
      box.x1 = Math.max(box.x1, i1 + 1);
      box.y1 = Math.max(box.y1, j1 + 1);
    }
    paintMaskImage(box);
    updMaskHas(key);
    redraw();
  };
  function resetMasks() {
    maskRef.current.biomes.fill(0);
    maskRef.current.relief.fill(0);
    setMaskHas({ biomes: false, relief: false });
    paintMaskImage();
  }
  const clearMask = (key = maskTab) => {
    maskRef.current[key].fill(0);
    if (key === maskTab) paintMaskImage();
    updMaskHas(key);
    redraw();
  };
  // Прямокутник (пікселі мапи) клітинок маски, що не 0.
  const maskRect = (m, pad) => {
    let x0 = TW;
    let y0 = TH;
    let x1 = -1;
    let y1 = -1;
    for (let j = 0; j < TH; j++) {
      for (let i = 0; i < TW; i++) {
        if (!m[j * TW + i]) continue;
        if (i < x0) x0 = i;
        if (i > x1) x1 = i;
        if (j < y0) y0 = j;
        if (j > y1) y1 = j;
      }
    }
    if (x1 < 0) return null;
    return segRect(x0 * TR, y0 * TR, (x1 + 1) * TR, (y1 + 1) * TR, 0, pad);
  };

  // ЗАСТОСУВАТИ: біоми — клітинки маски (від половини) отримують вибраний біом
  // (ЗГЕНЕРОВАНИЙ — прибрати мазки); рельєф — дія з силою, пропорційною масці.
  const applyMask = () => {
    const key = maskTab;
    const m = maskRef.current[key];
    const rect = maskRect(m, key === 'relief' ? HEIGHT_PAD : BIO_PAD);
    if (!rect) return;
    hist.current.barrier = true;
    if (key === 'biomes') {
      const value = bioBrush ? paintValue(bioBrush) : 0;
      if (value == null) return;
      const bio = terrRef.current.bio;
      for (let c = 0; c < m.length; c++) if (m[c] >= 128) bio[c] = value;
    } else {
      const g = gridRef.current;
      const h = terrRef.current.height;
      if (!g) return;
      // Маска TW×TH → клітинки висот EDIT_W×EDIT_H (середнє, 0…1).
      const kx = TW / EDIT_W;
      const ky = TH / EDIT_H;
      const w = new Float32Array(EDIT_W * EDIT_H);
      let wsum = 0;
      let tsum = 0;
      for (let j = 0; j < EDIT_H; j++) {
        for (let i = 0; i < EDIT_W; i++) {
          let v = 0;
          for (let y = 0; y < ky; y++) for (let x = 0; x < kx; x++) v += m[(j * ky + y) * TW + i * kx + x];
          const c = j * EDIT_W + i;
          w[c] = v / (kx * ky * 255);
          wsum += w[c];
          tsum += w[c] * g[c];
        }
      }
      const rate = hPower / 10;
      const target = wsum ? tsum / wsum : 0;
      const upd = new Float32Array(EDIT_W * EDIT_H);
      for (let j = 0; j < EDIT_H; j++) {
        for (let i = 0; i < EDIT_W; i++) {
          const c = j * EDIT_W + i;
          if (!w[c]) continue;
          if (hTool === 'raise') upd[c] = 6 * hPower * w[c];
          else if (hTool === 'lower') upd[c] = -6 * hPower * w[c];
          else {
            let goal = target;
            if (hTool === 'smooth') {
              let sum = 0;
              let cnt = 0;
              for (let dj = -2; dj <= 2; dj++) {
                for (let di = -2; di <= 2; di++) {
                  const ii = i + di;
                  const jj = j + dj;
                  if (ii < 0 || jj < 0 || ii >= EDIT_W || jj >= EDIT_H) continue;
                  sum += g[jj * EDIT_W + ii];
                  cnt++;
                }
              }
              goal = sum / cnt;
            }
            upd[c] = (goal - g[c]) * EDIT_STEP * w[c] * Math.min(1, rate * 2);
          }
        }
      }
      for (let c = 0; c < h.length; c++) if (upd[c]) h[c] = Math.max(-127, Math.min(127, Math.round(h[c] + upd[c])));
    }
    clearMask(key);
    sendStroke(rect, key === 'relief');
    fastRef.current = true;
    if (key === 'relief') setHeightTick((n) => n + 1);
    else setBioTick((n) => n + 1);
  };

  const applyRef = useRef(applyMask);
  applyRef.current = applyMask;

  const clearHeights = () => {
    hist.current.barrier = true;
    terrRef.current.height.fill(0);
    setHeightTick((n) => n + 1);
  };
  const upgradeRelief = () => {
    hist.current.barrier = true;
    setState((s) => ({ ...s, gen: GEN_VERSION }));
  };

  const onDown = (e) => {
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      panRef.current = { sx: e.clientX, sy: e.clientY, x: view.x, y: view.y };
      return;
    }
    if (e.button !== 0) return;
    const p = toMap(e);
    // Alt+клік — піпетка: біом, фракція чи зона з мапи.
    if (e.altKey) {
      e.preventDefault();
      if (tab === 'biomes' && lastReq.current) {
        const b = lastReq.current;
        post({ type: 'pick', x: p.x, y: p.y, seed: b.seed, shares: b.shares, biomeSeed: b.biomeSeed, defs: b.defs, paint: { raster: terrRef.current.bio.slice(), ids: state.paintIds } });
      } else if (tab === 'factions' || tab === 'zones') {
        const v = terrRef.current[tab][Math.floor(p.y / TR) * TW + Math.floor(p.x / TR)];
        if (v && state[tab].some((f) => f.id === v)) {
          if (tab === 'zones') setZoneActive(v);
          else setActive(v);
          setErase(false);
        }
      }
      return;
    }
    const shapes = (tab === 'factions' || tab === 'zones') ? tool : tab === 'biomes' && (bioTool === 'lasso' || bioTool === 'poly') ? bioTool : null;
    if (shapes === 'lasso' || shapes === 'poly' || tab === 'factions' || tab === 'zones') {
      const value = shapeValue();
      if (tab !== 'biomes' && (value == null || (value && !state[tab].some((f) => f.id === value)))) return;
      if (shapes === 'poly') {
        // Клік — нова вершина; клік біля першої вершини або подвійний клік замикає контур.
        const dr = draftRef.current;
        if (dr.kind !== 'poly') draftRef.current = { kind: 'poly', pts: [] };
        const pts = draftRef.current.pts;
        const r = canvasRef.current.getBoundingClientRect();
        const near = (14 * W) / r.width;
        if (pts.length >= 3 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) < near) finishShape(value);
        else pts.push(p);
        redraw();
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      if (tab !== 'biomes') hist.current.barrier = true;
      if (shapes === 'lasso') {
        draftRef.current = { kind: 'lasso', pts: [p] };
        dragRef.current = { kind: 'lasso', value };
        redraw();
        return;
      }
      dragRef.current = { kind: 'paint', layer: tab, value, x: p.x, y: p.y };
      paintStroke(terrRef.current[tab], p.x, p.y, p.x, p.y, brush, value);
      redraw();
    } else if (tab === 'relief' || (tab === 'biomes' && bioTool !== 'off')) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const wipe = tab === 'relief' ? reliefMaskTool === 'erase' : bioErase;
      dragRef.current = { kind: 'mask', erase: wipe, x: p.x, y: p.y };
      maskStroke(p.x, p.y, p.x, p.y, wipe);
    } else if (tab === 'labels') {
      // Без цього mousedown забирає фокус із поля НАЗВА, яке щойно отримало його.
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      hist.current.barrier = true;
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
    const pan = panRef.current;
    if (pan) {
      setView((v) => clampView({ ...v, x: pan.x + e.clientX - pan.sx, y: pan.y + e.clientY - pan.sy }));
      return;
    }
    const p = toMap(e);
    const d = dragRef.current;
    if (tab === 'factions' || tab === 'zones' || tab === 'relief' || (tab === 'biomes' && bioTool !== 'off')) {
      hoverRef.current = p;
      if (d?.kind === 'lasso') {
        const pts = draftRef.current.pts;
        const last = pts[pts.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) > 4) pts.push(p);
      } else if (d?.kind === 'mask') {
        // Мазки через чверть радіуса, щоб м'який пензель не залежав від швидкості руху.
        if (Math.hypot(p.x - d.x, p.y - d.y) >= Math.max(2, brush / 4)) {
          maskStroke(d.x, d.y, p.x, p.y, d.erase);
          d.x = p.x;
          d.y = p.y;
        }
      } else if (d?.kind === 'paint') {
        paintStroke(terrRef.current[d.layer], d.x, d.y, p.x, p.y, brush, d.value);
        d.x = p.x;
        d.y = p.y;
      }
      redraw();
    } else if (d?.kind === 'label') {
      labelApi.update(d.id, { x: Math.max(0, Math.min(W, p.x + d.dx)), y: Math.max(0, Math.min(H, p.y + d.dy)) });
    }
  };

  const onUp = () => {
    if (panRef.current) {
      panRef.current = null;
      return;
    }
    if (dragRef.current?.kind === 'paint') setTerrTick((n) => n + 1);
    if (dragRef.current?.kind === 'lasso') finishShape(dragRef.current.value);
    if (dragRef.current?.kind === 'mask') updMaskHas(maskTab);
    dragRef.current = null;
  };

  const onDouble = () => {
    const dr = draftRef.current;
    if (dr.kind !== 'poly') return;
    // Подвійний клік уже додав дві однакові вершини — прибрати дубль.
    const pts = dr.pts;
    while (pts.length > 1 && Math.hypot(pts[pts.length - 1].x - pts[pts.length - 2].x, pts[pts.length - 1].y - pts[pts.length - 2].y) < 3) pts.pop();
    finishShape(shapeValue());
  };

  useEffect(() => {
    draftRef.current = { kind: null, pts: [] };
    redraw();
  }, [tool, tab, erase, active, zoneActive, bioTool, bioErase, redraw]);

  const onLeave = () => {
    hoverRef.current = null;
    redraw();
  };

  // Зсув не дає мапі відірватися від країв рамки.
  const clampView = (v) => {
    const st = stageRef.current;
    if (!st || v.z <= 1) return { z: 1, x: 0, y: 0 };
    const w = st.clientWidth;
    const h = st.clientHeight;
    return { z: v.z, x: Math.min(0, Math.max(w * (1 - v.z), v.x)), y: Math.min(0, Math.max(h * (1 - v.z), v.y)) };
  };
  useEffect(() => {
    const st = stageRef.current;
    if (!st) return undefined;
    const wheel = (e) => {
      e.preventDefault();
      const r = st.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      setView((v) => {
        const z = Math.min(8, Math.max(1, v.z * Math.exp(-e.deltaY * 0.0015)));
        // Точка під курсором лишається на місці.
        return clampView({ z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z });
      });
    };
    st.addEventListener('wheel', wheel, { passive: false });
    return () => st.removeEventListener('wheel', wheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Клавіші інструментів (за фізичною клавішею, тож працюють і в українській розкладці):
  // [ ] — розмір пензля, 1–9 — біом (з тих, що є на мапі) / фракція / зона / дія рельєфу,
  // E — гумка (у біомах і рельєфі — гумка маски), Enter — застосувати маску, пробіл — пересування мапи.
  useEffect(() => {
    const down = (e) => {
      if (isField(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const L = live.current;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) setSpaceDown(true);
        return;
      }
      if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
        const max = L.tab === 'relief' ? 240 : 160;
        setBrush((b) => Math.min(max, Math.max(8, Math.round(e.code === 'BracketRight' ? b * 1.25 : b / 1.25))));
        return;
      }
      if (e.code === 'KeyE') {
        if (L.tab === 'biomes' && L.bioTool !== 'off') setBioErase((v) => !v);
        else if (L.tab === 'relief') setReliefMaskTool((t) => (t === 'erase' ? 'brush' : 'erase'));
        else if (L.tab === 'factions' || L.tab === 'zones') setErase((v) => !v);
        return;
      }
      const dr = draftRef.current;
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && maskShown(L) && !(dr.kind === 'poly' && dr.pts.length)) {
        e.preventDefault();
        applyRef.current();
        return;
      }
      const m = e.code.match(/^Digit([1-9])$/);
      if (!m) return;
      const n = Number(m[1]) - 1;
      if (L.tab === 'biomes' && L.bioTool !== 'off') {
        const used = L.biomes.filter((b) => (L.state.shares[b.id] || 0) > 0 || L.state.paintIds.includes(b.id));
        if (used[n]) setBioBrush(used[n].id);
      } else if (L.tab === 'factions' || L.tab === 'zones') {
        const f = L.state[L.tab][n];
        if (f) {
          if (L.tab === 'zones') setZoneActive(f.id);
          else setActive(f.id);
          setErase(false);
        }
      } else if (L.tab === 'relief') {
        const t = ['raise', 'lower', 'flatten', 'smooth'][n];
        if (t) setHTool(t);
      }
    };
    const up = (e) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    const blur = () => setSpaceDown(false);
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  // Клавіші поза полями вводу: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y; Delete — вибрана позначка.
  useEffect(() => {
    const key = (e) => {
      if (isField(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) undoRef.current.redo();
        else undoRef.current.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        undoRef.current.redo();
        return;
      }
      const dr = draftRef.current;
      if (dr.kind === 'poly' && dr.pts.length) {
        if (e.key === 'Escape') {
          draftRef.current = { kind: null, pts: [] };
          redraw();
          return;
        }
        if (e.key === 'Backspace') {
          e.preventDefault();
          dr.pts.pop();
          redraw();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          finishShape(shapeValue());
          return;
        }
      }
      if (tab === 'labels' && selected && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        labelApi.remove(selected);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [tab, selected, labelApi, erase, active, zoneActive]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- експорт ----------

  const fileBase = () => meta.title.trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-') || `continent-${state.seed}`;
  const save = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const download = () => {
    renderFull().toBlob((blob) => {
      if (blob) save(blob, `${fileBase()}.png`);
    }, 'image/png');
  };

  // Шари окремими файлами: рельєф із сіткою, прозорі PNG фракцій, зон і позначок, дані мапи.
  const downloadLayers = async () => {
    const png = (layers) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      compose(c.getContext('2d'), layers);
      return new Promise((ok) => c.toBlob(ok, 'image/png'));
    };
    const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
    const files = [];
    for (const [name, layer] of [['1-relief.png', 'base'], ['2-factions.png', 'factions'], ['3-zones.png', 'zones'], ['4-labels.png', 'labels'], ['5-decor.png', 'decor']]) {
      files.push({ name, data: await bytes(await png([layer])) });
    }
    const json = JSON.stringify({ title: meta.title, ...toData(state, terrRef.current) });
    files.push({ name: 'map.json', data: new TextEncoder().encode(json) });
    save(makeZip(files), `${fileBase()}-layers.zip`);
  };

  const toggle = (k) => setState((s) => ({ ...s, show: { ...s.show, [k]: !s.show[k] } }));
  const overridden = (id) => !!state.styles[id];
  const waterChanged = Object.keys(state.water).length > 0;
  const tabs = [
    { id: 'biomes', label: 'БІОМИ' },
    { id: 'relief', label: 'РЕЛЬЄФ' },
    { id: 'water', label: 'ВОДА' },
    { id: 'factions', label: 'ФРАКЦІЇ' },
    { id: 'zones', label: 'ЗОНИ' },
    { id: 'labels', label: 'ПОЗНАЧКИ' },
    { id: 'decor', label: 'ОФОРМЛЕННЯ' },
  ];
  const interactive = tab === 'factions' || tab === 'zones' || tab === 'labels' || tab === 'relief' || (tab === 'biomes' && bioTool !== 'off');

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
        setListOpen={(v) => { setListOpen(v); if (v) setPresetsOpen(false); }}
        onOpen={openMap}
        presets={presets}
        presetsOpen={presetsOpen}
        setPresetsOpen={(v) => { setPresetsOpen(v); if (v) setListOpen(false); }}
        presetName={presetName}
        setPresetName={setPresetName}
        onSavePreset={savePreset}
        onApplyPreset={applyPreset}
        onDeletePreset={deletePreset}
      />
      {error && <Msg kind="err">{error}</Msg>}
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
              shape={state.shape}
              setShape={(v) => setState((s) => ({ ...s, shape: v }))}
              marks={state.decor.marks}
              biomes={biomes}
              styleOf={styleOf}
              overridden={overridden}
              shares={state.shares}
              setShare={setShare}
              api={biomeApi}
              setWorld={(w) => setState((s) => ({ ...s, shares: { ...w.shares }, dry: !!w.dry }))}
              reshuffle={reshuffle}
              bioTool={bioTool}
              setBioTool={setBioTool}
              bioBrush={bioBrush}
              setBioBrush={setBioBrush}
              brush={brush}
              setBrush={setBrush}
              clearPaint={clearPaint}
              hasPaint={state.paintIds.length > 0}
              paintIds={state.paintIds}
              bioErase={bioErase}
              setBioErase={setBioErase}
            />
          )}
          {tab === 'relief' && (
            <ReliefPanel
              tool={hTool}
              setTool={setHTool}
              maskTool={reliefMaskTool}
              setMaskTool={setReliefMaskTool}
              brush={brush}
              setBrush={setBrush}
              power={hPower}
              setPower={setHPower}
              hasEdits={terrRef.current.height.some((v) => v !== 0)}
              clear={clearHeights}
              oldRelief={state.gen < GEN_VERSION}
              upgrade={upgradeRelief}
            />
          )}
          {tab === 'water' && (
            <WaterPanel
              water={water}
              changed={waterChanged}
              setWater={(k, v) => setState((s) => ({ ...s, water: { ...s.water, [k]: v } }))}
              reset={() => setState((s) => ({ ...s, water: {} }))}
              dry={state.dry}
              setDry={(dry) => setState((s) => ({ ...s, dry }))}
            />
          )}
          {tab === 'factions' && (
            <FactionsPanel
              factions={state.factions}
              active={active}
              setActive={setActive}
              tool={tool}
              setTool={setTool}
              erase={erase}
              setErase={setErase}
              brush={brush}
              setBrush={setBrush}
              api={factionApi}
              defaults={FACTION_LOOK}
              addLabel="+ ФРАКЦІЯ"
            />
          )}
          {tab === 'zones' && (
            <FactionsPanel
              factions={state.zones}
              active={zoneActive}
              setActive={setZoneActive}
              tool={tool}
              setTool={setTool}
              erase={erase}
              setErase={setErase}
              brush={brush}
              setBrush={setBrush}
              api={zoneApi}
              defaults={ZONE_LOOK}
              addLabel="+ ЗОНА"
            />
          )}
          {tab === 'decor' && (
            <DecorPanel
              look={state.look}
              setLook={setLook}
              decor={state.decor}
              setDecor={(patch) => setState((s) => ({ ...s, decor: { ...s.decor, ...patch } }))}
              reset={() => setState((s) => ({ ...s, decor: { ...DECOR } }))}
            />
          )}
          {tab === 'labels' && (
            <LabelsPanel labels={state.labels} kind={kind} setKind={setKind} selected={selected} setSelected={setSelected} api={labelApi} />
          )}
        </Panel>
        <Panel title="КОНТИНЕНТ">
          <div className="ss-mapgen-tools">
            <button type="button" className="btn-ghost" onClick={undo} disabled={!histInfo.u}>ВІДМІНИТИ</button>
            <button type="button" className="btn-ghost" onClick={redo} disabled={!histInfo.r}>ПОВТОРИТИ</button>
            {interactive && (tab === 'relief' || tab === 'biomes') && (
              <>
                <button type="button" className="btn" disabled={!maskHas[maskTab]} onClick={applyMask}>ЗАСТОСУВАТИ</button>
                <button type="button" className="btn-ghost" disabled={!maskHas[maskTab]} onClick={() => clearMask()}>СКИНУТИ МАСКУ</button>
              </>
            )}
            <div className="ss-seg sm">
              <button type="button" className={state.show.factions ? 'on' : ''} onClick={() => toggle('factions')}>ФРАКЦІЇ</button>
              <button type="button" className={state.show.zones ? 'on' : ''} onClick={() => toggle('zones')}>ЗОНИ</button>
              <button type="button" className={state.show.labels ? 'on' : ''} onClick={() => toggle('labels')}>ПОЗНАЧКИ</button>
              <button type="button" className={state.show.decor ? 'on' : ''} onClick={() => toggle('decor')}>ОФОРМЛЕННЯ</button>
            </div>
            <button type="button" className="btn" onClick={download} disabled={busy}>ЕКСПОРТ PNG</button>
            <button type="button" className="btn-ghost" onClick={downloadLayers} disabled={busy}>ЕКСПОРТ ШАРІВ</button>
          </div>
          <div className={`ss-mapgen-view${busy ? ' busy' : ''}`}>
            <div className={`ss-mapgen-stage${spaceDown ? ' pan' : ''}`} ref={stageRef}>
              <canvas
                ref={canvasRef}
                width={W}
                height={H}
                className={interactive ? 'tool' : ''}
                style={view.z > 1 ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` } : undefined}
                onAuxClick={(e) => e.preventDefault()}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                onPointerLeave={onLeave}
                onDoubleClick={onDouble}
              />
            </div>
          </div>
        </Panel>
      </div>
      {confirmEl}
    </div>
  );
}
