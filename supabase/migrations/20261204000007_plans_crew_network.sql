-- Phase 10a (spec 12.0 + 12.1): plans (Free / Pro) with server-side feature gating, and the Crew Network:
-- freelancer profiles, availability, booking requests between studios and freelancers, ratings, blocks, reports,
-- admin verify/suspend, and a small notifications inbox (+ push tokens) that later phases reuse.
--
-- Privacy rules enforced here (not only in the app):
--  - A freelancer never sees a studio's bookings, clients or money. They see only their own requests
--    (date, event type, venue area, call time, rate) and, once confirmed, the studio's name and phone.
--  - A studio sees freelancers' public profile and whether they are free on the dates asked. Never their other
--    requests, other studios, or their phone before a request is confirmed.
--  - Studio B never sees studio A's requests.

/* ================================================================== plans */

create table public.plans (
  key text primary key check (key in ('free', 'pro')),
  name text not null,
  features text[] not null default '{}'
);
insert into public.plans (key, name, features) values
  ('free', 'Free', '{}'),
  ('pro', 'Pro', array['autopilot', 'date_hold', 'crew_network', 'booking_pass']);
alter table public.plans enable row level security;
grant select on public.plans to authenticated;
create policy everyone_reads on public.plans for select to authenticated using (true);

create table public.studio_plan (
  studio_id uuid primary key references public.studios (id) on delete cascade,
  plan text not null default 'free' references public.plans (key),
  -- Last day (IST) Pro is valid. null = no end date.
  valid_until date,
  note text not null default '' check (length(note) <= 200),
  set_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.studio_plan enable row level security;
grant select on public.studio_plan to authenticated;
create policy members_read on public.studio_plan for select to authenticated using (private.is_member(studio_id));
create trigger touch before update on public.studio_plan for each row execute function private.touch_updated_at();

-- A studio asks for Pro; the admin sees it in the admin screen. (Billing comes later: TODO subscription billing.)
create table public.plan_requests (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  requested_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index plan_requests_one_open on public.plan_requests (studio_id) where done_at is null;
alter table public.plan_requests enable row level security; -- functions only

create or replace function private.plan_of(sid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select 'pro' from studio_plan p
                    where p.studio_id = sid and p.plan = 'pro'
                      and (p.valid_until is null or p.valid_until >= (now() at time zone 'Asia/Kolkata')::date)), 'free')
$$;

create or replace function private.has_feature(sid uuid, feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select feature = any (p.features) from plans p where p.key = private.plan_of(sid)), false)
$$;

-- The app's plan check (members only). The server checks again inside every Pro function / trigger.
create or replace function public.studio_features(sid uuid)
returns table (plan text, valid_until date, features text[], requested boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_member(sid) then raise exception 'not allowed'; end if;
  return query
    select private.plan_of(sid),
           (select p.valid_until from studio_plan p where p.studio_id = sid and p.plan = 'pro'),
           (select pl.features from plans pl where pl.key = private.plan_of(sid)),
           exists (select 1 from plan_requests r where r.studio_id = sid and r.done_at is null);
end $$;

create or replace function public.request_pro(sid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  insert into plan_requests (studio_id) values (sid) on conflict do nothing;
  perform private.log(sid, 'pro_requested', 'studio', sid::text, '');
end $$;

-- Admin (app_admins) only: set a studio's plan.
create or replace function public.admin_set_plan(sid uuid, new_plan text, until date, why text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'admins only'; end if;
  if new_plan not in ('free', 'pro') then raise exception 'bad plan'; end if;
  if not exists (select 1 from studios where id = sid) then raise exception 'no such studio'; end if;
  insert into studio_plan (studio_id, plan, valid_until, note, set_by)
  values (sid, new_plan, case when new_plan = 'pro' then until end, left(coalesce(why, ''), 200), auth.uid())
  on conflict (studio_id) do update set plan = excluded.plan, valid_until = excluded.valid_until, note = excluded.note,
                                        set_by = excluded.set_by;
  update plan_requests set done_at = now() where studio_id = sid and done_at is null;
  perform private.log(sid, 'plan_set', 'studio', sid::text, new_plan || coalesce(' till ' || until::text, ''));
end $$;

create or replace function public.admin_studios(q text)
returns table (id uuid, name text, city text, plan text, valid_until date, requested boolean, members bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'admins only'; end if;
  return query
    select s.id, s.name, s.city, private.plan_of(s.id),
           (select p.valid_until from studio_plan p where p.studio_id = s.id and p.plan = 'pro'),
           exists (select 1 from plan_requests r where r.studio_id = s.id and r.done_at is null) as req,
           (select count(*) from studio_members m where m.studio_id = s.id),
           s.created_at
    from studios s
    where coalesce(trim(q), '') = '' or s.name ilike '%' || trim(q) || '%' or s.city ilike '%' || trim(q) || '%'
    order by req desc, s.created_at desc
    limit 100;
end $$;

-- Booking Pass is Pro: posting a pass needs Pro. (Taking another studio's pass stays free.)
create or replace function private.pass_needs_pro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not private.has_feature(new.from_studio, 'booking_pass') then raise exception 'Pro feature: booking pass'; end if;
  return new;
end $$;
create trigger pro_only before insert on public.booking_passes for each row execute function private.pass_needs_pro();

-- Studios that already used Booking Pass keep it: 90 days of Pro so nothing they started breaks. Nothing is deleted.
insert into public.studio_plan (studio_id, plan, valid_until, note)
select distinct from_studio, 'pro', ((now() at time zone 'Asia/Kolkata')::date + 90), 'Existing Booking Pass user'
from public.booking_passes
on conflict (studio_id) do nothing;

/* ================================================================== notifications inbox + push tokens */

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (length(title) <= 120),
  body text not null default '' check (length(body) <= 400),
  -- App screen to open, e.g. /freelancer
  route text not null default '' check (route ~ '^(/[a-z-]+(/[A-Za-z0-9-]+)?)?$'),
  read_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_push_idx on public.notifications (created_at) where pushed_at is null;
alter table public.notifications enable row level security;
grant select on public.notifications to authenticated;
create policy own_read on public.notifications for select to authenticated using (user_id = auth.uid());

create table public.push_tokens (
  token text primary key check (token ~ '^ExponentPushToken\[[A-Za-z0-9_-]{10,100}\]$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null default '' check (platform in ('', 'android', 'ios')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security; -- functions + the push Edge Function (service role) only

create or replace function private.notify(uid uuid, t text, b text, r text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, title, body, route) values (uid, left(t, 120), left(coalesce(b, ''), 400), coalesce(r, ''))
$$;

-- Every owner/manager of a studio.
create or replace function private.notify_office(sid uuid, t text, b text, r text) returns void
language sql security definer set search_path = public as $$
  select private.notify(m.user_id, t, b, r) from studio_members m where m.studio_id = sid and m.role in ('owner', 'manager')
$$;

create or replace function public.save_push_token(push_token text, os text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  insert into push_tokens (token, user_id, platform) values (push_token, auth.uid(), coalesce(os, ''))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
  -- At most 5 phones per person.
  delete from push_tokens where user_id = auth.uid() and token not in
    (select token from push_tokens where user_id = auth.uid() order by updated_at desc limit 5);
end $$;

create or replace function public.drop_push_token(push_token text) returns void
language sql security definer set search_path = public as $$
  delete from push_tokens where token = push_token and user_id = auth.uid()
$$;

create or replace function public.my_notifications()
returns table (id uuid, title text, body text, route text, read boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select n.id, n.title, n.body, n.route, n.read_at is not null, n.created_at from notifications n
  where n.user_id = auth.uid() and n.created_at > now() - interval '60 days'
  order by n.created_at desc limit 50
$$;

create or replace function public.read_notifications() returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now() where user_id = auth.uid() and read_at is null
$$;

/* ================================================================== freelancer profiles */

create table public.freelancers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 120),
  city text not null check (length(trim(city)) between 2 and 80),
  roles text[] not null check (cardinality(roles) between 1 and 6
    and roles <@ array['Photographer', 'Cinematographer', 'Drone', 'Candid', 'Editor', 'Assistant']),
  experience integer not null default 0 check (experience between 0 and 60),
  rate_min bigint not null default 0 check (rate_min >= 0),
  rate_max bigint not null default 0 check (rate_max >= rate_min and rate_max <= 10000000),
  equipment text not null default '' check (length(equipment) <= 1000),
  portfolio text[] not null default '{}' check (cardinality(portfolio) <= 5),
  languages text[] not null default '{}' check (cardinality(languages) <= 8),
  -- Shared with a studio only after a request is confirmed.
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  hidden boolean not null default false,
  verified boolean not null default false,
  suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index freelancers_city_idx on public.freelancers (lower(trim(city)));
alter table public.freelancers enable row level security;
grant select on public.freelancers to authenticated;
create policy self_read on public.freelancers for select to authenticated using (user_id = auth.uid());
create trigger touch before update on public.freelancers for each row execute function private.touch_updated_at();

-- Free = no row. 'busy' from a confirmed request carries its request id (and is freed if that request is cancelled).
create table public.freelancer_days (
  freelancer_id uuid not null references public.freelancers (user_id) on delete cascade,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  status text not null check (status in ('busy', 'tentative')),
  request_id uuid,
  updated_at timestamptz not null default now(),
  primary key (freelancer_id, date)
);
alter table public.freelancer_days enable row level security;
grant select on public.freelancer_days to authenticated;
create policy self_read on public.freelancer_days for select to authenticated using (freelancer_id = auth.uid());

-- A studio crew row can point at the freelancer it came from (server-only column; phones keep their own crew list).
alter table public.crew add column freelancer_id uuid references auth.users (id) on delete set null;
create index crew_freelancer_idx on public.crew (studio_id, freelancer_id);

create or replace function private.ymd_ok(d text) returns boolean
language plpgsql immutable as $$
begin
  return d ~ '^\d{4}-\d{2}-\d{2}$' and to_date(d, 'YYYY-MM-DD')::text = d;
exception when others then return false;
end $$;

create or replace function private.today_ist() returns text
language sql stable as $$ select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') $$;

-- Create or update my freelancer profile. Every field checked here.
create or replace function public.save_freelancer(p_name text, p_city text, p_roles text[], p_experience integer,
  p_rate_min bigint, p_rate_max bigint, p_equipment text, p_portfolio text[], p_languages text[], p_phone text, p_hidden boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare l text; links text[]; langs text[];
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if coalesce(p_phone, '') !~ '^[6-9][0-9]{9}$' then raise exception 'phone must be a 10-digit mobile'; end if;
  links := array(select trim(x) from unnest(coalesce(p_portfolio, '{}')) x where trim(x) <> '');
  foreach l in array links loop
    if l !~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/\S*)?$' or length(l) > 300 then raise exception 'portfolio links must start with https://'; end if;
  end loop;
  langs := array(select distinct left(trim(x), 30) from unnest(coalesce(p_languages, '{}')) x where trim(x) <> '');
  insert into freelancers (user_id, name, city, roles, experience, rate_min, rate_max, equipment, portfolio, languages, phone, hidden)
  values (auth.uid(), trim(p_name), trim(p_city), array(select distinct unnest(coalesce(p_roles, '{}'))), coalesce(p_experience, 0),
          coalesce(p_rate_min, 0), coalesce(p_rate_max, 0), trim(coalesce(p_equipment, '')), links, langs, p_phone,
          coalesce(p_hidden, false))
  on conflict (user_id) do update set name = excluded.name, city = excluded.city, roles = excluded.roles,
    experience = excluded.experience, rate_min = excluded.rate_min, rate_max = excluded.rate_max, equipment = excluded.equipment,
    portfolio = excluded.portfolio, languages = excluded.languages, phone = excluded.phone, hidden = excluded.hidden;
end $$;

-- My own days (next 400 days).
create or replace function public.my_days()
returns table (date text, status text, booked boolean)
language sql stable security definer set search_path = public as $$
  select d.date, d.status, d.request_id is not null from freelancer_days d
  where d.freelancer_id = auth.uid() and d.date >= to_char(current_date - 1, 'YYYY-MM-DD') order by d.date limit 400
$$;

-- Mark days free / busy / tentative. Days taken by a confirmed booking stay busy (cancel the booking instead).
create or replace function public.set_my_days(day_list text[], new_status text) returns integer
language plpgsql security definer set search_path = public as $$
declare d text; n integer := 0;
begin
  if not exists (select 1 from freelancers where user_id = auth.uid()) then raise exception 'make your profile first'; end if;
  if new_status not in ('free', 'busy', 'tentative') then raise exception 'bad status'; end if;
  if coalesce(cardinality(day_list), 0) not between 1 and 62 then raise exception 'pick 1 to 62 days'; end if;
  foreach d in array day_list loop
    if not private.ymd_ok(d) then raise exception 'bad date'; end if;
    if exists (select 1 from freelancer_days x where x.freelancer_id = auth.uid() and x.date = d and x.request_id is not null) then
      continue;
    end if;
    if new_status = 'free' then
      delete from freelancer_days x where x.freelancer_id = auth.uid() and x.date = d;
    else
      insert into freelancer_days (freelancer_id, date, status) values (auth.uid(), d, new_status)
      on conflict (freelancer_id, date) do update set status = excluded.status, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

/* ================================================================== requests, ratings, blocks, reports */

create table public.crew_requests (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  freelancer_id uuid not null references public.freelancers (user_id) on delete cascade,
  event_id uuid not null,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  event_type text not null default '' check (length(event_type) <= 60),
  venue_area text not null default '' check (length(venue_area) <= 120),
  call_time text not null default '' check (length(call_time) <= 20),
  role text not null check (role in ('Photographer', 'Cinematographer', 'Drone', 'Candid', 'Editor', 'Assistant')),
  note text not null default '' check (length(note) <= 300),
  offered_rate bigint not null check (offered_rate > 0 and offered_rate <= 10000000),
  counter_rate bigint check (counter_rate > 0 and counter_rate <= 10000000),
  agreed_rate bigint,
  status text not null default 'open' check (status in ('open', 'countered', 'accepted', 'declined', 'cancelled')),
  expires_at timestamptz not null default now() + interval '24 hours',
  responded_at timestamptz,
  crew_id uuid,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crew_requests_studio_idx on public.crew_requests (studio_id, created_at desc);
create index crew_requests_freelancer_idx on public.crew_requests (freelancer_id, created_at desc);
alter table public.crew_requests enable row level security;
grant select on public.crew_requests to authenticated;
-- Each side sees only its own requests. All writes go through the functions below.
create policy parties_read on public.crew_requests for select to authenticated
  using (freelancer_id = auth.uid() or private.is_office(studio_id));
create trigger touch before update on public.crew_requests for each row execute function private.touch_updated_at();

create table public.crew_ratings (
  request_id uuid not null references public.crew_requests (id) on delete cascade,
  -- 'studio' = the studio rated the freelancer; 'freelancer' = the freelancer rated the studio (paid on time?).
  by_side text not null check (by_side in ('studio', 'freelancer')),
  stars integer not null check (stars between 1 and 5),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now(),
  primary key (request_id, by_side)
);
alter table public.crew_ratings enable row level security; -- functions only (averages + counts are shown, not notes of others)

create table public.crew_blocks (
  studio_id uuid not null references public.studios (id) on delete cascade,
  freelancer_id uuid not null references public.freelancers (user_id) on delete cascade,
  by_side text not null check (by_side in ('studio', 'freelancer')),
  created_at timestamptz not null default now(),
  primary key (studio_id, freelancer_id, by_side)
);
alter table public.crew_blocks enable row level security; -- functions only

create table public.crew_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null default auth.uid() references auth.users (id) on delete cascade,
  studio_id uuid references public.studios (id) on delete cascade,
  freelancer_id uuid references public.freelancers (user_id) on delete cascade,
  reason text not null check (length(trim(reason)) between 3 and 500),
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.crew_reports enable row level security; -- functions only

create or replace function private.blocked(sid uuid, fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from crew_blocks b where b.studio_id = sid and b.freelancer_id = fid)
$$;

create or replace function private.freelancer_rating(fid uuid) returns table (avg numeric, n bigint)
language sql stable security definer set search_path = public as $$
  select round(avg(r.stars)::numeric, 1), count(r.*) from crew_ratings r join crew_requests q on q.id = r.request_id
  where q.freelancer_id = fid and r.by_side = 'studio'
$$;

create or replace function private.studio_rating(sid uuid) returns table (avg numeric, n bigint)
language sql stable security definer set search_path = public as $$
  select round(avg(r.stars)::numeric, 1), count(r.*) from crew_ratings r join crew_requests q on q.id = r.request_id
  where q.studio_id = sid and r.by_side = 'freelancer'
$$;

-- Studio: "Crew dhoondo". Available freelancers for every date asked, in that city, with that role, within budget.
-- Verified first, then rating. No phone, no other requests, no other studios.
create or replace function public.find_crew(sid uuid, day_list text[], in_city text, want_role text, max_rate bigint)
returns table (freelancer_id uuid, name text, city text, roles text[], experience integer, rate_min bigint, rate_max bigint,
               equipment text, portfolio text[], languages text[], verified boolean, rating numeric, ratings bigint,
               tentative boolean)
language plpgsql stable security definer set search_path = public as $$
declare d text;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if coalesce(cardinality(day_list), 0) not between 1 and 10 then raise exception 'pick 1 to 10 dates'; end if;
  foreach d in array day_list loop if not private.ymd_ok(d) then raise exception 'bad date'; end if; end loop;
  if length(trim(coalesce(in_city, ''))) < 2 then raise exception 'pick a city'; end if;
  return query
    select f.user_id, f.name, f.city, f.roles, f.experience, f.rate_min, f.rate_max, f.equipment, f.portfolio, f.languages,
           f.verified, r.avg, r.n,
           exists (select 1 from freelancer_days x where x.freelancer_id = f.user_id and x.date = any (day_list) and x.status = 'tentative')
    from freelancers f
    cross join lateral private.freelancer_rating(f.user_id) r
    where not f.hidden and not f.suspended and f.user_id <> auth.uid()
      and lower(trim(f.city)) = lower(trim(in_city))
      and (coalesce(want_role, '') = '' or want_role = any (f.roles))
      and (coalesce(max_rate, 0) <= 0 or f.rate_min <= max_rate)
      and not private.blocked(sid, f.user_id)
      and not exists (select 1 from freelancer_days x where x.freelancer_id = f.user_id and x.date = any (day_list) and x.status = 'busy')
    order by f.verified desc, r.avg desc nulls last, r.n desc, f.name
    limit 50;
end $$;

-- Studio sends a booking request for one of its events. Pro only. Max 20 a day. Freelancer must be free.
create or replace function public.send_crew_request(sid uuid, fid uuid, eid uuid, want_role text, rate bigint,
  area text, call_at text, msg text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare e record; f record; rid uuid;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if not private.has_feature(sid, 'crew_network') then raise exception 'Pro feature: crew network'; end if;
  if coalesce(rate, 0) <= 0 or rate > 10000000 then raise exception 'offer a rate'; end if;
  if coalesce(want_role, '') not in ('Photographer', 'Cinematographer', 'Drone', 'Candid', 'Editor', 'Assistant') then
    raise exception 'pick a role';
  end if;
  if (select count(*) from crew_requests where studio_id = sid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'max 20 requests a day';
  end if;
  select * into f from freelancers where user_id = fid;
  if f is null or f.hidden or f.suspended then raise exception 'freelancer not available'; end if;
  if private.blocked(sid, fid) then raise exception 'freelancer not available'; end if;
  select ev.* into e from events ev join bookings b on b.studio_id = ev.studio_id and b.id = ev.booking_id and b.deleted_at is null
   where ev.studio_id = sid and ev.id = eid and ev.deleted_at is null;
  if e is null then raise exception 'event not found'; end if;
  if not private.ymd_ok(e.date) or e.date < private.today_ist() then raise exception 'event date is in the past'; end if;
  if exists (select 1 from freelancer_days x where x.freelancer_id = fid and x.date = e.date and x.status = 'busy') then
    raise exception 'freelancer is busy that day';
  end if;
  if exists (select 1 from crew_requests q where q.studio_id = sid and q.freelancer_id = fid and q.event_id = eid
             and (q.status = 'accepted' or (q.status in ('open', 'countered') and q.expires_at > now()))) then
    raise exception 'already requested';
  end if;
  insert into crew_requests (studio_id, freelancer_id, event_id, date, event_type, venue_area, call_time, role, note, offered_rate)
  values (sid, fid, eid, e.date, left(e.type, 60), left(trim(coalesce(nullif(trim(area), ''), e.venue)), 120),
          left(trim(coalesce(nullif(trim(call_at), ''), e.time)), 20), coalesce(want_role, ''), left(trim(coalesce(msg, '')), 300), rate)
  returning id into rid;
  perform private.notify(fid, 'New booking request', (select name from studios where id = sid) || ' · ' || e.type || ' · ' || e.date
          || ' · ₹' || rate, '/freelancer');
  perform private.log(sid, 'crew_requested', 'crew_request', rid::text, f.name || ' · ' || e.date);
  return rid;
end $$;

-- Confirms a request: crew row in the studio, assigned to the event at the agreed rate (= the payout entry in
-- the crew ledger), the day marked busy, other open requests for that day closed, both sides told.
create or replace function private.confirm_request(rid uuid, rate bigint) returns void
language plpgsql security definer set search_path = public as $$
declare q record; f record; cid uuid; now_ts text := private.next_ts(null); other record;
begin
  select * into q from crew_requests where id = rid for update;
  select * into f from freelancers where user_id = q.freelancer_id;
  if exists (select 1 from freelancer_days x where x.freelancer_id = q.freelancer_id and x.date = q.date and x.status = 'busy'
             and x.request_id is distinct from rid) then
    raise exception 'freelancer is busy that day';
  end if;
  if not exists (select 1 from events e where e.studio_id = q.studio_id and e.id = q.event_id and e.deleted_at is null) then
    raise exception 'event was deleted';
  end if;
  select c.id into cid from crew c where c.studio_id = q.studio_id and c.freelancer_id = q.freelancer_id
   order by (c.deleted_at is null) desc limit 1;
  if cid is null then
    cid := gen_random_uuid();
    insert into crew (studio_id, id, name, role, rate_per_event, phone, updated_at, freelancer_id)
    values (q.studio_id, cid, f.name, q.role, rate, f.phone, now_ts, q.freelancer_id);
  else
    update crew set deleted_at = null, phone = f.phone, updated_at = private.next_ts(updated_at)
     where studio_id = q.studio_id and id = cid;
  end if;
  insert into event_crew (studio_id, event_id, crew_id, rate, updated_at)
  values (q.studio_id, q.event_id, cid, rate, now_ts)
  on conflict (studio_id, event_id, crew_id) do update
    set rate = excluded.rate, deleted_at = null, updated_at = private.next_ts(event_crew.updated_at);
  insert into freelancer_days (freelancer_id, date, status, request_id) values (q.freelancer_id, q.date, 'busy', rid)
  on conflict (freelancer_id, date) do update set status = 'busy', request_id = rid, updated_at = now();
  update crew_requests set status = 'accepted', agreed_rate = rate, responded_at = now(), crew_id = cid where id = rid;
  -- The day is taken: other studios' open requests for it close.
  for other in select id, studio_id from crew_requests
                where freelancer_id = q.freelancer_id and date = q.date and id <> rid and status in ('open', 'countered') loop
    update crew_requests set status = 'declined', responded_at = now() where id = other.id;
    perform private.notify_office(other.studio_id, 'Request declined', f.name || ' is booked on ' || q.date, '/crew-find');
  end loop;
  perform private.notify(q.freelancer_id, 'Booking confirmed', (select name from studios where id = q.studio_id) || ' · ' || q.event_type
          || ' · ' || q.date || ' · ₹' || rate, '/freelancer');
  perform private.notify_office(q.studio_id, 'Crew confirmed', f.name || ' · ' || q.event_type || ' · ' || q.date || ' · ₹' || rate,
          '/crew-find');
  perform private.log(q.studio_id, 'crew_confirmed', 'crew_request', rid::text, f.name || ' · ' || q.date || ' · ₹' || rate);
end $$;

-- Freelancer: accept / decline / counter (once). Within 24 hours.
create or replace function public.answer_crew_request(rid uuid, answer text, rate bigint) returns void
language plpgsql security definer set search_path = public as $$
declare q record;
begin
  select * into q from crew_requests where id = rid and freelancer_id = auth.uid() for update;
  if q is null then raise exception 'not your request'; end if;
  if q.status <> 'open' or q.expires_at <= now() then raise exception 'request is closed'; end if;
  if answer = 'accept' then
    perform private.confirm_request(rid, q.offered_rate);
  elsif answer = 'decline' then
    update crew_requests set status = 'declined', responded_at = now() where id = rid;
    perform private.notify_office(q.studio_id, 'Request declined', q.event_type || ' · ' || q.date, '/crew-find');
  elsif answer = 'counter' then
    if coalesce(rate, 0) <= 0 or rate > 10000000 or rate = q.offered_rate then raise exception 'enter your rate'; end if;
    update crew_requests set status = 'countered', counter_rate = rate, responded_at = now(),
           expires_at = now() + interval '24 hours' where id = rid;
    perform private.notify_office(q.studio_id, 'Counter offer', q.event_type || ' · ' || q.date || ' · ₹' || rate, '/crew-find');
  else
    raise exception 'bad answer';
  end if;
end $$;

-- Studio: accept a counter, or cancel a request (also a confirmed one: the day is freed, the event assignment removed).
create or replace function public.studio_crew_answer(rid uuid, answer text) returns void
language plpgsql security definer set search_path = public as $$
declare q public.crew_requests;
begin
  select * into q from crew_requests where id = rid for update;
  if q is null or not private.is_office(q.studio_id) then raise exception 'not allowed'; end if;
  if answer = 'accept' then
    if q.status <> 'countered' or q.expires_at <= now() then raise exception 'request is closed'; end if;
    if not private.has_feature(q.studio_id, 'crew_network') then raise exception 'Pro feature: crew network'; end if;
    perform private.confirm_request(rid, q.counter_rate);
  elsif answer = 'cancel' then
    perform private.cancel_request(q, 'studio');
  else
    raise exception 'bad answer';
  end if;
end $$;

-- Freelancer cancels a confirmed booking (or a counter they sent).
create or replace function public.freelancer_cancel(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.crew_requests;
begin
  select * into q from crew_requests where id = rid and freelancer_id = auth.uid() for update;
  if q is null then raise exception 'not your request'; end if;
  perform private.cancel_request(q, 'freelancer');
end $$;

create or replace function private.cancel_request(q public.crew_requests, side text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if q.status not in ('open', 'countered', 'accepted') then raise exception 'request is closed'; end if;
  if q.status = 'accepted' and q.date < private.today_ist() then raise exception 'event is over'; end if;
  update crew_requests set status = 'cancelled', responded_at = now() where id = q.id;
  if q.status = 'accepted' then
    delete from freelancer_days where freelancer_id = q.freelancer_id and request_id = q.id;
    update event_crew set deleted_at = private.next_ts(null), updated_at = private.next_ts(updated_at)
     where studio_id = q.studio_id and event_id = q.event_id and crew_id = q.crew_id and deleted_at is null;
  end if;
  if side = 'studio' then
    perform private.notify(q.freelancer_id, 'Request cancelled', q.event_type || ' · ' || q.date, '/freelancer');
  else
    perform private.notify_office(q.studio_id, 'Freelancer cancelled', q.event_type || ' · ' || q.date, '/crew-find');
  end if;
  perform private.log(q.studio_id, 'crew_request_cancelled', 'crew_request', q.id::text, side || ' · ' || q.date);
end $$;

-- Freelancer's requests. Studio phone only once confirmed. Nothing else of the studio.
create or replace function public.my_crew_requests()
returns table (id uuid, studio text, studio_city text, studio_phone text, studio_rating numeric, studio_ratings bigint,
               date text, event_type text, venue_area text, call_time text, role text, note text, offered_rate bigint,
               counter_rate bigint, agreed_rate bigint, status text, expires_at timestamptz, rated boolean)
language sql stable security definer set search_path = public as $$
  select q.id, s.name, s.city, case when q.status = 'accepted' then s.phone else '' end, r.avg, r.n,
         q.date, q.event_type, q.venue_area, q.call_time, q.role, q.note, q.offered_rate, q.counter_rate, q.agreed_rate,
         case when q.status in ('open', 'countered') and q.expires_at <= now() then 'expired' else q.status end,
         q.expires_at,
         exists (select 1 from crew_ratings x where x.request_id = q.id and x.by_side = 'freelancer')
  from crew_requests q join studios s on s.id = q.studio_id
  cross join lateral private.studio_rating(q.studio_id) r
  where q.freelancer_id = auth.uid()
  order by q.date desc, q.created_at desc
  limit 200
$$;

-- Studio's requests. Freelancer phone only once confirmed.
create or replace function public.studio_crew_requests(sid uuid)
returns table (id uuid, freelancer_id uuid, name text, phone text, verified boolean, event_id uuid, date text, event_type text,
               venue_area text, call_time text, role text, offered_rate bigint, counter_rate bigint, agreed_rate bigint,
               status text, expires_at timestamptz, rated boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  return query
    select q.id, q.freelancer_id, f.name, case when q.status = 'accepted' then f.phone else '' end, f.verified, q.event_id, q.date,
           q.event_type, q.venue_area, q.call_time, q.role, q.offered_rate, q.counter_rate, q.agreed_rate,
           case when q.status in ('open', 'countered') and q.expires_at <= now() then 'expired' else q.status end,
           q.expires_at,
           exists (select 1 from crew_ratings x where x.request_id = q.id and x.by_side = 'studio')
    from crew_requests q join freelancers f on f.user_id = q.freelancer_id
    where q.studio_id = sid
    order by q.date desc, q.created_at desc
    limit 200;
end $$;

-- After the event: each side rates the other once (can change the stars later).
create or replace function public.rate_crew_request(rid uuid, star_count integer, short_note text) returns void
language plpgsql security definer set search_path = public as $$
declare q record; side text;
begin
  select * into q from crew_requests where id = rid;
  if q is null then raise exception 'not found'; end if;
  if q.freelancer_id = auth.uid() then side := 'freelancer';
  elsif private.is_office(q.studio_id) then side := 'studio';
  else raise exception 'not allowed'; end if;
  if q.status <> 'accepted' then raise exception 'only confirmed bookings'; end if;
  if q.date > private.today_ist() then raise exception 'rate after the event'; end if;
  if coalesce(star_count, 0) not between 1 and 5 then raise exception 'stars 1-5'; end if;
  insert into crew_ratings (request_id, by_side, stars, note) values (rid, side, star_count, left(trim(coalesce(short_note, '')), 200))
  on conflict (request_id, by_side) do update set stars = excluded.stars, note = excluded.note;
end $$;

-- My own rating (freelancer): average + count only.
create or replace function public.my_freelancer_rating() returns table (rating numeric, ratings bigint)
language sql stable security definer set search_path = public as $$
  select r.avg, r.n from private.freelancer_rating(auth.uid()) r
$$;

-- Block: studio blocks a freelancer, or a freelancer blocks a studio they got a request from. Open requests close.
create or replace function public.block_crew(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q record; side text;
begin
  select * into q from crew_requests where id = rid;
  if q is null then raise exception 'not found'; end if;
  if q.freelancer_id = auth.uid() then side := 'freelancer';
  elsif private.is_office(q.studio_id) then side := 'studio';
  else raise exception 'not allowed'; end if;
  insert into crew_blocks (studio_id, freelancer_id, by_side) values (q.studio_id, q.freelancer_id, side) on conflict do nothing;
  update crew_requests set status = 'cancelled', responded_at = now()
   where studio_id = q.studio_id and freelancer_id = q.freelancer_id and status in ('open', 'countered');
end $$;

create or replace function public.report_crew(rid uuid, why text) returns void
language plpgsql security definer set search_path = public as $$
declare q record;
begin
  select * into q from crew_requests where id = rid;
  if q is null or not (q.freelancer_id = auth.uid() or private.is_office(q.studio_id)) then raise exception 'not allowed'; end if;
  if (select count(*) from crew_reports where reporter = auth.uid() and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'max 5 reports a day';
  end if;
  insert into crew_reports (studio_id, freelancer_id, reason)
  values (case when q.freelancer_id = auth.uid() then q.studio_id end,
          case when q.freelancer_id = auth.uid() then null else q.freelancer_id end, trim(why));
end $$;

/* ---------- admin: verify / suspend freelancers, see reports */

create or replace function public.admin_freelancers(q text)
returns table (user_id uuid, name text, city text, roles text[], phone text, verified boolean, suspended boolean, hidden boolean,
               rating numeric, ratings bigint, reports bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'admins only'; end if;
  return query
    select f.user_id, f.name, f.city, f.roles, f.phone, f.verified, f.suspended, f.hidden, r.avg, r.n,
           (select count(*) from crew_reports x where x.freelancer_id = f.user_id and x.closed_at is null) as open_reports,
           f.created_at
    from freelancers f cross join lateral private.freelancer_rating(f.user_id) r
    where coalesce(trim(q), '') = '' or f.name ilike '%' || trim(q) || '%' or f.city ilike '%' || trim(q) || '%'
    order by open_reports desc, f.verified, f.created_at desc
    limit 100;
end $$;

create or replace function public.admin_set_freelancer(fid uuid, is_verified boolean, is_suspended boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'admins only'; end if;
  update freelancers set verified = coalesce(is_verified, verified), suspended = coalesce(is_suspended, suspended)
   where user_id = fid;
  if coalesce(is_suspended, false) then
    update crew_requests set status = 'cancelled', responded_at = now() where freelancer_id = fid and status in ('open', 'countered');
  end if;
end $$;

create or replace function public.admin_reports()
returns table (id uuid, studio text, freelancer text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'admins only'; end if;
  return query
    select r.id, s.name, f.name, r.reason, r.created_at from crew_reports r
    left join studios s on s.id = r.studio_id left join freelancers f on f.user_id = r.freelancer_id
    where r.closed_at is null order by r.created_at desc limit 100;
end $$;

create or replace function public.admin_close_report(report_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'admins only'; end if;
  update crew_reports set closed_at = now() where id = report_id;
end $$;

-- Freelancers may only edit their own flags through save_freelancer (never verified / suspended).
create or replace function private.keep_admin_flags() returns trigger
language plpgsql as $$
begin
  if not public.is_app_admin() then
    if tg_op = 'INSERT' then new.verified := false; new.suspended := false;
    else new.verified := old.verified; new.suspended := old.suspended; end if;
  end if;
  return new;
end $$;
create trigger keep_flags before insert or update on public.freelancers for each row execute function private.keep_admin_flags();

/* ================================================================== permissions */

-- Internal helpers: not callable through the API (RLS policies only use is_member / is_office).
revoke all on function private.plan_of(uuid), private.has_feature(uuid, text), private.pass_needs_pro(), private.notify(uuid, text, text, text),
  private.notify_office(uuid, text, text, text), private.blocked(uuid, uuid), private.freelancer_rating(uuid),
  private.studio_rating(uuid), private.confirm_request(uuid, bigint), private.cancel_request(public.crew_requests, text),
  private.keep_admin_flags() from public, anon, authenticated;
revoke all on function public.studio_features(uuid), public.request_pro(uuid), public.admin_set_plan(uuid, text, date, text),
  public.admin_studios(text), public.save_push_token(text, text), public.drop_push_token(text), public.my_notifications(),
  public.read_notifications(), public.save_freelancer(text, text, text[], integer, bigint, bigint, text, text[], text[], text, boolean),
  public.my_days(), public.set_my_days(text[], text), public.find_crew(uuid, text[], text, text, bigint),
  public.send_crew_request(uuid, uuid, uuid, text, bigint, text, text, text), public.answer_crew_request(uuid, text, bigint),
  public.studio_crew_answer(uuid, text), public.freelancer_cancel(uuid), public.my_crew_requests(),
  public.studio_crew_requests(uuid), public.rate_crew_request(uuid, integer, text), public.my_freelancer_rating(),
  public.block_crew(uuid), public.report_crew(uuid, text), public.admin_freelancers(text),
  public.admin_set_freelancer(uuid, boolean, boolean), public.admin_reports(), public.admin_close_report(uuid)
  from public, anon;
grant execute on function public.studio_features(uuid), public.request_pro(uuid), public.admin_set_plan(uuid, text, date, text),
  public.admin_studios(text), public.save_push_token(text, text), public.drop_push_token(text), public.my_notifications(),
  public.read_notifications(), public.save_freelancer(text, text, text[], integer, bigint, bigint, text, text[], text[], text, boolean),
  public.my_days(), public.set_my_days(text[], text), public.find_crew(uuid, text[], text, text, bigint),
  public.send_crew_request(uuid, uuid, uuid, text, bigint, text, text, text), public.answer_crew_request(uuid, text, bigint),
  public.studio_crew_answer(uuid, text), public.freelancer_cancel(uuid), public.my_crew_requests(),
  public.studio_crew_requests(uuid), public.rate_crew_request(uuid, integer, text), public.my_freelancer_rating(),
  public.block_crew(uuid), public.report_crew(uuid, text), public.admin_freelancers(text),
  public.admin_set_freelancer(uuid, boolean, boolean), public.admin_reports(), public.admin_close_report(uuid)
  to authenticated;

/* ================================================================== push dispatch (Edge Function, service role only) */

-- Claims up to 300 unsent notifications (from the last day) and returns one row per phone to push to.
create or replace function public.push_batch()
returns table (id uuid, token text, title text, body text, route text)
language sql security definer set search_path = public as $$
  with picked as (
    update notifications n set pushed_at = now()
     where n.id in (select x.id from notifications x where x.pushed_at is null and x.created_at > now() - interval '1 day'
                    order by x.created_at limit 300 for update skip locked)
    returning n.id, n.user_id, n.title, n.body, n.route
  )
  select p.id, t.token, p.title, p.body, p.route from picked p join push_tokens t on t.user_id = p.user_id
$$;

-- Phones that uninstalled the app (Expo says DeviceNotRegistered).
create or replace function public.drop_push_tokens(dead text[]) returns void
language sql security definer set search_path = public as $$
  delete from push_tokens where token = any (dead)
$$;

revoke all on function public.push_batch(), public.drop_push_tokens(text[]) from public, anon, authenticated;
grant execute on function public.push_batch(), public.drop_push_tokens(text[]) to service_role;
