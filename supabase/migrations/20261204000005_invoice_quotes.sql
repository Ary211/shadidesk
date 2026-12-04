-- Bayana phase 9a: GST invoice details, package inclusions on bookings, quotations, server invoice numbers.
-- Run after 20261204000004_booking_pass.sql.

/* ------------------------------------------------------------------ studio: state, SAC, quote terms */

-- Studio's state as the 2-digit GST state code ('' = not set). Decides CGST+SGST vs IGST.
alter table public.studio_settings add column state text not null default '' check (state ~ '^(\d{2})?$');
-- SAC printed on invoices. 998383 = event photography & event videography services.
alter table public.studio_settings add column sac text not null default '998383' check (sac ~ '^99\d{4}$');
alter table public.studio_settings add column quote_terms text not null default '' check (length(quote_terms) <= 5000);

/* ------------------------------------------------------------------ booking: client tax details, inclusions */

alter table public.bookings add column client_gstin text not null default ''
  check (client_gstin = '' or client_gstin ~ '^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
alter table public.bookings add column client_state text not null default '' check (client_state ~ '^(\d{2})?$');
alter table public.bookings add column client_address text not null default '' check (length(client_address) <= 500);
alter table public.bookings add column inclusions text not null default '' check (length(inclusions) <= 5000);

-- An invoice number, once given, never changes (GST: issued invoices are permanent). A phone that later
-- sends a different value (or '') simply keeps the old number.
create or replace function private.keep_invoice_no() returns trigger
language plpgsql as $$
begin
  if old.invoice_no <> '' then new.invoice_no := old.invoice_no; end if;
  return new;
end $$;
create trigger invoice_no_fixed before update on public.bookings for each row execute function private.keep_invoice_no();

/* ------------------------------------------------------------------ quotations (synced like other studio data) */

create table public.quotes (
  studio_id uuid not null references public.studios (id) on delete cascade,
  id uuid not null,
  lead_id uuid not null,
  created text not null check (created ~ '^\d{4}-\d{2}-\d{2}$'),
  valid_until text not null check (valid_until ~ '^\d{4}-\d{2}-\d{2}$'),
  -- [{name, details, amount, packageId}], at most 20 lines
  items text not null default '[]'
    check (length(items) <= 60000 and json_typeof(items::json) = 'array' and json_array_length(items::json) <= 20),
  discount bigint not null default 0 check (discount >= 0),
  -- [{type, date}], at most 12 events
  events_json text not null default '[]'
    check (length(events_json) <= 4000 and json_typeof(events_json::json) = 'array' and json_array_length(events_json::json) <= 12),
  split text not null default '30-40-30' check (split in ('30-40-30', '50-50', '25-50-25', '100')),
  terms text not null default '' check (length(terms) <= 5000),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted')),
  booking_id uuid,
  updated_at text not null,
  deleted_at text,
  created_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (studio_id, id)
);
create index quotes_lead_idx on public.quotes (studio_id, lead_id);
create index quotes_pull_idx on public.quotes (studio_id, server_updated_at);

-- Quotes carry prices: owner/manager only (crew and editors have no access, like leads).
alter table public.quotes enable row level security;
grant select, insert, update on public.quotes to authenticated;
create policy office_rw on public.quotes for all to authenticated
  using (private.is_office(studio_id)) with check (private.is_office(studio_id));
create trigger lww before insert or update on public.quotes for each row execute function private.lww();

/* ------------------------------------------------------------------ invoice numbers (one series per studio per FY) */

create table private.invoice_counters (
  studio_id uuid not null references public.studios (id) on delete cascade,
  fy text not null,
  next integer not null default 1,
  primary key (studio_id, fy)
);

-- Indian financial year (April-March) in India time: '2026-27'.
create or replace function private.current_fy() returns text
language sql stable as $$
  select s || '-' || lpad(((s + 1) % 100)::text, 2, '0')
  from (select case when extract(month from now() at time zone 'Asia/Kolkata') >= 4
                    then extract(year from now() at time zone 'Asia/Kolkata')::int
                    else extract(year from now() at time zone 'Asia/Kolkata')::int - 1 end as s) x
$$;

-- Owner/manager asks for a booking's invoice number. Same booking -> same number, forever.
-- PREFIX/2026-27/001, restarting each April. The first time, the counter starts after the phone's own old
-- counter and after any number already on a booking, so a number is never given twice.
create or replace function public.claim_invoice_no(sid uuid, bid uuid) returns text
language plpgsql security definer set search_path = public, private as $$
declare
  b bookings;
  cur_fy text := private.current_fy();
  pre text;
  n integer;
  no text;
begin
  if not private.is_office(sid) then raise exception 'not allowed'; end if;
  select * into b from bookings where studio_id = sid and id = bid and deleted_at is null for update;
  if not found then raise exception 'booking not found'; end if;
  if b.invoice_no <> '' then return b.invoice_no; end if;

  select coalesce(nullif(regexp_replace(trim(s.invoice_prefix), '/+$', ''), ''), 'INV') into pre
    from studio_settings s where s.studio_id = sid;
  pre := coalesce(pre, 'INV');

  insert into private.invoice_counters (studio_id, fy, next)
  select sid, cur_fy, greatest(
    coalesce((select case when s.invoice_fy = cur_fy then greatest(s.invoice_next, 1) else 1 end
                from studio_settings s where s.studio_id = sid), 1),
    coalesce((select max(substring(x.invoice_no from '/(\d+)$')::int) + 1 from bookings x
               where x.studio_id = sid and x.invoice_no like pre || '/' || cur_fy || '/%'), 1))
  on conflict (studio_id, fy) do nothing;
  update private.invoice_counters set next = next + 1 where studio_id = sid and fy = cur_fy
    returning next - 1 into n;

  no := pre || '/' || cur_fy || '/' || lpad(n::text, 3, '0');
  update bookings set invoice_no = no, updated_at = private.next_ts(updated_at) where studio_id = sid and id = bid;
  perform private.log(sid, 'invoice_issued', 'booking', bid::text, b.client || ' · ' || no);
  return no;
end $$;

revoke all on function private.keep_invoice_no(), private.current_fy() from public, anon, authenticated;
revoke all on function public.claim_invoice_no(uuid, uuid) from public, anon;
grant execute on function public.claim_invoice_no(uuid, uuid) to authenticated;

/* ------------------------------------------------------------------ realtime (RLS still applies) */

alter publication supabase_realtime add table public.quotes;
