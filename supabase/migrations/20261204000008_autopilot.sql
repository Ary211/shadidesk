-- Phase 10b (spec 12.2): Wasooli Autopilot — automatic payment reminders.
-- Every 15 minutes the autopilot-run Edge Function calls autopilot_claim(): it picks the reminders due now
-- (Pro studios only, booking toggle on, milestone still unpaid, inside 10:00–20:00 IST, at most one per client per day)
-- and hands them over. Mode A (default): an in-app "Bhejna hai" task + push to the owner/manager, who sends it on
-- WhatsApp with one tap. Mode B (the studio connected the WhatsApp Business Platform): sent automatically as an
-- approved template. Every reminder is logged in the activity log. A "STOP" reply turns autopilot off for that booking.

/* ------------------------------------------------------------------ synced columns */

alter table public.bookings add column autopilot integer not null default 1 check (autopilot in (0, 1));
alter table public.studio_settings add column autopilot_days text not null default '-3,0,3,7'
  check (autopilot_days ~ '^[+-]?\d{1,2}(,[+-]?\d{1,2}){0,5}$');

/* ------------------------------------------------------------------ WhatsApp Business Platform account (Mode B) */

-- Secrets are encrypted by the whatsapp-connect Edge Function (AES-GCM, PAYMENT_SECRETS_KEY); never readable by phones.
create table private.whatsapp_accounts (
  studio_id uuid primary key references public.studios (id) on delete cascade,
  phone_number_id text not null check (phone_number_id ~ '^[0-9]{5,30}$'),
  display_phone text not null default '' check (length(display_phone) <= 30),
  token_enc text not null,
  app_secret_enc text not null,
  verify_token text not null default replace(gen_random_uuid()::text, '-', ''),
  template_name text not null default 'payment_reminder' check (template_name ~ '^[a-z0-9_]{1,250}$'),
  template_lang text not null default 'en' check (template_lang ~ '^[a-z]{2}(_[A-Z]{2})?$'),
  connected_by uuid references auth.users (id) on delete set null,
  connected_at timestamptz not null default now()
);

create or replace function public.save_whatsapp_account(sid uuid, uid uuid, pnid text, display text, token_enc text,
  secret_enc text, tname text, tlang text) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not exists (select 1 from studio_members m where m.studio_id = sid and m.user_id = uid and m.role = 'owner') then
    raise exception 'only the owner';
  end if;
  insert into private.whatsapp_accounts (studio_id, phone_number_id, display_phone, token_enc, app_secret_enc, template_name,
                                         template_lang, connected_by)
  values (sid, pnid, left(coalesce(display, ''), 30), token_enc, secret_enc, coalesce(nullif(tname, ''), 'payment_reminder'),
          coalesce(nullif(tlang, ''), 'en'), uid)
  on conflict (studio_id) do update set phone_number_id = excluded.phone_number_id, display_phone = excluded.display_phone,
    token_enc = excluded.token_enc, app_secret_enc = excluded.app_secret_enc, template_name = excluded.template_name,
    template_lang = excluded.template_lang, connected_by = excluded.connected_by, connected_at = now();
  insert into activity_log (studio_id, user_id, action, entity, entity_id, summary)
  values (sid, uid, 'whatsapp_connected', 'studio', sid::text, coalesce(display, ''));
end $$;

-- Office: is Mode B on? (No token or secret ever comes back. The verify token is needed to set up the webhook.)
create or replace function public.whatsapp_status(sid uuid)
returns table (connected boolean, display_phone text, template_name text, template_lang text, verify_token text, connected_at timestamptz)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  return query select true, w.display_phone, w.template_name, w.template_lang,
                      case when private.is_owner(sid) then w.verify_token else '' end, w.connected_at
                 from private.whatsapp_accounts w where w.studio_id = sid;
end $$;

create or replace function public.disconnect_whatsapp(sid uuid) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_owner(sid) then raise exception 'only the owner'; end if;
  delete from private.whatsapp_accounts where studio_id = sid;
  perform private.log(sid, 'whatsapp_disconnected', 'studio', sid::text, '');
end $$;

-- Edge Functions only.
create or replace function public.whatsapp_account(sid uuid)
returns table (phone_number_id text, token_enc text, app_secret_enc text, verify_token text, template_name text, template_lang text)
language sql stable security definer set search_path = public, private as $$
  select w.phone_number_id, w.token_enc, w.app_secret_enc, w.verify_token, w.template_name, w.template_lang
  from private.whatsapp_accounts w where w.studio_id = sid
$$;

/* ------------------------------------------------------------------ reminder tasks */

create table public.autopilot_tasks (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  booking_id uuid not null,
  milestone_id uuid not null,
  -- Days from the due date (-3 = three days before).
  step integer not null,
  -- IST day it was made, and who it is for (last 10 phone digits, or the booking id): one per client per day.
  day date not null,
  client_key text not null,
  mode text not null check (mode in ('A', 'B')),
  amount bigint not null,
  message text not null default '' check (length(message) <= 1000),
  -- claimed (by the cron) -> to_send (Mode A, waiting for a tap) -> sent | skipped | failed
  status text not null default 'claimed' check (status in ('claimed', 'to_send', 'sent', 'skipped', 'failed')),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (studio_id, milestone_id, step)
);
create index autopilot_tasks_open_idx on public.autopilot_tasks (studio_id, status);
create index autopilot_tasks_client_idx on public.autopilot_tasks (studio_id, client_key, day);
alter table public.autopilot_tasks enable row level security;
grant select on public.autopilot_tasks to authenticated;
-- Office reads (money): crew/editors never.
create policy office_reads on public.autopilot_tasks for select to authenticated using (private.is_office(studio_id));

create or replace function private.client_key(phone text, bid uuid) returns text
language sql immutable as $$
  select coalesce(nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10), ''), bid::text)
$$;

create or replace function private.milestone_balance(sid uuid, mid uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select greatest(0, m.amount - coalesce((select sum(p.amount) from payments p
           where p.studio_id = m.studio_id and p.milestone_id = m.id and p.deleted_at is null), 0))::bigint
  from milestones m where m.studio_id = sid and m.id = mid and m.deleted_at is null and m.paid = 0
$$;

-- Cron (service role). Returns the reminders to send now and marks them claimed. Safe to call any time:
-- outside 10:00–20:00 IST it returns nothing; a step is never claimed twice.
create or replace function public.autopilot_claim(at_time timestamptz default now())
returns table (task_id uuid, studio_id uuid, studio text, upi text, booking_id uuid, milestone_id uuid, client text, phone text,
               label text, balance bigint, due text, step integer, mode text)
language plpgsql security definer set search_path = public, private as $$
#variable_conflict use_column
declare ist timestamp := at_time at time zone 'Asia/Kolkata'; today date := (at_time at time zone 'Asia/Kolkata')::date;
begin
  -- Stop: anything still waiting whose milestone got paid, booking turned off, or studio left Pro.
  update autopilot_tasks t set status = 'skipped', note = 'paid, turned off or not Pro'
   where t.status in ('claimed', 'to_send')
     and (coalesce(private.milestone_balance(t.studio_id, t.milestone_id), 0) = 0
          or not private.has_feature(t.studio_id, 'autopilot')
          or not exists (select 1 from bookings b where b.studio_id = t.studio_id and b.id = t.booking_id
                         and b.deleted_at is null and b.autopilot = 1));
  -- A run that died half way: give up on its claims after 30 minutes (logged as failed, not retried today).
  update autopilot_tasks t set status = 'failed', note = 'not processed' where t.status = 'claimed' and t.created_at < now() - interval '30 minutes';

  -- Quiet hours: only 10:00–19:59 IST.
  if extract(hour from ist) < 10 or extract(hour from ist) >= 20 then return; end if;

  return query
  with ms as (
    select m.studio_id as sid, m.booking_id as bid, m.id as mid, m.label as lbl, m.due as mdue, b.client as cl, b.phone as ph,
           private.milestone_balance(m.studio_id, m.id) as bal, to_date(m.due, 'YYYY-MM-DD') as dd,
           coalesce(st.autopilot_days, '-3,0,3,7') as days, coalesce(nullif(st.studio, ''), s.name) as sname,
           coalesce(st.upi, '') as supi, private.client_key(b.phone, b.id) as ck
      from milestones m
      join bookings b on b.studio_id = m.studio_id and b.id = m.booking_id and b.deleted_at is null and b.autopilot = 1
      join studios s on s.id = m.studio_id
      left join studio_settings st on st.studio_id = m.studio_id and st.deleted_at is null
     where m.deleted_at is null and m.paid = 0 and private.ymd_ok(m.due) and private.has_feature(m.studio_id, 'autopilot')
  ), steps as (
    -- Steps due today (or missed in the last 2 days), not done before.
    select ms.*, d::integer as stp from ms cross join lateral unnest(string_to_array(ms.days, ',')) d
     where ms.bal > 0 and ms.dd + d::integer between today - 2 and today
       and not exists (select 1 from autopilot_tasks t where t.studio_id = ms.sid and t.milestone_id = ms.mid and t.step = d::integer)
  ), latest as (
    -- One per milestone: the latest step (an older missed one is not sent late).
    select distinct on (sid, mid) * from steps order by sid, mid, stp desc
  ), pick as (
    -- One per client per day: the milestone due first.
    select distinct on (l.sid, l.ck) l.* from latest l
     where not exists (select 1 from autopilot_tasks t where t.studio_id = l.sid and t.client_key = l.ck and t.day = today
                       and t.status <> 'skipped')
     order by l.sid, l.ck, l.dd, l.mid
  ), older as (
    -- (runs even though nothing reads it: Postgres always completes data-changing WITH parts)
    insert into autopilot_tasks (studio_id, booking_id, milestone_id, step, day, client_key, mode, amount, status, note)
    select s.sid, s.bid, s.mid, s.stp, today, s.ck, 'A', s.bal, 'skipped', 'a later reminder replaced it'
      from steps s join pick p on p.sid = s.sid and p.mid = s.mid and s.stp < p.stp
    on conflict do nothing
    returning 1
  ), ins as (
    insert into autopilot_tasks (studio_id, booking_id, milestone_id, step, day, client_key, mode, amount)
    select p.sid, p.bid, p.mid, p.stp, today, p.ck,
           case when exists (select 1 from private.whatsapp_accounts w where w.studio_id = p.sid) then 'B' else 'A' end, p.bal
      from pick p
    on conflict do nothing
    returning autopilot_tasks.id, autopilot_tasks.studio_id, autopilot_tasks.milestone_id, autopilot_tasks.mode
  )
  select i.id, p.sid, p.sname, p.supi, p.bid, p.mid, p.cl, p.ph, p.lbl, p.bal, p.mdue, p.stp, i.mode
    from ins i join pick p on p.sid = i.studio_id and p.mid = i.milestone_id;
end $$;

-- Cron: Mode A task is ready for the owner (message made by the Edge Function, with the payment link).
create or replace function public.autopilot_ready(task uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
declare t record; who text;
begin
  update autopilot_tasks set status = 'to_send', message = left(msg, 1000) where id = task and status = 'claimed' returning * into t;
  if t is null then return; end if;
  select b.client into who from bookings b where b.studio_id = t.studio_id and b.id = t.booking_id;
  perform private.notify_office(t.studio_id, 'Bhejna hai: ' || split_part(coalesce(who, ''), ' ', 1),
          'Payment reminder ₹' || t.amount || '. Open Bayana and tap Send on WhatsApp.', '');
  perform private.log(t.studio_id, 'reminder_queued', 'booking', t.booking_id::text, 'Autopilot (tap to send) · ₹' || t.amount);
end $$;

-- Cron: Mode B result (sent by the WhatsApp Business Platform, or failed with a short reason).
create or replace function public.autopilot_result(task uuid, ok boolean, msg text, why text) returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  update autopilot_tasks set status = case when ok then 'sent' else 'failed' end, message = left(coalesce(msg, ''), 1000),
         note = left(coalesce(why, ''), 300), sent_at = case when ok then now() end
   where id = task and status = 'claimed' returning * into t;
  if t is null then return; end if;
  perform private.log(t.studio_id, case when ok then 'reminder_sent' else 'reminder_failed' end, 'booking', t.booking_id::text,
          'Autopilot (WhatsApp) · ₹' || t.amount || case when ok then '' else ' · ' || left(coalesce(why, ''), 100) end);
  if not ok then
    perform private.notify_office(t.studio_id, 'Reminder not sent', 'WhatsApp could not send a payment reminder: '
            || left(coalesce(why, ''), 100), '');
  end if;
end $$;

-- Office: the "Bhejna hai" list (Mode A), only reminders still worth sending.
create or replace function public.autopilot_list(sid uuid)
returns table (id uuid, booking_id uuid, milestone_id uuid, client text, phone text, label text, amount bigint, due text,
               step integer, message text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  return query
    select t.id, t.booking_id, t.milestone_id, b.client, b.phone, m.label, private.milestone_balance(t.studio_id, t.milestone_id),
           m.due, t.step, t.message, t.created_at
      from autopilot_tasks t
      join bookings b on b.studio_id = t.studio_id and b.id = t.booking_id and b.deleted_at is null and b.autopilot = 1
      join milestones m on m.studio_id = t.studio_id and m.id = t.milestone_id and m.deleted_at is null and m.paid = 0
     where t.studio_id = sid and t.status = 'to_send' and coalesce(private.milestone_balance(t.studio_id, t.milestone_id), 0) > 0
     order by t.created_at
     limit 50;
end $$;

-- Office: tapped "Send on WhatsApp" (sent = true) or "Skip".
create or replace function public.autopilot_mark(task uuid, sent boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  select * into t from autopilot_tasks where id = task;
  if t is null or not private.is_office(t.studio_id) then raise exception 'not allowed'; end if;
  if t.status <> 'to_send' then return; end if;
  update autopilot_tasks set status = case when sent then 'sent' else 'skipped' end, sent_at = case when sent then now() end,
         note = case when sent then 'sent by tap' else 'skipped by office' end
   where id = task;
  perform private.log(t.studio_id, case when sent then 'reminder_sent' else 'reminder_skipped' end, 'booking', t.booking_id::text,
          'Autopilot (tap) · ₹' || t.amount);
end $$;

-- WhatsApp webhook (service role): the client replied STOP -> autopilot off for their bookings in this studio.
create or replace function public.autopilot_stop(sid uuid, from_phone text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; k text := right(regexp_replace(coalesce(from_phone, ''), '\D', '', 'g'), 10);
begin
  if length(k) <> 10 then return 0; end if;
  update bookings set autopilot = 0, updated_at = private.next_ts(updated_at)
   where studio_id = sid and deleted_at is null and autopilot = 1 and private.client_key(phone, id) = k;
  get diagnostics n = row_count;
  update autopilot_tasks set status = 'skipped', note = 'client said STOP'
   where studio_id = sid and client_key = k and status in ('claimed', 'to_send');
  if n > 0 then
    perform private.log(sid, 'autopilot_stopped', 'booking', '', 'Client replied STOP on WhatsApp');
    perform private.notify_office(sid, 'Client said STOP', 'Autopilot reminders are off for this client.', '');
  end if;
  return n;
end $$;

/* ------------------------------------------------------------------ permissions */

revoke all on function private.client_key(text, uuid), private.milestone_balance(uuid, uuid) from public, anon, authenticated;
revoke all on function public.save_whatsapp_account(uuid, uuid, text, text, text, text, text, text), public.whatsapp_status(uuid),
  public.disconnect_whatsapp(uuid), public.whatsapp_account(uuid), public.autopilot_claim(timestamptz), public.autopilot_ready(uuid, text),
  public.autopilot_result(uuid, boolean, text, text), public.autopilot_list(uuid), public.autopilot_mark(uuid, boolean),
  public.autopilot_stop(uuid, text) from public, anon, authenticated;
grant execute on function public.whatsapp_status(uuid), public.disconnect_whatsapp(uuid), public.autopilot_list(uuid),
  public.autopilot_mark(uuid, boolean) to authenticated;
grant execute on function public.save_whatsapp_account(uuid, uuid, text, text, text, text, text, text), public.whatsapp_account(uuid),
  public.autopilot_claim(timestamptz), public.autopilot_ready(uuid, text), public.autopilot_result(uuid, boolean, text, text),
  public.autopilot_stop(uuid, text) to service_role;
grant usage on schema private to service_role;
