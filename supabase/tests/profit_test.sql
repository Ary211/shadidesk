-- Phase 10e tests: profit inputs are office-only (crew, editor, freelancer, other studio see nothing) and checked.
-- Runs in one transaction and ROLLS BACK. Ends with PASSED.

-- (same helpers as rls_test.sql)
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
  ('c1000000-0000-0000-0000-00000000000c', 'owner@pf.in', now()),
  ('c2000000-0000-0000-0000-00000000000c', 'manager@pf.in', now()),
  ('c3000000-0000-0000-0000-00000000000c', 'crew@pf.in', now()),
  ('c5000000-0000-0000-0000-00000000000c', 'editor@pf.in', now()),
  ('c4000000-0000-0000-0000-00000000000c', 'other@pf.in', now()),
  ('c6000000-0000-0000-0000-00000000000c', 'freelancer@pf.in', now());
insert into tests.ids values ('O', 'c1000000-0000-0000-0000-00000000000c'), ('M', 'c2000000-0000-0000-0000-00000000000c'),
  ('C', 'c3000000-0000-0000-0000-00000000000c'), ('E', 'c5000000-0000-0000-0000-00000000000c'),
  ('X', 'c4000000-0000-0000-0000-00000000000c'), ('F', 'c6000000-0000-0000-0000-00000000000c');
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids values ('A', public.create_studio('Studio A', 'Mohali', '9876543210', 'Owner'));
reset role;
select tests.login(tests.id('X')); set local role authenticated;
insert into tests.ids values ('B', public.create_studio('Studio B', 'Delhi', '9876543211', 'Other'));
reset role;
insert into public.studio_members (studio_id, user_id, role) values
  (tests.id('A'), tests.id('M'), 'manager'), (tests.id('A'), tests.id('C'), 'crew'), (tests.id('A'), tests.id('E'), 'editor');
insert into tests.ids select k, gen_random_uuid() from unnest(array['b1', 'p1', 'k1', 'e1']) k;
insert into public.packages (studio_id, id, name, price, crew_count, album_cost, other_cost, updated_at)
  values (tests.id('A'), tests.id('p1'), 'Gold', 300000, 3, 25000, 10000, '2027-01-01T00:00:00.000Z');
insert into public.bookings (studio_id, id, client, total, package_id, updated_at)
  values (tests.id('A'), tests.id('b1'), 'Ananya', 300000, tests.id('p1'), '2027-01-01T00:00:00.000Z');
insert into public.crew (studio_id, id, name, rate_per_event, updated_at) values (tests.id('A'), tests.id('k1'), 'Ravi', 8000, '2027-01-01T00:00:00.000Z');
insert into public.events (studio_id, id, booking_id, type, date, updated_at) values (tests.id('A'), tests.id('e1'), tests.id('b1'), 'Wedding', '2027-03-11', '2027-01-01T00:00:00.000Z');
insert into public.event_crew (studio_id, event_id, crew_id, updated_at) values (tests.id('A'), tests.id('e1'), tests.id('k1'), '2027-01-01T00:00:00.000Z');
insert into public.expenses (studio_id, id, booking_id, category, amount, date, updated_at)
  values (tests.id('A'), gen_random_uuid(), tests.id('b1'), 'Travel', 6000, '2027-03-10', '2027-01-01T00:00:00.000Z');
insert into public.crew_payouts (studio_id, id, crew_id, booking_id, amount, date, updated_at)
  values (tests.id('A'), gen_random_uuid(), tests.id('k1'), tests.id('b1'), 8000, '2027-03-12', '2027-01-01T00:00:00.000Z');
update public.studio_members set crew_id = tests.id('k1') where user_id = tests.id('C');

/* ---------- office reads and edits the inputs */
select tests.login(tests.id('M')); set local role authenticated;
select tests.ok((select crew_count = 3 and album_cost = 25000 and other_cost = 10000 from public.packages where id = tests.id('p1')), 'manager reads package costs');
select tests.ok((select profit_warn = 20 and profit_target = 35 from public.studio_settings where studio_id = tests.id('A')), 'defaults 20% / 35%');
select tests.ok(tests.touched($$update public.studio_settings set profit_warn = 25, profit_target = 40, updated_at = '2027-01-02T00:00:00.000Z' where studio_id = tests.id('A')$$) = 1, 'manager sets warning/target');
select tests.fails($$update public.studio_settings set profit_target = 95, updated_at = '2027-01-03T00:00:00.000Z' where studio_id = tests.id('A')$$, 'target max 90%');
select tests.fails($$update public.packages set crew_count = -1, updated_at = '2027-01-03T00:00:00.000Z' where id = tests.id('p1')$$, 'crew count not negative');
select tests.fails($$update public.packages set album_cost = -5, updated_at = '2027-01-03T00:00:00.000Z' where id = tests.id('p1')$$, 'album cost not negative');
reset role;

/* ---------- crew / editor / freelancer / other studio see none of it */
select tests.login(tests.id('C')); set local role authenticated;
select tests.ok(not exists (select 1 from public.packages), 'crew: no packages (costs, prices)');
select tests.ok(not exists (select 1 from public.expenses), 'crew: no expenses');
select tests.ok(not exists (select 1 from public.crew_payouts), 'crew: no payout table rows');
select tests.ok(not exists (select 1 from public.bookings), 'crew: no booking totals');
select tests.ok(not exists (select 1 from public.milestones), 'crew: no milestones');
select tests.ok(not exists (select 1 from public.studio_settings where profit_warn is not null), 'crew: no profit settings');
select tests.ok(tests.touched($$update public.packages set album_cost = 0, updated_at = '2027-01-05T00:00:00.000Z'$$) = 0, 'crew cannot change costs');
reset role;
select tests.login(tests.id('E')); set local role authenticated;
select tests.ok(not exists (select 1 from public.packages) and not exists (select 1 from public.expenses)
  and not exists (select 1 from public.crew_payouts) and not exists (select 1 from public.bookings), 'editor sees no money');
reset role;
select tests.login(tests.id('F')); set local role authenticated;
select tests.ok(not exists (select 1 from public.packages) and not exists (select 1 from public.expenses)
  and not exists (select 1 from public.bookings) and not exists (select 1 from public.studio_settings), 'freelancer (no studio) sees nothing');
reset role;
select tests.login(tests.id('X')); set local role authenticated;
select tests.ok(not exists (select 1 from public.packages where studio_id = tests.id('A'))
  and not exists (select 1 from public.expenses where studio_id = tests.id('A')), 'other studio sees nothing');
reset role;

select 'PROFIT TESTS PASSED';
rollback;
