-- Bayana phase 9b: crew payouts per event, 7 delivery stages with due dates + links, general expenses,
-- terms acceptance links (quote or booking) with IP/device proof.
-- Run after 20261204000005_invoice_quotes.sql. Nothing is deleted: old rows are kept and remapped.

/* ------------------------------------------------------------------ crew payouts: agreed rate per event, payout per event */

-- Agreed rate for this crew member on this event (NULL = their normal rate per event).
alter table public.event_crew add column rate bigint check (rate is null or (rate >= 0 and rate <= 10000000));
-- Which event a payout is for (NULL = general payout against their balance) and how it was paid.
alter table public.crew_payouts add column event_id uuid;
alter table public.crew_payouts add column mode text not null default ''
  check (mode in ('', 'Cash', 'UPI', 'Card', 'Netbanking', 'Cheque', 'Bank'));
alter table public.crew_payouts add constraint crew_payouts_amount_ok check (amount >= 0 and amount <= 10000000) not valid;

/* ------------------------------------------------------------------ delivery: 7 stages */

-- Old 6 stages: Shoot done, Editing, Client selection, Album design, Album print, Delivered (0-5).
-- New 7 stages: Shoot done, Data backup, Photo selection, Editing, Album design, Album print, Delivered (0-6).
-- Same label keeps the same meaning; updated_at is NOT bumped (every phone remaps its own copy the same way),
-- and user triggers are off so this is not logged as an edit or dropped by last-write-wins.
alter table public.bookings disable trigger user;
update public.bookings set stage = case stage when 1 then 3 when 2 then 2 when 3 then 4 when 4 then 5 when 5 then 6 else stage end
 where stage between 1 and 5;
alter table public.bookings enable trigger user;
alter table public.bookings add constraint bookings_stage_ok check (stage between 0 and 6);

-- Due date per stage, {"1":"2027-01-10", ...} (stage index -> YYYY-MM-DD). Missing = default days after the last event.
alter table public.bookings add column stage_dues text not null default '{}'
  check (length(stage_dues) <= 1000 and json_typeof(stage_dues::json) = 'object');
-- Delivery links (Google Drive / WeTransfer ...), one per line. Links only: no photo hosting.
alter table public.bookings add column delivery_links text not null default '' check (length(delivery_links) <= 2000);

-- Editor: their bookings, now with stage due dates and links (still no money).
drop function if exists public.editor_deliveries();
create function public.editor_deliveries()
returns table (studio_id uuid, studio text, booking_id uuid, client text, client_phone text, city text,
               stage integer, gallery_link text, events text, last_event text, stage_dues text, delivery_links text)
language sql stable security definer set search_path = public as $$
  select b.studio_id, s.name, b.id, b.client, b.phone, b.city, b.stage, b.gallery_link,
    coalesce((select string_agg(e.type || ' ' || e.date, ', ' order by e.date) from events e
              where e.studio_id = b.studio_id and e.booking_id = b.id and e.deleted_at is null), ''),
    coalesce((select max(e.date) from events e where e.studio_id = b.studio_id and e.booking_id = b.id and e.deleted_at is null), ''),
    b.stage_dues, b.delivery_links
  from studio_members m
  join studios s on s.id = m.studio_id
  join bookings b on b.studio_id = m.studio_id and b.editor_crew_id = m.crew_id and b.deleted_at is null
  where m.user_id = auth.uid() and m.role = 'editor' and m.crew_id is not null
  order by 7, 10
$$;

-- Editor (assigned) or office: move the delivery stage. Stage 6 = Delivered, locked while money is due.
-- Also fixes the phase 2 check, which let any editor move a booking that had no editor assigned.
create or replace function public.set_delivery_stage(sid uuid, bid uuid, new_stage integer) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings; due bigint;
begin
  if new_stage is null or new_stage < 0 or new_stage > 6 then raise exception 'bad stage'; end if;
  select * into b from bookings where studio_id = sid and id = bid and deleted_at is null for update;
  if b.id is null then raise exception 'booking not found'; end if;
  -- coalesce: a booking with no editor (NULL) must not let every editor through (NULL is not "false" in SQL).
  if not coalesce(private.is_office(sid) or (private.has_role(sid, array['editor']) and b.editor_crew_id = private.my_crew_id(sid)), false) then
    raise exception 'not your booking';
  end if;
  if new_stage = 6 and b.lock = 1 then
    select greatest(0, b.total - coalesce(sum(amount) filter (where paid = 1), 0)) into due
      from milestones where studio_id = sid and booking_id = bid and deleted_at is null;
    if coalesce(due, b.total) > 0 then raise exception 'payment due: delivery is locked'; end if;
  end if;
  update bookings set stage = new_stage,
         updated_at = private.next_ts(updated_at)
   where studio_id = sid and id = bid;
end $$;

-- Editor (assigned) or office: save the delivery links (one per line, http/https only).
create or replace function public.set_delivery_links(sid uuid, bid uuid, links text) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings; clean text;
begin
  select * into b from bookings where studio_id = sid and id = bid and deleted_at is null for update;
  if b.id is null then raise exception 'booking not found'; end if;
  -- coalesce: a booking with no editor (NULL) must not let every editor through (NULL is not "false" in SQL).
  if not coalesce(private.is_office(sid) or (private.has_role(sid, array['editor']) and b.editor_crew_id = private.my_crew_id(sid)), false) then
    raise exception 'not your booking';
  end if;
  select coalesce(string_agg(l, E'\n'), '') into clean
    from (select trim(x) l from unnest(string_to_array(coalesce(links, ''), E'\n')) x) y where l <> '';
  if length(clean) > 2000 then raise exception 'too long'; end if;
  if exists (select 1 from unnest(string_to_array(clean, E'\n')) l where l !~* '^https?://\S+$') then
    raise exception 'links must start with http:// or https://';
  end if;
  update bookings set delivery_links = clean, updated_at = private.next_ts(updated_at) where studio_id = sid and id = bid;
  perform private.log(sid, 'delivery_links', 'booking', bid::text, b.client);
end $$;

/* ------------------------------------------------------------------ crew: own earnings only (no client money) */

-- A crew/editor member's own earnings, per event: agreed rate and what was paid for it. Payouts not tied to an
-- event come as one extra row (event_id NULL). Never shows other crew, booking totals or client payments.
create or replace function public.my_earnings()
returns table (studio_id uuid, studio text, event_id uuid, type text, date text, client text, rate bigint, paid bigint)
language sql stable security definer set search_path = public as $$
  select e.studio_id, s.name, e.id, e.type, e.date, b.client,
         coalesce(ec.rate, c.rate_per_event),
         coalesce((select sum(p.amount) from crew_payouts p where p.studio_id = e.studio_id and p.crew_id = m.crew_id
                     and p.event_id = e.id and p.deleted_at is null), 0)::bigint
  from studio_members m
  join studios s on s.id = m.studio_id
  join crew c on c.studio_id = m.studio_id and c.id = m.crew_id
  join event_crew ec on ec.studio_id = m.studio_id and ec.crew_id = m.crew_id and ec.deleted_at is null
  join events e on e.studio_id = ec.studio_id and e.id = ec.event_id and e.deleted_at is null
  join bookings b on b.studio_id = e.studio_id and b.id = e.booking_id and b.deleted_at is null
  where m.user_id = auth.uid() and m.crew_id is not null
  union all
  select m.studio_id, s.name, null, 'Other payouts', max(p.date), '', 0::bigint, sum(p.amount)::bigint
  from studio_members m
  join studios s on s.id = m.studio_id
  join crew_payouts p on p.studio_id = m.studio_id and p.crew_id = m.crew_id and p.deleted_at is null
    and (p.event_id is null or not exists (select 1 from event_crew ec where ec.studio_id = p.studio_id and ec.event_id = p.event_id
                                            and ec.crew_id = p.crew_id and ec.deleted_at is null))
  where m.user_id = auth.uid() and m.crew_id is not null
  group by m.studio_id, s.name
  order by 5 desc
$$;

/* ------------------------------------------------------------------ general expenses (not tied to a booking) */

alter table public.expenses alter column booking_id drop not null;
alter table public.expenses add constraint expenses_amount_ok check (amount >= 0 and amount <= 100000000) not valid;

/* ------------------------------------------------------------------ terms acceptance: quote or booking, with proof */

alter table public.contracts alter column booking_id drop not null;
alter table public.contracts add column quote_id uuid;
alter table public.contracts add constraint contracts_target check (booking_id is not null or quote_id is not null);
-- Written by the server only, at the moment the client taps "I accept".
alter table public.contracts add column accepted_ip text not null default '' check (length(accepted_ip) <= 100);
alter table public.contracts add column accepted_device text not null default '' check (length(accepted_device) <= 300);

-- Acceptance is proof: once accepted, the name/time stay; IP/device can only be set by accept_contract.
create or replace function private.keep_acceptance() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('bayana.accepting', true), '') = '1' then return new; end if;
  if tg_op = 'INSERT' then
    new.accepted_ip := ''; new.accepted_device := '';
  else
    new.accepted_ip := old.accepted_ip; new.accepted_device := old.accepted_device;
    if old.accepted_at <> '' then new.accepted_at := old.accepted_at; new.accepted_name := old.accepted_name; end if;
  end if;
  return new;
end $$;
create trigger acceptance_fixed before insert or update on public.contracts for each row execute function private.keep_acceptance();

-- Client page: studio, client (from the booking, or the quote's lead), terms, and acceptance.
drop function if exists public.get_contract(text);
create function public.get_contract(token text)
returns table (studio text, client text, terms text, accepted_at text, accepted_name text, kind text)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(st.studio, ''), s.name), coalesce(b.client, l.name, ''), k.terms, k.accepted_at, k.accepted_name,
         case when k.booking_id is not null then 'booking' else 'quote' end
  from contracts k
  join studios s on s.id = k.studio_id
  left join bookings b on b.studio_id = k.studio_id and b.id = k.booking_id and b.deleted_at is null
  left join quotes q on q.studio_id = k.studio_id and q.id = k.quote_id and q.deleted_at is null
  left join leads l on l.studio_id = k.studio_id and l.id = q.lead_id
  left join studio_settings st on st.studio_id = k.studio_id
  where token ~ '^[0-9a-fA-F-]{36}$' and k.id = token::uuid and k.deleted_at is null
    and (b.id is not null or q.id is not null)
  limit 1
$$;

-- "I accept": name typed by the client + time, IP and device from the request (not from the page, so it can't be faked).
create or replace function public.accept_contract(token text, name text) returns boolean
language plpgsql security definer set search_path = public, private as $$
declare
  n int;
  h json;
  ip text := '';
  dev text := '';
  sid uuid;
  who text;
begin
  if token !~ '^[0-9a-fA-F-]{36}$' or length(trim(coalesce(name, ''))) < 2 then return false; end if;
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then h := null;
  end;
  if h is not null then
    ip := left(trim(split_part(coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', h->>'x-forwarded-for', ''), ',', 1)), 100);
    dev := left(coalesce(h->>'user-agent', ''), 300);
  end if;
  perform set_config('bayana.accepting', '1', true);
  update contracts set accepted_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         accepted_name = left(trim(name), 120),
         accepted_ip = ip,
         accepted_device = dev,
         updated_at = private.next_ts(updated_at)
   where id = token::uuid and deleted_at is null and accepted_at = ''
  returning studio_id, accepted_name into sid, who;
  get diagnostics n = row_count;
  perform set_config('bayana.accepting', '', true);
  if n > 0 then perform private.log(sid, 'terms_accepted', 'contract', token, who); end if;
  return n > 0;
end $$;

/* ------------------------------------------------------------------ permissions */

revoke all on function private.keep_acceptance() from public, anon, authenticated;
revoke all on function public.editor_deliveries(), public.set_delivery_links(uuid, uuid, text), public.my_earnings(),
  public.get_contract(text) from public, anon;
grant execute on function public.editor_deliveries(), public.set_delivery_links(uuid, uuid, text), public.my_earnings()
  to authenticated;
grant execute on function public.get_contract(text), public.accept_contract(text, text) to anon, authenticated;
