// Спільне для foundry-sync (ГМ, ключ синхронізації) і foundry-hub (гравець, сесія апки):
// пілоти у формі, яку бачить модуль Foundry, файл COMP/CON меха і звіт зв'язків мехів.

import { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { importCloudArt } from './compconArt.ts';
import { byCode, cloudVersions, SHARE_CODE } from './compconCloud.ts';

export function num(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export const itemsKey = (m: any) => (Array.isArray(m.items) ? 'items' : 'limited');
export const itemsOf = (m: any) => m[itemsKey(m)] || [];

export type Art = Map<string, { id: string; path: string }>;

function toSyncMech(m: any, art: Art, pilotId: string, profiles: Map<string, number>) {
  const a = art.get(`${pilotId}:mech:${m.id}`);
  return {
    id: String(m.id),
    name: m.name || '',
    frame: m.frame || '',
    hpCurrent: num(m.hpCurrent),
    hpMax: num(m.hpMax),
    repairCurrent: num(m.repairCurrent),
    repairMax: num(m.repairMax),
    structureFilled: num(m.structureFilled),
    reactorFilled: num(m.reactorFilled),
    overcharge: num(m.overcharge),
    corePower: m.corePower !== false,
    // Лімітна зброя й системи. Новіша форма — mech.items (уся зброя й системи, лімітні мають
    // max), старіша — mech.limited; рядки, які ще не пересохранялись з апки, мають саме її.
    limited: itemsOf(m).filter((l: any) => l.max != null)
      .map((l: any) => ({ name: l.name || '', current: num(l.current), max: num(l.max) })),
    // Уся зброя й системи — для позначки «знищено» (зіставлення за назвою).
    items: itemsOf(m).map((l: any) => ({ name: l.name || '', destroyed: !!l.destroyed })),
    art: a?.path || null,
    artId: a?.id || null,
    // Є файл COMP/CON — з нього модуль може створити актора.
    hasProfile: profiles.has(`${pilotId}:${m.id}`),
    // Версія білду — час файлу COMP/CON (мс); модуль порівнює її з прапорцем build актора.
    build: profiles.get(`${pilotId}:${m.id}`) || 0,
  };
}

// Адреса апки (той самий секрет, що й для кнопок у Discord) — для кнопки МАГАЗИН у Foundry.
const APP_URL = (Deno.env.get('APP_URL') || '').replace(/\/+$/, '');

// Каталог магазину (shop_items, shop_settings) — для капу PR і назв страхових полісів.
type Shop = { items: Map<string, any>; capBase: number };

export const loadShopItems = (db: SupabaseClient) => db.from('shop_items').select('key, kind, title, params, updated_at');
export const loadShopSettings = (db: SupabaseClient) => db.from('shop_settings').select('pr_cap_base, updated_at').maybeSingle();

function shopOf(items: any[], settings: any): Shop {
  return { items: new Map(items.map((it) => [it.key, it])), capBase: num(settings?.pr_cap_base) || 100 };
}

// Кап PR — як private.pr_cap() і prCapFor() в апці: «Трастовий фонд» (buffer) піднімає його
// до свого cap.
function prCapOf(s: any, shop: Shop) {
  if (num(s.hangar?.owned?.buffer) >= 1) return num(shop.items.get('buffer')?.params?.cap) || 200;
  return shop.capBase;
}

// Куплені й ще не використані поліси — назвами з каталогу; з «Страховим фондом
// покращення» (insure2) пакет із upgraded показується під новою назвою, як insurancePack() в апці.
function policiesOf(s: any, shop: Shop) {
  const owned = s.hangar?.owned || {};
  return Object.keys(s.hangar?.policies || {})
    .filter((k) => s.hangar.policies[k])
    .map((k) => {
      const it = shop.items.get(k);
      if (!it) return k;
      return (owned.insure2 && it.params?.upgraded?.title) || it.title;
    });
}

function toSyncPilot(p: any, nicks: Map<string, string>, art: Art, profiles: Map<string, number>, shop: Shop) {
  const s = p.state || {};
  const portrait = art.get(`${p.id}:portrait`);
  return {
    id: p.id,
    // Акаунт апки власника — модуль за ним знаходить користувача Foundry (прапорець appUserId)
    // і робить його власником акторів.
    userId: p.user_id,
    name: p.name,
    callsign: p.callsign,
    player: nicks.get(p.user_id) || '',
    status: s.status || 'active',
    ll: s.ll ?? 2,
    hpCurrent: num(s.hp?.current),
    hpMax: num(s.hp?.max),
    stress: num(s.stress),
    stressMax: num(s.stressMax ?? 8),
    // Лише для показу в чаркуші пілота у Foundry, назад не синхронізуються.
    mana: num(s.mana?.balance),
    pr: num(s.pr),
    prCap: prCapOf(s, shop),
    // Поліси показуються лише зі «Страховим фондом» (insure) — без нього вкладки страховки немає.
    insured: num(s.hangar?.owned?.insure) >= 1,
    policies: policiesOf(s, shop),
    shopUrl: APP_URL ? `${APP_URL}/pilots/${p.id}?shop=repair` : null,
    // Прив'язка до COMP/CON за share code — як ccStatus() в апці (client/src/pilot/compconLink.js).
    ccActive: !!(s.compcon?.code && !s.compcon?.error && s.compcon?.version),
    // Є share code — модуль показує кнопку «Синхронізувати з COMP/CON».
    ccLinked: !!s.compcon?.code,
    // Код і прийнята версія — модуль порівнює її з версією в COMP/CON (дія compconCheck).
    ccCode: String(s.compcon?.code || ''),
    ccVersion: Number(s.compcon?.version) || 0,
    bondXp: num(s.bond?.xp),
    bondChecks: Array.from({ length: 5 }, (_, i) => !!s.bond?.checks?.[i]),
    bondPick: num(s.bond?.pick),
    minorIdeals: Array.isArray(s.bond?.minorIdeals) ? s.bond.minorIdeals : [],
    portrait: portrait?.path || null,
    portraitId: portrait?.id || null,
    mechs: (s.mechs || []).map((m: any) => toSyncMech(m, art, p.id, profiles)),
    updatedAt: p.updated_at,
  };
}

export const loadArts = (db: SupabaseClient) =>
  db.from('art_uploads').select('id, pilot_id, kind, mech_id, foundry_path')
    .is('deleted_at', null).not('foundry_path', 'is', null);

// Сирі рядки для pull: пілоти (усі або лише власника userId), ніки, арти, файли COMP/CON,
// магазин. foundry-sync рахує з них ще й відбиток.
export async function loadPull(db: SupabaseClient, userId?: string) {
  let pilotsQ = db.from('pilots').select('id, user_id, name, callsign, state, updated_at');
  if (userId) pilotsQ = pilotsQ.eq('user_id', userId);
  const [{ data: pilots, error }, { data: users }, { data: arts }, { data: cc }, { data: items }, { data: settings }] = await Promise.all([
    pilotsQ,
    db.from('profiles').select('id, nick'),
    loadArts(db),
    db.from('pilot_compcon').select('pilot_id, mech_id, updated_at'),
    loadShopItems(db),
    loadShopSettings(db),
  ]);
  if (error) throw new Error(error.message);
  return { pilots: pilots || [], users: users || [], arts: arts || [], cc: cc || [], items: items || [], settings };
}

export function toSyncPilots(raw: Awaited<ReturnType<typeof loadPull>>) {
  const nicks = new Map(raw.users.map((r: any) => [r.id, r.nick]));
  const art: Art = new Map();
  for (const a of raw.arts) {
    art.set(a.kind === 'portrait' ? `${a.pilot_id}:portrait` : `${a.pilot_id}:mech:${a.mech_id}`, { id: a.id, path: a.foundry_path });
  }
  const profiles = new Map(raw.cc.map((r: any) => [`${r.pilot_id}:${r.mech_id}`, Date.parse(r.updated_at) || 0]));
  const shop = shopOf(raw.items, raw.settings);
  return raw.pilots.map((p: any) => toSyncPilot(p, nicks, art, profiles, shop));
}

// Файл COMP/CON для цього меха (pilot_compcon), з якого модуль створює актора-пілота й меха
// імпортом системи Lancer.
export async function loadProfile(db: SupabaseClient, pilotId: string, mechId: string) {
  const { data, error } = await db.from('pilot_compcon').select('data')
    .eq('pilot_id', pilotId).eq('mech_id', String(mechId)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { error: 'Для цього меха немає файлу COMP/CON — гравцю треба завантажити його в апці.' };
  return { data: data.data };
}

// Звіт зв'язків мехів світу Foundry → foundry_mech_links. Без onlyPilots — замінює весь список
// світу (ГМ бачить усіх акторів); з onlyPilots — лише рядки цих пілотів (звіт гравця про своїх).
export async function saveLinks(db: SupabaseClient, world: string, list: any[], onlyPilots?: string[]) {
  if (!world) return { error: 'world обов\'язковий' };
  const seen = new Date().toISOString();
  const allowed = onlyPilots ? new Set(onlyPilots) : null;
  const rows = new Map<string, any>();
  for (const l of list) {
    const pilotId = String(l?.pilotId || '');
    const mechId = String(l?.mechId || '');
    if (!pilotId || !mechId || (allowed && !allowed.has(pilotId))) continue;
    rows.set(`${pilotId}:${mechId}`, {
      world, pilot_id: pilotId, mech_id: mechId, actor_name: String(l?.actor || '').slice(0, 200), seen_at: seen,
      // Версія білду актора (мс) — для статусу «зміна потребує підтвердження» в апці.
      build: Number.isFinite(Number(l?.build)) && l?.build != null ? Math.round(Number(l.build)) : null,
    });
  }
  // Зв'язки до пілотів, яких уже немає, відкидає FK — тому пілоти перевіряються заздалегідь.
  const ids = [...new Set([...rows.values()].map((r) => r.pilot_id))];
  const { data: alive, error: e1 } = ids.length
    ? await db.from('pilots').select('id').in('id', ids)
    : { data: [], error: null };
  if (e1) throw new Error(e1.message);
  const ok = new Set((alive || []).map((p: any) => p.id));
  const fresh = [...rows.values()].filter((r) => ok.has(r.pilot_id));

  let del = db.from('foundry_mech_links').delete().eq('world', world);
  if (onlyPilots) {
    if (!onlyPilots.length) return { ok: true, count: 0 };
    del = del.in('pilot_id', onlyPilots);
  }
  const { error: e2 } = await del;
  if (e2) throw new Error(e2.message);
  if (fresh.length) {
    let { error: e3 } = await db.from('foundry_mech_links').insert(fresh);
    // Колонки build ще немає (міграція 20261017c не застосована) — зв'язки без версії.
    if (e3 && /build/.test(e3.message)) {
      ({ error: e3 } = await db.from('foundry_mech_links').insert(fresh.map(({ build: _b, ...r }) => r)));
    }
    if (e3) throw new Error(e3.message);
  }
  return { ok: true, count: fresh.length };
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}
// Той самий формат, що й logEntry у клієнті (дд.мм.рррр гг:хх:сс), за київським часом.
export function nowTs() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Kyiv' }));
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ----- Нова версія з COMP/CON, прийнята в модулі Foundry (docs/foundry-sync.md) -----
//
// Модуль рахує прийняття тим самим кодом апки (compcon-core.js), що й кнопка в профілі; сюди
// приходить готовий результат. compcon — пілот з хмари і те, з чого модуль рахує: мехи пілота,
// прив'язка, куплені слоти ангару. compconAccept — запис, лише якщо пілота за цей час ніхто не
// змінив (updated_at), з позначкою compconSyncAt: відкритий профіль в апці вливає мехи й
// прив'язку в стан у пам'яті (mergeFoundryState), а не затирає їх автозбереженням.

export async function loadCompcon(db: SupabaseClient, pilotId: string, byCode: (code: string) => Promise<any>) {
  const { data: row, error } = await db.from('pilots').select('callsign, state, updated_at').eq('id', pilotId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return { error: 'пілота не знайдено' };
  const s = row.state || {};
  const code = String(s.compcon?.code || '');
  if (!code) return { error: 'У пілота немає share code COMP/CON — його задають у профілі пілота в апці.' };
  const cloud = await byCode(code);
  if (!cloud) return { error: NO_CODE };
  return {
    cloud,
    updatedAt: row.updated_at,
    pilot: { callsign: row.callsign, ll: s.ll ?? 2, mechs: s.mechs || [], compcon: s.compcon || {}, owned: s.hangar?.owned || {} },
  };
}

const NO_CODE = 'Такого коду в COMP/CON немає.';

// Чи змінився білд за кодом: прийнята в апці версія і версія в COMP/CON для кожного пілота.
// Без updated і error — COMP/CON не відповів. ids — лише ці пілоти.
export async function checkCompcon(db: SupabaseClient, ids?: string[]) {
  let q = db.from('pilots').select('id, compcon:state->compcon');
  if (ids) q = q.in('id', ids);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = (data || []).map((r: any) => ({ id: r.id, code: String(r.compcon?.code || ''), version: Number(r.compcon?.version) || 0 }));
  const versions = await cloudVersions(rows.map((r) => r.code));
  return {
    checks: Object.fromEntries(rows.map(({ id, code, version }) => {
      const v = versions.get(code);
      return [id, { code, version, ...(v === undefined ? {} : v === null ? { error: NO_CODE } : { updated: v, error: '' }) }];
    })),
  };
}

// Share code, вписаний у чаркуші пілота у Foundry → прив'язка пілота в апці. Новий код ще не
// прийнято (version 0): білд приходить кнопкою синхронізації. Порожній код — відв'язати.
export async function setCompconCode(db: SupabaseClient, pilotId: string, raw: unknown) {
  const code = String(raw ?? '').trim().toUpperCase();
  if (code && !SHARE_CODE.test(code)) return { error: 'Share code — 12 латинських літер і цифр.' };
  const cloud = code ? await byCode(code) : null;
  if (code && !cloud) return { error: NO_CODE };
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: row, error } = await db.from('pilots').select('state, updated_at').eq('id', pilotId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { error: 'пілота не знайдено' };
    const s = row.state || {};
    const same = String(s.compcon?.code || '') === code;
    const version = same ? Number(s.compcon?.version) || 0 : 0;
    const check = { code, version, updated: cloud?.updated || 0, error: '' };
    if (same && !s.compcon?.error) return { ok: true, check };
    const now = new Date().toISOString();
    const compcon = same
      ? { ...s.compcon, checkedAt: now, error: '' }
      : { code, version: 0, acceptedAt: '', level: null, checkedAt: code ? now : '', error: '' };
    const next = {
      ...s,
      compcon,
      ...(same ? {} : { actionLog: [{ ts: nowTs(), msg: `Foundry: share code COMP/CON — ${code || '—'}` }, ...(s.actionLog || [])].slice(0, 300) }),
      // Відкритий профіль в апці вливає прив'язку, а не затирає її автозбереженням.
      compconSyncAt: now,
    };
    const { data: saved, error: upErr } = await db.from('pilots').update({ state: next })
      .eq('id', pilotId).eq('updated_at', row.updated_at).select('updated_at');
    if (upErr) throw new Error(upErr.message);
    if (saved?.length) return { ok: true, check };
  }
  return { error: 'пілота саме змінюють — спробуйте ще раз.' };
}

const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);

export async function acceptCompcon(db: SupabaseClient, pilotId: string, b: any) {
  const mechs = Array.isArray(b?.mechs) ? b.mechs : null;
  const profiles = Array.isArray(b?.profiles) ? b.profiles : [];
  if (!b?.updatedAt || !mechs || mechs.length > 10 || !mechs.every((m: any) => isObj(m) && m.id != null && m.name)) {
    return { error: 'Некоректні дані прийняття.' };
  }
  const ids = new Set(mechs.map((m: any) => String(m.id)));
  if (profiles.length > 10 || !profiles.every((p: any) => isObj(p) && ids.has(String(p.mechId)) && isObj(p.data))) {
    return { error: 'Некоректні файли мехів.' };
  }
  const code = String(b.code || '');
  const version = Number(b.version);
  if (!code || !Number.isFinite(version)) return { error: 'Некоректна версія COMP/CON.' };

  const { data: row, error } = await db.from('pilots').select('state, updated_at').eq('id', pilotId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return { error: 'пілота не знайдено' };
  if (new Date(row.updated_at).getTime() !== new Date(b.updatedAt).getTime()) return { conflict: true };

  const s = row.state || {};
  const now = new Date().toISOString();
  const msgs = [
    `COMP/CON («${String(b.callsign || '').slice(0, 80)}»): ${String(b.what || 'мехи не змінено').slice(0, 500)}`,
    `COMP/CON: прийнято версію «${String(b.name || code).slice(0, 80)}»`,
  ];
  const next = {
    ...s,
    mechs,
    compcon: { ...(s.compcon || {}), code, version, acceptedAt: now, level: b.level ?? null, checkedAt: now, error: '' },
    actionLog: [...msgs.reverse().map((msg) => ({ ts: nowTs(), msg: `Foundry: ${msg}` })), ...(s.actionLog || [])].slice(0, 300),
    compconSyncAt: now,
  };
  const { data: saved, error: upErr } = await db.from('pilots').update({ state: next })
    .eq('id', pilotId).eq('updated_at', row.updated_at).select('updated_at');
  if (upErr) throw new Error(upErr.message);
  if (!saved?.length) return { conflict: true };

  if (profiles.length) {
    const rows = profiles.map((p: any) => ({ pilot_id: pilotId, mech_id: String(p.mechId), data: p.data, updated_at: now }));
    const { error: e2 } = await db.from('pilot_compcon').upsert(rows, { onConflict: 'pilot_id,mech_id' });
    if (e2) return { ok: true, updatedAt: saved[0].updated_at, error: `файли для Foundry не збережено: ${e2.message}` };
  }
  // Арти з хмари COMP/CON — лише туди, де в апці арту ще немає. Збій не скасовує прийняття.
  const art = await importCloudArt(db, pilotId, profiles).catch((err) => ({ added: 0, errors: [String(err)] }));
  return { ok: true, updatedAt: saved[0].updated_at, art: art.added, ...(art.errors.length ? { error: art.errors.join('; ') } : {}) };
}

// Тимчасові посилання на арти з апки (art_uploads.id → url) — хаб модуля показує портрети й арти
// мехів і там, де файл ще не лежить у Data цього сервера Foundry (його кладе лише цикл ГМа і лише
// для зв'язаних акторів). onlyPilots — лише арти цих пілотів (хаб гравця).
export async function artUrls(db: SupabaseClient, ids: string[], onlyPilots?: string[]) {
  const list = [...new Set(ids.map(String).filter(Boolean))].slice(0, 200);
  if (!list.length) return { urls: {} };
  let q = db.from('art_uploads').select('id, pilot_id, storage_path').in('id', list).is('deleted_at', null);
  if (onlyPilots) q = q.in('pilot_id', onlyPilots.length ? onlyPilots : ['']);
  const { data: rows, error } = await q;
  if (error) throw new Error(error.message);
  if (!rows?.length) return { urls: {} };
  const { data, error: signErr } = await db.storage.from('pilot-art').createSignedUrls(rows.map((r: any) => r.storage_path), 3600);
  if (signErr) throw new Error(signErr.message);
  const byPath = new Map((data || []).map((d: any) => [d.path, d.signedUrl]));
  return { urls: Object.fromEntries(rows.map((r: any) => [r.id, byPath.get(r.storage_path)]).filter(([, u]) => u)) };
}
