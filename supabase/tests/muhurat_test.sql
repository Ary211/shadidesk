-- Muhurat + city demand tests. Runs in one transaction and ROLLS BACK.
-- Locally: scripts/db-test.sh. On Supabase: SQL Editor -> paste -> Run (after all migrations). Ends with PASSED.

-- (same helpers as rls_test.sql)
begin;

create schema tests;
grant usage on schema tests to authenticated, anon;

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
grant execute on all functions in schema tests to authenticated, anon;

create table tests.ids (k text primary key, v uuid);
grant select, insert on tests.ids to authenticated, anon;
create function tests.id(k text) returns uuid language sql stable as $$ select v from tests.ids where ids.k = id.k $$;
grant execute on function tests.id(text) to authenticated, anon;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'admin.a@test.in', now()),
  ('a2000000-0000-0000-0000-00000000000a', 'owner2@test.in', now()),
  ('a3000000-0000-0000-0000-00000000000a', 'owner3@test.in', now()),
  ('a4000000-0000-0000-0000-00000000000a', 'owner4@test.in', now()),
  ('a5000000-0000-0000-0000-00000000000a', 'crew5@test.in', now());
insert into public.app_admins (user_id) values ('a1000000-0000-0000-0000-00000000000a');

-- ---------------------------------------------------------------- central dates: admins write, everyone reads
select tests.login('a1000000-0000-0000-0000-00000000000a');
set local role authenticated;
select tests.ok(public.is_app_admin(), 'admin is admin');
insert into muhurat_dates (date, region, source) values ('2099-01-22', 'north', 'Panchang'), ('2099-01-22', 'south', ''), ('2099-02-03', 'north', '');
select tests.ok((select year from muhurat_dates where date = '2099-02-03') = 2099, 'year filled from date');
select tests.fails($$insert into muhurat_dates (date, region) values ('2099-02-30', 'north')$$, 'impossible date refused');
select tests.fails($$insert into muhurat_dates (date, region) values ('2099-03-01', 'central')$$, 'unknown region refused');
select tests.fails($$insert into muhurat_dates (date, region) values ('2099-01-22', 'north')$$, 'duplicate date+region refused');
insert into tests.ids values ('s1', public.create_studio('Admin Studio', 'Mohali', '9876543210', 'A'));
reset role;

select tests.login('a2000000-0000-0000-0000-00000000000a');
set local role authenticated;
select tests.ok(not public.is_app_admin(), 'owner is not admin');
select tests.ok((select count(*) from muhurat_dates where region = 'north' and date like '2099%') = 2, 'any user reads central dates');
select tests.fails($$insert into muhurat_dates (date, region) values ('2099-04-01', 'north')$$, 'non-admin cannot add');
select tests.ok(tests.touched($$update muhurat_dates set source = 'x' where date = '2099-01-22'$$) = 0, 'non-admin cannot edit');
select tests.ok(tests.touched($$delete from muhurat_dates where date = '2099-01-22'$$) = 0, 'non-admin cannot delete');
insert into tests.ids values ('s2', public.create_studio('Two', 'Mohali', '9876543211', 'B'));
-- studio overrides: only my studio
insert into studio_muhurat_overrides (studio_id, date, action, updated_at) values (tests.id('s2'), '2099-05-05', 'add', '2099-01-01T00:00:00.000Z');
select tests.fails($$insert into studio_muhurat_overrides (studio_id, date, action, updated_at) values (tests.id('s1'), '2099-05-05', 'add', '2099-01-01T00:00:00.000Z')$$, 'cannot write another studio''s overrides');
select tests.fails($$insert into studio_muhurat_overrides (studio_id, date, action, updated_at) values (tests.id('s2'), '2099-05-06', 'maybe', '2099-01-01T00:00:00.000Z')$$, 'override action checked');
reset role;

select tests.login('a1000000-0000-0000-0000-00000000000a');
set local role authenticated;
select tests.ok((select count(*) from studio_muhurat_overrides) = 0, 'other studio''s overrides invisible');
reset role;

set local role anon;
select tests.fails($$select count(*) from muhurat_dates$$, 'logged-out cannot read muhurat dates');
reset role;

-- ---------------------------------------------------------------- city demand: count only, 3+ studios only
select tests.login('a3000000-0000-0000-0000-00000000000a');
set local role authenticated;
insert into tests.ids values ('s3', public.create_studio('Three', ' mohali ', '9876543212', 'C'));
reset role;
select tests.login('a4000000-0000-0000-0000-00000000000a');
set local role authenticated;
insert into tests.ids values ('s4', public.create_studio('Four', 'Delhi', '9876543213', 'D'));
reset role;

-- As the database owner (setup only): busy days. 2099-06-10: studios 1,2,3 (Mohali) + 4 (Delhi). 2099-06-11: studios 1,2 only.
insert into leads (studio_id, id, name, date, updated_at) values
  (tests.id('s1'), gen_random_uuid(), 'Secret Client', '2099-06-10', '2099-01-01T00:00:00.000Z'),
  (tests.id('s2'), gen_random_uuid(), 'X', '2099-06-10', '2099-01-01T00:00:00.000Z'),
  (tests.id('s2'), gen_random_uuid(), 'X2', '2099-06-10', '2099-01-01T00:00:00.000Z'),
  (tests.id('s1'), gen_random_uuid(), 'Y', '2099-06-11', '2099-01-01T00:00:00.000Z'),
  (tests.id('s2'), gen_random_uuid(), 'Y', '2099-06-11', '2099-01-01T00:00:00.000Z'),
  (tests.id('s3'), gen_random_uuid(), 'Lost one', '2099-06-11', '2099-01-01T00:00:00.000Z'),
  (tests.id('s4'), gen_random_uuid(), 'Z', '2099-06-10', '2099-01-01T00:00:00.000Z');
update leads set stage = 3, updated_at = '2099-01-02T00:00:00.000Z' where name = 'Lost one'; -- newer updated_at, or LWW keeps the old row
insert into tests.ids values ('b3', gen_random_uuid());
insert into bookings (studio_id, id, client, updated_at) values (tests.id('s3'), tests.id('b3'), 'C3', '2099-01-01T00:00:00.000Z');
insert into events (studio_id, id, booking_id, type, date, updated_at) values (tests.id('s3'), gen_random_uuid(), tests.id('b3'), 'Wedding', '2099-06-10', '2099-01-01T00:00:00.000Z');

select tests.login('a2000000-0000-0000-0000-00000000000a');
set local role authenticated;
select tests.ok((select studios from public.city_demand(tests.id('s2'), '2099-06-01', '2099-06-30') where date = '2099-06-10') = 3,
  '3 Mohali studios busy on 06-10 (Delhi not counted, case/space in city ignored)');
select tests.ok(not exists (select 1 from public.city_demand(tests.id('s2'), '2099-06-01', '2099-06-30') where date = '2099-06-11'),
  'only 2 studios (lost lead ignored) -> hidden');
select tests.ok((select count(*) from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
  where r.routine_name = 'city_demand' and p.parameter_mode = 'OUT') = 2, 'returns only date + count');
select tests.fails($$select * from public.city_demand(tests.id('s4'), '2099-06-01', '2099-06-30')$$, 'cannot ask for another studio');
select tests.fails($$select * from public.city_demand(tests.id('s2'), '2099-01-01', '2101-01-01')$$, 'range limited');
reset role;

set local role anon;
select tests.fails($$select * from public.city_demand(tests.id('s2'), '2099-06-01', '2099-06-30')$$, 'logged-out cannot call city_demand');
reset role;

select 'ALL MUHURAT TESTS PASSED';
rollback;
