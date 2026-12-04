-- Bayana core schema: studios, members + roles, synced studio data, activity log.
--
-- Model
--  * A studio is the unit of data. Every synced table has studio_id; a user sees a studio's rows only
--    through studio_members.
--  * Roles: owner (everything), manager (everything except team, payment settings, deleting the studio),
--    crew and editor (NO direct table access at all: they use the column-safe functions at the end, so
--    money columns can never reach their phones).
--  * Synced tables mirror the phone's SQLite tables. updated_at / deleted_at are the phone's ISO timestamps
--    (text, compared exactly as on the phone: last-write-wins). server_updated_at is the server clock and
--    drives "what changed since my last pull". Deletes are soft (deleted_at), so they sync too.
--  * No foreign keys between synced rows: rows from different phones can arrive in any order.

-- Helper functions refer to tables created further down.
set check_function_bodies = off;

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

/* ------------------------------------------------------------------ helpers */

create or replace function private.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Region from the studio's city (spec 6). '' = unknown: the app asks.
create or replace function private.region_for_city(city text) returns text
language sql immutable as $$
  select case
    when lower(coalesce(city, '')) ~ '(chandigarh|mohali|panchkula|zirakpur|delhi|noida|gurgaon|gurugram|faridabad|ghaziabad|punjab|ludhiana|amritsar|jalandhar|patiala|bathinda|haryana|ambala|karnal|panipat|rohtak|hisar|himachal|shimla|kasauli|solan|manali|dharamshala|uttar pradesh|lucknow|kanpur|agra|varanasi|meerut|prayagraj|allahabad|rajasthan|jaipur|udaipur|jodhpur|ajmer|kota|bikaner|dehradun|jammu)'
      then 'north'
    when lower(coalesce(city, '')) ~ '(hyderabad|secunderabad|telangana|warangal|andhra|vijayawada|visakhapatnam|vizag|tirupati|guntur|karnataka|bengaluru|bangalore|mysuru|mysore|mangaluru|mangalore|tamil nadu|chennai|coimbatore|madurai|trichy|kerala|kochi|cochin|thiruvananthapuram|trivandrum|kozhikode|calicut|thrissur)'
      then 'south'
    else ''
  end
$$;

create or replace function private.is_member(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from studio_members m where m.studio_id = sid and m.user_id = auth.uid())
$$;

create or replace function private.has_role(sid uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from studio_members m where m.studio_id = sid and m.user_id = auth.uid() and m.role = any (roles))
$$;

-- Office roles: may read and write the studio's data (money included).
create or replace function private.is_office(sid uuid) returns boolean
language sql stable as $$ select private.has_role(sid, array['owner', 'manager']) $$;

create or replace function private.is_owner(sid uuid) returns boolean
language sql stable as $$ select private.has_role(sid, array['owner']) $$;

create or replace function private.my_crew_id(sid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.crew_id from studio_members m where m.studio_id = sid and m.user_id = auth.uid()
$$;

create or replace function private.email_confirmed() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;

create or replace function private.my_email() returns text
language sql stable security definer set search_path = public, auth as $$
  select lower(u.email) from auth.users u where u.id = auth.uid()
$$;

grant execute on all functions in schema private to authenticated;

-- Timestamp for a change made ON THE SERVER: now, but always after the row's current updated_at,
-- so last-write-wins never drops it when a phone's clock runs ahead.
create or replace function private.next_ts(prev text) returns text
language sql stable as $$
  select to_char(greatest(clock_timestamp(), coalesce(prev::timestamptz + interval '1 millisecond', clock_timestamp())) at time zone 'utc',
                 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

/* ------------------------------------------------------------------ studios, people, roles */

create table public.studios (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  city text not null default '' check (length(city) <= 80),
  phone text not null default '' check (phone ~ '^[0-9]{0,10}$'),
  region text not null default '' check (region in ('', 'north', 'south', 'east', 'west')),
  -- Booking pass: other cities this studio also works in (spec 8).
  nearby_cities text[] not null default '{}',
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (length(full_name) <= 120),
  phone text not null default '' check (phone ~ '^[0-9]{0,10}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.studio_members (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'crew', 'editor')),
  -- The crew row this person is (crew/editor see events/bookings assigned to this crew id).
  crew_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, user_id)
);
create index studio_members_user_idx on public.studio_members (user_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null check (role in ('manager', 'crew', 'editor')),
  crew_id uuid,
  invited_by uuid not null default auth.uid() references auth.users (id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index invites_one_open_idx on public.invites (studio_id, email) where accepted_at is null and cancelled_at is null;
create index invites_email_idx on public.invites (email);

create table public.app_admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  summary text not null default '',
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index activity_log_studio_idx on public.activity_log (studio_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['studios', 'profiles', 'studio_members', 'invites', 'app_admins', 'activity_log'] loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- studios: members read; owner/manager edit details; creating and deleting go through functions below.
grant select, update (name, city, phone, region, nearby_cities) on public.studios to authenticated;
create policy members_read on public.studios for select to authenticated using (private.is_member(id));
create policy office_edit on public.studios for update to authenticated using (private.is_office(id)) with check (private.is_office(id));

-- profiles: your own; office roles can read the names of people in their studios (activity log, team screen).
grant select, insert, update (full_name, phone) on public.profiles to authenticated;
create policy self_all on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy office_reads_team on public.profiles for select to authenticated using (
  exists (select 1 from studio_members m where m.user_id = profiles.id and private.is_office(m.studio_id))
);

-- members: you see your own membership rows; office roles see the studio's team. Changes only via functions.
grant select on public.studio_members to authenticated;
create policy self_or_office on public.studio_members for select to authenticated using (user_id = auth.uid() or private.is_office(studio_id));

-- invites: owner only (spec 5: team management is owner-only).
grant select on public.invites to authenticated;
create policy owner_reads on public.invites for select to authenticated using (private.is_owner(studio_id));

-- app admins: you can only see whether YOU are one. Adding admins is done in the SQL editor.
grant select on public.app_admins to authenticated;
create policy self_read on public.app_admins for select to authenticated using (user_id = auth.uid());

-- activity log: office roles read; rows are written only by triggers/functions.
grant select on public.activity_log to authenticated;
create policy office_reads on public.activity_log for select to authenticated using (private.is_office(studio_id));

create or replace function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid())
$$;

/* ------------------------------------------------------------------ synced studio data */

-- One row per studio: the phone's settings row (id is always 1 there).
create table public.studio_settings (
  studio_id uuid primary key references public.studios (id) on delete cascade,
  id integer not null default 1 check (id = 1),
  studio text not null default '',
  owner text not null default '',
  phone text not null default '',
  upi text not null default '',
  split text not null default '30-40-30',
  markup integer not null default 15,
  reminder_template text not null default '',
  quote_template text not null default '',
  is_sample integer not null default 0,
  gstin text not null default '',
  address text not null default '',
  gst_rate integer not null default 18,
  invoice_prefix text not null default 'BAY',
  invoice_fy text not null default '',
  invoice_next integer not null default 1,
  review_link text not null default '',
  contract_template text not null default '',
  receipt_year text not null default '',
  receipt_next integer not null default 1,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp()
);

create table public.bookings (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  client text not null default '',
  phone text not null default '',
  city text not null default '',
  package text not null default '',
  total bigint not null default 0 check (total >= 0),
  created text not null default '',
  notes text not null default '',
  stage integer not null default 0,
  lock integer not null default 1,
  gst integer not null default 0,
  gst_rate integer not null default 18,
  igst integer not null default 0,
  invoice_no text not null default '',
  package_id uuid,
  gallery_link text not null default '',
  -- Editor who delivers this booking (a crew row; spec 5).
  editor_crew_id uuid,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);

create table public.events (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  booking_id uuid not null,
  type text not null default '',
  date text not null default '',
  time text not null default '',
  venue text not null default '',
  done integer not null default 0,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);
create index events_booking_idx on public.events (studio_id, booking_id);
create index events_date_idx on public.events (studio_id, date);

create table public.crew (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  name text not null default '',
  role text not null default '',
  rate_per_event bigint not null default 0,
  phone text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);

create table public.event_crew (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  event_id uuid not null,
  crew_id uuid not null,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, event_id, crew_id)
);
create index event_crew_crew_idx on public.event_crew (studio_id, crew_id);

create table public.milestones (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  booking_id uuid not null,
  label text not null default '',
  amount bigint not null default 0 check (amount >= 0),
  due text not null default '',
  paid integer not null default 0,
  paid_on text not null default '',
  mode text not null default '',
  receipt_no text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);
create index milestones_booking_idx on public.milestones (studio_id, booking_id);

create table public.crew_payouts (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  crew_id uuid not null,
  booking_id uuid,
  amount bigint not null default 0,
  date text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);

create table public.leads (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  name text not null default '',
  phone text not null default '',
  date text not null default '',
  events_text text not null default '',
  budget bigint not null default 0,
  source text not null default '',
  stage integer not null default 0,
  converted_booking_id uuid,
  package_id uuid,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);
create index leads_date_idx on public.leads (studio_id, date);

create table public.packages (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  name text not null default '',
  events_text text not null default '',
  deliverables text not null default '',
  price bigint not null default 0,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);

create table public.expenses (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  booking_id uuid not null,
  category text not null default 'Other',
  amount bigint not null default 0,
  date text not null default '',
  note text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);

create table public.lab_orders (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  booking_id uuid not null,
  lab text not null default '',
  item text not null default '',
  sent text not null default '',
  expected text not null default '',
  received text not null default '',
  note text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);

create table public.contracts (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null, -- random, also the secret token in the client's accept link
  booking_id uuid not null,
  terms text not null default '',
  created text not null default '',
  accepted_at text not null default '',
  accepted_name text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);
create unique index contracts_token_idx on public.contracts (id);

create table public.shot_templates (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  event_type text not null,
  items text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, event_type)
);

create table public.shot_done (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  event_id uuid not null,
  item text not null,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, event_id, item)
);

-- Last-write-wins on the phone's updated_at + the server clock for pulls. studio_id never moves.
create or replace function private.lww() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at <= old.updated_at then
      return null; -- incoming row is older (or the same): keep what we have
    end if;
    new.studio_id := old.studio_id;
    new.created_at := old.created_at;
  end if;
  if new.updated_at !~ '^\d{4}-\d{2}-\d{2}T' then
    raise exception 'updated_at must be an ISO timestamp';
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['studio_settings', 'bookings', 'events', 'crew', 'event_crew', 'milestones', 'crew_payouts',
                           'leads', 'packages', 'expenses', 'lab_orders', 'contracts', 'shot_templates', 'shot_done'] loop
    execute format('alter table public.%I enable row level security', t);
    -- No DELETE: deletes are soft (deleted_at) so other phones hear about them.
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy office_rw on public.%I for all to authenticated using (private.is_office(studio_id)) with check (private.is_office(studio_id))', t);
    execute format('create trigger lww before insert or update on public.%I for each row execute function private.lww()', t);
    execute format('create index %I on public.%I (studio_id, server_updated_at)', t || '_pull_idx', t);
  end loop;
end $$;

/* ------------------------------------------------------------------ activity log (written by the server only) */

create or replace function private.log(sid uuid, action text, entity text, entity_id text, summary text) returns void
language sql security definer set search_path = public as $$
  insert into activity_log (studio_id, user_id, action, entity, entity_id, summary)
  values (sid, auth.uid(), action, entity, entity_id, left(summary, 300))
$$;

create or replace function private.log_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    perform private.log(new.studio_id, 'booking_deleted', 'booking', new.id::text, new.client);
  elsif new.deleted_at is null and (old.client, old.phone, old.total, old.package, old.stage, old.notes, old.lock, old.gst, old.city)
        is distinct from (new.client, new.phone, new.total, new.package, new.stage, new.notes, new.lock, new.gst, new.city) then
    perform private.log(new.studio_id, 'booking_edited', 'booking', new.id::text, new.client);
  end if;
  return null;
end $$;
create trigger activity after update on public.bookings for each row execute function private.log_booking();

create or replace function private.log_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  select client into who from bookings where studio_id = new.studio_id and id = new.booking_id;
  if old.paid = 0 and new.paid = 1 then
    perform private.log(new.studio_id, 'marked_paid', 'milestone', new.id::text,
      coalesce(who, '') || ' · ' || new.label || ' · ₹' || new.amount || case when new.mode <> '' then ' (' || new.mode || ')' else '' end);
  elsif old.paid = 1 and new.paid = 0 then
    perform private.log(new.studio_id, 'marked_unpaid', 'milestone', new.id::text, coalesce(who, '') || ' · ' || new.label);
  end if;
  return null;
end $$;
create trigger activity after update on public.milestones for each row execute function private.log_milestone();

/* ------------------------------------------------------------------ studio + team functions */

-- Sign-up step: create the studio, make the caller its owner, fill the profile and the studio's settings row.
create or replace function public.create_studio(studio_name text, city text, phone text, full_name text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if length(trim(coalesce(studio_name, ''))) = 0 then raise exception 'studio name required'; end if;
  if coalesce(phone, '') !~ '^[0-9]{0,10}$' then raise exception 'phone must be 10 digits'; end if;
  -- One studio created per account (v1). Re-running after a dropped connection returns the same studio.
  select s.id into sid from studios s join studio_members m on m.studio_id = s.id and m.user_id = auth.uid() and m.role = 'owner'
   where s.created_by = auth.uid() limit 1;
  if sid is not null then return sid; end if;
  insert into studios (name, city, phone, region, created_by)
  values (trim(studio_name), trim(coalesce(city, '')), coalesce(phone, ''), private.region_for_city(city), auth.uid())
  returning id into sid;
  insert into studio_members (studio_id, user_id, role) values (sid, auth.uid(), 'owner');
  insert into profiles (id, full_name, phone) values (auth.uid(), left(trim(coalesce(full_name, '')), 120), coalesce(phone, ''))
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone;
  insert into studio_settings (studio_id, studio, owner, phone, updated_at)
  values (sid, trim(studio_name), left(trim(coalesce(full_name, '')), 120), coalesce(phone, ''), to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  return sid;
end $$;

-- What the app needs after login: which studios, with which role.
create or replace function public.my_studios()
returns table (studio_id uuid, name text, city text, region text, role text, crew_id uuid)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.city, s.region, m.role, m.crew_id
  from studio_members m join studios s on s.id = m.studio_id
  where m.user_id = auth.uid()
  order by m.created_at
$$;

-- Joins every open, unexpired invite for the caller's (verified) email. Returns how many.
create or replace function public.accept_my_invites() returns integer
language plpgsql security definer set search_path = public as $$
declare inv record; n integer := 0;
begin
  if auth.uid() is null or not private.email_confirmed() then return 0; end if;
  for inv in select * from invites
              where email = private.my_email() and accepted_at is null and cancelled_at is null and expires_at > now()
              for update loop
    insert into studio_members (studio_id, user_id, role, crew_id) values (inv.studio_id, auth.uid(), inv.role, inv.crew_id)
    on conflict (studio_id, user_id) do nothing;
    update invites set accepted_at = now() where id = inv.id;
    perform private.log(inv.studio_id, 'member_joined', 'member', auth.uid()::text, inv.email || ' · ' || inv.role);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.invite_member(sid uuid, member_email text, member_role text, member_crew_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare iid uuid; e text := lower(trim(coalesce(member_email, '')));
begin
  if not private.is_owner(sid) then raise exception 'only the owner can invite'; end if;
  if member_role not in ('manager', 'crew', 'editor') then raise exception 'bad role'; end if;
  if member_role in ('crew', 'editor') and member_crew_id is null then raise exception 'crew and editor need a crew member'; end if;
  if member_crew_id is not null and not exists (select 1 from crew where studio_id = sid and id = member_crew_id and deleted_at is null) then
    raise exception 'crew member not found';
  end if;
  if exists (select 1 from studio_members m join auth.users u on u.id = m.user_id where m.studio_id = sid and lower(u.email) = e) then
    raise exception 'already a member';
  end if;
  -- One open invite per email: re-inviting replaces it.
  update invites set cancelled_at = now() where studio_id = sid and email = e and accepted_at is null and cancelled_at is null;
  insert into invites (studio_id, email, role, crew_id) values (sid, e, member_role, member_crew_id) returning id into iid;
  perform private.log(sid, 'member_invited', 'invite', iid::text, e || ' · ' || member_role);
  return iid;
end $$;

create or replace function public.resend_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select studio_id into sid from invites where id = invite_id and accepted_at is null and cancelled_at is null;
  if sid is null or not private.is_owner(sid) then raise exception 'invite not found'; end if;
  update invites set expires_at = now() + interval '7 days' where id = invite_id;
end $$;

create or replace function public.cancel_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select studio_id into sid from invites where id = invite_id and accepted_at is null and cancelled_at is null;
  if sid is null or not private.is_owner(sid) then raise exception 'invite not found'; end if;
  update invites set cancelled_at = now() where id = invite_id;
end $$;

-- Team list for the Team screen (owner) with names and emails.
create or replace function public.studio_team(sid uuid)
returns table (member_id uuid, user_id uuid, full_name text, email text, role text, crew_id uuid, joined_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select m.id, m.user_id, coalesce(p.full_name, ''), coalesce(u.email, ''), m.role, m.crew_id, m.created_at
  from studio_members m
  join auth.users u on u.id = m.user_id
  left join profiles p on p.id = m.user_id
  where m.studio_id = sid and private.is_office(sid)
  order by case m.role when 'owner' then 0 when 'manager' then 1 else 2 end, m.created_at
$$;

create or replace function public.change_member_role(member_id uuid, new_role text, new_crew_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m studio_members;
begin
  select * into m from studio_members where id = member_id for update;
  if m.id is null or not private.is_owner(m.studio_id) then raise exception 'member not found'; end if;
  if new_role not in ('owner', 'manager', 'crew', 'editor') then raise exception 'bad role'; end if;
  if new_role in ('crew', 'editor') and new_crew_id is null then raise exception 'crew and editor need a crew member'; end if;
  if m.role = 'owner' and new_role <> 'owner'
     and (select count(*) from studio_members where studio_id = m.studio_id and role = 'owner') = 1 then
    raise exception 'a studio needs at least one owner';
  end if;
  update studio_members set role = new_role, crew_id = new_crew_id where id = member_id;
  perform private.log(m.studio_id, 'role_changed', 'member', m.user_id::text, m.role || ' → ' || new_role);
end $$;

create or replace function public.remove_member(member_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m studio_members;
begin
  select * into m from studio_members where id = member_id for update;
  if m.id is null or not private.is_owner(m.studio_id) then raise exception 'member not found'; end if;
  if m.role = 'owner' and (select count(*) from studio_members where studio_id = m.studio_id and role = 'owner') = 1 then
    raise exception 'a studio needs at least one owner';
  end if;
  delete from studio_members where id = member_id;
  perform private.log(m.studio_id, 'member_removed', 'member', m.user_id::text, m.role);
end $$;

-- Deletes the studio and ALL its data (owner only). The app asks twice before calling this.
create or replace function public.delete_studio(sid uuid, confirm_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_owner(sid) then raise exception 'only the owner can delete the studio'; end if;
  if not exists (select 1 from studios where id = sid and name = confirm_name) then raise exception 'type the studio name to confirm'; end if;
  delete from studios where id = sid;
end $$;

/* ------------------------------------------------------------------ crew + editor: column-safe functions (no money) */

-- Crew: upcoming events they are assigned to. Only date, time, venue, client name + phone, other crew, shot list.
create or replace function public.crew_assignments()
returns table (studio_id uuid, studio text, event_id uuid, type text, date text, "time" text, venue text,
               client text, client_phone text, city text, done boolean, crew text[], shots text[])
language sql stable security definer set search_path = public as $$
  select e.studio_id, s.name, e.id, e.type, e.date, e.time, e.venue, b.client, b.phone, b.city, e.done = 1,
    array(select c2.name from event_crew x join crew c2 on c2.studio_id = x.studio_id and c2.id = x.crew_id and c2.deleted_at is null
          where x.studio_id = e.studio_id and x.event_id = e.id and x.deleted_at is null and x.crew_id <> m.crew_id order by c2.name),
    coalesce((select array(select trim(l) from unnest(string_to_array(st.items, E'\n')) l where trim(l) <> '')
              from shot_templates st where st.studio_id = e.studio_id and st.event_type = e.type and st.deleted_at is null), '{}')
  from studio_members m
  join studios s on s.id = m.studio_id
  join event_crew ec on ec.studio_id = m.studio_id and ec.crew_id = m.crew_id and ec.deleted_at is null
  join events e on e.studio_id = ec.studio_id and e.id = ec.event_id and e.deleted_at is null
  join bookings b on b.studio_id = e.studio_id and b.id = e.booking_id and b.deleted_at is null
  where m.user_id = auth.uid() and m.crew_id is not null
    and e.date >= to_char(current_date - 1, 'YYYY-MM-DD')
  order by e.date, e.time
$$;

-- Crew (assigned) or office: mark an event done / not done.
create or replace function public.mark_event_done(sid uuid, eid uuid, is_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (private.is_office(sid) or exists (
      select 1 from event_crew ec where ec.studio_id = sid and ec.event_id = eid and ec.deleted_at is null
        and ec.crew_id = private.my_crew_id(sid))) then
    raise exception 'not your event';
  end if;
  update events set done = case when is_done then 1 else 0 end,
         updated_at = private.next_ts(updated_at)
   where studio_id = sid and id = eid and deleted_at is null;
  perform private.log(sid, case when is_done then 'event_done' else 'event_not_done' end, 'event', eid::text, '');
end $$;

-- Editor: bookings they deliver. No money: client, events, stage, gallery link.
create or replace function public.editor_deliveries()
returns table (studio_id uuid, studio text, booking_id uuid, client text, client_phone text, city text,
               stage integer, gallery_link text, events text, last_event text)
language sql stable security definer set search_path = public as $$
  select b.studio_id, s.name, b.id, b.client, b.phone, b.city, b.stage, b.gallery_link,
    coalesce((select string_agg(e.type || ' ' || e.date, ', ' order by e.date) from events e
              where e.studio_id = b.studio_id and e.booking_id = b.id and e.deleted_at is null), ''),
    coalesce((select max(e.date) from events e where e.studio_id = b.studio_id and e.booking_id = b.id and e.deleted_at is null), '')
  from studio_members m
  join studios s on s.id = m.studio_id
  join bookings b on b.studio_id = m.studio_id and b.editor_crew_id = m.crew_id and b.deleted_at is null
  where m.user_id = auth.uid() and m.role = 'editor' and m.crew_id is not null
  order by 7, 10
$$;

-- Editor (assigned) or office: move the delivery stage. The "pay first" lock is checked here on the server,
-- so an editor (who can't see money) still can't mark Delivered while money is due. Stage 5 = Delivered.
create or replace function public.set_delivery_stage(sid uuid, bid uuid, new_stage integer) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings; due bigint;
begin
  if new_stage < 0 or new_stage > 5 then raise exception 'bad stage'; end if;
  select * into b from bookings where studio_id = sid and id = bid and deleted_at is null for update;
  if b.id is null then raise exception 'booking not found'; end if;
  if not (private.is_office(sid) or (private.has_role(sid, array['editor']) and b.editor_crew_id = private.my_crew_id(sid))) then
    raise exception 'not your booking';
  end if;
  if new_stage = 5 and b.lock = 1 then
    select greatest(0, b.total - coalesce(sum(amount) filter (where paid = 1), 0)) into due
      from milestones where studio_id = sid and booking_id = bid and deleted_at is null;
    if coalesce(due, b.total) > 0 then raise exception 'payment due: delivery is locked'; end if;
  end if;
  update bookings set stage = new_stage,
         updated_at = private.next_ts(updated_at)
   where studio_id = sid and id = bid;
end $$;

/* ------------------------------------------------------------------ client contract page (no login) */

create or replace function public.get_contract(token text)
returns table (studio text, client text, terms text, accepted_at text, accepted_name text)
language sql stable security definer set search_path = public as $$
  select coalesce(st.studio, s.name), b.client, k.terms, k.accepted_at, k.accepted_name
  from contracts k
  join studios s on s.id = k.studio_id
  join bookings b on b.studio_id = k.studio_id and b.id = k.booking_id
  left join studio_settings st on st.studio_id = k.studio_id
  where token ~ '^[0-9a-fA-F-]{36}$' and k.id = token::uuid and k.deleted_at is null
  limit 1
$$;

create or replace function public.accept_contract(token text, name text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if token !~ '^[0-9a-fA-F-]{36}$' or length(trim(coalesce(name, ''))) < 2 then return false; end if;
  update contracts set accepted_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         accepted_name = left(trim(name), 120),
         updated_at = private.next_ts(updated_at)
   where id = token::uuid and deleted_at is null and accepted_at = '';
  get diagnostics n = row_count;
  return n > 0;
end $$;

/* ------------------------------------------------------------------ function permissions */

revoke all on all functions in schema public from public, anon;
grant execute on function
  public.is_app_admin(), public.create_studio(text, text, text, text), public.my_studios(), public.accept_my_invites(),
  public.invite_member(uuid, text, text, uuid), public.resend_invite(uuid), public.cancel_invite(uuid), public.studio_team(uuid),
  public.change_member_role(uuid, text, uuid), public.remove_member(uuid), public.delete_studio(uuid, text),
  public.crew_assignments(), public.mark_event_done(uuid, uuid, boolean), public.editor_deliveries(),
  public.set_delivery_stage(uuid, uuid, integer)
  to authenticated;
grant execute on function public.get_contract(text), public.accept_contract(text, text) to anon, authenticated;
-- Internal helpers are not callable through the API.
revoke all on function private.log(uuid, text, text, text, text), private.log_booking(), private.log_milestone(), private.lww(),
  private.touch_updated_at() from public, authenticated;

/* ------------------------------------------------------------------ realtime (RLS still applies) */

alter publication supabase_realtime add table public.bookings, public.events, public.milestones, public.leads;
