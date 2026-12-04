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
  foreach t in array array['settings','bookings','events','crew','event_crew','milestones','crew_payouts','leads','packages','expenses','muhurat_dates']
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
