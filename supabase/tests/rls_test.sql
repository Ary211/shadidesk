-- Row Level Security tests: 2 studios, every role, and a stranger.
-- Runs inside one transaction and ROLLS BACK: nothing is left behind.
-- Locally: scripts/db-test.sh. On Supabase: SQL Editor -> paste this file -> Run (needs the migrations applied).
-- Any failed check stops with "FAIL: <name>".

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
  ('a0000000-0000-0000-0000-00000000000a', 'owner.a@test.in', now()),
  ('b0000000-0000-0000-0000-00000000000b', 'owner.b@test.in', now()),
  ('c0000000-0000-0000-0000-00000000000c', 'crew.c@test.in', now()),
  ('e0000000-0000-0000-0000-00000000000e', 'editor.e@test.in', now()),
  ('d0000000-0000-0000-0000-00000000000d', 'manager.m@test.in', null), -- not verified yet
  ('f0000000-0000-0000-0000-00000000000f', 'stranger.x@test.in', now());

-- ---------------------------------------------------------------- owner A sets up studio A
select tests.login('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
insert into tests.ids values ('sa', public.create_studio('Lens & Lights', 'Mohali', '9876543210', 'Aryan'));
select tests.ok(public.create_studio('Again', 'X', '', 'Aryan') = tests.id('sa'), 'create_studio is idempotent per owner');
select tests.ok((select region from studios where id = tests.id('sa')) = 'north', 'Mohali -> north region');
select tests.ok((select role from my_studios()) = 'owner', 'creator is owner');
select tests.ok((select studio from studio_settings where studio_id = tests.id('sa')) = 'Lens & Lights', 'settings row created');

insert into tests.ids values ('c1', gen_random_uuid()), ('c2', gen_random_uuid()), ('b1', gen_random_uuid()),
  ('e1', gen_random_uuid()), ('e2', gen_random_uuid()), ('m1', gen_random_uuid()), ('k1', gen_random_uuid());
insert into crew (studio_id, id, name, role, rate_per_event, updated_at) values
  (tests.id('sa'), tests.id('c1'), 'Rohit', 'Candid', 6000, '2026-12-04T10:00:00.000Z'),
  (tests.id('sa'), tests.id('c2'), 'Neha', 'Editor', 3000, '2026-12-04T10:00:00.000Z');
insert into bookings (studio_id, id, client, phone, total, lock, editor_crew_id, updated_at) values
  (tests.id('sa'), tests.id('b1'), 'Ananya Mehra', '9810011223', 100000, 1, tests.id('c2'), '2026-12-04T10:00:00.000Z');
insert into events (studio_id, id, booking_id, type, date, venue, updated_at) values
  (tests.id('sa'), tests.id('e1'), tests.id('b1'), 'Wedding', '2099-01-20', 'Forest Hill', '2026-12-04T10:00:00.000Z'),
  (tests.id('sa'), tests.id('e2'), tests.id('b1'), 'Haldi', '2099-01-19', 'Home', '2026-12-04T10:00:00.000Z');
insert into event_crew (studio_id, event_id, crew_id, updated_at) values (tests.id('sa'), tests.id('e1'), tests.id('c1'), '2026-12-04T10:00:00.000Z');
insert into milestones (studio_id, id, booking_id, label, amount, updated_at) values
  (tests.id('sa'), tests.id('m1'), tests.id('b1'), 'Advance', 100000, '2026-12-04T10:00:00.000Z');
insert into contracts (studio_id, id, booking_id, terms, updated_at) values
  (tests.id('sa'), tests.id('k1'), tests.id('b1'), 'Terms', '2026-12-04T10:00:00.000Z');

insert into tests.ids select 'inv_m', public.invite_member(tests.id('sa'), 'Manager.M@test.in', 'manager', null);
insert into tests.ids select 'inv_c', public.invite_member(tests.id('sa'), 'crew.c@test.in', 'crew', tests.id('c1'));
insert into tests.ids select 'inv_e', public.invite_member(tests.id('sa'), 'editor.e@test.in', 'editor', tests.id('c2'));
insert into tests.ids select 'inv_x', public.invite_member(tests.id('sa'), 'stranger.x@test.in', 'manager', null);
select tests.fails($$select public.invite_member(tests.id('sa'), 'z@test.in', 'crew', null)$$, 'crew invite needs a crew member');
select tests.fails($$select public.invite_member(tests.id('sa'), 'z@test.in', 'owner', null)$$, 'cannot invite as owner');
reset role;

-- ---------------------------------------------------------------- owner B: studio B
select tests.login('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into tests.ids values ('sb', public.create_studio('Hyd Clicks', 'Hyderabad', '9849033445', 'Bina'));
select tests.ok((select region from studios where id = tests.id('sb')) = 'south', 'Hyderabad -> south region');
select tests.ok((select count(*) from studios) = 1, 'B sees only its own studio');
select tests.ok((select count(*) from bookings) = 0, 'B cannot read A''s bookings');
select tests.ok((select count(*) from milestones) = 0, 'B cannot read A''s milestones');
select tests.ok((select count(*) from studio_team(tests.id('sa'))) = 0, 'B cannot list A''s team');
select tests.fails($$insert into bookings (studio_id, id, client, updated_at) values (tests.id('sa'), gen_random_uuid(), 'x', '2026-12-04T11:00:00.000Z')$$,
  'B cannot insert into studio A');
select tests.ok(tests.touched($$update bookings set client = 'hacked', updated_at = '2030-01-01T00:00:00.000Z' where id = tests.id('b1')$$) = 0,
  'B cannot update A''s booking');
select tests.fails($$select public.invite_member(tests.id('sa'), 'q@test.in', 'manager', null)$$, 'B cannot invite into studio A');
select tests.fails($$delete from bookings$$, 'nobody can hard-delete synced rows');
select tests.ok((select count(*) from invites) = 0, 'B cannot see A''s invites');
reset role;

-- ---------------------------------------------------------------- invites: verified email only, expiry
select tests.login('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok(public.accept_my_invites() = 0, 'unverified email cannot accept an invite');
reset role;
update auth.users set email_confirmed_at = now() where id = 'd0000000-0000-0000-0000-00000000000d';
update invites set expires_at = now() - interval '1 minute' where id = (select v from tests.ids where k = 'inv_x');

select tests.login('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok(public.accept_my_invites() = 1, 'verified manager joins');
select tests.ok((select role from my_studios()) = 'manager', 'manager role');
reset role;
select tests.login('f0000000-0000-0000-0000-00000000000f');
set local role authenticated;
select tests.ok(public.accept_my_invites() = 0, 'expired invite cannot be accepted');
select tests.ok((select count(*) from my_studios()) = 0, 'stranger is in no studio');
select tests.ok((select count(*) from bookings) = 0, 'stranger reads nothing');
reset role;
select tests.login('c0000000-0000-0000-0000-00000000000c');
set local role authenticated;
select tests.ok(public.accept_my_invites() = 1, 'crew joins');
reset role;
select tests.login('e0000000-0000-0000-0000-00000000000e');
set local role authenticated;
select tests.ok(public.accept_my_invites() = 1, 'editor joins');
reset role;

-- ---------------------------------------------------------------- crew: no money anywhere
select tests.login('c0000000-0000-0000-0000-00000000000c');
set local role authenticated;
select tests.ok((select count(*) from bookings) = 0, 'crew cannot read bookings table');
select tests.ok((select count(*) from milestones) = 0, 'crew cannot read milestones');
select tests.ok((select count(*) from crew) = 0, 'crew cannot read crew rates');
select tests.ok((select count(*) from crew_payouts) = 0, 'crew cannot read payouts');
select tests.ok((select count(*) from studio_settings) = 0, 'crew cannot read settings (UPI, markup)');
select tests.ok((select count(*) from activity_log) = 0, 'crew cannot read activity log');
select tests.ok((select count(*) from studio_team(tests.id('sa'))) = 0, 'crew cannot list the team');
select tests.ok((select count(*) from crew_assignments()) = 1, 'crew sees exactly their assigned event');
select tests.ok((select client || '|' || client_phone || '|' || venue from crew_assignments()) = 'Ananya Mehra|9810011223|Forest Hill',
  'crew sees client name, phone, venue');
select tests.ok(pg_get_function_result('public.crew_assignments()'::regprocedure) !~* '(total|amount|rate|budget|price|paid|payout|fee)',
  'crew_assignments returns no money columns');
select public.mark_event_done(tests.id('sa'), tests.id('e1'), true);
select tests.ok((select done from crew_assignments()) = true, 'crew marks own event done');
select tests.fails($$select public.mark_event_done(tests.id('sa'), tests.id('e2'), true)$$, 'crew cannot mark someone else''s event');
select tests.fails($$insert into bookings (studio_id, id, client, updated_at) values (tests.id('sa'), gen_random_uuid(), 'x', '2026-12-04T11:00:00.000Z')$$,
  'crew cannot write bookings');
select tests.fails($$select public.set_delivery_stage(tests.id('sa'), tests.id('b1'), 2)$$, 'crew cannot change delivery stage');
select tests.ok((select count(*) from editor_deliveries()) = 0, 'crew has no deliveries');
reset role;

-- ---------------------------------------------------------------- editor: own deliveries, lock enforced on the server
select tests.login('e0000000-0000-0000-0000-00000000000e');
set local role authenticated;
select tests.ok((select count(*) from bookings) = 0, 'editor cannot read bookings table');
select tests.ok((select count(*) from milestones) = 0, 'editor cannot read milestones');
select tests.ok((select count(*) from editor_deliveries()) = 1, 'editor sees assigned booking');
select tests.ok(pg_get_function_result('public.editor_deliveries()'::regprocedure) !~* '(total|amount|rate|budget|price|paid|payout|fee)',
  'editor_deliveries returns no money columns');
select public.set_delivery_stage(tests.id('sa'), tests.id('b1'), 3);
select tests.ok((select stage from editor_deliveries()) = 3, 'editor moves stage');
select tests.fails($$select public.set_delivery_stage(tests.id('sa'), tests.id('b1'), 5)$$, 'editor cannot mark Delivered while money is due');
reset role;

-- ---------------------------------------------------------------- manager: data yes, team/delete no
select tests.login('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok((select count(*) from bookings) = 1, 'manager reads bookings');
select tests.ok((select count(*) from studio_team(tests.id('sa'))) = 4, 'manager sees the team list');
select tests.fails($$select public.invite_member(tests.id('sa'), 'q@test.in', 'crew', tests.id('c1'))$$, 'manager cannot invite');
select tests.fails($$select public.change_member_role((select id from studio_members where user_id = 'c0000000-0000-0000-0000-00000000000c'), 'manager', null)$$,
  'manager cannot change roles');
select tests.fails($$select public.delete_studio(tests.id('sa'), 'Lens & Lights')$$, 'manager cannot delete the studio');
select tests.ok((select count(*) from invites) = 0, 'manager cannot read invites');
-- mark the milestone paid (goes through LWW: newer updated_at)
update milestones set paid = 1, paid_on = '2026-12-04', mode = 'UPI', updated_at = '2026-12-04T12:00:00.000Z' where id = tests.id('m1');
reset role;

-- ---------------------------------------------------------------- owner A: activity log, LWW, team changes
select tests.login('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select tests.ok((select count(*) from activity_log where action = 'marked_paid'
                 and user_id = 'd0000000-0000-0000-0000-00000000000d' and summary like 'Ananya Mehra · Advance%') = 1,
  'activity log: manager marked paid');
select tests.ok((select count(*) from activity_log where action = 'event_done') = 1, 'activity log: crew marked event done');
-- an older edit from a slow phone must not overwrite a newer one
update bookings set client = 'Old name', updated_at = '2026-12-04T09:00:00.000Z' where id = tests.id('b1');
select tests.ok((select client from bookings where id = tests.id('b1')) = 'Ananya Mehra', 'last-write-wins keeps the newer row');
update bookings set client = 'Ananya M.', updated_at = '2026-12-05T09:00:00.000Z' where id = tests.id('b1');
select tests.ok((select count(*) from activity_log where action = 'booking_edited'
                 and user_id = 'a0000000-0000-0000-0000-00000000000a' and summary = 'Ananya M.') = 1, 'activity log: owner edited booking');
select tests.ok((select count(*) from activity_log where action = 'booking_edited'
                 and user_id = 'e0000000-0000-0000-0000-00000000000e') = 1, 'activity log: editor stage change is recorded');
select tests.fails($$select public.remove_member((select id from studio_members where user_id = auth.uid()))$$, 'last owner cannot leave');
select tests.fails($$select public.change_member_role((select id from studio_members where user_id = auth.uid()), 'manager', null)$$,
  'last owner cannot demote self');
select public.remove_member((select id from studio_members where user_id = 'd0000000-0000-0000-0000-00000000000d'));
select tests.fails($$select public.delete_studio(tests.id('sa'), 'wrong name')$$, 'delete needs the exact studio name');
reset role;

select tests.login('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
select tests.ok((select count(*) from bookings) = 0, 'removed manager loses access at once');
reset role;

-- editor can deliver once fully paid
select tests.login('e0000000-0000-0000-0000-00000000000e');
set local role authenticated;
select public.set_delivery_stage(tests.id('sa'), tests.id('b1'), 5);
select tests.ok((select stage from editor_deliveries()) = 5, 'editor marks Delivered after full payment');
reset role;

-- ---------------------------------------------------------------- anonymous client (contract page)
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select tests.ok((select client from public.get_contract((select v::text from tests.ids where k = 'k1'))) = 'Ananya M.', 'contract page reads by token');
select tests.ok(not public.accept_contract((select v::text from tests.ids where k = 'k1'), 'A'), 'accept needs a real name');
select tests.ok(public.accept_contract((select v::text from tests.ids where k = 'k1'), 'Ananya Mehra'), 'client accepts once');
select tests.ok(not public.accept_contract((select v::text from tests.ids where k = 'k1'), 'Someone Else'), 'cannot accept twice');
select tests.ok(not public.accept_contract('not-a-uuid', 'Ananya Mehra'), 'garbage token rejected');
select tests.fails($$select count(*) from public.bookings$$, 'anon cannot read tables');
select tests.fails($$select public.my_studios()$$, 'anon cannot call member functions');
reset role;

select 'ALL RLS TESTS PASSED' as result;
rollback;
