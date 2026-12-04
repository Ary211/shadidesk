-- Bayana phase 10c: Date Hold Token (spec 12.3).
-- A lead's date is held for a token (default ₹5,000, 48 h). Paid (Razorpay webhook or office confirms UPI/cash)
-- -> the server turns the lead into a booking, records the token against the advance and confirms the date.
-- Not paid in time -> released (cron), office told "Date khaali ho gayi", the lead stays a lead.
-- Run after 20261204000008_autopilot.sql.

/* ------------------------------------------------------------------ settings */

-- Shown on the token payment message. Empty = not shown.
alter table public.studio_settings add column hold_refund_policy text not null default '' check (length(hold_refund_policy) <= 500);

/* ------------------------------------------------------------------ holds (server only; phones read through functions) */

create table public.date_holds (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  lead_id uuid not null,
  day text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'),
  amount bigint not null check (amount between 1 and 1000000),
  expires_at timestamptz not null,
  -- active -> paid | released (expired) | cancelled (office) | late_paid (paid after the date went to someone else)
  status text not null default 'active' check (status in ('active', 'paid', 'released', 'cancelled', 'late_paid')),
  link_url text not null default '',
  link_id text not null default '',
  booking_id uuid,
  payment_ref text not null default '',
  paid_amount bigint not null default 0,
  paid_mode text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index date_holds_studio_idx on public.date_holds (studio_id, status, day);
create index date_holds_lead_idx on public.date_holds (studio_id, lead_id);
create unique index date_holds_link_once on public.date_holds (link_id) where link_id <> '';
alter table public.date_holds enable row level security;
grant select on public.date_holds to authenticated;
grant all on public.date_holds to service_role;
create policy office_reads on public.date_holds for select to authenticated using (private.is_office(studio_id));

-- An active hold that has not run out.
create or replace function private.hold_live(h public.date_holds) returns boolean
language sql stable as $$ select h.status = 'active' and h.expires_at > now() $$;

/* ------------------------------------------------------------------ create / cancel (office, Pro) */

create or replace function public.create_date_hold(sid uuid, lid uuid, amt bigint, hours integer)
returns public.date_holds
language plpgsql security definer set search_path = public as $$
declare l record; h public.date_holds; today text;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if not private.has_feature(sid, 'date_hold') then raise exception 'Pro feature: date hold'; end if;
  if amt is null or amt < 1 or amt > 1000000 then raise exception 'Token must be ₹1 to ₹10,00,000'; end if;
  if hours is null or hours < 1 or hours > 168 then raise exception 'Hold time must be 1 to 168 hours'; end if;
  -- One studio, one day at a time: two phones holding the same date wait here.
  perform pg_advisory_xact_lock(hashtext('date_hold:' || sid::text));
  select * into l from leads where studio_id = sid and id = lid and deleted_at is null;
  if not found then raise exception 'Lead not found. Wait for sync and try again.'; end if;
  if l.converted_booking_id is not null then raise exception 'This lead is already a booking'; end if;
  if l.date !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Set the wedding date on the lead first'; end if;
  today := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
  if l.date < today then raise exception 'That date has passed'; end if;
  if exists (select 1 from date_holds d where d.studio_id = sid and d.lead_id = lid and private.hold_live(d)) then
    raise exception 'This lead already has a hold';
  end if;
  if exists (select 1 from date_holds d where d.studio_id = sid and d.day = l.date and private.hold_live(d)) then
    raise exception 'Date is already on hold for another lead';
  end if;
  if (select count(*) from date_holds d where d.studio_id = sid and d.created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many holds today. Try tomorrow.';
  end if;
  insert into date_holds (studio_id, lead_id, day, amount, expires_at, created_by)
  values (sid, lid, l.date, amt, now() + make_interval(hours => hours), auth.uid())
  returning * into h;
  perform private.log(sid, 'date_hold', 'lead', lid::text, l.name || ' · ' || l.date || ' · ₹' || amt || ' · ' || hours || ' h');
  return h;
end $$;

create or replace function public.cancel_date_hold(hid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h public.date_holds;
begin
  select * into h from date_holds where id = hid for update;
  if not found or not private.is_office(h.studio_id) then raise exception 'not allowed'; end if;
  if h.status <> 'active' then raise exception 'Hold is not active'; end if;
  update date_holds set status = 'cancelled', closed_at = now() where id = hid;
  perform private.log(h.studio_id, 'date_hold_cancelled', 'lead', h.lead_id::text, h.day);
end $$;

-- Holds for the phone: live ones plus those closed in the last 14 days (for "send confirmation").
create or replace function public.date_holds_list(sid uuid)
returns table (id uuid, lead_id uuid, client text, phone text, day text, amount bigint, expires_at timestamptz, status text,
               link_url text, booking_id uuid, paid_amount bigint, paid_mode text, receipts text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  return query
    select d.id, d.lead_id, coalesce(l.name, ''), coalesce(l.phone, ''), d.day, d.amount, d.expires_at,
           case when d.status = 'active' and d.expires_at <= now() then 'released' else d.status end,
           d.link_url, d.booking_id, d.paid_amount, d.paid_mode,
           coalesce((select string_agg(p.receipt_no, ', ' order by p.receipt_no) from payments p
                      where p.studio_id = sid and d.payment_ref <> '' and p.deleted_at is null
                        and (p.ref = d.payment_ref or p.ref like d.payment_ref || '-%')), ''),
           d.created_at
      from date_holds d
      left join leads l on l.studio_id = d.studio_id and l.id = d.lead_id
     where d.studio_id = sid
       and (private.hold_live(d) or coalesce(d.closed_at, d.expires_at) > now() - interval '14 days')
     order by d.day, d.created_at;
end $$;

/* ------------------------------------------------------------------ paid -> booking (server) */

create or replace function private.event_type_of(t text) returns text
language sql immutable as $$
  select case
    when lower(coalesce(t, '')) ~ 'pre[[:space:]-]?wedding' then 'Pre-wedding'
    else coalesce((select x from unnest(array['Roka', 'Engagement', 'Haldi', 'Mehendi', 'Sangeet', 'Reception']) with ordinality u(x, n)
                    where position(lower(x) in lower(coalesce(t, ''))) > 0 order by n limit 1), 'Wedding')
  end
$$;

-- Lead (+ its latest quote, if any) -> booking, events, milestones. Same rules as the app (lib/builders leadToBooking,
-- lib/quotes quoteToBooking, lib/milestones makeMilestones). Returns the booking id. An already converted lead
-- returns its booking.
create or replace function private.hold_booking(sid uuid, lid uuid, today text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  l record; q record; st record; pk record; bid uuid := gen_random_uuid();
  total bigint; split text; parts integer[]; n integer; used bigint := 0; amt bigint; lbl text; due text;
  first_day text; last_day text; pkg_text text; incl text; ev jsonb; i integer;
begin
  select * into l from leads where studio_id = sid and id = lid for update;
  if not found then raise exception 'lead not found'; end if;
  if l.converted_booking_id is not null
     and exists (select 1 from bookings b where b.studio_id = sid and b.id = l.converted_booking_id and b.deleted_at is null) then
    return l.converted_booking_id;
  end if;
  select * into st from studio_settings where studio_id = sid;
  select * into q from quotes where studio_id = sid and lead_id = lid and deleted_at is null
   order by created desc, updated_at desc limit 1;
  if found then
    select greatest(0, coalesce(sum((x ->> 'amount')::numeric), 0) - q.discount)::bigint,
           string_agg(nullif(trim(x ->> 'name'), ''), ' + '), string_agg(nullif(trim(x ->> 'details'), ''), E'\n')
      into total, pkg_text, incl
      from jsonb_array_elements(q.items::jsonb) x;
    split := q.split;
    ev := coalesce((select jsonb_agg(e order by e ->> 'date') from jsonb_array_elements(q.events_json::jsonb) e
                     where (e ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$'), '[]'::jsonb);
  else
    select * into pk from packages where studio_id = sid and id = l.package_id and deleted_at is null;
    total := greatest(0, case when l.budget > 0 then l.budget else coalesce(pk.price, 0) end);
    pkg_text := case when pk.id is not null then pk.name || case when pk.events_text <> '' then ': ' || pk.events_text else '' end else l.events_text end;
    incl := coalesce(trim(pk.deliverables), '');
    split := coalesce(st.split, '30-40-30');
    ev := '[]'::jsonb;
  end if;
  if jsonb_array_length(ev) = 0 then
    ev := jsonb_build_array(jsonb_build_object('type', private.event_type_of(l.events_text),
                                               'date', case when l.date ~ '^\d{4}-\d{2}-\d{2}$' then l.date else today end));
  end if;
  first_day := ev -> 0 ->> 'date';
  last_day := ev -> (jsonb_array_length(ev) - 1) ->> 'date';

  insert into bookings (studio_id, id, client, phone, city, package, total, created, notes, stage, lock, gst, gst_rate,
                        package_id, inclusions, updated_at)
  values (sid, bid, l.name, l.phone, '', left(coalesce(pkg_text, ''), 500), total, today,
          'From lead: ' || l.source || ' · date hold token', 0, 1,
          case when q.id is not null and coalesce(st.gstin, '') <> '' then 1 else 0 end, coalesce(st.gst_rate, 18),
          l.package_id, coalesce(incl, ''), private.next_ts(null));
  for i in 0 .. jsonb_array_length(ev) - 1 loop
    insert into events (studio_id, id, booking_id, type, date, time, venue, updated_at)
    values (sid, gen_random_uuid(), bid, coalesce(nullif(ev -> i ->> 'type', ''), 'Wedding'), ev -> i ->> 'date', '18:00', '',
            private.next_ts(null));
  end loop;
  if total > 0 then
    parts := case when split in ('30-40-30', '50-50', '25-50-25') then string_to_array(split, '-')::integer[] else array[100] end;
    n := array_length(parts, 1);
    for i in 1 .. n loop
      amt := case when i = n then total - used else round(total * parts[i] / 100.0)::bigint end;
      used := used + amt;
      lbl := case when n = 1 then 'Full payment' when i = 1 then 'Advance (' || parts[i] || '%)'
                  when i = n then 'On delivery (' || parts[i] || '%)' else 'Before wedding (' || parts[i] || '%)' end;
      due := case when i = 1 then today when i = n then to_char(last_day::date + 30, 'YYYY-MM-DD')
                  else to_char(first_day::date - 7, 'YYYY-MM-DD') end;
      insert into milestones (studio_id, id, booking_id, label, amount, due, updated_at)
      values (sid, gen_random_uuid(), bid, lbl, amt, due, private.next_ts(null));
    end loop;
  end if;
  update leads set stage = 2, converted_booking_id = bid, updated_at = private.next_ts(updated_at) where studio_id = sid and id = lid;
  if q.id is not null then
    update quotes set status = 'accepted', booking_id = bid, updated_at = private.next_ts(updated_at) where studio_id = sid and id = q.id;
  end if;
  return bid;
end $$;

-- Token in -> payments against the earliest unpaid milestones (advance first). No milestones (no price yet) -> a
-- "Date hold token" milestone. Returns the receipt numbers.
create or replace function private.hold_payments(sid uuid, bid uuid, got bigint, md text, day text, ref text, src text) returns text
language plpgsql security definer set search_path = public as $$
declare m record; left_amt bigint := got; part bigint; k integer := 0; rno text; out text := ''; mid uuid; total bigint;
begin
  if not exists (select 1 from milestones where studio_id = sid and booking_id = bid and deleted_at is null) then
    mid := gen_random_uuid();
    insert into milestones (studio_id, id, booking_id, label, amount, due, updated_at)
    values (sid, mid, bid, 'Date hold token', got, day, private.next_ts(null));
  end if;
  for m in
    select ms.*, greatest(0, ms.amount - coalesce((select sum(p.amount) from payments p
                   where p.studio_id = sid and p.milestone_id = ms.id and p.deleted_at is null), 0)) as bal
      from milestones ms
     where ms.studio_id = sid and ms.booking_id = bid and ms.deleted_at is null and ms.paid = 0
     order by ms.due, ms.amount, ms.id
  loop
    exit when left_amt <= 0;
    continue when m.bal <= 0;
    part := least(left_amt, m.bal);
    k := k + 1;
    rno := private.next_receipt_no(sid);
    insert into payments (studio_id, id, booking_id, milestone_id, amount, mode, paid_on, receipt_no, source, ref, updated_at)
    values (sid, gen_random_uuid(), bid, m.id, part, md, day, rno, src, case when k = 1 then ref else ref || '-' || k end,
            private.next_ts(null));
    out := out || case when out = '' then '' else ', ' end || rno;
    left_amt := left_amt - part;
    select coalesce(sum(amount), 0) into total from payments where studio_id = sid and milestone_id = m.id and deleted_at is null;
    if total >= m.amount then
      update milestones set paid = 1, paid_on = day, mode = md, updated_at = private.next_ts(updated_at) where studio_id = sid and id = m.id;
    end if;
  end loop;
  -- More than the whole booking (rare): keep the rest on the last milestone so the money is never lost.
  if left_amt > 0 then
    select id into mid from milestones where studio_id = sid and booking_id = bid and deleted_at is null order by due desc, id desc limit 1;
    rno := private.next_receipt_no(sid);
    insert into payments (studio_id, id, booking_id, milestone_id, amount, mode, paid_on, receipt_no, source, ref, updated_at)
    values (sid, gen_random_uuid(), bid, mid, left_amt, md, day, rno, src, ref || '-' || (k + 1), private.next_ts(null));
    out := out || case when out = '' then '' else ', ' end || rno;
  end if;
  return out;
end $$;

-- The token arrived (webhook or office). Idempotent on the payment reference.
-- Returns 'booked', 'duplicate', 'late' (date went to another lead; office must refund or talk) or 'unknown hold'.
create or replace function private.hold_paid(hid uuid, got bigint, md text, paid_day text, ref text, src text) returns text
language plpgsql security definer set search_path = public as $$
declare h public.date_holds; bid uuid; who text; rnos text;
begin
  select * into h from date_holds where id = hid for update;
  if not found then return 'unknown hold'; end if;
  perform pg_advisory_xact_lock(hashtext('date_hold:' || h.studio_id::text));
  if h.payment_ref = ref then return 'duplicate'; end if;
  select name into who from leads where studio_id = h.studio_id and id = h.lead_id;
  if h.payment_ref <> '' or h.status = 'late_paid' then
    -- A second payment for the same hold: never silently booked twice.
    perform private.log(h.studio_id, 'hold_paid_twice', 'lead', h.lead_id::text, coalesce(who, '') || ' · ₹' || got || ' · ' || ref);
    perform private.notify_office(h.studio_id, 'Token paid twice: ' || split_part(coalesce(who, ''), ' ', 1),
      '₹' || got || ' came again for ' || h.day || '. Refund it from Razorpay.', '/leads');
    return 'duplicate';
  end if;
  -- Paid after it ran out or was cancelled: still fine if nobody else holds that date now.
  if not private.hold_live(h) and exists (select 1 from date_holds d where d.studio_id = h.studio_id and d.day = h.day
                                        and d.id <> h.id and private.hold_live(d)) then
    update date_holds set status = 'late_paid', payment_ref = ref, paid_amount = got, paid_mode = md, closed_at = now() where id = hid;
    perform private.log(h.studio_id, 'hold_paid_late', 'lead', h.lead_id::text, coalesce(who, '') || ' · ₹' || got);
    perform private.notify_office(h.studio_id, 'Token aaya, par date hold pe hai',
      coalesce(who, '') || ' paid ₹' || got || ' for ' || h.day || ' after the hold ended, and the date is held for someone else. Refund or talk to them.',
      '/leads');
    return 'late';
  end if;
  bid := private.hold_booking(h.studio_id, h.lead_id, paid_day);
  rnos := private.hold_payments(h.studio_id, bid, got, md, paid_day, ref, src);
  update date_holds set status = 'paid', booking_id = bid, payment_ref = ref, paid_amount = got, paid_mode = md, closed_at = now()
   where id = hid;
  perform private.log(h.studio_id, 'hold_paid', 'booking', bid::text,
    coalesce(who, '') || ' · ' || h.day || ' · token ₹' || got || ' (' || md || ') · receipt ' || rnos);
  perform private.notify_office(h.studio_id, 'Token mila: ' || split_part(coalesce(who, ''), ' ', 1),
    h.day || ' confirmed, booking ban gayi. Client ko confirmation bhejo.', '/booking/' || bid);
  return 'booked';
end $$;

-- Razorpay webhook (service role).
create or replace function public.record_hold_payment(sid uuid, hid uuid, payment_id text, amount_paise bigint, method text,
                                                      paid_at bigint)
returns text
language plpgsql security definer set search_path = public as $$
declare day text; md text;
begin
  if payment_id !~ '^pay_[A-Za-z0-9]{6,40}$' then raise exception 'bad payment id'; end if;
  if amount_paise <= 0 then raise exception 'bad amount'; end if;
  if not exists (select 1 from date_holds where id = hid and studio_id = sid) then return 'unknown hold'; end if;
  day := to_char(to_timestamp(coalesce(nullif(paid_at, 0), extract(epoch from now())::bigint)) at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
  md := case lower(coalesce(method, '')) when 'upi' then 'UPI' when 'card' then 'Card' when 'netbanking' then 'Netbanking'
                                         when 'wallet' then 'Wallet' when 'emi' then 'Card' else 'Online' end;
  return private.hold_paid(hid, round(amount_paise / 100.0)::bigint, md, day, payment_id, 'razorpay');
end $$;

-- UPI / cash token: the office confirms it arrived. The amount is the hold's own amount (read here, not sent).
create or replace function public.confirm_hold_paid(hid uuid, pay_mode text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h public.date_holds; r text;
begin
  select * into h from date_holds where id = hid;
  if not found or not private.is_office(h.studio_id) then raise exception 'not allowed'; end if;
  if pay_mode not in ('UPI', 'Cash', 'Bank') then raise exception 'pick UPI, Cash or Bank'; end if;
  if h.status not in ('active', 'released', 'cancelled') or h.payment_ref <> '' then raise exception 'Hold is already closed'; end if;
  r := private.hold_paid(hid, h.amount, pay_mode, to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'hold-' || hid, 'manual');
  if r = 'late' then raise exception 'Date is now held for another lead'; end if;
  return (select booking_id from date_holds where id = hid);
end $$;

/* ------------------------------------------------------------------ Razorpay link for a hold (Edge Function) */

create or replace function public.hold_link_context(hid uuid, uid uuid)
returns table (studio_id uuid, studio text, client text, phone text, day text, amount bigint, expires_at timestamptz, link_url text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare h public.date_holds;
begin
  select * into h from date_holds d where d.id = hid;
  if not found then raise exception 'hold not found'; end if;
  if not exists (select 1 from studio_members sm where sm.studio_id = h.studio_id and sm.user_id = uid and sm.role in ('owner', 'manager')) then
    raise exception 'not allowed';
  end if;
  if not private.hold_live(h) then raise exception 'Hold is not active'; end if;
  if h.expires_at < now() + interval '16 minutes' then raise exception 'Hold ends too soon for a payment link'; end if;
  return query
    select h.studio_id, coalesce(nullif(st.studio, ''), s.name), coalesce(l.name, ''), coalesce(l.phone, ''), h.day, h.amount,
           h.expires_at, h.link_url
      from studios s
      left join studio_settings st on st.studio_id = s.id
      left join leads l on l.studio_id = h.studio_id and l.id = h.lead_id
     where s.id = h.studio_id;
end $$;

create or replace function public.record_hold_link(hid uuid, uid uuid, lid text, url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update date_holds set link_id = lid, link_url = url where id = hid and link_id = '';
  if found then
    insert into activity_log (studio_id, user_id, action, entity, entity_id, summary)
    select studio_id, uid, 'payment_link_sent', 'lead', lead_id::text, 'Date hold token · ₹' || amount from date_holds where id = hid;
  end if;
end $$;

/* ------------------------------------------------------------------ expiry (pg_cron, every 5 min) */

create or replace function public.release_expired_holds() returns integer
language plpgsql security definer set search_path = public as $$
declare h record; n integer := 0;
begin
  for h in
    update date_holds d set status = 'released', closed_at = now()
     where d.status = 'active' and d.expires_at <= now()
    returning d.*
  loop
    n := n + 1;
    perform private.log(h.studio_id, 'date_hold_released', 'lead', h.lead_id::text, h.day || ' · token not paid');
    perform private.notify_office(h.studio_id, 'Date khaali ho gayi',
      coalesce((select l.name from leads l where l.studio_id = h.studio_id and l.id = h.lead_id), 'Client') || ' ne token nahi diya. '
        || h.day || ' ab free hai. Lead abhi bhi Leads mein hai.', '/leads');
  end loop;
  return n;
end $$;

/* ------------------------------------------------------------------ grants */

revoke all on function private.hold_live(public.date_holds), private.event_type_of(text), private.hold_booking(uuid, uuid, text),
  private.hold_payments(uuid, uuid, bigint, text, text, text, text), private.hold_paid(uuid, bigint, text, text, text, text)
  from public, anon, authenticated;
-- RLS on date_holds is plain is_office; hold_live is used inside definer functions only, but the list's filter runs
-- as the function owner too. Keep it callable for service_role (webhook paths).
grant execute on function private.hold_live(public.date_holds) to service_role;
revoke all on function public.create_date_hold(uuid, uuid, bigint, integer), public.cancel_date_hold(uuid),
  public.date_holds_list(uuid), public.confirm_hold_paid(uuid, text), public.record_hold_payment(uuid, uuid, text, bigint, text, bigint),
  public.hold_link_context(uuid, uuid), public.record_hold_link(uuid, uuid, text, text), public.release_expired_holds()
  from public, anon;
grant execute on function public.create_date_hold(uuid, uuid, bigint, integer), public.cancel_date_hold(uuid),
  public.date_holds_list(uuid), public.confirm_hold_paid(uuid, text) to authenticated;
revoke all on function public.record_hold_payment(uuid, uuid, text, bigint, text, bigint), public.hold_link_context(uuid, uuid),
  public.record_hold_link(uuid, uuid, text, text), public.release_expired_holds() from authenticated;
grant execute on function public.record_hold_payment(uuid, uuid, text, bigint, text, bigint), public.hold_link_context(uuid, uuid),
  public.record_hold_link(uuid, uuid, text, text), public.release_expired_holds() to service_role;
