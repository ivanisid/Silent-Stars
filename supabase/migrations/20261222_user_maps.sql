-- Особисті мапи (TOOLS → МАПИ, МІСТА): генератори мап континентів і мап міст доступні всім
-- користувачам; кожен бачить, змінює й видаляє лише власні мапи (власник — owner_id).
--   data — ті самі дані, що й у gm_maps: мапа континенту (без data.kind), пресет
--          (data.kind = 'preset') або мапа міста (data.kind = 'city').
--   preview — маленьке JPEG-прев'ю (data URL) для списку мап.
-- Мапи секторів (ЗОРЯНІ МАПИ) лишаються в gm_maps, спільні для ГМів.
--
-- Rollback:
--   drop table public.user_maps;
--   drop function private.user_maps_touch();

create table public.user_maps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (btrim(title) <> '' and char_length(title) <= 200),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 4 * 1024 * 1024),
  preview text check (preview is null or (preview like 'data:image/jpeg;base64,%' and char_length(preview) <= 300000)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index user_maps_owner_updated_idx on public.user_maps (owner_id, updated_at desc);

create or replace function private.user_maps_touch()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$function$;

create trigger user_maps_touch
  before insert or update on public.user_maps
  for each row execute function private.user_maps_touch();

alter table public.user_maps enable row level security;

revoke all on public.user_maps from anon;

create policy "user maps: read own" on public.user_maps
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "user maps: insert own" on public.user_maps
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "user maps: update own" on public.user_maps
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "user maps: delete own" on public.user_maps
  for delete to authenticated using (owner_id = (select auth.uid()));
