// Хаб SILENT STARS у Foundry з боку гравця (docs/compcon-link-spec.md §3.4, §7.3). Модуль
// входить в апку ніком і паролем гравця (Supabase Auth) і ходить сюди з його сесією — без
// ключа синхронізації ГМа. Гравець бачить і змінює лише своїх пілотів.
//
//   POST { action: 'pull' }
//     → { pilots: [...] } — пілоти гравця в тій самій формі, що й pull у foundry-sync.
//
//   POST { action: 'profile', pilotId, mechId }
//     → { data } — файл COMP/CON меха свого пілота (для створення й оновлення актора).
//
//   POST { action: 'compcon', pilotId } / { action: 'compconAccept', ... }
//     Нова версія свого пілота з COMP/CON — як у foundry-sync.
//
//   POST { action: 'compconCheck', pilotIds? } / { action: 'compconCode', pilotId, code }
//     Версії за share code і задання коду — як у foundry-sync, лише свої пілоти.
//
//   POST { action: 'arts', ids } → { urls } — посилання на арти своїх пілотів, як у foundry-sync.
//
//   POST { action: 'links', world, links: [{ pilotId, mechId, actor, build? }] }
//     Зв'язки мехів своїх пілотів у цьому світі Foundry — замінює лише їхні рядки.
//     → { ok: true, count }
//
// Розгортається з verify_jwt = true: викликати може лише залогінений гравець апки.

import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  acceptCompcon, artUrls, checkCompcon, loadCompcon, loadProfile, loadPull, saveLinks, setCompconCode, toSyncPilots,
} from '../_shared/foundryPilots.ts';
import { byCode } from '../_shared/compconCloud.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

// Модуль ходить сюди з браузера гравця (інший origin — сервер Foundry).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

async function ownPilotIds(userId: string) {
  const { data, error } = await db.from('pilots').select('id').eq('user_id', userId);
  if (error) throw new Error(error.message);
  return (data || []).map((p: any) => p.id as string);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: auth, error: authErr } = await db.auth.getUser(token);
  if (authErr || !auth?.user) return json({ error: 'Сесія апки завершилась — увійдіть ще раз.' }, 401);
  const userId = auth.user.id;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Очікувався JSON' }, 400);
  }

  try {
    if (body.action === 'pull') return json({ pilots: toSyncPilots(await loadPull(db, userId)) });
    if (body.action === 'profile') {
      const pilotId = String(body.pilotId || '');
      if (!(await ownPilotIds(userId)).includes(pilotId)) return json({ error: 'Це не ваш пілот.' }, 403);
      const r = await loadProfile(db, pilotId, String(body.mechId || ''));
      return json(r, r.error ? 404 : 200);
    }
    if (body.action === 'links') {
      const list = Array.isArray(body.links) ? body.links.slice(0, 200) : [];
      const r = await saveLinks(db, String(body.world || '').slice(0, 200), list, await ownPilotIds(userId));
      return json(r, r.error ? 400 : 200);
    }
    if (body.action === 'arts') {
      return json(await artUrls(db, Array.isArray(body.ids) ? body.ids : [], await ownPilotIds(userId)));
    }
    if (body.action === 'compconCheck') {
      const own = await ownPilotIds(userId);
      const ids = Array.isArray(body.pilotIds) ? own.filter((id) => body.pilotIds.includes(id)) : own;
      return json(await checkCompcon(db, ids));
    }
    if (['compcon', 'compconAccept', 'compconCode'].includes(body.action)) {
      const pilotId = String(body.pilotId || '');
      if (!(await ownPilotIds(userId)).includes(pilotId)) return json({ error: 'Це не ваш пілот.' }, 403);
      if (body.action === 'compcon') {
        const r = await loadCompcon(db, pilotId, byCode);
        return json(r, r.error ? 404 : 200);
      }
      if (body.action === 'compconCode') {
        const r = await setCompconCode(db, pilotId, body.code);
        return json(r, r.error ? 400 : 200);
      }
      const r = await acceptCompcon(db, pilotId, body);
      return json(r, r.error && !r.ok ? 400 : 200);
    }
    return json({ error: `Невідома дія: ${body.action}` }, 400);
  } catch (err) {
    console.error('foundry-hub', err);
    return json({ error: String(err) }, 500);
  }
});
