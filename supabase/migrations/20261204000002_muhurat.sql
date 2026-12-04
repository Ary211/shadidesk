-- Bayana: muhurat dates (central, filled by app admins), studio overrides, city demand.
-- Run after 20261204000001_core.sql.

/* ------------------------------------------------------------------ central muhurat dates */

-- One row per date per region. Every logged-in user reads; only app admins write (RLS below).
create table public.muhurat_dates (
  id uuid primary key default gen_random_uuid(),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$' and to_date(date, 'YYYY-MM-DD')::text = date),
  region text not null check (region in ('north', 'south', 'east', 'west')),
  year integer generated always as (substr(date, 1, 4)::integer) stored,
  source text not null default '' check (length(source) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (date, region)
);
create index muhurat_dates_region_idx on public.muhurat_dates (region, date);
create trigger touch before update on public.muhurat_dates for each row execute function private.touch_updated_at();

alter table public.muhurat_dates enable row level security;
grant select on public.muhurat_dates to authenticated;
grant insert, update, delete on public.muhurat_dates to authenticated;
create policy everyone_reads on public.muhurat_dates for select to authenticated using (true);
create policy admins_insert on public.muhurat_dates for insert to authenticated with check (public.is_app_admin());
create policy admins_update on public.muhurat_dates for update to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
create policy admins_delete on public.muhurat_dates for delete to authenticated using (public.is_app_admin());

/* ------------------------------------------------------------------ studio overrides (synced like other studio data) */

-- 'add' = treat this date as muhurat for my studio; 'hide' = not a muhurat for my studio. Only that studio sees it.
create table public.studio_muhurat_overrides (
  studio_id uuid not null references public.studios (id) on delete cascade,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  action text not null check (action in ('add', 'hide')),
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, date)
);
alter table public.studio_muhurat_overrides enable row level security;
grant select, insert, update on public.studio_muhurat_overrides to authenticated;
create policy office_rw on public.studio_muhurat_overrides for all to authenticated
  using (private.is_office(studio_id)) with check (private.is_office(studio_id));
create trigger lww before insert or update on public.studio_muhurat_overrides for each row execute function private.lww();
create index studio_muhurat_overrides_pull_idx on public.studio_muhurat_overrides (studio_id, server_updated_at);

/* ------------------------------------------------------------------ city demand */

-- For each date in the range: how many DIFFERENT studios in the caller's city have a live lead or an event
-- that day. Only dates with 3 or more studios come back, and only the count: never names, clients or amounts.
create or replace function public.city_demand(sid uuid, from_date text, to_date text)
returns table (date text, studios integer)
language plpgsql stable security definer set search_path = public as $$
declare my_city text;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if from_date !~ '^\d{4}-\d{2}-\d{2}$' or to_date !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad dates'; end if;
  if to_date::date - from_date::date > 400 then raise exception 'range too long'; end if;
  select lower(trim(city)) into my_city from studios where id = sid;
  if coalesce(my_city, '') = '' then return; end if;
  return query
    with busy as (
      select l.studio_id, l.date from leads l
       where l.deleted_at is null and l.stage <> 3 and l.converted_booking_id is null
         and l.date between from_date and to_date
      union
      select e.studio_id, e.date from events e
       where e.deleted_at is null and e.date between from_date and to_date
    )
    select b.date, count(distinct b.studio_id)::integer
      from busy b join studios s on s.id = b.studio_id
     where lower(trim(s.city)) = my_city
     group by b.date
    having count(distinct b.studio_id) >= 3
     order by b.date;
end $$;

-- Studio region (north/south/east/west, '' = not set) is editable by the office through the studios table (core).

revoke all on function public.city_demand(uuid, text, text) from public, anon;
grant execute on function public.city_demand(uuid, text, text) to authenticated;
