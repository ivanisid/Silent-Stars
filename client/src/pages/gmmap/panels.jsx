import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SyncBadge } from '../../components/kit.jsx';
import { BIOMES, PATTERNS, SYMBOLS, WORLD_PRESETS, patternCov } from '../../mapgen/biomes.js';
import { DECOR, GRID_KINDS } from '../../mapgen/decor.js';
import { drawSymbol } from '../../mapgen/symbols.js';
import { FILL_KINDS, LABEL_KINDS, LINE_KINDS } from '../../mapgen/layers.js';
import { SHAPES } from '../../mapgen/generate.js';
import { rng, simplex } from '../../mapgen/noise.js';

// Бічні панелі генератора мап: БІОМИ, ВОДА, ФРАКЦІЇ, ПОЗНАЧКИ. Стан живе в GmMapSection;
// тут лише поля, що його змінюють.

const swatchNoise = simplex(rng(1));

function hexRgb(hex) {
  const h = String(hex || '').replace('#', '');
  return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16) || 0);
}

export function Swatch({ style, width = 40, height = 24, mode = 'texture' }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (mode !== 'texture') {
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = style.mid;
      ctx.fillRect(0, 0, c.width, c.height);
      if (mode === 'symbols' && style.symbol) {
        ctx.lineCap = 'round';
        drawSymbol(ctx, style.symbol, c.width / 2, c.height / 2, 7.5, { ink: style.ink, fill: style.hi }, 0.3);
      }
      return;
    }
    const base = hexRgb(style.mid);
    const ink = hexRgb(style.ink);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(c.width, c.height);
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const cov = style.pattern ? patternCov(style.pattern, x + 3, y + 3, swatchNoise) * 0.85 : 0;
        const o = (y * c.width + x) * 4;
        for (let k = 0; k < 3; k++) img.data[o + k] = base[k] + (ink[k] - base[k]) * cov;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [style.mid, style.ink, style.hi, style.pattern, style.symbol, mode]);
  return <canvas ref={ref} className="sw" width={width} height={height} aria-hidden="true" />;
}

export function ColorField({ label, value, onChange }) {
  return (
    <label className="ss-colorf">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}

// ---------------- БІОМИ ----------------

const COLOR_KEYS = [
  { k: 'lo', label: 'УЗБЕРЕЖЖЯ' },
  { k: 'mid', label: 'РІВНИНИ' },
  { k: 'hi', label: 'ПАГОРБИ' },
  { k: 'ink', label: 'ВІЗЕРУНОК' },
];

function BiomeEditor({ biome, style, overridden, onStyle, onRename, onBase, onReset, onDuplicate, onDelete }) {
  const custom = biome.group === 'custom';
  return (
    <div className="ss-biome-ed">
      {custom && (
        <div className="row">
          <span className="lbl">НАЗВА</span>
          <input className="ss-input sm" value={biome.label} onChange={(e) => onRename(e.target.value.toUpperCase())} />
        </div>
      )}
      {custom && (
        <div className="row">
          <span className="lbl">КЛІМАТ ЯК</span>
          <select className="ss-select sm" value={biome.base} onChange={(e) => onBase(e.target.value)}>
            {BIOMES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </div>
      )}
      <div className="row">
        <span className="lbl">ЗНАЧОК</span>
        <select className="ss-select sm" value={style.symbol ?? ''} onChange={(e) => onStyle({ symbol: e.target.value || null })}>
          {SYMBOLS.map((p) => <option key={p.id ?? ''} value={p.id ?? ''}>{p.label}</option>)}
        </select>
      </div>
      <div className="row">
        <span className="lbl">ВІЗЕРУНОК</span>
        <select className="ss-select sm" value={style.pattern ?? ''} onChange={(e) => onStyle({ pattern: e.target.value || null })}>
          {PATTERNS.map((p) => <option key={p.id ?? ''} value={p.id ?? ''}>{p.label}</option>)}
        </select>
      </div>
      <div className="colors">
        {COLOR_KEYS.map((c) => (
          <ColorField key={c.k} label={c.label} value={style[c.k]} onChange={(v) => onStyle({ [c.k]: v })} />
        ))}
        <label className="ss-colorf">
          <input type="checkbox" checked={!!style.peaks} onChange={(e) => onStyle({ peaks: e.target.checked })} />
          <span>ВЛАСНІ ВЕРШИНИ</span>
        </label>
        {style.peaks && <ColorField label="ВЕРШИНИ" value={style.peak || style.hi} onChange={(v) => onStyle({ peak: v })} />}
      </div>
      <div className="acts">
        <button type="button" className="btn-ghost" onClick={onDuplicate}>ДУБЛЮВАТИ</button>
        {!custom && overridden && <button type="button" className="btn-ghost" onClick={onReset}>СКИНУТИ</button>}
        {custom && <button type="button" className="btn-danger" onClick={onDelete}>ВИДАЛИТИ</button>}
      </div>
    </div>
  );
}

function BiomeRow({ marks, biome, style, value, pct, open, onToggle, onShare, editor }) {
  return (
    <>
      <div className={`ss-biome${value > 0 ? ' on' : ''}${open ? ' open' : ''}`}>
        <button type="button" className="pick" onClick={onToggle} aria-expanded={open}>
          <Swatch style={style} mode={marks} />
          <span className="nm">{biome.label}</span>
        </button>
        <input type="range" min={0} max={100} step={1} value={value} onChange={(e) => onShare(biome.id, e.target.value)} aria-label={biome.label} />
        <input className="ss-input sm num" type="number" min={0} max={100} value={value} onChange={(e) => onShare(biome.id, e.target.value)} aria-label={biome.label} />
        <span className="pct">{pct} %</span>
      </div>
      {open && editor}
    </>
  );
}

// Пресет світу, частки якого точно збігаються з поточними ('' — частки змінені вручну).
function worldOf(shares) {
  const keys = Object.keys(shares).filter((k) => shares[k] > 0);
  const w = WORLD_PRESETS.find((p) => {
    const pk = Object.keys(p.shares);
    return pk.length === keys.length && pk.every((k) => p.shares[k] === shares[k]);
  });
  return w ? w.id : '';
}

export function BiomesPanel({
  seedText, setSeedText, applySeed, newSeed, shape, setShape, marks, biomes, styleOf, overridden, shares, setShare, api,
  setWorld, reshuffle, bioTool, setBioTool, bioBrush, setBioBrush, brush, setBrush, clearPaint, hasPaint, paintIds,
  bioErase, setBioErase,
}) {
  const [open, setOpen] = useState(null);
  // У списку — лише біоми на мапі (частка > 0 або домальовані пензлем); біом, якому щойно
  // зменшили частку до 0, лишається до наступного відкриття вкладки, щоб рядок не зникав під рукою.
  const [keep, setKeep] = useState(() => new Set());
  const touch = (id) => setKeep((k) => (k.has(id) ? k : new Set(k).add(id)));
  const weightSum = Object.values(shares).reduce((t, v) => t + Math.max(0, Number(v) || 0), 0);
  const pctOf = (id) => (weightSum > 0 ? Math.round((Math.max(0, Number(shares[id]) || 0) * 100) / weightSum) : 0);
  const shown = (b) => (shares[b.id] || 0) > 0 || paintIds.includes(b.id) || keep.has(b.id) || open === b.id;
  const onShare = (id, v) => {
    touch(id);
    setShare(id, v);
  };
  const ADD_SHARE = 10;
  const add = (id) => {
    if (!id) return;
    touch(id);
    setShare(id, ADD_SHARE);
  };
  const groups = [
    { key: 'real', title: 'ПРИРОДНІ' },
    { key: 'lore', title: 'ЛОР' },
    { key: 'space', title: 'БЕЗПОВІТРЯНІ' },
    { key: 'custom', title: 'ВЛАСНІ' },
  ];
  const create = () => {
    const id = api.duplicate('grass');
    touch(id);
    setShare(id, ADD_SHARE);
    setOpen(id);
  };
  const hidden = biomes.filter((b) => !shown(b));
  return (
    <>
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
      <div className="ss-mapgen-seed">
        <span className="lbl">ФОРМА</span>
        <select className="ss-select sm" value={shape} onChange={(e) => setShape(e.target.value)} aria-label="ФОРМА">
          {SHAPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      <div className="ss-mapgen-seed">
        <span className="lbl">СВІТ</span>
        <select className="ss-select sm" value={worldOf(shares)} onChange={(e) => { setKeep(new Set()); setOpen(null); setWorld(WORLD_PRESETS.find((w) => w.id === e.target.value)); }} aria-label="СВІТ">
          {!worldOf(shares) && <option value="">ВЛАСНИЙ</option>}
          {WORLD_PRESETS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </select>
      </div>
      <div className="ss-mapgen-pad tools">
        <button type="button" className="btn-ghost" onClick={reshuffle}>ПЕРЕМІШАТИ БІОМИ</button>
        <div className="ss-seg sm">
          <button type="button" className={bioTool === 'off' ? 'on' : ''} onClick={() => setBioTool('off')}>ВИМК</button>
          <button type="button" className={bioTool === 'brush' ? 'on' : ''} onClick={() => setBioTool('brush')}>ПЕНЗЕЛЬ</button>
          <button type="button" className={bioTool === 'lasso' ? 'on' : ''} onClick={() => setBioTool('lasso')}>ЛАСО</button>
          <button type="button" className={bioTool === 'poly' ? 'on' : ''} onClick={() => setBioTool('poly')}>ПОЛІГОН</button>
        </div>
        {bioTool !== 'off' && (
          <>
            <div className="ss-seg sm">
              <button type="button" className={!bioErase ? 'on' : ''} onClick={() => setBioErase(false)}>ДОДАТИ</button>
              <button type="button" className={bioErase ? 'on' : ''} onClick={() => setBioErase(true)}>СТЕРТИ</button>
            </div>
            <div className="row">
              <span className="lbl">БІОМ</span>
              <select className="ss-select sm" value={bioBrush} onChange={(e) => setBioBrush(e.target.value)} aria-label="БІОМ">
                <option value="">ЗГЕНЕРОВАНИЙ</option>
                {biomes.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            </div>
            {bioTool === 'brush' && (
              <div className="row">
                <span className="lbl">РОЗМІР</span>
                <input type="range" min={8} max={160} step={1} value={brush} onChange={(e) => setBrush(Number(e.target.value))} aria-label="РОЗМІР" />
                <span className="num v">{brush}</span>
              </div>
            )}
          </>
        )}
        {hasPaint && <button type="button" className="btn-ghost" onClick={clearPaint}>ОЧИСТИТИ МАЗКИ</button>}
      </div>
      {groups.map((g) => {
        const list = biomes.filter((b) => b.group === g.key && shown(b));
        if (!list.length) return null;
        return (
          <div key={g.key} className="ss-biome-group">
            <div className="gh">{g.title}</div>
            {list.map((b) => (
              <BiomeRow
                key={b.id}
                marks={marks}
                biome={b}
                style={styleOf(b.id)}
                value={shares[b.id] || 0}
                pct={pctOf(b.id)}
                open={open === b.id}
                onToggle={() => setOpen(open === b.id ? null : b.id)}
                onShare={onShare}
                editor={
                  <BiomeEditor
                    biome={b}
                    style={styleOf(b.id)}
                    overridden={overridden(b.id)}
                    onStyle={(patch) => api.setStyle(b.id, patch)}
                    onRename={(label) => api.rename(b.id, label)}
                    onBase={(base) => api.setBase(b.id, base)}
                    onReset={() => api.reset(b.id)}
                    onDuplicate={() => setOpen(api.duplicate(b.id))}
                    onDelete={() => { api.remove(b.id); setOpen(null); }}
                  />
                }
              />
            ))}
          </div>
        );
      })}
      <div className="ss-mapgen-foot">
        {hidden.length > 0 && (
          <select className="ss-select sm" value="" onChange={(e) => add(e.target.value)} aria-label="ДОДАТИ БІОМ">
            <option value="">+ ДОДАТИ БІОМ</option>
            {groups.map((g) => {
              const list = hidden.filter((b) => b.group === g.key);
              if (!list.length) return null;
              return (
                <optgroup key={g.key} label={g.title}>
                  {list.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </optgroup>
              );
            })}
          </select>
        )}
        <button type="button" className="btn-ghost" onClick={create}>+ ВЛАСНИЙ БІОМ</button>
      </div>
    </>
  );
}

// ---------------- ВОДА ----------------

// Стилі мапи; кольори — класи .ss-mapstyle-<id> у theme.css.
export const LOOKS = [
  { id: 'standard', label: 'СТАНДАРТ', group: 'ДЕТАЛЬНІ' },
  { id: 'parchment', label: 'ПЕРГАМЕНТ', group: 'ДЕТАЛЬНІ' },
  { id: 'atlas', label: 'АТЛАС', group: 'ДЕТАЛЬНІ' },
  { id: 'tactical', label: 'ТАКТИЧНИЙ', group: 'ДЕТАЛЬНІ' },
  { id: 'rust', label: 'ІРЖА', group: 'ДЕТАЛЬНІ' },
  { id: 'night', label: 'НІЧНИЙ', group: 'ПРОСТІ' },
  { id: 'terminal', label: 'ТЕРМІНАЛ', group: 'ПРОСТІ' },
  { id: 'blueprint', label: 'КРЕСЛЕННЯ', group: 'ПРОСТІ' },
  { id: 'radar', label: 'РАДАР', group: 'ЕКРАННІ' },
  { id: 'dossier', label: 'ДОСЬЄ', group: 'ЕКРАННІ' },
  { id: 'snapshot', label: 'ЗНІМОК', group: 'ЕКРАННІ' },
  { id: 'console', label: 'ПУЛЬТ', group: 'ЕКРАННІ' },
  { id: 'graphite', label: 'ГРАФІТ', group: 'ЕКРАННІ' },
  { id: 'analytic', label: 'АНАЛІТИЧНИЙ', group: 'АНАЛІТИЧНІ' },
  { id: 'cadastre', label: 'КАДАСТР', group: 'АНАЛІТИЧНІ' },
  { id: 'infrared', label: 'ІЧ-СУПУТНИК', group: 'СУПУТНИКОВІ' },
  { id: 'meteo', label: 'МЕТЕО', group: 'СУПУТНИКОВІ' },
];
const LOOK_GROUPS = [...new Set(LOOKS.map((l) => l.group))];

export const WATER_KEYS = [
  { k: 'seaShallow', v: '--map-sea-shallow', label: 'МІЛИНА' },
  { k: 'seaDeep', v: '--map-sea-deep', label: 'ГЛИБИНА' },
  { k: 'lake', v: '--map-lake', label: 'ОЗЕРА' },
  { k: 'coast', v: '--map-coast', label: 'БЕРЕГ' },
  { k: 'river', v: '--map-river', label: 'РІЧКИ' },
];

export function WaterPanel({ water, setWater, reset, changed, dry, setDry }) {
  return (
    <div className="ss-mapgen-pad">
      <Check label="БЕЗ ВОДИ" checked={dry} onChange={setDry} />
      <div className="colors">
        {WATER_KEYS.map((w) => (
          <ColorField key={w.k} label={w.label} value={water[w.k]} onChange={(v) => setWater(w.k, v)} />
        ))}
      </div>
      {changed && (
        <div className="acts">
          <button type="button" className="btn-ghost" onClick={reset}>СКИНУТИ</button>
        </div>
      )}
    </div>
  );
}

// ---------------- ФРАКЦІЇ ----------------

// ---------------- ОФОРМЛЕННЯ ----------------

const CORNERS = [
  { id: 'tl', label: 'ЛІВОРУЧ ЗГОРИ' },
  { id: 'tr', label: 'ПРАВОРУЧ ЗГОРИ' },
  { id: 'bl', label: 'ЛІВОРУЧ ЗНИЗУ' },
  { id: 'br', label: 'ПРАВОРУЧ ЗНИЗУ' },
];

function Pick({ value, options, onChange, label }) {
  return (
    <select className="ss-select sm" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

function Range({ label, value, min, max, onChange }) {
  return (
    <div className="row">
      <span className="lbl">{label}</span>
      <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <span className="num v">{value}</span>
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

export function DecorPanel({ look, setLook, decor: d, setDecor, reset }) {
  const changed = Object.keys(DECOR).some((k) => d[k] !== DECOR[k]);
  const lines = d.grid === 'dots' || d.grid === 'cross';
  const cellLabels = d.grid !== 'tri';
  return (
    <>
      <div className="ss-biome-group">
        <div className="gh">СТИЛЬ</div>
        <div className="ss-mapgen-pad">
          <select className="ss-select sm" value={look} onChange={(e) => setLook(e.target.value)} aria-label="СТИЛЬ">
            {LOOK_GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {LOOKS.filter((s) => s.group === g).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
      <div className="ss-biome-group">
        <div className="gh">БІОМИ</div>
        <div className="ss-mapgen-pad">
          <div className="row">
            <span className="lbl">ЗАЛИВКА</span>
            <Pick label="ЗАЛИВКА" value={d.fill} onChange={(v) => setDecor({ fill: v })} options={[{ id: 'height', label: 'ЗА ВИСОТОЮ' }, { id: 'biome', label: 'ЗА БІОМОМ' }]} />
          </div>
          <div className="row">
            <span className="lbl">ПОЗНАЧЕННЯ</span>
            <Pick label="ПОЗНАЧЕННЯ" value={d.marks} onChange={(v) => setDecor({ marks: v })} options={[{ id: 'symbols', label: 'ЗНАЧКИ' }, { id: 'texture', label: 'ВІЗЕРУНКИ' }, { id: 'none', label: 'БЕЗ ПОЗНАЧЕНЬ' }]} />
          </div>
          {(d.marks === 'symbols' || d.mountains) && (
            <>
              <Range label="РОЗМІР" value={d.size} min={60} max={200} onChange={(v) => setDecor({ size: v })} />
              <Range label="ЩІЛЬНІСТЬ" value={d.density} min={30} max={250} onChange={(v) => setDecor({ density: v })} />
            </>
          )}
          <Check label="ЗНАЧКИ ГІР" checked={d.mountains} onChange={(v) => setDecor({ mountains: v })} />
          <Check label="МЕЖІ БІОМІВ" checked={d.edges} onChange={(v) => setDecor({ edges: v })} />
        </div>
      </div>
      <div className="ss-biome-group">
        <div className="gh">СІТКА</div>
        <div className="ss-mapgen-pad">
          <div className="row">
            <span className="lbl">ТИП</span>
            <Pick label="ТИП" value={d.grid} onChange={(v) => setDecor({ grid: v })} options={GRID_KINDS} />
          </div>
          {d.grid !== 'none' && (
            <>
              <Range label="КЛІТИНОК" value={d.cells} min={4} max={40} onChange={(v) => setDecor({ cells: v })} />
              <Range label="ПРОЗОРІСТЬ" value={100 - d.gridAlpha} min={0} max={95} onChange={(v) => setDecor({ gridAlpha: 100 - v })} />
              {!lines && (
                <div className="row">
                  <span className="lbl">ЛІНІЯ</span>
                  <Pick label="ЛІНІЯ" value={d.gridLine} onChange={(v) => setDecor({ gridLine: v })} options={[{ id: 'solid', label: 'СУЦІЛЬНА' }, { id: 'dashed', label: 'ПУНКТИР' }, { id: 'dotted', label: 'КРАПКИ' }]} />
                </div>
              )}
              <div className="row">
                <span className="lbl">ПІДПИСИ</span>
                <Pick
                  label="ПІДПИСИ"
                  value={!cellLabels && d.gridLabels === 'cell' ? 'edge' : d.gridLabels}
                  onChange={(v) => setDecor({ gridLabels: v })}
                  options={[{ id: 'none', label: 'БЕЗ ПІДПИСІВ' }, { id: 'edge', label: 'ПО КРАЯХ' }, ...(cellLabels ? [{ id: 'cell', label: 'У КЛІТИНКАХ' }] : [])]}
                />
              </div>
            </>
          )}
        </div>
      </div>
      <div className="ss-biome-group">
        <div className="gh">ЕЛЕМЕНТИ МАПИ</div>
        <div className="ss-mapgen-pad">
          <Check label="РАМКА" checked={d.frame} onChange={(v) => setDecor({ frame: v })} />
          <div className="row chk">
            <Check label="НАЗВА" checked={d.title} onChange={(v) => setDecor({ title: v })} />
            <Pick label="НАЗВА" value={d.titlePos} onChange={(v) => setDecor({ titlePos: v })} options={[{ id: 'top', label: 'ЗГОРИ' }, { id: 'bottom', label: 'ЗНИЗУ' }]} />
          </div>
          <div className="row chk">
            <Check label="ЛЕГЕНДА" checked={d.legend} onChange={(v) => setDecor({ legend: v })} />
            <Pick label="ЛЕГЕНДА" value={d.legendPos} onChange={(v) => setDecor({ legendPos: v })} options={CORNERS} />
          </div>
          <div className="row chk">
            <Check label="МАСШТАБ" checked={d.scale} onChange={(v) => setDecor({ scale: v })} />
            <Pick label="МАСШТАБ" value={d.scalePos} onChange={(v) => setDecor({ scalePos: v })} options={CORNERS} />
          </div>
          {d.scale && (
            <div className="row">
              <span className="lbl">ШИРИНА, КМ</span>
              <input
                className="ss-input sm num"
                type="number"
                min={1}
                value={d.km}
                onChange={(e) => setDecor({ km: Math.max(0, Number(e.target.value) || 0) })}
                aria-label="ШИРИНА, КМ"
              />
            </div>
          )}
          <div className="row chk">
            <Check label="КОМПАС" checked={d.compass} onChange={(v) => setDecor({ compass: v })} />
            <Pick label="КОМПАС" value={d.compassPos} onChange={(v) => setDecor({ compassPos: v })} options={CORNERS} />
          </div>
        </div>
      </div>
      {changed && (
        <div className="ss-mapgen-foot">
          <button type="button" className="btn-ghost" onClick={reset}>СКИНУТИ</button>
        </div>
      )}
    </>
  );
}

export function ReliefPanel({
  tool, setTool, maskTool, setMaskTool, brush, setBrush, power, setPower, hasEdits, clear, oldRelief, upgrade,
}) {
  const tools = [
    { id: 'raise', label: 'ПІДНЯТИ' },
    { id: 'lower', label: 'ОПУСТИТИ' },
    { id: 'flatten', label: 'ВИРІВНЯТИ' },
    { id: 'smooth', label: 'ЗГЛАДИТИ' },
  ];
  return (
    <div className="ss-mapgen-pad tools">
      {oldRelief && <button type="button" className="btn-ghost" onClick={upgrade}>ОНОВИТИ РЕЛЬЄФ</button>}
      <div className="ss-seg sm">
        {tools.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? 'on' : ''} onClick={() => setTool(t.id)}>{t.label}</button>
        ))}
      </div>
      <div className="ss-seg sm">
        <button type="button" className={maskTool === 'brush' ? 'on' : ''} onClick={() => setMaskTool('brush')}>ПЕНЗЕЛЬ</button>
        <button type="button" className={maskTool === 'erase' ? 'on' : ''} onClick={() => setMaskTool('erase')}>ГУМКА</button>
      </div>
      <div className="row">
        <span className="lbl">РОЗМІР</span>
        <input type="range" min={8} max={240} step={1} value={brush} onChange={(e) => setBrush(Number(e.target.value))} aria-label="РОЗМІР" />
        <span className="num v">{brush}</span>
      </div>
      <div className="row">
        <span className="lbl">СИЛА</span>
        <input type="range" min={1} max={10} step={1} value={power} onChange={(e) => setPower(Number(e.target.value))} aria-label="СИЛА" />
        <span className="num v">{power}</span>
      </div>
      {hasEdits && <button type="button" className="btn-ghost" onClick={clear}>СКИНУТИ ЗМІНИ ВИСОТ</button>}
    </div>
  );
}

function TerritoryLook({ item, defaults, api }) {
  const st = { ...defaults, ...item.look };
  const set = (patch) => api.setLook(item.id, patch);
  return (
    <div className="ss-biome-ed">
      <div className="row">
        <span className="lbl">ПРОЗОРІСТЬ</span>
        <input type="range" min={0} max={100} step={1} value={100 - st.opacity} onChange={(e) => set({ opacity: 100 - Number(e.target.value) })} aria-label="ПРОЗОРІСТЬ" />
        <span className="num v">{100 - st.opacity}</span>
      </div>
      <div className="row">
        <span className="lbl">ЗАЛИВКА</span>
        <select className="ss-select sm" value={st.fill} onChange={(e) => set({ fill: e.target.value })}>
          {FILL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </div>
      <div className="row">
        <span className="lbl">КОНТУР</span>
        <select className="ss-select sm" value={st.line} onChange={(e) => set({ line: e.target.value })}>
          {LINE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </div>
      <div className="row">
        <span className="lbl">ТОВЩИНА</span>
        <input type="range" min={1} max={10} step={1} value={st.width} onChange={(e) => set({ width: Number(e.target.value) })} aria-label="ТОВЩИНА" />
        <span className="num v">{st.width}</span>
      </div>
      {item.look && (
        <div className="acts">
          <button type="button" className="btn-ghost" onClick={() => api.resetLook(item.id)}>СКИНУТИ</button>
        </div>
      )}
    </div>
  );
}

// Фракції й зони — однакові шари територій; різняться типовим виглядом і підписом кнопки.
export function FactionsPanel({ factions, active, setActive, tool, setTool, erase, setErase, brush, setBrush, api, defaults, addLabel }) {
  const [lookOpen, setLookOpen] = useState(null);
  return (
    <>
      <div className="ss-mapgen-pad tools">
        <div className="ss-seg sm">
          <button type="button" className={tool === 'brush' ? 'on' : ''} onClick={() => setTool('brush')}>ПЕНЗЕЛЬ</button>
          <button type="button" className={tool === 'lasso' ? 'on' : ''} onClick={() => setTool('lasso')}>ЛАСО</button>
          <button type="button" className={tool === 'poly' ? 'on' : ''} onClick={() => setTool('poly')}>ПОЛІГОН</button>
        </div>
        <div className="ss-seg sm">
          <button type="button" className={!erase ? 'on' : ''} onClick={() => setErase(false)}>ДОДАТИ</button>
          <button type="button" className={erase ? 'on' : ''} onClick={() => setErase(true)}>СТЕРТИ</button>
        </div>
        {tool === 'brush' && (
          <div className="row">
            <span className="lbl">РОЗМІР</span>
            <input type="range" min={8} max={160} step={1} value={brush} onChange={(e) => setBrush(Number(e.target.value))} aria-label="РОЗМІР" />
            <span className="num v">{brush}</span>
          </div>
        )}
      </div>
      <div className="ss-faction-list">
        {factions.map((f) => (
          <div key={f.id}>
            <div className={`ss-faction${active === f.id && !erase ? ' on' : ''}`}>
              <input type="color" value={f.color} onChange={(e) => api.update(f.id, { color: e.target.value })} aria-label={f.name} />
              <input
                className="ss-input sm"
                value={f.name}
                autoFocus={!f.name && f.id === active}
                onFocus={() => { setActive(f.id); setErase(false); }}
                onChange={(e) => api.update(f.id, { name: e.target.value })}
                aria-label="НАЗВА"
              />
              <div className="acts">
                <button type="button" className={active === f.id && !erase ? 'btn' : 'btn-ghost'} onClick={() => { setActive(f.id); setErase(false); }}>МАЛЮВАТИ</button>
                <button type="button" className={lookOpen === f.id ? 'btn' : 'btn-ghost'} onClick={() => setLookOpen(lookOpen === f.id ? null : f.id)}>ВИГЛЯД</button>
                <button type="button" className="btn-danger" onClick={() => api.remove(f)}>ВИДАЛИТИ</button>
              </div>
            </div>
            {lookOpen === f.id && <TerritoryLook item={f} defaults={defaults} api={api} />}
          </div>
        ))}
      </div>
      <div className="ss-mapgen-foot">
        <button type="button" className="btn-ghost" onClick={api.add}>{addLabel}</button>
      </div>
    </>
  );
}

// ---------------- ПОЗНАЧКИ ----------------

export function LabelsPanel({ labels, kind, setKind, selected, setSelected, api }) {
  const sel = labels.find((l) => l.id === selected);
  const nameRef = useRef(null);
  // Нова позначка — одразу фокус у НАЗВА, щоб можна було друкувати після кліку по мапі.
  useLayoutEffect(() => {
    if (sel && !sel.name) nameRef.current?.focus();
  }, [sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const kindLabel = (id) => LABEL_KINDS.find((k) => k.id === id)?.label || id;
  return (
    <>
      <div className="ss-mapgen-pad">
        <div className="row">
          <span className="lbl">НОВА</span>
          <select className="ss-select sm" value={kind} onChange={(e) => setKind(e.target.value)}>
            {LABEL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </div>
      </div>
      {sel && (
        <div className="ss-biome-ed">
          <div className="row">
            <span className="lbl">НАЗВА</span>
            <input ref={nameRef} className="ss-input sm" value={sel.name} onChange={(e) => api.update(sel.id, { name: e.target.value })} />
          </div>
          <div className="row">
            <span className="lbl">ПІДПИС</span>
            <input className="ss-input sm" value={sel.sub || ''} onChange={(e) => api.update(sel.id, { sub: e.target.value })} />
          </div>
          <div className="row">
            <span className="lbl">ТИП</span>
            <select className="ss-select sm" value={sel.kind} onChange={(e) => api.update(sel.id, { kind: e.target.value })}>
              {LABEL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </div>
          {(sel.kind === 'region' || sel.kind === 'water') && (
            <div className="row">
              <span className="lbl">КУТ</span>
              <input type="range" min={-90} max={90} step={1} value={sel.angle || 0} onChange={(e) => api.update(sel.id, { angle: Number(e.target.value) })} aria-label="КУТ" />
              <span className="num v">{sel.angle || 0}</span>
            </div>
          )}
          <div className="acts">
            <button type="button" className="btn-danger" onClick={() => api.remove(sel.id)}>ВИДАЛИТИ</button>
          </div>
        </div>
      )}
      <div className="ss-label-list">
        {labels.map((l) => (
          <button key={l.id} type="button" className={`it${l.id === selected ? ' on' : ''}`} onClick={() => setSelected(l.id)}>
            <span className="k">{kindLabel(l.kind)}</span>
            <span className="n">{l.name || '—'}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ---------------- збережені мапи ----------------

const pad = (n) => String(n).padStart(2, '0');
function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MapsBar({
  title, setTitle, mapId, saving, savedAt, onSave, onNew, onDelete, maps, listOpen, setListOpen, onOpen,
  presets, presetsOpen, setPresetsOpen, presetName, setPresetName, onSavePreset, onApplyPreset, onDeletePreset,
}) {
  return (
    <div className="ss-mapbar">
      <div className="row">
        <span className="lbl">МАПА</span>
        <input className="ss-input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="НАЗВА МАПИ" />
        {mapId ? <SyncBadge saving={saving} at={savedAt} /> : <button type="button" className="btn" onClick={onSave} disabled={saving}>ЗБЕРЕГТИ</button>}
        <button type="button" className={listOpen ? 'btn' : 'btn-ghost'} onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen}>
          ЗБЕРЕЖЕНІ · {maps.length}
        </button>
        {presets && (
          <button type="button" className={presetsOpen ? 'btn' : 'btn-ghost'} onClick={() => setPresetsOpen(!presetsOpen)} aria-expanded={presetsOpen}>
            ПРЕСЕТИ · {presets.length}
          </button>
        )}
        <button type="button" className="btn-ghost" onClick={onNew}>НОВА</button>
        {mapId && <button type="button" className="btn-danger" onClick={onDelete}>ВИДАЛИТИ</button>}
      </div>
      {listOpen && (
        <div className="ss-maplist">
          {maps.map((m) => (
            <button key={m.id} type="button" className={`card${m.id === mapId ? ' on' : ''}`} onClick={() => onOpen(m.id)}>
              {m.preview ? <img src={m.preview} alt="" /> : <span className="ph" />}
              <span className="t">{m.title}</span>
              <span className="d num">{when(m.updatedAt)}</span>
            </button>
          ))}
        </div>
      )}
      {presets && presetsOpen && (
        <>
          <form className="row" onSubmit={(e) => { e.preventDefault(); onSavePreset(); }}>
            <span className="lbl">ПРЕСЕТ</span>
            <input className="ss-input" value={presetName} onChange={(e) => setPresetName(e.target.value)} aria-label="НАЗВА ПРЕСЕТУ" />
            <button type="submit" className="btn">ЗБЕРЕГТИ ПРЕСЕТ</button>
          </form>
          <div className="ss-maplist">
            {presets.map((p) => (
              <div key={p.id} className="card preset">
                <button type="button" className="open" onClick={() => onApplyPreset(p.id)}>
                  {p.preview ? <img src={p.preview} alt="" /> : <span className="ph" />}
                  <span className="t">{p.title}</span>
                  <span className="d num">{when(p.updatedAt)}</span>
                </button>
                <button type="button" className="btn-danger sm" onClick={() => onDeletePreset(p)}>ВИДАЛИТИ</button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
