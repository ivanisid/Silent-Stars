// Пілот COMP/CON за share code — спільне для compcon-code (апка) і foundry-sync / foundry-hub
// (модуль Foundry). API COMP/CON приймає запити з браузера лише з compcon.app, тож і апка, і
// модуль ходять через функції.
//
// Адреси й ключ — як у системі Lancer (src/module/util/compcon.ts); їх можна змінити
// секретами CC_API_BASE, CC_API_KEY, CC_CDN без нового коду.

const API_BASE = (Deno.env.get('CC_API_BASE') || 'https://api.compcon.app').replace(/\/+$/, '');
const API_KEY = Deno.env.get('CC_API_KEY') || 'fcFvjjrnQy2hypelJQi4X9dRI55r5KuI4bC07Maf';
const CDN = (Deno.env.get('CC_CDN') || 'https://ds69h3g1zxwgy.cloudfront.net').replace(/\/+$/, '');

export const SHARE_CODE = /^[A-Z0-9]{12}$/;

async function entriesOf(codes: string[]): Promise<any[]> {
  const url = `${API_BASE}/v3/code?codes=${encodeURIComponent(JSON.stringify(codes))}&scope=items`;
  const res = await fetch(url, { headers: { 'x-api-key': API_KEY }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`COMP/CON відповів ${res.status}`);
  const list = await res.json();
  return Array.isArray(list) ? list : [];
}

// Лише версії (`updated`, мс) за кодами — без завантаження файлів пілотів. Коду немає в COMP/CON —
// null; не вдалося дізнатися (COMP/CON недоступний) — коду немає в результаті. Коди йдуть пачками;
// яких у відповіді бракує — перевіряються по одному, щоб один поганий код не псував пачку.
export async function cloudVersions(codes: string[]) {
  const out = new Map<string, number | null>();
  const list = [...new Set(codes)].filter((c) => SHARE_CODE.test(c));
  for (let i = 0; i < list.length; i += 20) {
    const part = list.slice(i, i + 20);
    const found = part.length > 1 ? await entriesOf(part).catch(() => []) : [];
    for (const e of found) if (part.includes(e?.code) && e.uri) out.set(e.code, Number(e.updated) || 0);
    await Promise.all(part.filter((c) => !out.has(c)).map(async (c) => {
      try {
        const one = await entriesOf([c]);
        const e = one.find((x) => x?.code === c) ?? one[0];
        out.set(c, e?.uri ? Number(e.updated) || 0 : null);
      } catch (err) {
        console.warn('compcon version', err);
      }
    }));
  }
  return out;
}

// { updated, name, data } — `updated` (мс) — версія для порівняння з прийнятою в апці; data —
// файл пілота з хмари (v3, без обгортки експорту). Коду немає в COMP/CON — null.
export async function byCode(code: string) {
  const list = await entriesOf([code]);
  const entry = list.find((e) => e?.code === code) ?? list[0];
  if (!entry?.uri) return null;
  const file = await fetch(`${CDN}/${entry.uri}?cb=${Date.now()}`, { cache: 'no-store' });
  if (!file.ok) throw new Error(`Файл пілота в COMP/CON недоступний (${file.status})`);
  const data = await file.json();
  if (data?.itemType !== 'pilot' || !Array.isArray(data?.mechs)) throw new Error('За цим кодом у COMP/CON не пілот.');
  return { updated: Number(entry.updated) || Number(data?.save?.lastModified) || 0, name: String(entry.name || data.name || ''), data };
}
