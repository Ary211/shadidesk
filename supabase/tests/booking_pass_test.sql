-- Booking pass tests: consent, visibility (city, clash, no client details), flow, abuse rules.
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

insert into auth.users (id, email, email_confirmed_at) values
  ('c1000000-0000-0000-0000-00000000000c', 'a@pass.in', now()),
  ('c2000000-0000-0000-0000-00000000000c', 'b@pass.in', now()),
  ('c3000000-0000-0000-0000-00000000000c', 'c@pass.in', now()),
  ('c4000000-0000-0000-0000-00000000000c', 'd@pass.in', now()),
  ('c5000000-0000-0000-0000-00000000000c', 'crew@pass.in', now());

select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into tests.ids values ('A', public.create_studio('Studio A', 'Mohali', '9876543210', 'A')); reset role;
select tests.login('c2000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into tests.ids values ('B', public.create_studio('Studio B', 'mohali ', '9876543211', 'B')); reset role;
select tests.login('c3000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into tests.ids values ('C', public.create_studio('Studio C', 'Delhi', '9876543212', 'C')); reset role;
select tests.login('c4000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into tests.ids values ('D', public.create_studio('Studio D', 'Kharar', '9876543213', 'D')); reset role;
-- Booking Pass is Pro (phase 10a): a free studio can't post one, even through the API.
select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.fails($$select public.create_pass(tests.id('A'), '{2099-03-10}', 'Mohali', 'Wedding', 0, 0, 'percent', 10, 'X', '9800000001', true)$$, 'free studio cannot post a pass');
reset role;
insert into public.studio_plan (studio_id, plan) select v, 'pro' from tests.ids where k in ('A', 'B', 'C', 'D');
update studios set nearby_cities = '{Mohali}' where id = tests.id('D');
insert into studio_members (studio_id, user_id, role, crew_id) values (tests.id('B'), 'c5000000-0000-0000-0000-00000000000c', 'crew', gen_random_uuid());
-- Studio D is busy on 2099-03-10
insert into events (studio_id, id, booking_id, type, date, updated_at) values (tests.id('D'), gen_random_uuid(), gen_random_uuid(), 'Wedding', '2099-03-10', '2099-01-01T00:00:00.000Z');

-- ---------------------------------------------------------------- create
select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.fails($$select public.create_pass(tests.id('A'), '{2099-03-10}', 'Mohali', 'Wedding', 100000, 200000, 'percent', 10, 'Secret Client', '9800000001', false)$$,
  'no consent: cannot pass');
select tests.fails($$select public.create_pass(tests.id('A'), '{2001-03-10}', 'Mohali', 'Wedding', 0, 0, 'percent', 10, 'X', '9800000001', true)$$, 'past date refused');
select tests.fails($$select public.create_pass(tests.id('B'), '{2099-03-10}', 'Mohali', 'Wedding', 0, 0, 'percent', 10, 'X', '9800000001', true)$$, 'cannot pass for another studio');
insert into tests.ids values ('p1', public.create_pass(tests.id('A'), '{2099-03-10}', 'Mohali', 'Wedding, Reception', 100000, 200000, 'percent', 10, 'Secret Client', '9800000001', true));
select tests.fails($$select * from booking_passes$$, 'no direct table access');
select tests.fails($$select * from private.pass_contacts$$, 'client contacts table not readable');
reset role;

-- ---------------------------------------------------------------- who sees it
select tests.login('c2000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.ok((select count(*) from public.available_passes(tests.id('B')) where id = tests.id('p1')) = 1, 'same city (case/space ignored) sees it');
select tests.ok((select count(*) from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
  where r.routine_name = 'available_passes' and p.parameter_mode = 'OUT' and (p.parameter_name like '%client%' or p.parameter_name like '%phone%')) = 0,
  'open passes never include client name or phone');
select tests.ok((select client_name from public.my_passes(tests.id('B')) where id = tests.id('p1')) is null, 'not in my passes before taking');
reset role;
select tests.login('c3000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.ok(not exists (select 1 from public.available_passes(tests.id('C'))), 'other city does not see it');
reset role;
select tests.login('c4000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.ok(not exists (select 1 from public.available_passes(tests.id('D'))), 'nearby city but busy that date: hidden');
select tests.fails($$select public.accept_pass(tests.id('D'), tests.id('p1'))$$, 'busy studio cannot accept');
reset role;
select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.ok(not exists (select 1 from public.available_passes(tests.id('A'))), 'own pass not offered to me');
select tests.fails($$select public.accept_pass(tests.id('A'), tests.id('p1'))$$, 'cannot accept own pass');
reset role;
select tests.login('c5000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.fails($$select * from public.available_passes(tests.id('B'))$$, 'crew cannot see passes');
select tests.fails($$select public.accept_pass(tests.id('B'), tests.id('p1'))$$, 'crew cannot accept');
reset role;

-- ---------------------------------------------------------------- flow
select tests.login('c2000000-0000-0000-0000-00000000000c'); set local role authenticated;
select public.accept_pass(tests.id('B'), tests.id('p1'));
select tests.ok((select client_phone from public.my_passes(tests.id('B')) where id = tests.id('p1')) = '', 'accepted: still no phone until shared');
select tests.fails($$select public.share_pass(tests.id('B'), tests.id('p1'))$$, 'taker cannot share');
reset role;
select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
select public.share_pass(tests.id('A'), tests.id('p1'));
reset role;
select tests.login('c2000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.ok((select client_phone from public.my_passes(tests.id('B')) where id = tests.id('p1')) = '9800000001', 'shared: taker sees the phone');
select tests.ok(exists (select 1 from leads where studio_id = tests.id('B') and phone = '9800000001' and source = 'Booking pass'), 'lead created in taker studio');
select tests.fails($$select public.pass_booked(tests.id('B'), tests.id('p1'), 0)$$, 'booking value needed');
select public.pass_booked(tests.id('B'), tests.id('p1'), 150000);
select tests.ok((select fee_due from public.my_passes(tests.id('B')) where id = tests.id('p1')) = 15000, 'fee = 10% of final value');
select tests.ok((select other_upi from public.my_passes(tests.id('B')) where id = tests.id('p1')) is not null, 'taker gets passing studio UPI');
select public.pass_fee_paid(tests.id('B'), tests.id('p1'));
select tests.fails($$select public.pass_fee_received(tests.id('B'), tests.id('p1'))$$, 'taker cannot confirm receipt');
reset role;
select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
select public.pass_fee_received(tests.id('A'), tests.id('p1'));
select tests.ok((select status from public.my_passes(tests.id('A')) where id = tests.id('p1')) = 'closed', 'closed');

-- ---------------------------------------------------------------- cancel, expiry, daily limit
insert into tests.ids values ('p2', public.create_pass(tests.id('A'), '{2099-04-01}', 'Mohali', '', 0, 0, 'fixed', 5000, 'X', '9800000002', true));
select public.end_pass(tests.id('A'), tests.id('p2'), 'cancelled');
select tests.ok((select status from public.my_passes(tests.id('A')) where id = tests.id('p2')) = 'cancelled', 'cancelled');
insert into tests.ids values ('p3', public.create_pass(tests.id('A'), '{2099-04-02}', 'Mohali', '', 0, 0, 'percent', 10, 'X', '9800000003', true));
reset role;
update booking_passes set expires_at = now() - interval '1 minute' where id = tests.id('p3');
select tests.login('c2000000-0000-0000-0000-00000000000c'); set local role authenticated;
select tests.ok(not exists (select 1 from public.available_passes(tests.id('B')) where id = tests.id('p3')), 'after 48 h: expired, not shown');
select tests.fails($$select public.accept_pass(tests.id('B'), tests.id('p3'))$$, 'expired pass cannot be accepted');
reset role;
select tests.login('c1000000-0000-0000-0000-00000000000c'); set local role authenticated;
select public.create_pass(tests.id('A'), '{2099-05-01}', 'Mohali', '', 0, 0, 'percent', 10, 'X', '9800000004', true) from generate_series(1, 7);
select tests.fails($$select public.create_pass(tests.id('A'), '{2099-05-02}', 'Mohali', '', 0, 0, 'percent', 10, 'X', '9800000005', true)$$,
  'max 10 passes a day');
reset role;

select 'ALL BOOKING PASS TESTS PASSED';
rollback;
