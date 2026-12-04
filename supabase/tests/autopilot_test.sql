-- Phase 10b tests: Wasooli Autopilot (quiet hours, stop on paid, max 1 per client per day, Pro only, Mode A/B, STOP).
-- Runs in one transaction and ROLLS BACK. Ends with PASSED.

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
  ('f1000000-0000-0000-0000-00000000000f', 'owner@ap.in', now()),
  ('f2000000-0000-0000-0000-00000000000f', 'manager@ap.in', now()),
  ('f3000000-0000-0000-0000-00000000000f', 'crew@ap.in', now()),
  ('f4000000-0000-0000-0000-00000000000f', 'other@ap.in', now());
insert into tests.ids values ('O', 'f1000000-0000-0000-0000-00000000000f'), ('M', 'f2000000-0000-0000-0000-00000000000f'),
  ('C', 'f3000000-0000-0000-0000-00000000000f'), ('X', 'f4000000-0000-0000-0000-00000000000f');
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids values ('A', public.create_studio('Studio A', 'Mohali', '9876543210', 'Owner'));
reset role;
select tests.login(tests.id('X')); set local role authenticated;
insert into tests.ids values ('B', public.create_studio('Studio B', 'Delhi', '9876543211', 'Other'));
reset role;
insert into public.studio_members (studio_id, user_id, role) values (tests.id('A'), tests.id('M'), 'manager'), (tests.id('A'), tests.id('C'), 'crew');
insert into public.studio_plan (studio_id, plan) values (tests.id('A'), 'pro');
insert into tests.ids values ('b1', gen_random_uuid()), ('b2', gen_random_uuid()), ('b3', gen_random_uuid()), ('b4', gen_random_uuid()),
  ('bb', gen_random_uuid()), ('m1', gen_random_uuid()), ('m2', gen_random_uuid()), ('m3', gen_random_uuid()), ('m4', gen_random_uuid()),
  ('m5', gen_random_uuid()), ('mb', gen_random_uuid());
insert into public.bookings (studio_id, id, client, phone, total, autopilot, updated_at) values
  (tests.id('A'), tests.id('b1'), 'Ananya Mehra', '98100 11223', 300000, 1, '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('b2'), 'Kabir Sethi', '9810022334', 200000, 1, '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('b3'), 'Off Client', '9810033445', 100000, 0, '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('b4'), 'Paid Client', '9810044556', 100000, 1, '2027-01-01T00:00:00.000Z'),
  (tests.id('B'), tests.id('bb'), 'Free Studio Client', '9810055667', 100000, 1, '2027-01-01T00:00:00.000Z');
insert into public.milestones (studio_id, id, booking_id, label, amount, due, updated_at) values
  (tests.id('A'), tests.id('m1'), tests.id('b1'), 'Balance', 150000, '2027-03-13', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('m2'), tests.id('b1'), 'Advance', 90000, '2027-03-10', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('m3'), tests.id('b2'), 'Advance', 60000, '2027-03-03', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('m4'), tests.id('b3'), 'Advance', 30000, '2027-03-10', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('m5'), tests.id('b4'), 'Advance', 30000, '2027-03-10', '2027-01-01T00:00:00.000Z'),
  (tests.id('B'), tests.id('mb'), tests.id('bb'), 'Advance', 30000, '2027-03-10', '2027-01-01T00:00:00.000Z');
insert into public.payments (studio_id, id, booking_id, milestone_id, amount, paid_on, updated_at)
  values (tests.id('A'), gen_random_uuid(), tests.id('b4'), tests.id('m5'), 30000, '2027-03-01', '2027-01-01T00:00:00.000Z');

/* ---------- settings + who may call */
select tests.login(tests.id('O')); set local role authenticated;
select tests.fails($$update public.studio_settings set autopilot_days = '1,2,3,4,5,6,7', updated_at = '2027-01-02T00:00:00.000Z' where studio_id = tests.id('A')$$, 'at most 6 reminder days');
select tests.fails($$update public.studio_settings set autopilot_days = 'soon', updated_at = '2027-01-02T00:00:00.000Z' where studio_id = tests.id('A')$$, 'reminder days must be numbers');
select tests.fails($$select * from public.autopilot_claim(now())$$, 'phones cannot run the scheduler');
select tests.fails($$select * from public.whatsapp_account(tests.id('A'))$$, 'phones cannot read WhatsApp secrets');
select tests.fails($$select * from private.whatsapp_accounts$$, 'WhatsApp table is not readable');
reset role;

/* ---------- quiet hours, picking, one per client per day */
set local role service_role;
select tests.ok((select count(*) from public.autopilot_claim('2027-03-10 03:00:00+00')) = 0, 'quiet hours: nothing at 8:30 am IST');
select tests.ok((select count(*) from public.autopilot_claim('2027-03-10 15:00:00+00')) = 0, 'quiet hours: nothing at 8:30 pm IST');
create temp table run1 as select * from public.autopilot_claim('2027-03-10 06:30:00+00');
select tests.ok((select count(*) from run1) = 2, 'two reminders at noon IST');
select tests.ok((select step from run1 where milestone_id = tests.id('m2')) = 0, 'due today: step 0');
select tests.ok(not exists (select 1 from run1 where milestone_id = tests.id('m1')), 'same client gets only one message a day');
select tests.ok((select step from run1 where milestone_id = tests.id('m3')) = 7, '7 days late: step +7 (missed +3 not sent late)');
select tests.ok((select balance from run1 where milestone_id = tests.id('m3')) = 60000, 'amount read from the database');
select tests.ok(not exists (select 1 from run1 where milestone_id in (tests.id('m4'), tests.id('m5'), tests.id('mb'))), 'toggle off, paid and Free studios skipped');
select tests.ok((select bool_and(mode = 'A') from run1), 'Mode A without WhatsApp setup');
select tests.ok((select count(*) from public.autopilot_claim('2027-03-10 06:45:00+00')) = 0, 'nothing claimed twice');
select tests.ok((select count(*) from public.autopilot_claim('2027-03-11 06:30:00+00') where milestone_id = tests.id('m1') and step = -3) = 1, 'next day: the other milestone');
select public.autopilot_ready(task_id, 'Hi Ananya, a gentle reminder from Studio A: ₹90,000 ...') from run1 where milestone_id = tests.id('m2');
reset role;
select tests.ok((select status from public.autopilot_tasks where milestone_id = tests.id('m2')) = 'to_send', 'Mode A task waits for a tap');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('O') and title like 'Bhejna hai%'), 'owner told: Bhejna hai');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('M') and title like 'Bhejna hai%'), 'manager told too');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('C')), 'crew not told (money)');
select tests.ok(exists (select 1 from public.activity_log where studio_id = tests.id('A') and action = 'reminder_queued' and entity_id = tests.id('b1')::text), 'logged on the booking');

/* ---------- office list + tap */
select tests.login(tests.id('M')); set local role authenticated;
select tests.ok((select count(*) from public.autopilot_list(tests.id('A'))) = 1, 'manager sees Bhejna hai list');
select tests.ok((select amount from public.autopilot_list(tests.id('A'))) = 90000, 'list shows the balance');
reset role;
select tests.login(tests.id('C')); set local role authenticated;
select tests.fails($$select * from public.autopilot_list(tests.id('A'))$$, 'crew cannot see reminders');
select tests.ok(not exists (select 1 from public.autopilot_tasks), 'crew cannot read tasks');
reset role;
select tests.login(tests.id('X')); set local role authenticated;
select tests.fails($$select * from public.autopilot_list(tests.id('A'))$$, 'other studio cannot see reminders');
select tests.fails($$select public.autopilot_mark((select id from public.autopilot_tasks limit 1), true)$$, 'other studio cannot mark');
reset role;
-- paid in between: drops off the list and is skipped by the next run
insert into public.payments (studio_id, id, booking_id, milestone_id, amount, paid_on, updated_at)
  values (tests.id('A'), gen_random_uuid(), tests.id('b1'), tests.id('m2'), 90000, '2027-03-10', '2027-01-01T00:00:00.000Z');
select tests.login(tests.id('O')); set local role authenticated;
select tests.ok((select count(*) from public.autopilot_list(tests.id('A'))) = 0, 'paid: reminder gone from the list');
reset role;
set local role service_role;
select count(*) from public.autopilot_claim('2027-03-11 07:00:00+00');
reset role;
select tests.ok((select status from public.autopilot_tasks where milestone_id = tests.id('m2')) = 'skipped', 'paid: reminder stopped');
-- tap to send
set local role service_role;
select public.autopilot_ready(t.id, 'msg') from public.autopilot_tasks t where t.milestone_id = tests.id('m1');
reset role;
select tests.login(tests.id('O')); set local role authenticated;
select public.autopilot_mark((select id from public.autopilot_list(tests.id('A')) limit 1), true);
reset role;
select tests.ok((select status from public.autopilot_tasks where milestone_id = tests.id('m1')) = 'sent', 'tap marks it sent');
select tests.ok(exists (select 1 from public.activity_log where action = 'reminder_sent'), 'sent is logged');

/* ---------- Mode B: WhatsApp account, results, STOP */
set local role service_role;
select tests.fails($$select public.save_whatsapp_account(tests.id('A'), tests.id('M'), '1234567890', '+91 98765 43210', 'enc', 'enc', '', '')$$, 'only the owner connects WhatsApp');
select public.save_whatsapp_account(tests.id('A'), tests.id('O'), '1234567890', '+91 98765 43210', 'enc', 'enc', '', '');
reset role;
select tests.login(tests.id('O')); set local role authenticated;
select tests.ok((select connected and length(verify_token) = 32 from public.whatsapp_status(tests.id('A'))), 'owner sees connected + webhook token');
reset role;
select tests.login(tests.id('M')); set local role authenticated;
select tests.ok((select verify_token from public.whatsapp_status(tests.id('A'))) = '', 'manager does not get the webhook token');
reset role;
insert into tests.ids values ('m6', gen_random_uuid());
insert into public.milestones (studio_id, id, booking_id, label, amount, due, updated_at)
  values (tests.id('A'), tests.id('m6'), tests.id('b2'), 'Balance', 80000, '2027-03-15', '2027-01-01T00:00:00.000Z');
set local role service_role;
create temp table run2 as select * from public.autopilot_claim('2027-03-12 06:30:00+00');
select tests.ok((select mode from run2 where milestone_id = tests.id('m6')) = 'B', 'Mode B once WhatsApp is connected');
select public.autopilot_result(task_id, true, 'template sent', '') from run2 where milestone_id = tests.id('m6');
select tests.ok((select autopilot_stop(tests.id('A'), '+91 98100 22334')) = 1, 'STOP turns autopilot off for that client');
reset role;
select tests.ok((select status from public.autopilot_tasks where milestone_id = tests.id('m6')) = 'sent', 'Mode B result saved');
select tests.ok((select autopilot from public.bookings where id = tests.id('b2')) = 0, 'booking autopilot now off');
select tests.ok((select updated_at > '2027-01-01T00:00:00.000Z' from public.bookings where id = tests.id('b2')), 'phones hear about it (updated_at bumped)');
set local role service_role;
select tests.ok((select count(*) from public.autopilot_claim('2027-03-20 06:30:00+00') where booking_id = tests.id('b2')) = 0, 'no more reminders after STOP');
reset role;
-- Free again: nothing
update public.studio_plan set plan = 'free' where studio_id = tests.id('A');
set local role service_role;
select tests.ok((select count(*) from public.autopilot_claim('2027-03-13 06:30:00+00')) = 0, 'Free studio: autopilot does nothing');
reset role;

select 'ALL AUTOPILOT TESTS PASSED';
rollback;
