-- ShaadiDesk cloud schema (Supabase / Postgres).
-- Run once: Supabase dashboard -> SQL Editor -> paste this file -> Run.
-- Safe to run again (IF NOT EXISTS / OR REPLACE everywhere).
--
-- Model: every table mirrors the phone's SQLite table + owner_id. Each studio account sees only its
-- own rows (Row Level Security). updated_at/deleted_at are the phone's ISO timestamps (text, so they
-- compare exactly like on the phone). server_updated_at is the server's clock, used for "what changed
-- since my last pull". A trigger keeps the newer row on conflict (last-write-wins).
-- No foreign keys on purpose: rows from different phones may arrive in any order.

create table if not exists public.settings (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id integer not null default 1,
  studio text not null default '',
  owner text not null default '',
  phone text not null default '',
  upi text not null default '',
  split text not null default '30-40-30',
  markup integer not null default 20,
  reminder_template text not null default '',
  quote_template text not null default '',
  is_sample integer not null default 0,
  gstin text not null default '',
  address text not null default '',
  gst_rate integer not null default 18,
  invoice_prefix text not null default 'SD',
  invoice_fy text not null default '',
  invoice_next integer not null default 1,
  review_link text not null default '',
  updated_at text not null,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.bookings (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  client text not null default '',
  phone text not null default '',
  city text not null default '',
  package text not null default '',
  total bigint not null default 0,
  created text not null default '',
  notes text not null default '',
  stage integer not null default 0,
  lock integer not null default 1,
  gst integer not null default 0,
  gst_rate integer not null default 18,
  igst integer not null default 0,
  invoice_no text not null default '',
  package_id text,
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.events (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  booking_id text not null,
  type text not null default '',
  date text not null default '',
  time text not null default '',
  venue text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.crew (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null default '',
  role text not null default '',
  rate_per_event bigint not null default 0,
  phone text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.event_crew (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_id text not null,
  crew_id text not null,
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, event_id, crew_id)
);

create table if not exists public.milestones (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  booking_id text not null,
  label text not null default '',
  amount bigint not null default 0,
  due text not null default '',
  paid integer not null default 0,
  paid_on text not null default '',
  mode text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.crew_payouts (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  crew_id text not null,
  booking_id text,
  amount bigint not null default 0,
  date text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.leads (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null default '',
  phone text not null default '',
  date text not null default '',
  events_text text not null default '',
  budget bigint not null default 0,
  source text not null default '',
  stage integer not null default 0,
  converted_booking_id text,
  package_id text,
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.packages (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null default '',
  events_text text not null default '',
  deliverables text not null default '',
  price bigint not null default 0,
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.expenses (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  booking_id text not null,
  category text not null default 'Other',
  amount bigint not null default 0,
  date text not null default '',
  note text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.muhurat_dates (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date text not null,
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, date)
);

-- Phase 7 -----------------------------------------------------------------
alter table public.settings add column if not exists contract_template text not null default '';
alter table public.bookings add column if not exists gallery_link text not null default '';

-- Bayana Phase 1: receipt numbers ------------------------------------------
alter table public.milestones add column if not exists receipt_no text not null default '';
alter table public.settings add column if not exists receipt_year text not null default '';
alter table public.settings add column if not exists receipt_next integer not null default 1;

create table if not exists public.lab_orders (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  booking_id text not null,
  lab text not null default '',
  item text not null default '',
  sent text not null default '',
  expected text not null default '',
  received text not null default '',
  note text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);

create table if not exists public.contracts (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null, -- random UUID, also the secret token in the client's accept link
  booking_id text not null,
  terms text not null default '',
  created text not null default '',
  accepted_at text not null default '',
  accepted_name text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, id)
);
create index if not exists contracts_token_idx on public.contracts (id);

create table if not exists public.shot_templates (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_type text not null,
  items text not null default '',
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, event_type)
);

create table if not exists public.shot_done (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_id text not null,
  item text not null,
  updated_at text not null,
  deleted_at text,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, event_id, item)
);

-- Team: the owner adds a photographer by email and links them to a crew member.
-- The photographer logs in with that email and can ONLY call my_assignments():
-- they never get read access to the owner's tables, so no money ever reaches their phone.
create table if not exists public.team_members (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email text not null,
  crew_id text not null,
  role text not null default 'photographer' check (role in ('photographer')),
  created_at timestamptz not null default now(),
  primary key (owner_id, email)
);
alter table public.team_members enable row level security;
grant select, insert, update, delete on public.team_members to authenticated;
drop policy if exists owner_manages on public.team_members;
create policy owner_manages on public.team_members for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and email = lower(email));

create or replace function public.my_memberships()
returns table (owner_id uuid, studio text, crew_id text, crew_name text, role text)
language sql stable security definer set search_path = public as $$
  select tm.owner_id, coalesce(s.studio, ''), tm.crew_id, coalesce(c.name, ''), tm.role
  from team_members tm
  left join settings s on s.owner_id = tm.owner_id and s.id = 1
  left join crew c on c.owner_id = tm.owner_id and c.id = tm.crew_id
  where tm.email = lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.my_assignments()
returns table (event_id text, type text, date text, "time" text, venue text, client text, city text, phone text, crew text[], shots text[])
language sql stable security definer set search_path = public as $$
  select e.id, e.type, e.date, e.time, e.venue, b.client, b.city, b.phone,
    array(select c2.name from event_crew x join crew c2 on c2.owner_id = x.owner_id and c2.id = x.crew_id and c2.deleted_at is null
          where x.owner_id = e.owner_id and x.event_id = e.id and x.deleted_at is null and x.crew_id <> tm.crew_id order by c2.name),
    coalesce((select array(select trim(l) from unnest(string_to_array(st.items, E'\n')) l where trim(l) <> '')
              from shot_templates st where st.owner_id = e.owner_id and st.event_type = e.type and st.deleted_at is null), '{}')
  from team_members tm
  join event_crew ec on ec.owner_id = tm.owner_id and ec.crew_id = tm.crew_id and ec.deleted_at is null
  join events e on e.owner_id = ec.owner_id and e.id = ec.event_id and e.deleted_at is null
  join bookings b on b.owner_id = e.owner_id and b.id = e.booking_id and b.deleted_at is null
  where tm.email = lower(coalesce(auth.jwt() ->> 'email', ''))
    and e.date >= to_char(current_date - 1, 'YYYY-MM-DD')
  order by e.date, e.time;
$$;

-- Contract accept page (docs/accept.html) runs without login, so these two take the secret token.
create or replace function public.get_contract(token text)
returns table (studio text, client text, terms text, accepted_at text, accepted_name text)
language sql stable security definer set search_path = public as $$
  select coalesce(s.studio, ''), b.client, k.terms, k.accepted_at, k.accepted_name
  from contracts k
  join bookings b on b.owner_id = k.owner_id and b.id = k.booking_id
  left join settings s on s.owner_id = k.owner_id and s.id = 1
  where k.id = token and k.deleted_at is null
  limit 1;
$$;

create or replace function public.accept_contract(token text, name text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if length(trim(coalesce(name, ''))) < 2 then return false; end if;
  update contracts set accepted_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         accepted_name = left(trim(name), 120),
         updated_at = to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   where id = token and deleted_at is null and accepted_at = '';
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.get_contract(text), public.accept_contract(text, text) from public;
grant execute on function public.get_contract(text), public.accept_contract(text, text) to anon, authenticated;
grant execute on function public.my_memberships(), public.my_assignments() to authenticated;

-- Last-write-wins + server clock.
create or replace function public.shaadidesk_lww() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at <= old.updated_at then
    return null; -- incoming row is older (or the same): keep what we have
  end if;
  new.owner_id := coalesce(new.owner_id, auth.uid());
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings','bookings','events','crew','event_crew','milestones','crew_payouts','leads','packages','expenses','muhurat_dates','lab_orders','contracts','shot_templates','shot_done']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
    execute format('drop trigger if exists lww on public.%I', t);
    execute format('create trigger lww before insert or update on public.%I for each row execute function public.shaadidesk_lww()', t);
    execute format('create index if not exists %I on public.%I (owner_id, server_updated_at)', t || '_pull_idx', t);
  end loop;
end $$;
