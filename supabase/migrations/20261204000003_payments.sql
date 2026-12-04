-- Bayana: payments (partial payments, Razorpay links + webhook), server receipt numbers.
-- Run after 20261204000002_muhurat.sql.

/* ------------------------------------------------------------------ settings: gateway fee estimate */

-- % the gateway keeps (GST on the fee is added by the app when it estimates). Only an estimate shown before sending.
alter table public.studio_settings add column gateway_fee numeric(5, 2) not null default 2 check (gateway_fee between 0 and 10);

/* ------------------------------------------------------------------ payments (synced like other studio data) */

-- Every payment received against a milestone: manual (cash, UPI, ...) or online (Razorpay, written by the webhook).
-- A milestone is "paid" when its payments cover its amount (or it was marked paid in full, as before).
create table public.payments (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  booking_id uuid not null,
  milestone_id uuid not null,
  amount bigint not null check (amount > 0),
  mode text not null default '',
  paid_on text not null default '',
  receipt_no text not null default '',
  source text not null default 'manual' check (source in ('manual', 'razorpay')),
  ref text not null default '',
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);
create index payments_milestone_idx on public.payments (studio_id, milestone_id);
create index payments_pull_idx on public.payments (studio_id, server_updated_at);
-- Idempotency: one row per Razorpay payment, however many times the webhook arrives.
create unique index payments_razorpay_once on public.payments (studio_id, ref) where source = 'razorpay';

alter table public.payments enable row level security;
grant select, insert, update on public.payments to authenticated;
create policy office_rw on public.payments for all to authenticated
  using (private.is_office(studio_id)) with check (private.is_office(studio_id));
-- Phones can't fake an online payment: only the webhook (service role) writes source = 'razorpay'.
create policy no_fake_online on public.payments as restrictive for insert to authenticated with check (source = 'manual');
create policy online_is_read_only on public.payments as restrictive for update to authenticated
  using (source = 'manual') with check (source = 'manual');
create trigger lww before insert or update on public.payments for each row execute function private.lww();

/* ------------------------------------------------------------------ receipt numbers (one counter per studio per year) */

create table private.receipt_counters (
  studio_id uuid not null references public.studios (id) on delete cascade,
  year text not null,
  next integer not null default 1,
  primary key (studio_id, year)
);

-- Next number like BAY-2026-0001. Year in India time. Seeded from the studio's old phone counter the first time.
create or replace function private.next_receipt_no(sid uuid) returns text
language plpgsql security definer set search_path = public, private as $$
declare y text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY'); n integer;
begin
  insert into private.receipt_counters (studio_id, year, next)
  select sid, y, coalesce((select case when s.receipt_year = y then greatest(s.receipt_next, 1) else 1 end
                             from studio_settings s where s.studio_id = sid), 1)
  on conflict (studio_id, year) do nothing;
  update private.receipt_counters set next = next + 1 where studio_id = sid and year = y returning next - 1 into n;
  return 'BAY-' || y || '-' || lpad(n::text, 4, '0');
end $$;

-- Phones ask for numbers here (owner/manager), so two phones never print the same receipt number.
create or replace function public.claim_receipt_nos(sid uuid, how_many integer)
returns text[]
language plpgsql security definer set search_path = public as $$
declare out text[] := '{}';
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  if how_many < 1 or how_many > 50 then raise exception 'bad count'; end if;
  for i in 1..how_many loop out := out || private.next_receipt_no(sid); end loop;
  return out;
end $$;

/* ------------------------------------------------------------------ Razorpay account per studio (secrets) */

-- Money goes to each studio's OWN Razorpay account. Secrets are AES-GCM encrypted by the Edge Function
-- (key in the function's secrets, never in the database or the app). No API role can read this table.
create table private.payment_accounts (
  studio_id uuid primary key references public.studios (id) on delete cascade,
  key_id text not null check (key_id ~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$'),
  key_secret_enc text not null,
  webhook_secret_enc text not null,
  connected_by uuid,
  connected_at timestamptz not null default now()
);
revoke all on private.payment_accounts from public, anon, authenticated;

-- What the app may know: connected or not, test mode, last 4 of the key id. Never the secrets.
create or replace function public.payment_status(sid uuid)
returns table (connected boolean, test_mode boolean, key_hint text, connected_at timestamptz)
language sql stable security definer set search_path = public, private as $$
  select true, a.key_id like 'rzp_test_%', right(a.key_id, 4), a.connected_at
    from private.payment_accounts a where a.studio_id = sid and private.is_office(sid)
$$;

-- Owner disconnects (no Edge Function needed: nothing secret is sent).
create or replace function public.disconnect_razorpay(sid uuid) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_owner(sid) then raise exception 'only the owner'; end if;
  delete from private.payment_accounts where studio_id = sid;
  perform private.log(sid, 'payments_disconnected', 'studio', sid::text, '');
end $$;

/* ------------------------------------------------------------------ service-role helpers (Edge Functions only) */

create or replace function public.save_payment_account(sid uuid, uid uuid, kid text, secret_enc text, hook_enc text) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not exists (select 1 from studio_members where studio_id = sid and user_id = uid and role = 'owner') then
    raise exception 'only the owner';
  end if;
  insert into private.payment_accounts (studio_id, key_id, key_secret_enc, webhook_secret_enc, connected_by)
  values (sid, kid, secret_enc, hook_enc, uid)
  on conflict (studio_id) do update set key_id = excluded.key_id, key_secret_enc = excluded.key_secret_enc,
    webhook_secret_enc = excluded.webhook_secret_enc, connected_by = excluded.connected_by, connected_at = now();
  insert into activity_log (studio_id, user_id, action, entity, entity_id, summary)
  values (sid, uid, 'payments_connected', 'studio', sid::text, case when kid like 'rzp_test_%' then 'Razorpay (test mode)' else 'Razorpay' end);
end $$;

create or replace function public.payment_account(sid uuid)
returns table (key_id text, key_secret_enc text, webhook_secret_enc text)
language sql stable security definer set search_path = public, private as $$
  select a.key_id, a.key_secret_enc, a.webhook_secret_enc from private.payment_accounts a where a.studio_id = sid
$$;

-- Everything create-payment-link needs, checked here: the caller must be owner/manager of the milestone's
-- studio, and the amount is the milestone's balance read from the database (never from the phone).
create or replace function public.payment_link_context(mid uuid, uid uuid)
returns table (studio_id uuid, booking_id uuid, studio text, label text, client text, phone text, due bigint)
language plpgsql stable security definer set search_path = public as $$
declare m record;
begin
  select ms.* into m from milestones ms where ms.id = mid and ms.deleted_at is null;
  if not found then raise exception 'milestone not found'; end if;
  if not exists (select 1 from studio_members sm where sm.studio_id = m.studio_id and sm.user_id = uid and sm.role in ('owner', 'manager')) then
    raise exception 'not allowed';
  end if;
  if m.paid = 1 then raise exception 'already paid'; end if;
  return query
    select m.studio_id, m.booking_id, coalesce(nullif(st.studio, ''), s.name), m.label, b.client, b.phone,
           greatest(0, m.amount - coalesce((select sum(p.amount) from payments p
             where p.studio_id = m.studio_id and p.milestone_id = m.id and p.deleted_at is null), 0))::bigint
      from studios s
      left join studio_settings st on st.studio_id = s.id
      left join bookings b on b.studio_id = m.studio_id and b.id = m.booking_id
     where s.id = m.studio_id;
end $$;

create table public.payment_links (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios (id) on delete cascade,
  milestone_id uuid not null,
  razorpay_link_id text not null unique,
  reference_id text not null,
  short_url text not null,
  amount bigint not null,
  status text not null default 'created',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index payment_links_milestone_idx on public.payment_links (studio_id, milestone_id);
alter table public.payment_links enable row level security;
grant select on public.payment_links to authenticated;
create policy office_reads on public.payment_links for select to authenticated using (private.is_office(studio_id));

create or replace function public.record_payment_link(sid uuid, uid uuid, mid uuid, link_id text, ref text, url text, amt bigint) returns void
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  insert into payment_links (studio_id, milestone_id, razorpay_link_id, reference_id, short_url, amount, created_by)
  values (sid, mid, link_id, ref, url, amt, uid);
  select b.client || ' · ' || m.label into who from milestones m join bookings b on b.studio_id = m.studio_id and b.id = m.booking_id
   where m.studio_id = sid and m.id = mid;
  insert into activity_log (studio_id, user_id, action, entity, entity_id, summary)
  values (sid, uid, 'payment_link_sent', 'milestone', mid::text, left(coalesce(who, '') || ' · ₹' || amt, 300));
end $$;

-- Webhook: record one online payment. Idempotent (same Razorpay payment id twice = one row).
-- Marks the milestone paid once its payments cover it. Returns 'recorded', 'duplicate' or 'unknown milestone'.
create or replace function public.record_razorpay_payment(sid uuid, mid uuid, payment_id text, amount_paise bigint, method text,
                                                          paid_at bigint, link_id text)
returns text
language plpgsql security definer set search_path = public as $$
declare m record; got bigint; total bigint; day text; md text; who text;
begin
  if payment_id !~ '^pay_[A-Za-z0-9]{6,40}$' then raise exception 'bad payment id'; end if;
  if amount_paise <= 0 then raise exception 'bad amount'; end if;
  select * into m from milestones where studio_id = sid and id = mid for update;
  if not found then return 'unknown milestone'; end if;
  if exists (select 1 from payments where studio_id = sid and source = 'razorpay' and ref = payment_id) then return 'duplicate'; end if;

  got := round(amount_paise / 100.0);
  day := to_char(to_timestamp(coalesce(nullif(paid_at, 0), extract(epoch from now())::bigint)) at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
  md := case lower(coalesce(method, '')) when 'upi' then 'UPI' when 'card' then 'Card' when 'netbanking' then 'Netbanking'
                                         when 'wallet' then 'Wallet' when 'emi' then 'Card' else 'Online' end;
  insert into payments (studio_id, id, booking_id, milestone_id, amount, mode, paid_on, receipt_no, source, ref, updated_at)
  values (sid, gen_random_uuid(), m.booking_id, mid, got, md, day, private.next_receipt_no(sid), 'razorpay', payment_id,
          private.next_ts(null));

  select coalesce(sum(amount), 0) into total from payments where studio_id = sid and milestone_id = mid and deleted_at is null;
  if m.paid = 0 and m.deleted_at is null and total >= m.amount then
    update milestones set paid = 1, paid_on = day, mode = md, updated_at = private.next_ts(updated_at)
     where studio_id = sid and id = mid;
  end if;
  update payment_links set status = 'paid' where studio_id = sid and razorpay_link_id = coalesce(link_id, '');
  select b.client into who from bookings b where b.studio_id = sid and b.id = m.booking_id;
  insert into activity_log (studio_id, user_id, action, entity, entity_id, summary)
  values (sid, null, 'payment_received', 'milestone', mid::text, left(coalesce(who, '') || ' · ' || m.label || ' · ₹' || got || ' (' || md || ')', 300));
  return 'recorded';
end $$;

/* ------------------------------------------------------------------ grants */

revoke all on function private.next_receipt_no(uuid) from public, authenticated;
revoke all on function public.save_payment_account(uuid, uuid, text, text, text), public.payment_account(uuid),
  public.payment_link_context(uuid, uuid), public.record_payment_link(uuid, uuid, uuid, text, text, text, bigint),
  public.record_razorpay_payment(uuid, uuid, text, bigint, text, bigint, text) from public, anon, authenticated;
grant execute on function public.save_payment_account(uuid, uuid, text, text, text), public.payment_account(uuid),
  public.payment_link_context(uuid, uuid), public.record_payment_link(uuid, uuid, uuid, text, text, text, bigint),
  public.record_razorpay_payment(uuid, uuid, text, bigint, text, bigint, text) to service_role;
revoke all on function public.claim_receipt_nos(uuid, integer), public.payment_status(uuid), public.disconnect_razorpay(uuid)
  from public, anon;
grant execute on function public.claim_receipt_nos(uuid, integer), public.payment_status(uuid), public.disconnect_razorpay(uuid)
  to authenticated;
grant usage on schema private to service_role;

/* ------------------------------------------------------------------ realtime */

alter publication supabase_realtime add table public.payments;
