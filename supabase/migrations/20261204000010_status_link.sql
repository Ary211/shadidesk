-- Bayana phase 10d: Client status link (spec 12.4).
-- Each booking can have one secret link (64 hex chars, ~244 random bits). The public page (docs/status.html on
-- GitHub Pages) calls booking_status(token) with the anon key and shows ONLY: studio name + WhatsApp number,
-- client first name, event types + dates, delivery stages with dates, delivery links when ready, balance + pay link.
-- No crew, notes, venues, phone numbers of the client or other bookings. Revoked/unknown token -> HTTP 404.
-- Run after 20261204000009_date_hold.sql.

create table public.status_links (
  studio_id uuid not null references public.studios (id) on delete cascade,
  booking_id uuid not null,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_by uuid,
  created_at timestamptz not null default now(),
  views integer not null default 0,
  last_viewed_at timestamptz,
  primary key (studio_id, booking_id)
);
alter table public.status_links enable row level security;
-- No direct access from phones; office functions below. (No select policy on purpose: the token is a secret.)
grant all on public.status_links to service_role;

-- Per-minute counters for the public lookup (by IP and by token).
create table private.status_hits (
  key text not null,
  bucket timestamptz not null,
  n integer not null default 0,
  primary key (key, bucket)
);

create or replace function private.new_status_token() returns text
language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

/* ------------------------------------------------------------------ office: get / regenerate / revoke */

-- The booking's link token (made on first ask). regenerate = new token, the old link stops working at once.
create or replace function public.status_link(sid uuid, bid uuid, regenerate boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if not exists (select 1 from bookings where studio_id = sid and id = bid and deleted_at is null) then
    raise exception 'Booking not found. Wait for sync and try again.';
  end if;
  select token into t from status_links where studio_id = sid and booking_id = bid;
  if t is null then
    t := private.new_status_token();
    insert into status_links (studio_id, booking_id, token, created_by) values (sid, bid, t, auth.uid());
    perform private.log(sid, 'status_link_made', 'booking', bid::text, 'Client status link');
  elsif regenerate then
    t := private.new_status_token();
    update status_links set token = t, created_by = auth.uid(), created_at = now(), views = 0, last_viewed_at = null
     where studio_id = sid and booking_id = bid;
    perform private.log(sid, 'status_link_regenerated', 'booking', bid::text, 'Old client link stopped working');
  end if;
  return t;
end $$;

-- Is there a link, and how often was it opened (no token).
create or replace function public.status_link_info(sid uuid, bid uuid)
returns table (has_link boolean, views integer, last_viewed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select true, l.views, l.last_viewed_at from status_links l
   where private.is_office(sid) and l.studio_id = sid and l.booking_id = bid
$$;

create or replace function public.revoke_status_link(sid uuid, bid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  delete from status_links where studio_id = sid and booking_id = bid;
  if found then perform private.log(sid, 'status_link_revoked', 'booking', bid::text, 'Client status link turned off'); end if;
end $$;

/* ------------------------------------------------------------------ public lookup (anon) */

-- Not found / too many: PostgREST's response.status (404 / 429) and no body, NOT an error: an error would roll back
-- the hit counters and let guessing go uncounted.
create or replace function private.http(code text) returns jsonb
language sql volatile as $$ select set_config('response.status', code, true); select null::jsonb $$;

create or replace function public.booking_status(token text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  l public.status_links; b record; st record; s record; ip text; n integer; bal bigint; last_ev text; first_ev text;
  evs jsonb; stages jsonb; dues jsonb; links jsonb; pay text := ''; m record; i integer;
  names text[] := array['Shoot done', 'Data backup', 'Photo selection', 'Editing', 'Album design', 'Album print', 'Delivered'];
  days integer[] := array[0, 2, 10, 25, 40, 50, 60];
begin
  -- Rate limit: 30 lookups a minute per IP, 60 per link. Old counters are cleaned as we go.
  ip := coalesce(nullif(trim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), ''), 'none');
  insert into private.status_hits as h (key, bucket, n) values ('ip:' || ip, date_trunc('minute', now()), 1)
    on conflict (key, bucket) do update set n = h.n + 1 returning h.n into n;
  if n > 30 then return private.http('429'); end if;
  if random() < 0.02 then delete from private.status_hits where bucket < now() - interval '1 hour'; end if;

  if coalesce(token, '') !~ '^[0-9a-f]{64}$' then return private.http('404'); end if;
  select * into l from status_links k where k.token = booking_status.token;
  if not found then return private.http('404'); end if;
  insert into private.status_hits as h (key, bucket, n) values ('t:' || left(token, 16), date_trunc('minute', now()), 1)
    on conflict (key, bucket) do update set n = h.n + 1 returning h.n into n;
  if n > 60 then return private.http('429'); end if;
  select * into b from bookings x where x.studio_id = l.studio_id and x.id = l.booking_id and x.deleted_at is null;
  if not found then return private.http('404'); end if;
  select * into st from studio_settings where studio_id = l.studio_id;
  select * into s from studios where id = l.studio_id;
  update status_links set views = views + 1, last_viewed_at = now() where studio_id = l.studio_id and booking_id = l.booking_id;

  select coalesce(jsonb_agg(jsonb_build_object('type', e.type, 'date', e.date) order by e.date, e.time), '[]'::jsonb),
         min(e.date), max(e.date)
    into evs, first_ev, last_ev
    from events e where e.studio_id = b.studio_id and e.booking_id = b.id and e.deleted_at is null and e.date ~ '^\d{4}-\d{2}-\d{2}$';

  begin
    dues := coalesce(b.stage_dues::jsonb, '{}'::jsonb);
  exception when others then
    dues := '{}'::jsonb;
  end;
  stages := '[]'::jsonb;
  for i in 1 .. 7 loop
    stages := stages || jsonb_build_object(
      'name', names[i],
      'state', case when i - 1 < b.stage then 'done' when i - 1 = b.stage then 'now' else 'next' end,
      'date', coalesce(nullif(dues ->> (i - 1)::text, ''),
                       case when last_ev is not null then to_char(last_ev::date + days[i], 'YYYY-MM-DD') else '' end));
  end loop;

  -- Balance from the database: unpaid milestones minus what was paid against them.
  select coalesce(sum(greatest(0, ms.amount - coalesce((select sum(p.amount) from payments p
           where p.studio_id = ms.studio_id and p.milestone_id = ms.id and p.deleted_at is null), 0))), 0)
    into bal
    from milestones ms where ms.studio_id = b.studio_id and ms.booking_id = b.id and ms.deleted_at is null and ms.paid = 0;

  -- Final files only when "payment before delivery" doesn't hold them back. The gallery (previews) always shows.
  links := '[]'::jsonb;
  if b.gallery_link ~ '^https://' then links := links || jsonb_build_object('label', 'Gallery', 'url', b.gallery_link); end if;
  if b.lock = 0 or bal = 0 then
    select links || coalesce(jsonb_agg(jsonb_build_object('label', 'Your files', 'url', x)), '[]'::jsonb) into links
      from unnest(regexp_split_to_array(coalesce(b.delivery_links, ''), E'\\s*\\n\\s*')) x where x ~ '^https://\S+$';
  end if;

  if bal > 0 then
    -- An open Razorpay link for the next unpaid milestone at its exact balance, else the studio's UPI link.
    for m in
      select ms.id, greatest(0, ms.amount - coalesce((select sum(p.amount) from payments p
               where p.studio_id = ms.studio_id and p.milestone_id = ms.id and p.deleted_at is null), 0)) as due
        from milestones ms where ms.studio_id = b.studio_id and ms.booking_id = b.id and ms.deleted_at is null and ms.paid = 0
       order by ms.due, ms.amount limit 1
    loop
      select pl.short_url into pay from payment_links pl
       where pl.studio_id = b.studio_id and pl.milestone_id = m.id and pl.status = 'created' and pl.amount = m.due
         and pl.created_at > now() - interval '25 days'
       order by pl.created_at desc limit 1;
    end loop;
    if coalesce(pay, '') = '' and coalesce(st.upi, '') ~ '^[\w.-]{2,255}@[a-zA-Z][\w.-]{1,63}$' then
      pay := 'upi://pay?pa=' || st.upi || '&pn=' || replace(left(coalesce(nullif(st.studio, ''), s.name), 50), ' ', '%20')
             || '&am=' || bal || '&cu=INR&tn=Wedding%20payment';
    end if;
  end if;

  return jsonb_build_object(
    'studio', coalesce(nullif(st.studio, ''), s.name),
    'studio_phone', regexp_replace(coalesce(st.phone, ''), '\D', '', 'g'),
    'client', split_part(trim(b.client), ' ', 1),
    'events', evs,
    'stages', stages,
    'delivered', b.stage >= 6,
    'links', links,
    'balance', bal,
    'pay_url', coalesce(pay, ''));
end $$;

/* ------------------------------------------------------------------ grants */

revoke all on function private.new_status_token(), private.http(text) from public, anon, authenticated;
revoke all on function public.status_link(uuid, uuid, boolean), public.status_link_info(uuid, uuid), public.revoke_status_link(uuid, uuid),
  public.booking_status(text) from public, anon;
grant execute on function public.status_link(uuid, uuid, boolean), public.status_link_info(uuid, uuid), public.revoke_status_link(uuid, uuid)
  to authenticated;
grant execute on function public.booking_status(text) to anon, authenticated;
