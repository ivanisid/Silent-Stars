// Чиста логіка синхронізації — без звертань до Foundry, тож її можна перевірити в node
// (foundry-module/silent-stars-sync/scripts/sync.test.mjs).
//
// Двосторонні поля зводяться трьохстороннім злиттям: A — значення в апці, F — у Foundry,
// B — «база», останнє значення, на якому обидві сторони зійшлися (лежить у прапорці
// актора). Змінилась лише одна сторона — її значення йде в іншу. Змінились обидві — бере
// гору новіша зміна (updated_at пілота проти часу зміни актора/предмета). Бази ще немає
// (актора щойно зв'язали) — бере гору апка.
//
// Усі двосторонні поля порівнюються в одиницях Foundry, крім структури й реактора: там
// одиниця — кількість втрачених клітинок, як у апці, бо максимум у Foundry залежить від
// фрейма, а в апці завжди 4.

export const MODULE = 'silent-stars-sync';
export const APP_BOXES = 4;
export const BOND_CYCLE = 8; // XP бонду на одну силу

export function get(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const int = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const norm = (s) => String(s || '').trim().toLowerCase();

// ----- Опис полів -----
// app(x)          — значення з даних апки (pilot чи mech з pull) у спільних одиницях
// foundry(doc)    — значення з актора/предмета у спільних одиницях
// toFoundry(v, doc) — { шлях: значення } для doc.update
// toApp(v)        — частина патча для push (в одиницях апки)

export const PILOT_FIELDS = {
  hp: {
    app: (p) => int(p.hpCurrent),
    foundry: (a) => int(get(a, 'system.hp.value')),
    toFoundry: (v) => ({ 'system.hp.value': v }),
    toApp: (v) => ({ hpCurrent: v }),
  },
  stress: {
    app: (p) => int(p.stress),
    foundry: (a) => int(get(a, 'system.bond_state.stress.value')),
    toFoundry: (v) => ({ 'system.bond_state.stress.value': v }),
    toApp: (v) => ({ stress: v }),
  },
  // Bond XP. В апці XP загальний (кожні 8 — сила бонду), у Foundry — 0…8 у поточному циклі.
  // Спільна одиниця — позиція в циклі; 8 у Foundry закриває цикл в апці, як TALLY XP.
  bondXp: {
    app: (p) => int(p.bondXp) % BOND_CYCLE,
    foundry: (a) => clamp(int(get(a, 'system.bond_state.xp.value')), 0, BOND_CYCLE),
    toFoundry: (v) => ({ 'system.bond_state.xp.value': v }),
    toApp: (v, p) => ({ bondXp: Math.floor(int(p.bondXp) / BOND_CYCLE) * BOND_CYCLE + v }),
  },
  // Галочки трьох major ideals — одним полем (бітова маска): у Foundry це один масив, і
  // окремі поля перезаписували б зміни одне одного.
  bondMajors: {
    app: (p) => [0, 1, 2].reduce((m, i) => m | (p.bondChecks?.[i] ? 1 << i : 0), 0),
    foundry: (a) => [0, 1, 2].reduce((m, i) => m | (get(a, 'system.bond_state.xp_checklist.major_ideals')?.[i] ? 1 << i : 0), 0),
    toFoundry: (v) => ({ 'system.bond_state.xp_checklist.major_ideals': [0, 1, 2].map((i) => !!(v & (1 << i))) }),
    toApp: (v) => ({ bondMajors: [0, 1, 2].map((i) => !!(v & (1 << i))) }),
  },
  bondMinor: {
    app: (p) => (p.bondChecks?.[3] ? 1 : 0),
    foundry: (a) => (get(a, 'system.bond_state.xp_checklist.minor_ideal') ? 1 : 0),
    toFoundry: (v) => ({ 'system.bond_state.xp_checklist.minor_ideal': !!v }),
    toApp: (v) => ({ bondMinor: !!v }),
  },
  // Обраний мінорний ідеал: в апці — номер у списку бонду, у Foundry — текст. Текст, якого
  // немає в списку апки, в апку не йде.
  bondMinorIdeal: {
    app: (p) => String(p.minorIdeals?.[int(p.bondPick)] ?? ''),
    foundry: (a) => String(get(a, 'system.bond_state.minor_ideal') ?? ''),
    toFoundry: (v) => ({ 'system.bond_state.minor_ideal': v }),
    toApp: (v, p) => {
      const i = (p.minorIdeals || []).indexOf(v);
      return i >= 0 ? { bondPick: i } : {};
    },
  },
};

const lost = (doc, path) => {
  const max = int(get(doc, `${path}.max`));
  return clamp(max - int(get(doc, `${path}.value`)), 0, max);
};

export const MECH_FIELDS = {
  hp: {
    app: (m) => int(m.hpCurrent),
    foundry: (a) => int(get(a, 'system.hp.value')),
    toFoundry: (v) => ({ 'system.hp.value': v }),
    toApp: (v) => ({ hpCurrent: v }),
  },
  repairs: {
    app: (m) => int(m.repairCurrent),
    foundry: (a) => int(get(a, 'system.repairs.value')),
    toFoundry: (v) => ({ 'system.repairs.value': v }),
    toApp: (v) => ({ repairCurrent: v }),
  },
  structure: {
    app: (m) => clamp(int(m.structureFilled), 0, APP_BOXES),
    foundry: (a) => clamp(lost(a, 'system.structure'), 0, APP_BOXES),
    toFoundry: (v, a) => {
      const max = int(get(a, 'system.structure.max'));
      return { 'system.structure.value': clamp(max - v, 0, max) };
    },
    toApp: (v) => ({ structureFilled: v }),
  },
  reactor: {
    app: (m) => clamp(int(m.reactorFilled), 0, APP_BOXES),
    foundry: (a) => clamp(lost(a, 'system.stress'), 0, APP_BOXES),
    toFoundry: (v, a) => {
      const max = int(get(a, 'system.stress.max'));
      return { 'system.stress.value': clamp(max - v, 0, max) };
    },
    toApp: (v) => ({ reactorFilled: v }),
  },
  overcharge: {
    app: (m) => clamp(int(m.overcharge), 0, 3),
    foundry: (a) => clamp(int(get(a, 'system.overcharge')), 0, 3),
    toFoundry: (v) => ({ 'system.overcharge': v }),
    toApp: (v) => ({ overcharge: v }),
  },
  core: {
    app: (m) => (m.corePower === false ? 0 : 1),
    foundry: (a) => (int(get(a, 'system.core_energy')) > 0 ? 1 : 0),
    toFoundry: (v) => ({ 'system.core_energy': v }),
    toApp: (v) => ({ corePower: v === 1 }),
  },
};

// ----- Параметри наших власних оновлень -----

// Позначка «це оновлення зробив модуль — не реагувати на нього» (перевіряють хуки). Кожен виклик
// Foundry отримує СВІЖИЙ об'єкт: updateEmbeddedDocuments і updateDocuments дописують у переданий
// об'єкт parent, pack, updates, action та інше, тож спільна константа несла б у наступні виклики
// чужий parent і список оновлень з попереднього. (Це захисний захід: причину помилки «Actor is
// not a valid embedded Document within the Actor Document» ним не підтверджено.)
export const syncOption = () => ({ [MODULE]: true });

// ----- Актор у процесі створення -----

// Створювати акторів може будь-який ГМ, а цикл синхронізації працює в браузері активного ГМа —
// іншого, ніж той, що створює. Тому позначка «створюється» лежить на самому акторі-пілоті
// (flags.<модуль>.creating = час початку), і цикл не чіпає ні його, ні його мехів, доки імпорт
// не завершиться. Якщо браузер, що створює, закрили посеред імпорту, позначка протухає сама.
export const CREATING_TTL = 5 * 60 * 1000;

export function isFreshCreating(value, now = Date.now()) {
  const t = Number(value);
  return t > 0 && now - t >= -CREATING_TTL && now - t < CREATING_TTL;
}

// ----- Холості цикли: ping замість повного pull -----

// Скільки циклів поспіль можна пропустити, перш ніж зробити повний pull попри збіг
// відбитка: страховка на випадок зміни актора, про яку не повідомив жоден хук.
export const MAX_IDLE_SKIPS = 10;

// Рішення для циклу таймера: 'skip' — у апці нічого не змінилось і в нас нема невиконаної
// роботи, 'full' — робимо повний pull. Зміни у Foundry (хуки) і кнопка «Синхронізувати
// зараз» сюди не йдуть — вони завжди повні.
//   last — відбиток останнього повного pull (null — його ще не було або він невдалий),
//   fp — відбиток зараз (null — ping не вдався), skips — скільки циклів уже пропущено,
//   needFull — минулий повний цикл лишив роботу (помилки, відкладені push).
export function idleDecision({ last, fp, skips, needFull }) {
  if (!last || !fp || needFull) return 'full';
  if (skips >= MAX_IDLE_SKIPS) return 'full';
  return fp === last ? 'skip' : 'full';
}

// Звіт про зв'язки мехів (дія links): коли список змінився, а без змін — раз на
// LINKS_REFRESH_MS, щоб апка бачила, що зв'язок досі живий.
export const LINKS_REFRESH_MS = 30 * 60 * 1000;

export function linksKey(list) {
  return list.map((l) => `${l.pilotId}:${l.mechId}:${l.actor}:${l.build ?? ''}`).sort().join('|');
}

export function linksDecision({ lastKey, key, lastAt, now }) {
  if (lastKey !== key) return true;
  return !lastAt || now - lastAt >= LINKS_REFRESH_MS;
}

// ----- Злиття одного поля -----

export function decide(A, F, B, appTime, foundryTime) {
  if (A === F) return { winner: 'same', value: A };
  if (B === undefined) return { winner: 'app', value: A };
  if (F === B) return { winner: 'app', value: A };
  if (A === B) return { winner: 'foundry', value: F };
  // Обидві сторони змінились, кожна по-своєму.
  return foundryTime > appTime ? { winner: 'foundry', value: F, conflict: true } : { winner: 'app', value: A, conflict: true };
}

const timeOf = (doc) => int(get(doc, '_stats.modifiedTime'));

// Зводить набір полів кількох документів, які відповідають одному запису апки. Так буває
// з пілотом: другий профіль (інші таланти, скіли, ліцензії, свій мех) — окремий актор,
// а ХП і стрес у пілота одні. Для одного документа це те саме, що decide().
//
// Змінені у Foundry — документи, у яких є база і значення від неї відійшло. Серед них
// бере гору найновіший; інший змінений документ з іншим значенням — конфлікт, його
// зміна губиться (і потрапляє в conflicts). Решта документів групи одразу отримують
// значення, що перемогло, а не чекають наступного циклу.
//
// Повертає (масиви — у порядку docs):
//   updates — оновлення для doc.update (значення + нова база в прапорці), або null
//   patch  — що відправити в апку
//   baseAfterPush — що дописати в базу кожного документа, коли апка прийме patch
//   conflicts — назви полів, де змінилось більше однієї сторони
export function mergeGroup(fields, appObj, docs, appTime) {
  const updates = docs.map(() => ({}));
  const baseAfterPush = docs.map(() => ({}));
  const patch = {};
  const conflicts = [];
  for (const [key, f] of Object.entries(fields)) {
    const A = f.app(appObj);
    const states = docs.map((doc) => ({ doc, F: f.foundry(doc), B: get(doc, `flags.${MODULE}.base`)?.[key], t: timeOf(doc) }));
    const changed = states.filter((s) => s.B !== undefined && s.F !== s.B);

    let value = A;
    let fromFoundry = false;
    if (changed.length) {
      const newest = changed.reduce((a, b) => (b.t > a.t ? b : a));
      const rivals = changed.some((s) => s.F !== newest.F);
      const appChanged = newest.B !== A;
      if (newest.F !== A) {
        // Апка теж змінилась — новіша зміна перемагає, як у decide().
        if (appChanged && appTime >= newest.t) value = A;
        else { value = newest.F; fromFoundry = true; }
      }
      if (rivals || (appChanged && newest.F !== A)) conflicts.push(key);
    }

    if (fromFoundry) {
      // База — лише коли апка прийме зміну: якщо push відкладуть, наступний цикл
      // знову побачить зміну у Foundry, а не відкотить її значенням з апки.
      Object.assign(patch, f.toApp(value, appObj));
      states.forEach((s, i) => {
        if (s.F !== value) Object.assign(updates[i], f.toFoundry(value, s.doc));
        baseAfterPush[i][key] = value;
      });
    } else {
      states.forEach((s, i) => {
        if (s.F !== value) Object.assign(updates[i], f.toFoundry(value, s.doc));
        if (s.B !== value) updates[i][`flags.${MODULE}.base.${key}`] = value;
      });
    }
  }
  return {
    updates: updates.map((u) => (Object.keys(u).length ? u : null)),
    patch,
    baseAfterPush,
    conflicts,
  };
}

// Те саме для одного документа (актора меха). Повертає:
//   update — оновлення для doc.update (значення + нова база в прапорці), або null
//   patch  — що відправити в апку
//   baseAfterPush — що дописати в базу, коли апка прийме patch
//   conflicts — назви полів, де змінились обидві сторони
export function mergeFields(fields, appObj, doc, appTime) {
  const r = mergeGroup(fields, appObj, [doc], appTime);
  return { update: r.updates[0], patch: r.patch, baseAfterPush: r.baseAfterPush[0], conflicts: r.conflicts };
}

// Лімітні системи й зброя меха: предмет у Foundry ↔ лімітний запис меха в апці за назвою
// (функція foundry-sync віддає їх у полі limited — з mech.items, де є max).
// Повертає оновлення предметів, патч для апки ({ [назва]: { current } }) і бази.
export function mergeLimited(appMech, items, appTime) {
  const byName = new Map((appMech.limited || []).map((l) => [norm(l.name), l]));
  const itemUpdates = [];
  const patch = {};
  const baseAfterPush = []; // [{ item, value }]
  const conflicts = [];
  for (const item of items) {
    const max = int(get(item, 'system.uses.max'));
    if (max <= 0) continue;
    const name = norm(item.name);
    const l = byName.get(name);
    if (!l) continue;
    const A = clamp(int(l.current), 0, max);
    const F = clamp(int(get(item, 'system.uses.value')), 0, max);
    const B = get(item, `flags.${MODULE}.base`);
    const d = decide(A, F, B, appTime, timeOf(item));
    if (d.conflict) conflicts.push(item.name);
    // Максимум рахує Foundry (тег LIMITED + ENG + бонуси) — апка його лише показує.
    const maxPatch = int(l.max) !== max ? { max } : null;
    if (d.winner === 'same') {
      if (B !== A) itemUpdates.push({ _id: item.id, [`flags.${MODULE}.base`]: A });
      if (maxPatch) patch[name] = maxPatch;
    } else if (d.winner === 'app') {
      itemUpdates.push({ _id: item.id, 'system.uses.value': d.value, [`flags.${MODULE}.base`]: d.value });
      if (maxPatch) patch[name] = maxPatch;
    } else {
      patch[name] = { ...(maxPatch || {}), current: d.value };
      baseAfterPush.push({ item, value: d.value });
    }
  }
  return { itemUpdates, patch, baseAfterPush, conflicts };
}

// Знищена зброя й системи меха: предмет Foundry (mech_weapon / mech_system, system.destroyed)
// ↔ предмет меха в апці (items[].destroyed) за назвою. База — окремий прапорець предмета
// baseDestroyed (base вже зайнятий зарядами). Повертає оновлення предметів, патч для апки
// ({ [назва]: так/ні }) і бази.
const DESTROYABLE = new Set(['mech_weapon', 'mech_system']);
export function mergeDestroyed(appMech, items, appTime) {
  const byName = new Map((appMech.items || []).map((l) => [norm(l.name), l]));
  const itemUpdates = [];
  const patch = {};
  const baseAfterPush = []; // [{ item, value }]
  const conflicts = [];
  for (const item of items) {
    if (!DESTROYABLE.has(item.type)) continue;
    const name = norm(item.name);
    const l = byName.get(name);
    if (!l) continue;
    const A = l.destroyed ? 1 : 0;
    const F = get(item, 'system.destroyed') ? 1 : 0;
    const B = get(item, `flags.${MODULE}.baseDestroyed`);
    const d = decide(A, F, B, appTime, timeOf(item));
    if (d.conflict) conflicts.push(item.name);
    if (d.winner === 'same') {
      if (B !== A) itemUpdates.push({ _id: item.id, [`flags.${MODULE}.baseDestroyed`]: A });
    } else if (d.winner === 'app') {
      itemUpdates.push({ _id: item.id, 'system.destroyed': !!A, [`flags.${MODULE}.baseDestroyed`]: A });
    } else {
      patch[name] = !!F;
      baseAfterPush.push({ item, value: F });
    }
  }
  return { itemUpdates, patch, baseAfterPush, conflicts };
}

// Оновлення предметів для updateEmbeddedDocuments: кілька змін одного предмета — в одне.
export function combineItemUpdates(...lists) {
  const byId = new Map();
  for (const u of lists.flat()) byId.set(u._id, { ...(byId.get(u._id) || {}), ...u });
  return [...byId.values()];
}

// Максимуми ХП і ремкомплектів: Foundry рахує їх з повного лоадауту, тож іде лише в апку.
export function mechMaxPatch(appMech, actor) {
  const out = {};
  const hpMax = int(get(actor, 'system.hp.max'));
  const repMax = int(get(actor, 'system.repairs.max'));
  if (hpMax > 0 && hpMax !== int(appMech.hpMax)) out.hpMax = hpMax;
  if (repMax >= 0 && get(actor, 'system.repairs.max') != null && repMax !== int(appMech.repairMax)) out.repairMax = repMax;
  return out;
}

// Ім'я актора, створеного з апки: ім'я пілота, а коли мехів у пілота кілька — ім'я і мех
// профілю, «Amon (MASTIFF)». Інакше Foundry плутає, якому пілоту належить мех.
export function profileActorName(p, mechId) {
  const name = p.name || p.callsign;
  const m = (p.mechs || []).find((x) => x.id === String(mechId));
  return p.mechs.length > 1 && m ? `${name} (${m.name})` : name;
}

// Те, що веде лише апка: позивний, рівень, портрет і арт меха. Ім'я актора — лише
// в акторів, створених модулем (прапорець profileMechId): вручну названих не чіпаємо.
export function pilotIdentityUpdate(p, actor) {
  const u = {};
  const profileMechId = get(actor, `flags.${MODULE}.profileMechId`);
  if (profileMechId && (p.name || p.callsign)) {
    const name = profileActorName(p, profileMechId);
    if (actor.name !== name) u.name = name;
  }
  if (p.callsign && get(actor, 'system.callsign') !== p.callsign) u['system.callsign'] = p.callsign;
  if (int(get(actor, 'system.level')) !== int(p.ll)) u['system.level'] = int(p.ll);
  if (p.player && get(actor, 'system.player_name') !== p.player) u['system.player_name'] = p.player;
  Object.assign(u, artUpdate(p.portrait, actor, p.portraitId));
  Object.assign(u, economyUpdate(p, actor));
  return u;
}

// Мана, PR і страхові поліси пілота — лише з апки в прапорець актора (у Lancer таких полів
// немає); чаркуш пілота показує їх усім, хто бачить актора. Стара функція foundry-sync їх не
// віддає — тоді прапорець не чіпаємо. Без полів insured / policies (функція до 0.12.0) —
// лише мана й PR. shopUrl — магазин пілота в апці (порожній, якщо у функції немає APP_URL).
export function economyUpdate(p, actor) {
  if (p.mana == null || p.pr == null) return {};
  const next = { mana: int(p.mana), pr: int(p.pr), prCap: int(p.prCap) };
  // ЛЛ апки — шкала мани до наступного рівня (manaLevelCost з коду апки).
  if (p.ll != null) next.ll = int(p.ll);
  if (p.insured != null) {
    next.insured = !!p.insured;
    next.policies = Array.isArray(p.policies) ? p.policies.map(String) : [];
  }
  if (p.shopUrl !== undefined) next.shopUrl = p.shopUrl || '';
  // Є share code — у рядку чаркуша кнопка синхронізації з COMP/CON.
  if (p.ccLinked !== undefined) next.ccLinked = !!p.ccLinked;
  // Порівнюємо лише ключі next: Foundry зливає об'єкт прапорця з наявним, тож зайві старі
  // ключі не зникають і повне порівняння оновлювало б актора щоцикл.
  const cur = get(actor, `flags.${MODULE}.economy`) || {};
  const same = Object.keys(next).every((k) => JSON.stringify(cur[k]) === JSON.stringify(next[k]));
  return same ? {} : { [`flags.${MODULE}.economy`]: next };
}

// Арт, замінений в апці, бот кладе під тим самим шляхом (старий файл прибирається перед
// записом). Актор лишався б з тією ж адресою, а Foundry і кеш перед ним показували б старий
// файл. Тому до адреси додається версія — початок id арту: новий арт має інший id, адреса
// змінюється, актор оновлюється, кеш обходиться. (Шлях з ?... Foundry приймає: так само
// працює Tokenizer.)
export function artSrc(path, id) {
  if (!path) return '';
  const v = String(id || '').replace(/-/g, '').slice(0, 8);
  return v ? `${path}?v=${v}` : path;
}

export function artUpdate(path, actor, id) {
  if (!path) return {};
  const want = artSrc(path, id);
  const u = {};
  if (actor.img !== want) u.img = want;
  if (get(actor, 'prototypeToken.texture.src') !== want) u['prototypeToken.texture.src'] = want;
  return u;
}

// ----- Автозв'язування -----

// Актор пілота без зв'язку ↔ пілот апки за позивним (або іменем актора = позивний / ім'я).
export function findAppPilotFor(actor, appPilots, taken) {
  const callsign = norm(get(actor, 'system.callsign'));
  const name = norm(actor.name);
  return appPilots.find((p) => !taken.has(p.id) && (
    (callsign && norm(p.callsign) === callsign) || norm(p.callsign) === name || norm(p.name) === name
  ));
}

// Мех без зв'язку ↔ мех апки за назвою, серед мехів того пілота, до якого мех належить у Foundry.
export function findAppMechFor(actor, appPilot, taken) {
  const name = norm(actor.name);
  return (appPilot?.mechs || []).find((m) => !taken.has(m.id) && norm(m.name) === name);
}

// ----- Ручний вибір актора в хабі -----

// Порядок en: імена акторів здебільшого латинські, кирилиця йде після них; numeric — «Mech 2» перед «Mech 10».
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { sensitivity: 'base', numeric: true });

// Актори для списку вибору: «схожі» (ім'я містить одну з підказок — ім'я пілота, позивний,
// назву меха — або актор уже серед `preferred`) першими, решта — за алфавітом.
export function suggestActors(actors, hints, preferred = new Set()) {
  const needles = hints.map(norm).filter(Boolean);
  const similar = [];
  const others = [];
  for (const a of [...actors].sort(byName)) {
    const name = norm(a.name);
    const hit = preferred.has(a.id) || needles.some((n) => name.includes(n) || (name && n.includes(name)));
    (hit ? similar : others).push(a);
  }
  return { similar, others };
}

// Оновлення актора для ручного зв'язку з хабу. link — { pilotId, mechId?, build? } або null
// (відв'язати). База попереднього зв'язку скидається; ім'я профілю веде лише актор, створений з
// апки. Відв'язаний вручну актор має позначку noAutoLink — інакше автозв'язування повернуло б
// зв'язок наступним циклом.
export function linkUpdate(type, link) {
  const f = `flags.${MODULE}.`;
  return {
    [`${f}-=base`]: null,
    [`${f}pilotId`]: link?.pilotId ?? null,
    ...(type === 'mech'
      ? { [`${f}mechId`]: link?.mechId ?? null, ...(link ? { [`${f}build`]: int(link.build) } : { [`${f}-=build`]: null }) }
      : { [`${f}-=profileMechId`]: null }),
    ...(link ? { [`${f}-=noAutoLink`]: null } : { [`${f}noAutoLink`]: true }),
  };
}

// ----- Хаб: версія білду, статуси, знімок стану (docs/compcon-link-spec.md §4–5) -----

// Статуси меха в хабі — ті самі написи, що в апці (client/src/pilot/compconLink.js).
export const FV_PENDING = 'ЗМІНА ПОТРЕБУЄ ПІДТВЕРДЖЕННЯ НА FOUNDRY';
export const FV_READY = 'ПІЛОТ ГОТОВИЙ ДО ЗАВДАННЯ';
export const FV_NONE = 'СИНХРОНІЗАЦІЯ ВІДСУТНЯ';

// Версія білду меха — час файлу COMP/CON в апці (pull: m.build, мс); у актора-меха — прапорець
// build, який ставить створення й оновлення білду. Немає актора → none; файл новіший → pending.
export function buildStatus(m, actor) {
  if (!actor) return 'none';
  const have = int(get(actor, `flags.${MODULE}.build`));
  return int(m.build) > have ? 'pending' : 'ready';
}

export const STATUS_TEXT = { none: FV_NONE, pending: FV_PENDING, ready: FV_READY };

// Актор-мех, зв'язаний із мехом апки до появи версій білду, вважається актуальним: версію йому
// ставить перший цикл (baseline), інакше всі старі актори одразу показали б «потребує».
export function buildBaseline(m, actor) {
  if (!actor || !m.build || get(actor, `flags.${MODULE}.build`) != null) return null;
  return { [`flags.${MODULE}.build`]: int(m.build) };
}

// Хаб ГМа: гравці (акаунти апки) → їхні пілоти → мехи з актором і статусом.
//   mechActorFor(pilotId, mechId) → актор або undefined.
//   needsUpdate(pilot, mechs) → чи змінився білд пілота за share code.
export function hubModel(pilots, mechActorFor, needsUpdate = () => false) {
  const users = new Map();
  const rank = { pending: 0, none: 1, ready: 2 };
  const abc = (a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base', numeric: true });
  for (const p of [...pilots].sort((a, b) => abc(a.name || a.callsign, b.name || b.callsign))) {
    const nick = p.player || '';
    if (!users.has(nick)) users.set(nick, { nick, pilots: [] });
    const mechs = p.mechs.map((m, slot) => {
      const actor = mechActorFor(p.id, m.id);
      return { m, slot, actor, status: buildStatus(m, actor) };
    });
    const all = mechs.map((x) => x.status).sort((a, b) => rank[a] - rank[b]);
    users.get(nick).pilots.push({ p, mechs, status: needsUpdate(p, mechs) ? 'pending' : all[0] || 'none' });
  }
  return [...users.values()]
    .sort((a, b) => (!a.nick - !b.nick) || abc(a.nick, b.nick))
    .map((u) => {
      const all = u.pilots.map((x) => x.status);
      return { ...u, status: all.sort((a, b) => rank[a] - rank[b])[0] || 'none' };
    });
}

// Дія для меха в хабі: створити (є файл, немає актора) або синхронізувати (білд новіший).
// hasPilot = false — актора-пілота у світі вже немає: мех створюється разом із ним.
export function mechAction(row, hasPilot = true) {
  if (row.actor && !hasPilot) return row.m.hasProfile ? 'create' : null;
  if (row.status === 'none') return row.m.hasProfile ? 'create' : null;
  if (row.status === 'pending') return 'sync';
  return null;
}

// ----- Стан share code COMP/CON -----
//
// Прапорець cc актора-пілота: { code, version, updated, error, builds }.
//   version — прийнята в апці версія; updated — версія за кодом у COMP/CON (0 — ще невідома);
//   error — чому код не діє; builds — [[id меха апки, версія його файлу]] для мехів з файлом.
// Пишуть його цикл ГМа і браузер гравця, тож відомості одного не мають стирати новіших відомостей
// іншого: updated того самого коду лише зростає, невідоме (undefined) лишає попереднє.

export const CC_TEXT = { off: 'КОД НЕ АКТИВНИЙ', update: 'ПОТРІБНО ОНОВИТИ', ok: 'БІЛД АКТУАЛЬНИЙ' };

export function ccMerge(cur, next) {
  const same = !!cur && cur.code === next.code;
  return {
    code: next.code || '',
    version: Number(next.version) || 0,
    updated: Math.max(Number(next.updated) || 0, same ? Number(cur.updated) || 0 : 0),
    error: next.error ?? (same ? cur.error : '') ?? '',
    builds: next.builds ?? cur?.builds ?? [],
  };
}

// Пілот з pull і остання перевірка COMP/CON → те, що лягає в прапорець; null — функція ще стара.
export function ccFrom(p, check) {
  if (p?.ccCode === undefined) return null;
  const c = check?.code === p.ccCode ? check : null;
  return {
    code: p.ccCode, version: p.ccVersion, updated: c?.updated, error: c?.error,
    builds: (p.mechs || []).filter((m) => m.build).map((m) => [m.id, m.build]),
  };
}

export function ccUpdate(actor, next) {
  if (!next) return {};
  const cur = get(actor, `flags.${MODULE}.cc`);
  const cc = ccMerge(cur, next);
  const same = cur && Object.keys(cc).every((k) => JSON.stringify(cur[k]) === JSON.stringify(cc[k]));
  return same ? {} : { [`flags.${MODULE}.cc`]: cc };
}

// За кодом є версія, якої апка ще не прийняла.
export function cloudNewer(cc) {
  return !!cc.code && !cc.error && (!cc.version || cc.updated > cc.version);
}

// Чи відстає хоч один мех у світі від файлу в апці; мех без актора — лише якщо його можна створити.
export function buildsStale(builds, actorFor, canCreate) {
  return (builds || []).some(([id, build]) => {
    const st = buildStatus({ build }, actorFor(id));
    return st === 'pending' || (st === 'none' && canCreate);
  });
}

export function ccState(cc, stale = false) {
  if (!cc.code || cc.error) return 'off';
  return cloudNewer(cc) || stale ? 'update' : 'ok';
}

// Знімок стану бою перед повторним імпортом білду: імпорт (і модулі на кшталт Lancer Comp/Con
// Sync) наповнює ХП, структуру, стрес, ремкомплекти й скидає тепло — після імпорту знімок
// повертається. Предмети — за назвою, по порядку (дві однакові зброї — дві позиції).
export const SNAPSHOT_PILOT = ['system.hp.value', 'system.bond_state.stress.value', 'system.level'];
export const SNAPSHOT_MECH = [
  'system.hp.value', 'system.repairs.value', 'system.structure.value', 'system.stress.value',
  'system.heat.value', 'system.burn', 'system.overshield.value', 'system.overcharge', 'system.core_energy',
];

export function takeSnapshot(actor, paths) {
  const out = {};
  for (const p of paths) {
    const v = get(actor, p);
    if (v !== undefined) out[p] = v;
  }
  return out;
}

export function snapshotItems(items) {
  const out = {};
  for (const it of items || []) {
    (out[norm(it.name)] ||= []).push({ uses: get(it, 'system.uses.value'), destroyed: get(it, 'system.destroyed') });
  }
  return out;
}

// Оновлення предметів після імпорту: для кожного предмета з тією ж назвою — заряди й «знищено»
// зі знімка. Нові предмети (немає в знімку) лишаються як з імпорту.
export function restoreItemUpdates(snap, items) {
  const used = {};
  const updates = [];
  for (const it of items || []) {
    const k = norm(it.name);
    const i = used[k] = (used[k] ?? -1) + 1;
    const s = snap[k]?.[i];
    if (!s) continue;
    const u = { _id: it._id ?? it.id };
    if (s.uses !== undefined && get(it, 'system.uses.value') !== undefined && s.uses !== get(it, 'system.uses.value')) u['system.uses.value'] = s.uses;
    if (s.destroyed !== undefined && !!s.destroyed !== !!get(it, 'system.destroyed')) u['system.destroyed'] = !!s.destroyed;
    if (Object.keys(u).length > 1) updates.push(u);
  }
  return updates;
}

// Оновлення актора зі знімка — лише те, що змінилось.
export function restoreUpdate(snap, actor) {
  const u = {};
  for (const [p, v] of Object.entries(snap)) if (get(actor, p) !== v) u[p] = v;
  return u;
}

// ----- Вхід гравця в апку з хабу (docs/compcon-link-spec.md §3.4) -----

// Як nickToEmail у client/src/api.js і функції register: нік → ASCII-адреса для Supabase Auth.
export const APP_EMAIL_DOMAIN = 'ferumvox-pilots.app';

export async function nickToEmail(nick) {
  const bytes = new TextEncoder().encode(String(nick || '').trim().toLowerCase());
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex}@${APP_EMAIL_DOMAIN}`;
}

// Адреса проєкту Supabase з адреси функції foundry-sync (налаштування url модуля).
export function appBase(fnUrl) {
  return String(fnUrl || '').replace(/\/functions\/v1\/.*$/, '').replace(/\/+$/, '');
}

// Відповідь Supabase Auth (/auth/v1/token) → сесія, яку модуль тримає в клієнтському налаштуванні.
export function sessionFrom(auth, now, fallbackNick = '') {
  if (!auth?.access_token || !auth?.refresh_token) return null;
  return {
    access: auth.access_token,
    refresh: auth.refresh_token,
    expiresAt: now + (Number(auth.expires_in) || 3600) * 1000,
    userId: auth.user?.id || '',
    nick: auth.user?.user_metadata?.nick || fallbackNick,
  };
}

// Токен закінчується за хвилину або вже закінчився — спершу оновити.
export function sessionStale(s, now) {
  return !s?.access || !s.expiresAt || s.expiresAt - now < 60e3;
}

// Зв'язки мехів для звіту links: актори-мехи з прапорцями pilotId/mechId, чиї пілот і мех є серед
// pilots. actors — { pilotId, mechId, name, build }.
export function linksFor(pilots, actors) {
  const byId = new Map(pilots.map((p) => [p.id, p]));
  const list = [];
  for (const a of actors) {
    const p = byId.get(a.pilotId);
    const m = p?.mechs.find((x) => x.id === a.mechId);
    if (m) list.push({ pilotId: p.id, mechId: m.id, actor: a.name, build: a.build ?? null });
  }
  return list;
}

// Рівень OWNER для користувача Foundry, якщо його ще немає (CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER = 3).
export const OWNER = 3;
export function ownerUpdate(ownership, foundryUserId) {
  if (!foundryUserId || (ownership?.[foundryUserId] ?? 0) >= OWNER) return null;
  return { [`ownership.${foundryUserId}`]: OWNER };
}

// ----- Один актор-пілот на кілька мехів -----
//
// Новий мех пілота імпортується в наявного актора-пілота, якщо збірка пілота у файлі та сама:
// таланти й скіли (з рангами), кор-бонуси, HASE. Інакше (інший профіль COMP/CON) — новий
// актор-пілот. Ключ рахується однаково з файлу COMP/CON і з актора системи Lancer.

const keyPart = (tag, list) => `${tag}:${[...list].sort().join(',')}`;

export function pilotBuildKey(file) {
  const d = file?.data ?? file;
  if (!d) return '';
  const ranked = (xs) => (xs || []).filter((x) => x && !x.custom && x.id).map((x) => `${x.id}@${x.rank ?? 1}`);
  const cbs = (d.core_bonuses || []).map((x) => (typeof x === 'string' ? x : x?.id)).filter(Boolean);
  return [keyPart('T', ranked(d.talents)), keyPart('S', ranked(d.skills)), keyPart('C', cbs), `H:${(d.mechSkills || []).join(',')}`].join(';');
}

export function actorBuildKey(actor) {
  const items = actor?.items?.contents ?? actor?.items ?? [];
  const of = (type) => items.filter((i) => i.type === type && get(i, 'system.lid'));
  const ranked = (type) => of(type).map((i) => `${get(i, 'system.lid')}@${get(i, 'system.curr_rank') ?? 1}`);
  const hase = ['hull', 'agi', 'sys', 'eng'].map((k) => get(actor, `system.${k}`) ?? 0);
  return [keyPart('T', ranked('talent')), keyPart('S', ranked('skill')), keyPart('C', of('core_bonus').map((i) => get(i, 'system.lid'))),
    `H:${hase.join(',')}`].join(';');
}

// ----- Папки акторів: FERUM VOX / нік гравця / позивний / мех -----
//
// Кожна папка модуля має прапорець folderKey — за ним модуль знаходить її знову, тож одна й та
// сама папка не створюється вдруге. FERUM VOX (корінь) шукається ще й за назвою — її могли
// створити вручну.
export const ROOT_FOLDER = 'FERUM VOX';

export function folderPath(p, m) {
  return [
    { key: 'root', name: ROOT_FOLDER },
    { key: `user:${p.userId || p.player || ''}`, name: p.player || '—' },
    { key: `pilot:${p.id}`, name: p.callsign || p.name || '—' },
    { key: `mech:${p.id}:${m.id}`, name: m.name || '—' },
  ];
}

// Папка рівня серед folders ({ id, name, parent, key }): спершу за ключем під тим самим батьком,
// далі за назвою (без регістру) серед папок без ключа — щоб підхопити створену вручну.
export function findFolder(folders, parentId, step) {
  const kids = folders.filter((f) => (f.parent ?? null) === (parentId ?? null));
  return kids.find((f) => f.key === step.key)
    ?? kids.find((f) => !f.key && norm(f.name) === norm(step.name))
    ?? null;
}
