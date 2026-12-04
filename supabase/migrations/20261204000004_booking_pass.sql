-- Bayana: Booking pass (studio-to-studio referral, cash fee). Run after 20261204000003_payments.sql.
-- Everything goes through the functions below; phones have NO direct access to these tables.

create table public.booking_passes (
  id uuid primary key default gen_random_uuid(),
  from_studio uuid not null references public.studios (id) on delete cascade,
  to_studio uuid references public.studios (id) on delete set null,
  dates text[] not null check (cardinality(dates) between 1 and 10),
  city text not null check (length(trim(city)) between 2 and 80),
  events text not null default '' check (length(events) <= 200),
  budget_min bigint not null default 0 check (budget_min >= 0),
  budget_max bigint not null default 0 check (budget_max >= budget_min),
  fee_type text not null default 'percent' check (fee_type in ('percent', 'fixed')),
  fee_value numeric(12, 2) not null default 10 check (fee_value >= 0),
  status text not null default 'offered'
    check (status in ('offered', 'accepted', 'shared', 'booked', 'fee_paid', 'closed', 'cancelled', 'declined', 'expired')),
  final_value bigint,
  fee_due bigint,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  accepted_at timestamptz,
  updated_at timestamptz not null default now()
);
create index booking_passes_open_idx on public.booking_passes (status, expires_at);
create index booking_passes_from_idx on public.booking_passes (from_studio, created_at desc);
create index booking_passes_to_idx on public.booking_passes (to_studio, created_at desc);
alter table public.booking_passes enable row level security; -- no policies: only the functions below
revoke all on public.booking_passes from public, anon, authenticated;

-- Client contact lives apart, so no query can leak it by accident.
create table private.pass_contacts (
  pass_id uuid primary key references public.booking_passes (id) on delete cascade,
  client_name text not null check (length(trim(client_name)) between 1 and 120),
  client_phone text not null check (client_phone ~ '^[0-9]{10}$')
);
revoke all on private.pass_contacts from public, anon, authenticated;

create or replace function private.expire_passes() returns void
language sql security definer set search_path = public as $$
  update booking_passes set status = 'expired', updated_at = now() where status = 'offered' and expires_at < now()
$$;

-- The studio is busy on any of these dates (an event that isn't deleted).
create or replace function private.has_clash(sid uuid, ds text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from events e where e.studio_id = sid and e.deleted_at is null and e.date = any (ds))
$$;

-- Same city, or the pass city is in my "nearby cities".
create or replace function private.city_ok(sid uuid, pass_city text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from studios s where s.id = sid and (
    lower(trim(s.city)) = lower(trim(pass_city))
    or lower(trim(pass_city)) = any (select lower(trim(c)) from unnest(s.nearby_cities) c)))
$$;

/* ------------------------------------------------------------------ create / list */

create or replace function public.create_pass(sid uuid, pass_dates text[], pass_city text, pass_events text, budget_from bigint,
  budget_to bigint, fee_kind text, fee numeric, client_name text, client_phone text, consent boolean)
returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; d text;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if consent is not true then raise exception 'client consent needed'; end if;
  if coalesce(cardinality(pass_dates), 0) = 0 then raise exception 'pick a date'; end if;
  foreach d in array pass_dates loop
    if d !~ '^\d{4}-\d{2}-\d{2}$' or to_date(d, 'YYYY-MM-DD')::text <> d then raise exception 'bad date'; end if;
    if d < to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') then raise exception 'date in the past'; end if;
  end loop;
  if fee_kind = 'percent' and (fee < 0 or fee > 50) then raise exception 'fee percent 0-50'; end if;
  if (select count(*) from booking_passes where from_studio = sid and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'max 10 passes a day';
  end if;
  insert into booking_passes (from_studio, dates, city, events, budget_min, budget_max, fee_type, fee_value, created_by)
  values (sid, (select array_agg(distinct x order by x) from unnest(pass_dates) x), trim(pass_city), trim(coalesce(pass_events, '')),
          coalesce(budget_from, 0), coalesce(budget_to, 0), fee_kind, fee, auth.uid())
  returning id into pid;
  insert into private.pass_contacts (pass_id, client_name, client_phone) values (pid, trim(client_name), client_phone);
  perform private.log(sid, 'pass_offered', 'pass', pid::text, trim(pass_city) || ' · ' || array_to_string(pass_dates, ', '));
  return pid;
end $$;

-- Passes my studio can take: other studios', still open, my city (or nearby), and I'm free on every date.
-- Never the client's name or phone.
create or replace function public.available_passes(sid uuid)
returns table (id uuid, studio text, dates text[], city text, events text, budget_min bigint, budget_max bigint,
               fee_type text, fee_value numeric, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  perform private.expire_passes();
  return query
    select p.id, s.name, p.dates, p.city, p.events, p.budget_min, p.budget_max, p.fee_type, p.fee_value, p.expires_at
      from booking_passes p join studios s on s.id = p.from_studio
     where p.status = 'offered' and p.from_studio <> sid and private.city_ok(sid, p.city) and not private.has_clash(sid, p.dates)
     order by p.dates[1], p.created_at;
end $$;

-- Passes I sent or took. Client name/phone only: to the studio that sent it, or to the taker after it was shared.
create or replace function public.my_passes(sid uuid)
returns table (id uuid, direction text, other_studio text, other_phone text, other_upi text, dates text[], city text, events text,
               budget_min bigint, budget_max bigint, fee_type text, fee_value numeric, status text, final_value bigint, fee_due bigint,
               client_name text, client_phone text, created_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  perform private.expire_passes();
  return query
    select p.id, case when p.from_studio = sid then 'sent' else 'taken' end,
           o.name, o.phone, case when p.from_studio <> sid then coalesce(st.upi, '') else '' end,
           p.dates, p.city, p.events, p.budget_min, p.budget_max, p.fee_type, p.fee_value, p.status, p.final_value, p.fee_due,
           case when p.from_studio = sid or p.status in ('shared', 'booked', 'fee_paid', 'closed') then c.client_name else '' end,
           case when p.from_studio = sid or p.status in ('shared', 'booked', 'fee_paid', 'closed') then c.client_phone else '' end,
           p.created_at, p.expires_at
      from booking_passes p
      left join studios o on o.id = case when p.from_studio = sid then p.to_studio else p.from_studio end
      left join studio_settings st on st.studio_id = p.from_studio
      left join private.pass_contacts c on c.pass_id = p.id
     where p.from_studio = sid or p.to_studio = sid
     order by p.created_at desc
     limit 200;
end $$;

/* ------------------------------------------------------------------ status changes */

create or replace function private.pass_for_update(pid uuid) returns public.booking_passes
language plpgsql security definer set search_path = public as $$
declare p booking_passes;
begin
  perform private.expire_passes();
  select * into p from booking_passes where id = pid for update;
  if not found then raise exception 'pass not found'; end if;
  return p;
end $$;

create or replace function public.accept_pass(sid uuid, pass_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p booking_passes;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  p := private.pass_for_update(pass_id);
  if p.from_studio = sid then raise exception 'cannot take your own pass'; end if;
  if p.status <> 'offered' then raise exception 'pass is no longer open'; end if;
  if not private.city_ok(sid, p.city) then raise exception 'not allowed'; end if;
  if private.has_clash(sid, p.dates) then raise exception 'you have an event on that date'; end if;
  update booking_passes set status = 'accepted', to_studio = sid, accepted_at = now(), updated_at = now() where id = pass_id;
  perform private.log(p.from_studio, 'pass_accepted', 'pass', pass_id::text, (select name from studios where id = sid));
  perform private.log(sid, 'pass_taken', 'pass', pass_id::text, p.city);
end $$;

-- Passing studio confirms: the client's details go to the taker, as a new lead in their studio.
create or replace function public.share_pass(sid uuid, pass_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p booking_passes; c record;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  p := private.pass_for_update(pass_id);
  if p.from_studio <> sid then raise exception 'not allowed'; end if;
  if p.status <> 'accepted' then raise exception 'pass is not waiting for you'; end if;
  select * into c from private.pass_contacts where pass_contacts.pass_id = p.id;
  update booking_passes set status = 'shared', updated_at = now() where id = pass_id;
  insert into leads (studio_id, id, name, phone, date, events_text, budget, source, stage, updated_at)
  values (p.to_studio, gen_random_uuid(), c.client_name, c.client_phone, p.dates[1], p.events, p.budget_max,
          'Booking pass', 0, private.next_ts(null));
  perform private.log(sid, 'pass_shared', 'pass', pass_id::text, c.client_name);
end $$;

-- Taker: the client booked. Fee = % of the final value, or the fixed amount.
create or replace function public.pass_booked(sid uuid, pass_id uuid, booked_value bigint) returns void
language plpgsql security definer set search_path = public as $$
declare p booking_passes;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  p := private.pass_for_update(pass_id);
  if p.to_studio is distinct from sid then raise exception 'not allowed'; end if;
  if p.status <> 'shared' then raise exception 'wrong step'; end if;
  if booked_value is null or booked_value <= 0 then raise exception 'enter the booking value'; end if;
  update booking_passes set status = 'booked', final_value = booked_value,
         fee_due = case when fee_type = 'fixed' then round(fee_value)::bigint else round(booked_value * fee_value / 100)::bigint end,
         updated_at = now()
   where id = pass_id;
end $$;

-- Taker marks the fee paid; the passing studio confirms it arrived (then it's closed).
create or replace function public.pass_fee_paid(sid uuid, pass_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p booking_passes;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  p := private.pass_for_update(pass_id);
  if p.to_studio is distinct from sid then raise exception 'not allowed'; end if;
  if p.status <> 'booked' then raise exception 'wrong step'; end if;
  update booking_passes set status = 'fee_paid', updated_at = now() where id = pass_id;
end $$;

create or replace function public.pass_fee_received(sid uuid, pass_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p booking_passes;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  p := private.pass_for_update(pass_id);
  if p.from_studio <> sid then raise exception 'not allowed'; end if;
  if p.status not in ('booked', 'fee_paid') then raise exception 'wrong step'; end if;
  update booking_passes set status = 'closed', updated_at = now() where id = pass_id;
  perform private.log(sid, 'pass_fee_received', 'pass', pass_id::text, '₹' || coalesce(p.fee_due, 0));
end $$;

-- Passing studio cancels (before sharing); either side records "client said no" (after accepting).
create or replace function public.end_pass(sid uuid, pass_id uuid, why text) returns void
language plpgsql security definer set search_path = public as $$
declare p booking_passes;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  p := private.pass_for_update(pass_id);
  if why = 'cancelled' then
    if p.from_studio <> sid or p.status not in ('offered', 'accepted') then raise exception 'not allowed'; end if;
  elsif why = 'declined' then
    if sid not in (p.from_studio, p.to_studio) or p.status not in ('accepted', 'shared') then raise exception 'not allowed'; end if;
  else
    raise exception 'bad reason';
  end if;
  update booking_passes set status = why, updated_at = now() where id = pass_id;
end $$;

/* ------------------------------------------------------------------ grants */

revoke all on function private.expire_passes(), private.has_clash(uuid, text[]), private.city_ok(uuid, text),
  private.pass_for_update(uuid) from public, authenticated;
revoke all on function public.create_pass(uuid, text[], text, text, bigint, bigint, text, numeric, text, text, boolean),
  public.available_passes(uuid), public.my_passes(uuid), public.accept_pass(uuid, uuid), public.share_pass(uuid, uuid),
  public.pass_booked(uuid, uuid, bigint), public.pass_fee_paid(uuid, uuid), public.pass_fee_received(uuid, uuid),
  public.end_pass(uuid, uuid, text) from public, anon;
grant execute on function public.create_pass(uuid, text[], text, text, bigint, bigint, text, numeric, text, text, boolean),
  public.available_passes(uuid), public.my_passes(uuid), public.accept_pass(uuid, uuid), public.share_pass(uuid, uuid),
  public.pass_booked(uuid, uuid, bigint), public.pass_fee_paid(uuid, uuid), public.pass_fee_received(uuid, uuid),
  public.end_pass(uuid, uuid, text) to authenticated;
