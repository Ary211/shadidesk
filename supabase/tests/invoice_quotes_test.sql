-- Invoice + quote tests (phase 9a): server invoice numbers, GST fields, quotes access. Runs in one transaction and ROLLS BACK.
-- Locally: scripts/db-test.sh. On Supabase: SQL Editor -> paste -> Run (after all migrations). Ends with PASSED.

-- (same helpers as rls_test.sql)
begin;

create schema tests;
grant usage on schema tests to authenticated, anon, service_role;

create function tests.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAIL: %', name; end if;
  raise notice 'ok: %', name;
end $$;

-- Passes only if `q` raises an error (run as the current role).
create function tests.fails(q text, name text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok: % (%)', name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % (no error)', name;
end $$;

-- Rows a statement touched (RLS turns forbidden updates into 0 rows).
create function tests.touched(q text) returns integer language plpgsql as $$
declare n integer;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

create function tests.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'email', (select email from auth.users where id = uid))::text, true)
$$;
grant execute on all functions in schema tests to authenticated, anon, service_role;

create table tests.ids (k text primary key, v uuid);
grant select, insert on tests.ids to authenticated, anon, service_role;
create function tests.id(k text) returns uuid language sql stable as $$ select v from tests.ids where ids.k = id.k $$;
grant execute on function tests.id(text) to authenticated, anon, service_role;

-- The FY as the server sees it (tests run as phones, which can't call private functions).
create function tests.fy() returns text language sql security definer set search_path = private as $$ select private.current_fy() $$;
grant execute on function tests.fy() to authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  ('c1000000-0000-0000-0000-00000000000c', 'owner@inv.in', now()),
  ('c2000000-0000-0000-0000-00000000000c', 'manager@inv.in', now()),
  ('c3000000-0000-0000-0000-00000000000c', 'crew@inv.in', now()),
  ('c4000000-0000-0000-0000-00000000000c', 'other@inv.in', now());

select tests.login('c1000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into tests.ids values ('s', public.create_studio('Inv Studio', 'Mohali', '9876543210', 'Owner'));
reset role;
select tests.login('c4000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into tests.ids values ('s2', public.create_studio('Other', 'Delhi', '9876543211', 'Other'));
reset role;
insert into studio_members (studio_id, user_id, role) values (tests.id('s'), 'c2000000-0000-0000-0000-00000000000c', 'manager');
insert into studio_members (studio_id, user_id, role, crew_id) values (tests.id('s'), 'c3000000-0000-0000-0000-00000000000c', 'crew', gen_random_uuid());
insert into tests.ids values ('b1', gen_random_uuid()), ('b2', gen_random_uuid()), ('b3', gen_random_uuid()), ('l', gen_random_uuid()), ('q', gen_random_uuid());
-- An old phone counter: 4 invoices were already given on a phone this FY, and one booking already holds /007.
update studio_settings set invoice_prefix = 'LC', invoice_fy = private.current_fy(), invoice_next = 5, updated_at = '2099-01-01T00:00:00.000Z' where studio_id = tests.id('s');
insert into bookings (studio_id, id, client, total, invoice_no, updated_at) values
  (tests.id('s'), tests.id('b1'), 'A', 118000, '', '2099-01-01T00:00:00.000Z'),
  (tests.id('s'), tests.id('b2'), 'B', 50000, '', '2099-01-01T00:00:00.000Z'),
  (tests.id('s'), tests.id('b3'), 'C', 50000, 'LC/' || tests.fy() || '/007', '2099-01-01T00:00:00.000Z');

-- ---------------------------------------------------------------- invoice numbers
select tests.login('c2000000-0000-0000-0000-00000000000c');
set local role authenticated;
select tests.ok(public.claim_invoice_no(tests.id('s'), tests.id('b1')) = 'LC/' || tests.fy() || '/008',
  'first server number continues after the highest number already used (no repeats)');
select tests.ok(public.claim_invoice_no(tests.id('s'), tests.id('b1')) = 'LC/' || tests.fy() || '/008',
  'same booking asks again: same number');
select tests.ok(public.claim_invoice_no(tests.id('s'), tests.id('b2')) = 'LC/' || tests.fy() || '/009', 'next booking: next number');
select tests.ok((select invoice_no from bookings where id = tests.id('b1')) like 'LC/%/008', 'number saved on the booking');
-- A phone with an older copy tries to clear / change the number: the server keeps it.
update bookings set invoice_no = '', updated_at = '2099-06-01T00:00:00.000Z' where studio_id = tests.id('s') and id = tests.id('b1');
update bookings set invoice_no = 'LC/X/999', updated_at = '2099-06-02T00:00:00.000Z' where studio_id = tests.id('s') and id = tests.id('b2');
select tests.ok((select invoice_no from bookings where id = tests.id('b1')) like 'LC/%/008', 'issued number cannot be cleared');
select tests.ok((select invoice_no from bookings where id = tests.id('b2')) like 'LC/%/009', 'issued number cannot be changed');
select tests.fails($$select public.claim_invoice_no(tests.id('s2'), tests.id('b1'))$$, 'cannot number another studio''s booking');
select tests.fails($$select public.claim_invoice_no(tests.id('s'), gen_random_uuid())$$, 'unknown booking refused');
-- GST fields are checked by the server, not only the app.
select tests.fails($$update bookings set client_gstin = 'NOT-A-GSTIN', updated_at = '2099-07-01T00:00:00.000Z' where id = tests.id('b1')$$,
  'bad client GSTIN refused');
select tests.fails($$update bookings set client_state = 'Punjab', updated_at = '2099-07-01T00:00:00.000Z' where id = tests.id('b1')$$,
  'state must be a 2-digit code');
update bookings set client_gstin = '03ABCDE1234F1Z5', client_state = '03', updated_at = '2099-07-02T00:00:00.000Z' where id = tests.id('b1');
select tests.ok((select client_state from bookings where id = tests.id('b1')) = '03', 'valid client GSTIN + state saved');
select tests.fails($$update studio_settings set sac = '12345', updated_at = '2099-07-01T00:00:00.000Z' where studio_id = tests.id('s')$$,
  'bad SAC refused');

-- ---------------------------------------------------------------- quotes (office)
insert into leads (studio_id, id, name, phone, date, updated_at)
  values (tests.id('s'), tests.id('l'), 'Neha', '9812345678', '2099-02-01', '2099-01-01T00:00:00.000Z');
insert into quotes (studio_id, id, lead_id, created, valid_until, items, discount, events_json, split, terms, status, updated_at)
  values (tests.id('s'), tests.id('q'), tests.id('l'), '2099-01-01', '2099-01-16',
          '[{"name":"Gold","details":"2 photographers","amount":150000,"packageId":null}]', 10000,
          '[{"type":"Wedding","date":"2099-02-01"}]', '30-40-30', 'Advance needed', 'sent', '2099-01-01T00:00:00.000Z');
select tests.ok((select count(*) from quotes) = 1, 'manager saves a quote');
select tests.fails($$insert into quotes (studio_id, id, lead_id, created, valid_until, items, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('l'), '2099-01-01', '2099-01-16', '{"not":"a list"}', '2099-01-01T00:00:00.000Z')$$,
  'items must be a JSON list');
select tests.fails($$insert into quotes (studio_id, id, lead_id, created, valid_until, discount, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('l'), '2099-01-01', '2099-01-16', -5, '2099-01-01T00:00:00.000Z')$$,
  'negative discount refused');
select tests.fails($$insert into quotes (studio_id, id, lead_id, created, valid_until, status, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('l'), '2099-01-01', '2099-01-16', 'paid', '2099-01-01T00:00:00.000Z')$$,
  'unknown status refused');
select tests.fails($$insert into quotes (studio_id, id, lead_id, created, valid_until, updated_at)
  values (tests.id('s2'), gen_random_uuid(), tests.id('l'), '2099-01-01', '2099-01-16', '2099-01-01T00:00:00.000Z')$$,
  'cannot write a quote into another studio');
reset role;

-- ---------------------------------------------------------------- crew / other studio: nothing
select tests.login('c3000000-0000-0000-0000-00000000000c');
set local role authenticated;
select tests.ok((select count(*) from quotes) = 0, 'crew sees no quotes');
select tests.fails($$select public.claim_invoice_no(tests.id('s'), tests.id('b1'))$$, 'crew cannot issue invoice numbers');
select tests.ok(tests.touched($$update quotes set discount = 0, updated_at = '2099-09-01T00:00:00.000Z'$$) = 0, 'crew cannot change quotes');
reset role;
select tests.login('c4000000-0000-0000-0000-00000000000c');
set local role authenticated;
select tests.ok((select count(*) from quotes) = 0, 'other studio sees no quotes');
reset role;

select 'ALL INVOICE QUOTE TESTS PASSED';
rollback;
