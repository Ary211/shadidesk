-- Phase 9b tests: crew payouts per event (own earnings only), 7 delivery stages + due dates + links, general expenses,
-- terms acceptance with IP/device proof. Runs in one transaction and ROLLS BACK. Ends with PASSED.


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

insert into auth.users (id, email, email_confirmed_at) values
  ('d1000000-0000-0000-0000-00000000000d', 'owner@pd.in', now()),
  ('d2000000-0000-0000-0000-00000000000d', 'crew1@pd.in', now()),
  ('d3000000-0000-0000-0000-00000000000d', 'crew2@pd.in', now()),
  ('d4000000-0000-0000-0000-00000000000d', 'editor@pd.in', now()),
  ('d5000000-0000-0000-0000-00000000000d', 'other@pd.in', now());

select tests.login('d1000000-0000-0000-0000-00000000000d');
set local role authenticated;
insert into tests.ids values ('s', public.create_studio('PD Studio', 'Mohali', '9876543210', 'Owner'));
insert into tests.ids values ('c1', gen_random_uuid()), ('c2', gen_random_uuid()), ('c3', gen_random_uuid()), ('b1', gen_random_uuid()),
  ('b2', gen_random_uuid()), ('e1', gen_random_uuid()), ('e2', gen_random_uuid()), ('e3', gen_random_uuid()), ('k', gen_random_uuid()),
  ('kq', gen_random_uuid()), ('q', gen_random_uuid()), ('l', gen_random_uuid()), ('g', gen_random_uuid());
insert into crew (studio_id, id, name, role, rate_per_event, updated_at) values
  (tests.id('s'), tests.id('c1'), 'Rohit', 'Candid', 6000, '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('c2'), 'Aman', 'Drone', 4000, '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('c3'), 'Neha', 'Editor', 3000, '2026-12-04T10:00:00.000Z');
insert into bookings (studio_id, id, client, phone, total, lock, editor_crew_id, updated_at) values
  (tests.id('s'), tests.id('b1'), 'Ananya Mehra', '9810011223', 250000, 1, tests.id('c3'), '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('b2'), 'Secret Client', '9810099999', 900000, 1, null, '2026-12-04T10:00:00.000Z');
insert into events (studio_id, id, booking_id, type, date, updated_at) values
  (tests.id('s'), tests.id('e1'), tests.id('b1'), 'Wedding', '2026-11-20', '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('e2'), tests.id('b1'), 'Haldi', '2099-01-19', '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('e3'), tests.id('b2'), 'Wedding', '2026-11-25', '2026-12-04T10:00:00.000Z');
insert into event_crew (studio_id, event_id, crew_id, rate, updated_at) values
  (tests.id('s'), tests.id('e1'), tests.id('c1'), 8000, '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('e2'), tests.id('c1'), null, '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), tests.id('e3'), tests.id('c2'), 4500, '2026-12-04T10:00:00.000Z');
insert into crew_payouts (studio_id, id, crew_id, booking_id, event_id, amount, date, mode, updated_at) values
  (tests.id('s'), gen_random_uuid(), tests.id('c1'), tests.id('b1'), tests.id('e1'), 5000, '2026-12-01', 'UPI', '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), gen_random_uuid(), tests.id('c1'), null, null, 1000, '2026-12-02', 'Cash', '2026-12-04T10:00:00.000Z'),
  (tests.id('s'), gen_random_uuid(), tests.id('c2'), tests.id('b2'), tests.id('e3'), 4500, '2026-12-02', 'Cash', '2026-12-04T10:00:00.000Z');
select tests.fails($$insert into crew_payouts (studio_id, id, crew_id, amount, date, mode, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('c1'), 100, '2026-12-02', 'Bitcoin', '2026-12-04T10:00:00.000Z')$$, 'payout mode must be a known one');
select tests.fails($$insert into event_crew (studio_id, event_id, crew_id, rate, updated_at)
  values (tests.id('s'), tests.id('e3'), tests.id('c3'), -5, '2026-12-04T10:00:00.000Z')$$, 'agreed rate cannot be negative');
-- general expense: no booking
insert into expenses (studio_id, id, booking_id, category, amount, date, note, updated_at)
  values (tests.id('s'), tests.id('g'), null, 'Other', 12000, '2026-12-01', 'Rent', '2026-12-04T10:00:00.000Z');
select tests.ok((select count(*) from expenses where booking_id is null) = 1, 'owner saves a general expense (no booking)');
-- delivery: stage 0-6, due dates JSON, links
update bookings set stage = 6, updated_at = '2026-12-04T10:00:01.000Z' where id = tests.id('b2');
select tests.ok((select stage from bookings where id = tests.id('b2')) = 6, '7 stages: Delivered is 6');
select tests.fails($$update bookings set stage = 7, updated_at = '2026-12-04T10:00:02.000Z' where id = tests.id('b2')$$, 'stage 7 does not exist');
select tests.fails($$update bookings set stage_dues = '[1]', updated_at = '2026-12-04T10:00:02.000Z' where id = tests.id('b2')$$, 'stage dues must be a JSON object');
update bookings set stage_dues = '{"3":"2027-01-10"}', updated_at = '2026-12-04T10:00:03.000Z' where id = tests.id('b1');
select public.set_delivery_links(tests.id('s'), tests.id('b1'), E' https://drive.google.com/x \n\nhttps://we.tl/y');
select tests.ok((select delivery_links from bookings where id = tests.id('b1')) = E'https://drive.google.com/x\nhttps://we.tl/y', 'links saved, trimmed');
select tests.fails($$select public.set_delivery_links(tests.id('s'), tests.id('b1'), 'javascript:alert(1)')$$, 'only http(s) links');
-- terms: a quote's terms (no booking yet)
insert into leads (studio_id, id, name, phone, updated_at) values (tests.id('s'), tests.id('l'), 'Kabir Lead', '9812345678', '2026-12-04T10:00:00.000Z');
insert into quotes (studio_id, id, lead_id, created, valid_until, updated_at)
  values (tests.id('s'), tests.id('q'), tests.id('l'), '2026-12-04', '2026-12-19', '2026-12-04T10:00:00.000Z');
insert into contracts (studio_id, id, booking_id, quote_id, terms, created, accepted_ip, updated_at)
  values (tests.id('s'), tests.id('kq'), null, tests.id('q'), 'Quote terms', '2026-12-04', '6.6.6.6', '2026-12-04T10:00:00.000Z');
select tests.ok((select accepted_ip from contracts where id = tests.id('kq')) = '', 'a phone cannot write the acceptance IP');
select tests.fails($$insert into contracts (studio_id, id, terms, created, updated_at)
  values (tests.id('s'), gen_random_uuid(), 'x', '2026', '2026-12-04T10:00:00.000Z')$$, 'terms need a booking or a quote');
insert into contracts (studio_id, id, booking_id, terms, created, updated_at)
  values (tests.id('s'), tests.id('k'), tests.id('b1'), 'Booking terms', '2026-12-04', '2026-12-04T10:00:00.000Z');
reset role;

-- crew members join (crew 1 = Rohit, crew 2 = Aman, editor = Neha)
insert into studio_members (studio_id, user_id, role, crew_id) values
  (tests.id('s'), 'd2000000-0000-0000-0000-00000000000d', 'crew', tests.id('c1')),
  (tests.id('s'), 'd3000000-0000-0000-0000-00000000000d', 'crew', tests.id('c2')),
  (tests.id('s'), 'd4000000-0000-0000-0000-00000000000d', 'editor', tests.id('c3'));

-- ---------------------------------------------------------------- crew: own earnings only
select tests.login('d2000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok((select count(*) from my_earnings() where event_id is not null) = 2, 'crew sees their 2 events');
select tests.ok((select rate from my_earnings() where event_id = tests.id('e1')) = 8000, 'agreed rate for the event');
select tests.ok((select rate from my_earnings() where event_id = tests.id('e2')) = 6000, 'no agreed rate -> normal rate');
select tests.ok((select paid from my_earnings() where event_id = tests.id('e1')) = 5000, 'paid against the event');
select tests.ok((select paid from my_earnings() where event_id is null) = 1000, 'general payouts in one row');
select tests.ok(not exists (select 1 from my_earnings() where event_id = tests.id('e3')), 'crew does not see another crew''s event');
select tests.ok(not exists (select 1 from my_earnings() where client = 'Secret Client'), 'crew does not see other bookings');
select tests.ok(pg_get_function_result('public.my_earnings()'::regprocedure) !~* '(total|amount|budget|price|fee|phone)',
  'my_earnings returns no client money or phone');
select tests.ok((select count(*) from crew_payouts) = 0, 'crew cannot read the payouts table');
select tests.ok((select count(*) from event_crew) = 0, 'crew cannot read other crew rates');
select tests.ok((select count(*) from expenses) = 0, 'crew cannot read expenses');
select tests.fails($$select public.set_delivery_links(tests.id('s'), tests.id('b1'), 'https://x.in')$$, 'crew cannot set delivery links');
select tests.fails($$select public.set_delivery_stage(tests.id('s'), tests.id('b1'), 2)$$, 'crew cannot move delivery stage');
reset role;

select tests.login('d3000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok((select sum(rate) from my_earnings()) = 4500 and (select sum(paid) from my_earnings()) = 4500, 'crew 2 sees only their own');
reset role;

-- ---------------------------------------------------------------- editor: due dates + links on their booking
select tests.login('d4000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok((select stage_dues from editor_deliveries()) = '{"3":"2027-01-10"}', 'editor sees stage due dates');
select public.set_delivery_links(tests.id('s'), tests.id('b1'), 'https://we.tl/final');
select tests.ok((select delivery_links from editor_deliveries()) = 'https://we.tl/final', 'editor saves links on their booking');
select tests.fails($$select public.set_delivery_links(tests.id('s'), tests.id('b2'), 'https://x.in')$$, 'editor cannot touch other bookings');
select tests.fails($$select public.set_delivery_stage(tests.id('s'), tests.id('b2'), 1)$$, 'editor cannot move a booking with no editor (NULL check)');
select public.set_delivery_stage(tests.id('s'), tests.id('b1'), 5);
select tests.fails($$select public.set_delivery_stage(tests.id('s'), tests.id('b1'), 6)$$, 'Delivered (6) locked while money is due');
select tests.fails($$select public.set_delivery_stage(tests.id('s'), tests.id('b1'), 7)$$, 'no stage 7');
reset role;

-- ---------------------------------------------------------------- other studio
select tests.login('d5000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok((select count(*) from my_earnings()) = 0, 'outsider has no earnings rows');
select tests.ok((select count(*) from expenses) = 0, 'outsider reads no expenses');
select tests.fails($$select public.set_delivery_links(tests.id('s'), tests.id('b1'), 'https://x.in')$$, 'outsider cannot set links');
reset role;

-- ---------------------------------------------------------------- client accepts the quote terms (no login), with proof
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('request.headers', '{"x-forwarded-for":"49.36.1.2, 10.0.0.1","user-agent":"Mozilla/5.0 (Linux; Android 14) Chrome/131"}', true);
set local role anon;
select tests.ok((select client from get_contract(tests.id('kq')::text)) = 'Kabir Lead', 'quote terms page shows the lead''s name');
select tests.ok((select kind from get_contract(tests.id('kq')::text)) = 'quote', 'page knows it is a quote');
select tests.ok(accept_contract(tests.id('kq')::text, 'Kabir Singh'), 'client accepts the quote terms');
select tests.fails($$select accepted_ip from contracts$$, 'anon cannot read contracts');
reset role;
select tests.ok((select accepted_ip from contracts where id = tests.id('kq')) = '49.36.1.2', 'server stored the IP (first forwarded address)');
select tests.ok((select accepted_device from contracts where id = tests.id('kq')) like 'Mozilla/5.0 (Linux; Android 14)%', 'server stored the device');
select tests.ok((select count(*) from activity_log where action = 'terms_accepted' and summary = 'Kabir Singh') = 1, 'acceptance is in the activity log');

-- the owner's phone syncs an old copy: acceptance stays
select tests.login('d1000000-0000-0000-0000-00000000000d');
set local role authenticated;
update contracts set accepted_at = '', accepted_name = '', accepted_ip = 'x', accepted_device = 'y', terms = 'Changed',
  updated_at = '2099-01-01T00:00:00.000Z' where id = tests.id('kq');
select tests.ok((select accepted_name = 'Kabir Singh' and accepted_ip = '49.36.1.2' and accepted_at <> '' from contracts where id = tests.id('kq')),
  'acceptance (name, time, IP, device) cannot be changed by a phone');
-- marking a paper agreement accepted by hand still works
update contracts set accepted_at = '2026-12-04T12:00:00.000Z', accepted_name = 'Ananya (manual)', updated_at = '2099-01-01T00:00:00.000Z'
  where id = tests.id('k');
select tests.ok((select accepted_name from contracts where id = tests.id('k')) = 'Ananya (manual)', 'owner can mark accepted by hand');
reset role;

select 'ALL PAYOUT DELIVERY TERMS TESTS PASSED';
rollback;
