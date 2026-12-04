-- Phase 10d tests: client status link (office-only token, public page shows no private data, revoke -> 404, rate limit).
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


-- HTTP status PostgREST would send for `q` (the function sets response.status; '' = 200).
create function tests.state(q text) returns text language plpgsql as $$
begin
  perform set_config('response.status', '', true);
  execute q;
  return coalesce(current_setting('response.status', true), '');
exception when others then
  return 'error ' || sqlstate;
end $$;
grant execute on function tests.state(text) to authenticated, anon, service_role;

insert into auth.users (id, email, email_confirmed_at) values
  ('d1000000-0000-0000-0000-00000000000d', 'owner@sl.in', now()),
  ('d2000000-0000-0000-0000-00000000000d', 'manager@sl.in', now()),
  ('d3000000-0000-0000-0000-00000000000d', 'crew@sl.in', now()),
  ('d4000000-0000-0000-0000-00000000000d', 'other@sl.in', now());
insert into tests.ids values ('O', 'd1000000-0000-0000-0000-00000000000d'), ('M', 'd2000000-0000-0000-0000-00000000000d'),
  ('C', 'd3000000-0000-0000-0000-00000000000d'), ('X', 'd4000000-0000-0000-0000-00000000000d');
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids values ('A', public.create_studio('Lens Craft', 'Mohali', '9876543210', 'Owner'));
reset role;
select tests.login(tests.id('X')); set local role authenticated;
insert into tests.ids values ('B', public.create_studio('Studio B', 'Delhi', '9876543211', 'Other'));
reset role;
insert into public.studio_members (studio_id, user_id, role) values (tests.id('A'), tests.id('M'), 'manager'), (tests.id('A'), tests.id('C'), 'crew');
update public.studio_settings set upi = 'lenscraft@okhdfc', updated_at = '2027-01-01T00:00:00.000Z' where studio_id = tests.id('A');
insert into tests.ids select k, gen_random_uuid() from unnest(array['b1', 'b2', 'e1', 'e2', 'm1', 'm2', 'm3', 'k1']) k;
insert into public.bookings (studio_id, id, client, phone, total, notes, stage, lock, gallery_link, delivery_links, stage_dues, updated_at) values
  (tests.id('A'), tests.id('b1'), 'Ananya Mehra', '9810011223', 300000, 'SECRET NOTE haggled hard', 3, 1,
   'https://gallery.example/ananya', E'https://drive.example/final1\nhttps://drive.example/final2', '{"4":"2027-05-01"}', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('b2'), 'Other Client', '9810099999', 100000, '', 0, 1, '', '', '{}', '2027-01-01T00:00:00.000Z');
insert into public.events (studio_id, id, booking_id, type, date, time, venue, updated_at) values
  (tests.id('A'), tests.id('e1'), tests.id('b1'), 'Wedding', '2027-03-11', '18:00', 'Secret Farmhouse Venue', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('e2'), tests.id('b1'), 'Haldi', '2027-03-10', '10:00', 'Home', '2027-01-01T00:00:00.000Z');
insert into public.crew (studio_id, id, name, role, rate_per_event, phone, updated_at)
  values (tests.id('A'), tests.id('k1'), 'Ravi Crewman', 'Candid', 8000, '9811111111', '2027-01-01T00:00:00.000Z');
insert into public.event_crew (studio_id, event_id, crew_id, updated_at)
  values (tests.id('A'), tests.id('e1'), tests.id('k1'), '2027-01-01T00:00:00.000Z');
insert into public.milestones (studio_id, id, booking_id, label, amount, due, paid, updated_at) values
  (tests.id('A'), tests.id('m1'), tests.id('b1'), 'Advance', 90000, '2027-01-01', 1, '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('m2'), tests.id('b1'), 'Before wedding', 120000, '2027-03-03', 0, '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('m3'), tests.id('b1'), 'On delivery', 90000, '2027-04-10', 0, '2027-01-01T00:00:00.000Z');
insert into public.payments (studio_id, id, booking_id, milestone_id, amount, paid_on, updated_at)
  values (tests.id('A'), gen_random_uuid(), tests.id('b1'), tests.id('m2'), 20000, '2027-02-01', '2027-01-01T00:00:00.000Z');

/* ---------- who may make a link */
select tests.login(tests.id('C')); set local role authenticated;
select tests.fails($$select public.status_link(tests.id('A'), tests.id('b1'))$$, 'crew cannot make a client link');
select tests.fails($$select * from public.status_links$$, 'phones cannot read link tokens');
reset role;
select tests.login(tests.id('X')); set local role authenticated;
select tests.fails($$select public.status_link(tests.id('A'), tests.id('b1'))$$, 'other studio cannot make my link');
select tests.fails($$select public.revoke_status_link(tests.id('A'), tests.id('b1'))$$, 'other studio cannot revoke');
reset role;
select tests.login(tests.id('M')); set local role authenticated;
select tests.fails($$select public.status_link(tests.id('A'), gen_random_uuid())$$, 'unknown booking');
create temp table tok (k text primary key, v text);
grant all on tok to authenticated, anon;
insert into tok values ('t1', public.status_link(tests.id('A'), tests.id('b1')));
select tests.ok((select v ~ '^[0-9a-f]{64}$' from tok where k = 't1'), 'manager gets a 64-hex secret');
select tests.ok(public.status_link(tests.id('A'), tests.id('b1')) = (select v from tok where k = 't1'), 'same link when asked again');
select tests.ok((select has_link and views = 0 from public.status_link_info(tests.id('A'), tests.id('b1'))), 'info: has link, no views yet');
reset role;

/* ---------- the public page (anon) */
set local role anon;
create temp table st1 as select public.booking_status((select v from tok where k = 't1')) as j;
reset role;
select tests.ok((select j ->> 'studio' from st1) = 'Lens Craft', 'studio name');
select tests.ok((select j ->> 'studio_phone' from st1) = '9876543210', 'studio WhatsApp number');
select tests.ok((select j ->> 'client' from st1) = 'Ananya', 'client first name only');
select tests.ok((select j -> 'events' from st1) = '[{"date": "2027-03-10", "type": "Haldi"}, {"date": "2027-03-11", "type": "Wedding"}]'::jsonb, 'event types + dates only');
select tests.ok((select jsonb_array_length(j -> 'stages') from st1) = 7, 'all delivery stages');
select tests.ok((select j -> 'stages' -> 3 ->> 'state' from st1) = 'now' and (select j -> 'stages' -> 2 ->> 'state' from st1) = 'done', 'current stage marked');
select tests.ok((select j -> 'stages' -> 4 ->> 'date' from st1) = '2027-05-01', 'stage date from the booking');
select tests.ok((select j -> 'stages' -> 6 ->> 'date' from st1) = '2027-05-10', 'default stage date: last event + 60 days');
select tests.ok((select (j ->> 'balance')::bigint from st1) = 190000, 'balance from the database (120000 - 20000 + 90000)');
select tests.ok((select j ->> 'pay_url' from st1) like 'upi://pay?pa=lenscraft@okhdfc&%am=190000%', 'UPI pay link without Razorpay');
select tests.ok((select j -> 'links' from st1) = '[{"url": "https://gallery.example/ananya", "label": "Gallery"}]'::jsonb, 'final files held back while payment is due');
select tests.ok((select j::text from st1) !~ '(9810011223|Mehra|SECRET|Farmhouse|Ravi|Crewman|Candid|8000|Other Client|9811111111)', 'no private data on the page');
select tests.ok((select views from public.status_links where booking_id = tests.id('b1')) = 1, 'view counted');
-- Razorpay link for the next milestone at its exact balance is preferred
insert into public.payment_links (studio_id, milestone_id, razorpay_link_id, reference_id, short_url, amount)
  values (tests.id('A'), tests.id('m2'), 'plink_X', 'r', 'https://rzp.io/i/m2', 100000);
set local role anon;
select tests.ok((public.booking_status((select v from tok where k = 't1')) ->> 'pay_url') = 'https://rzp.io/i/m2', 'Razorpay link when open for the exact balance');
reset role;
-- fully paid: no pay button, files shown
insert into public.payments (studio_id, id, booking_id, milestone_id, amount, paid_on, updated_at) values
  (tests.id('A'), gen_random_uuid(), tests.id('b1'), tests.id('m2'), 100000, '2027-03-01', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), gen_random_uuid(), tests.id('b1'), tests.id('m3'), 90000, '2027-04-01', '2027-01-01T00:00:00.000Z');
set local role anon;
create temp table st2 as select public.booking_status((select v from tok where k = 't1')) as j;
reset role;
select tests.ok((select (j ->> 'balance')::bigint = 0 and j ->> 'pay_url' = '' from st2), 'paid: no pay button');
select tests.ok((select jsonb_array_length(j -> 'links') from st2) = 3, 'paid: delivery links shown');

/* ---------- 404s */
set local role anon;
select tests.ok(tests.state($$select public.booking_status('abc')$$) = '404', 'bad token: 404');
select tests.ok(tests.state($$select public.booking_status(repeat('0', 64))$$) = '404', 'unknown token: 404');
select tests.fails($$select * from public.status_link(tests.id('A'), tests.id('b1'))$$, 'anon cannot make links');
reset role;
select tests.login(tests.id('O')); set local role authenticated;
insert into tok values ('t2', public.status_link(tests.id('A'), tests.id('b1'), true));
select tests.ok((select v from tok where k = 't2') <> (select v from tok where k = 't1'), 'regenerate makes a new link');
reset role;
set local role anon;
select tests.ok(tests.state(format('select public.booking_status(%L)', (select v from tok where k = 't1'))) = '404', 'old link after regenerate: 404');
select tests.ok((public.booking_status((select v from tok where k = 't2')) ->> 'client') = 'Ananya', 'new link works');
reset role;
select tests.login(tests.id('O')); set local role authenticated;
select public.revoke_status_link(tests.id('A'), tests.id('b1'));
select tests.ok(not exists (select 1 from public.status_link_info(tests.id('A'), tests.id('b1'))), 'revoked: no link');
reset role;
set local role anon;
select tests.ok(tests.state(format('select public.booking_status(%L)', (select v from tok where k = 't2'))) = '404', 'revoked link: 404');
reset role;
select tests.ok(exists (select 1 from public.activity_log where action = 'status_link_revoked' and entity_id = tests.id('b1')::text), 'revoke logged');
-- deleted booking: 404 too
select tests.login(tests.id('O')); set local role authenticated;
insert into tok values ('t3', public.status_link(tests.id('A'), tests.id('b2')));
reset role;
update public.bookings set deleted_at = '2027-01-02T00:00:00.000Z', updated_at = '2027-01-02T00:00:00.000Z' where id = tests.id('b2');
set local role anon;
select tests.ok(tests.state(format('select public.booking_status(%L)', (select v from tok where k = 't3'))) = '404', 'deleted booking: 404');
reset role;

/* ---------- rate limit */
select set_config('request.headers', '{"x-forwarded-for": "203.0.113.9, 10.0.0.1"}', true);
set local role anon;
select tests.state($$select public.booking_status('x')$$) from generate_series(1, 30);
select tests.ok(tests.state($$select public.booking_status('x')$$) = '429', '31st lookup in a minute from one IP refused');
reset role;
select set_config('request.headers', '{"x-forwarded-for": "198.51.100.7"}', true);
set local role anon;
select tests.ok(tests.state($$select public.booking_status('x')$$) = '404', 'another IP still served');
reset role;

select 'STATUS LINK TESTS PASSED';
rollback;
