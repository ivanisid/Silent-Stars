-- Мапи континентів (ГМ-панель → МАПИ). Мапа зберігається як дані, з яких її можна знову
-- відкрити й редагувати, а не як картинка:
--   data — { v, gen, seed, shares, styles, custom, water, factions, labels, terr, show }:
--          seed і параметри генератора, кольори/візерунки біомів, власні біоми, вода,
--          фракції (назва, колір), території (RLE растра 400×300), позначки.
--   preview — маленьке JPEG-прев'ю (data URL) для списку мап.
-- Рельєф відтворюється з seed тим самим генератором; data.gen — версія генератора.
-- Читають, створюють, змінюють і видаляють мапи всі ГМи (спільні для кампанії).
--
-- Rollback:
--   drop table public.gm_maps;
--   drop function private.gm_maps_touch();

create table public.gm_maps (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> '' and char_length(title) <= 200),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 4 * 1024 * 1024),
  preview text check (preview is null or (preview like 'data:image/jpeg;base64,%' and char_length(preview) <= 300000)),
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index gm_maps_updated_at_idx on public.gm_maps (updated_at desc);

create or replace function private.gm_maps_touch()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.author_id := old.author_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$function$;

create trigger gm_maps_touch
  before insert or update on public.gm_maps
  for each row execute function private.gm_maps_touch();

alter table public.gm_maps enable row level security;

revoke all on public.gm_maps from anon;

create policy "gm maps: read" on public.gm_maps
  for select to authenticated using (private.is_gm());
create policy "gm maps: insert" on public.gm_maps
  for insert to authenticated with check (private.is_gm());
create policy "gm maps: update" on public.gm_maps
  for update to authenticated using (private.is_gm()) with check (private.is_gm());
create policy "gm maps: delete" on public.gm_maps
  for delete to authenticated using (private.is_gm());
