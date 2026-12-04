-- Phase 10a tests: plans (Pro gating through the API) and the Crew Network (freelancer/studio isolation, requests,
-- counter, expiry, confirm effects, ratings, blocks, reports, admin). Runs in one transaction and ROLLS BACK. Ends with PASSED.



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
  ('e1000000-0000-0000-0000-00000000000e', 'ownera@cn.in', now()),
  ('e2000000-0000-0000-0000-00000000000e', 'ownerb@cn.in', now()),
  ('e3000000-0000-0000-0000-00000000000e', 'free1@cn.in', now()),
  ('e4000000-0000-0000-0000-00000000000e', 'free2@cn.in', now()),
  ('e5000000-0000-0000-0000-00000000000e', 'admin@cn.in', now()),
  ('e6000000-0000-0000-0000-00000000000e', 'crewa@cn.in', now());
insert into public.app_admins (user_id) values ('e5000000-0000-0000-0000-00000000000e');
insert into tests.ids values ('OA', 'e1000000-0000-0000-0000-00000000000e'), ('OB', 'e2000000-0000-0000-0000-00000000000e'),
  ('F1', 'e3000000-0000-0000-0000-00000000000e'), ('F2', 'e4000000-0000-0000-0000-00000000000e'),
  ('AD', 'e5000000-0000-0000-0000-00000000000e'), ('CA', 'e6000000-0000-0000-0000-00000000000e');

-- Two studios. A has a booking with a future event.
select tests.login(tests.id('OA')); set local role authenticated;
insert into tests.ids values ('A', public.create_studio('Studio A', 'Mohali', '9876543210', 'A'));
insert into tests.ids values ('b', gen_random_uuid()), ('e', gen_random_uuid()), ('e2', gen_random_uuid()), ('old', gen_random_uuid()),
  ('cr', gen_random_uuid());
insert into bookings (studio_id, id, client, phone, total, updated_at)
  values (tests.id('A'), tests.id('b'), 'Secret Client', '9810099999', 500000, '2026-12-04T10:00:00.000Z');
insert into events (studio_id, id, booking_id, type, date, time, venue, updated_at) values
  (tests.id('A'), tests.id('e'), tests.id('b'), 'Wedding', '2099-02-10', '6 pm', 'Hotel Sunbeam, Sector 17', '2026-12-04T10:00:00.000Z'),
  (tests.id('A'), tests.id('e2'), tests.id('b'), 'Haldi', '2099-02-09', '10 am', '', '2026-12-04T10:00:00.000Z'),
  (tests.id('A'), tests.id('old'), tests.id('b'), 'Roka', '2001-01-01', '', '', '2026-12-04T10:00:00.000Z');
insert into crew (studio_id, id, name, role, rate_per_event, updated_at)
  values (tests.id('A'), tests.id('cr'), 'Own Crew', 'Candid', 5000, '2026-12-04T10:00:00.000Z');
select public.invite_member(tests.id('A'), 'crewa@cn.in', 'crew', tests.id('cr'));
reset role;
select tests.login(tests.id('CA')); set local role authenticated;
select public.accept_my_invites();
reset role;
select tests.login(tests.id('OB')); set local role authenticated;
insert into tests.ids values ('B', public.create_studio('Studio B', 'Mohali', '9876543211', 'B'));
reset role;

/* ---------- plans */
select tests.login(tests.id('OA')); set local role authenticated;
select tests.ok((select plan from public.studio_features(tests.id('A'))) = 'free', 'new studio is on Free');
select tests.ok(not exists (select 1 from public.studio_plan), 'studio cannot read plan rows of nobody / none yet');
select tests.fails($$insert into public.studio_plan (studio_id, plan) values (tests.id('A'), 'pro')$$, 'studio cannot give itself Pro');
select tests.fails($$select public.admin_set_plan(tests.id('A'), 'pro', null, '')$$, 'only admin sets plans');
select tests.fails($$select * from public.studio_features(tests.id('B'))$$, 'cannot read another studio''s plan');
select public.request_pro(tests.id('A'));
select public.request_pro(tests.id('A'));
reset role;
select tests.login(tests.id('CA')); set local role authenticated;
select tests.fails($$select public.request_pro(tests.id('A'))$$, 'crew cannot ask for Pro');
reset role;

/* ---------- freelancer profiles */
select tests.login(tests.id('F1')); set local role authenticated;
select tests.fails($$select public.save_freelancer('Ravi', 'Mohali', '{Photographer}', 3, 5000, 8000, '', '{http://insecure.in}', '{}', '9811111111', false)$$, 'portfolio must be https');
select tests.fails($$select public.save_freelancer('Ravi', 'Mohali', '{Chef}', 3, 5000, 8000, '', '{}', '{}', '9811111111', false)$$, 'unknown role refused');
select tests.fails($$select public.save_freelancer('Ravi', 'Mohali', '{Candid}', 3, 9000, 8000, '', '{}', '{}', '9811111111', false)$$, 'rate min above max refused');
select public.save_freelancer('Ravi Kumar', 'Mohali', '{Candid,Photographer}', 5, 6000, 9000, 'Sony A7IV', '{https://instagram.com/ravi}', '{Hindi,Punjabi}', '9811111111', false);
select tests.ok((select verified from public.freelancers where user_id = tests.id('F1')) = false, 'not verified by default');
select tests.fails($$update public.freelancers set verified = true where user_id = tests.id('F1')$$, 'freelancer cannot verify themself');
select public.set_my_days('{2099-02-09}', 'busy');
select tests.ok((select count(*) from public.my_days()) = 1, 'freelancer marks a busy day');
reset role;
select tests.login(tests.id('F2')); set local role authenticated;
select public.save_freelancer('Simran', 'mohali ', '{Cinematographer}', 2, 7000, 12000, '', '{}', '{}', '9822222222', false);
select tests.ok((select count(*) from public.freelancers) = 1, 'freelancer reads only their own profile row');
select tests.ok((select count(*) from public.freelancer_days) = 0, 'cannot read another freelancer''s days');
select tests.fails($$select * from public.find_crew(tests.id('A'), '{2099-02-10}', 'Mohali', '', 0)$$, 'freelancer cannot search as a studio');
reset role;

/* ---------- search (free studios may search) */
select tests.login(tests.id('OA')); set local role authenticated;
select tests.ok((select count(*) from public.find_crew(tests.id('A'), '{2099-02-10}', 'MOHALI', '', 0)) = 2, 'search finds both in the city');
select tests.ok((select count(*) from public.find_crew(tests.id('A'), '{2099-02-09}', 'Mohali', '', 0)) = 1, 'busy freelancer hidden on that date');
select tests.ok((select count(*) from public.find_crew(tests.id('A'), '{2099-02-10}', 'Mohali', 'Candid', 0)) = 1, 'role filter');
select tests.ok((select count(*) from public.find_crew(tests.id('A'), '{2099-02-10}', 'Mohali', '', 6500)) = 1, 'budget filter');
select tests.ok((select count(*) from public.find_crew(tests.id('A'), '{2099-02-10}', 'Delhi', '', 0)) = 0, 'other city not shown');
select tests.ok(not exists (select 1 from public.freelancers), 'studio cannot read freelancer rows (phone) directly');
select tests.fails($$select * from public.find_crew(tests.id('B'), '{2099-02-10}', 'Mohali', '', 0)$$, 'cannot search as another studio');
-- Free studio cannot send (plan gating through the API)
select tests.fails($$select public.send_crew_request(tests.id('A'), tests.id('F1'), tests.id('e'), 'Candid', 7000, '', '', '')$$, 'free studio cannot send a request');
reset role;

/* ---------- admin gives Pro */
select tests.login(tests.id('AD')); set local role authenticated;
select tests.ok((select requested from public.admin_studios('Studio A')) is true, 'admin sees the Pro request');
select public.admin_set_plan(tests.id('A'), 'pro', ((now() at time zone 'Asia/Kolkata')::date + 30), 'trial');
select public.admin_set_plan(tests.id('B'), 'pro', null, '');
reset role;
select tests.ok((select done_at is not null from public.plan_requests where studio_id = tests.id('A')), 'request closed when plan set');

/* ---------- requests */
select tests.login(tests.id('OA')); set local role authenticated;
select tests.ok((select plan from public.studio_features(tests.id('A'))) = 'pro', 'studio is Pro now');
select tests.ok((select count(*) from public.studio_plan) = 1, 'member reads own plan row only');
select tests.fails($$select public.send_crew_request(tests.id('A'), tests.id('F1'), tests.id('e2'), 'Candid', 7000, '', '', '')$$, 'cannot request a busy freelancer');
select tests.fails($$select public.send_crew_request(tests.id('A'), tests.id('F1'), tests.id('old'), 'Candid', 7000, '', '', '')$$, 'cannot request for a past event');
select tests.fails($$select public.send_crew_request(tests.id('A'), tests.id('F1'), tests.id('e'), 'Candid', 0, '', '', '')$$, 'rate needed');
insert into tests.ids values ('r1', public.send_crew_request(tests.id('A'), tests.id('F1'), tests.id('e'), 'Candid', 7000, 'Sector 17', '', 'Bring a flash'));
insert into tests.ids values ('r2', public.send_crew_request(tests.id('A'), tests.id('F2'), tests.id('e'), 'Cinematographer', 9000, '', '', ''));
select tests.fails($$select public.send_crew_request(tests.id('A'), tests.id('F1'), tests.id('e'), 'Candid', 7000, '', '', '')$$, 'no duplicate open request');
select tests.ok((select phone from public.studio_crew_requests(tests.id('A')) where id = tests.id('r1')) = '', 'no freelancer phone before confirm');
select tests.ok((select call_time from public.crew_requests where id = tests.id('r1')) = '6 pm', 'call time from the event');
reset role;
-- Studio B (Pro) also asks F1 for the same day; B never sees A's requests.
select tests.login(tests.id('OB')); set local role authenticated;
insert into tests.ids values ('bb', gen_random_uuid()), ('be', gen_random_uuid());
insert into bookings (studio_id, id, client, phone, total, updated_at)
  values (tests.id('B'), tests.id('bb'), 'B Client', '9810000000', 100000, '2026-12-04T10:00:00.000Z');
insert into events (studio_id, id, booking_id, type, date, updated_at)
  values (tests.id('B'), tests.id('be'), tests.id('bb'), 'Reception', '2099-02-10', '2026-12-04T10:00:00.000Z');
insert into tests.ids values ('r3', public.send_crew_request(tests.id('B'), tests.id('F1'), tests.id('be'), 'Candid', 6500, '', '', ''));
select tests.ok((select count(*) from public.crew_requests) = 1, 'studio B sees only its own requests');
select tests.fails($$select * from public.studio_crew_requests(tests.id('A'))$$, 'studio B cannot list A''s requests');
select tests.fails($$select public.studio_crew_answer(tests.id('r1'), 'cancel')$$, 'studio B cannot cancel A''s request');
select tests.fails($$select public.send_crew_request(tests.id('B'), tests.id('F1'), tests.id('e'), 'Candid', 7000, '', '', '')$$, 'cannot request for another studio''s event');
reset role;

/* ---------- freelancer side */
select tests.login(tests.id('F1')); set local role authenticated;
select tests.ok((select count(*) from public.my_crew_requests()) = 2, 'freelancer sees requests from both studios');
select tests.ok((select studio_phone from public.my_crew_requests() where id = tests.id('r1')) = '', 'no studio phone before confirm');
select tests.ok(not exists (select 1 from public.bookings), 'freelancer cannot read studio bookings');
select tests.ok(not exists (select 1 from public.events), 'freelancer cannot read studio events');
select tests.ok(not exists (select 1 from public.milestones), 'freelancer cannot read studio money');
select tests.ok(not exists (select 1 from public.crew), 'freelancer cannot read studio crew');
select tests.fails($$select public.answer_crew_request(tests.id('r2'), 'accept', null)$$, 'cannot answer someone else''s request');
select tests.fails($$select public.answer_crew_request(tests.id('r1'), 'counter', 7000)$$, 'counter must differ');
select public.answer_crew_request(tests.id('r1'), 'counter', 8000);
select tests.fails($$select public.answer_crew_request(tests.id('r1'), 'accept', null)$$, 'only one answer');
select tests.ok((select count(*) from public.notifications) = 2, 'freelancer got 2 request notifications');
reset role;
select tests.login(tests.id('OA')); set local role authenticated;
select tests.ok((select count(*) from public.notifications where title = 'Counter offer') = 1, 'studio told about the counter');
select public.studio_crew_answer(tests.id('r1'), 'accept');
select tests.ok((select status from public.studio_crew_requests(tests.id('A')) where id = tests.id('r1')) = 'accepted', 'counter accepted');
select tests.ok((select phone from public.studio_crew_requests(tests.id('A')) where id = tests.id('r1')) = '9811111111', 'freelancer phone shared after confirm');
select tests.ok((select count(*) from public.crew where freelancer_id = tests.id('F1')) = 1, 'freelancer added to studio crew');
select tests.ok((select ec.rate from public.event_crew ec join public.crew c on c.studio_id = ec.studio_id and c.id = ec.crew_id
                 where c.freelancer_id = tests.id('F1') and ec.event_id = tests.id('e')) = 8000, 'assigned to the event at the agreed rate');
reset role;
select tests.ok((select status from public.crew_requests where id = tests.id('r3')) = 'declined', 'B''s request for the same day closed');
select tests.ok((select status from public.freelancer_days where freelancer_id = tests.id('F1') and date = '2099-02-10') = 'busy', 'day marked busy');
select tests.login(tests.id('F1')); set local role authenticated;
select tests.ok((select studio_phone from public.my_crew_requests() where id = tests.id('r1')) = '9876543210', 'studio phone shared after confirm');
select tests.ok(not exists (select 1 from public.bookings), 'still no bookings after confirm');
select tests.fails($$select public.rate_crew_request(tests.id('r1'), 5, '')$$, 'rate only after the event');
select public.set_my_days('{2099-02-10}', 'free');
select tests.ok((select count(*) from public.freelancer_days where date = '2099-02-10') = 1, 'booked day cannot be freed by hand');
reset role;
select tests.login(tests.id('OB')); set local role authenticated;
select tests.ok((select count(*) from public.find_crew(tests.id('B'), '{2099-02-10}', 'Mohali', 'Candid', 0)) = 0, 'booked freelancer not in search');
reset role;
-- Own crew member (not a freelancer) can't touch the network as the studio
select tests.login(tests.id('CA')); set local role authenticated;
select tests.fails($$select * from public.studio_crew_requests(tests.id('A'))$$, 'studio crew cannot see network requests');
reset role;

/* ---------- decline, expiry, rate limit, ratings, cancel */
select tests.login(tests.id('F2')); set local role authenticated;
select public.answer_crew_request(tests.id('r2'), 'decline', null);
reset role;
update public.crew_requests set status = 'accepted', agreed_rate = 9000 where id = tests.id('r2'); -- pretend, for ratings below
update public.crew_requests set date = '2001-01-01' where id in (tests.id('r1'), tests.id('r2'));
select tests.login(tests.id('OA')); set local role authenticated;
select public.rate_crew_request(tests.id('r1'), 4, 'Good work');
select public.rate_crew_request(tests.id('r2'), 2, '');
select tests.fails($$select public.rate_crew_request(tests.id('r1'), 6, '')$$, 'stars 1-5');
reset role;
select tests.login(tests.id('F1')); set local role authenticated;
select public.rate_crew_request(tests.id('r1'), 5, 'Paid on time');
select tests.ok((select rating from public.my_freelancer_rating()) = 4.0, 'freelancer sees own average');
select tests.ok((select studio_rating from public.my_crew_requests() where id = tests.id('r1')) = 5.0, 'studio rating shown');
select tests.fails($$select * from public.crew_ratings$$, 'rating notes not readable directly');
select tests.fails($$select public.freelancer_cancel(tests.id('r1'))$$, 'cannot cancel after the event');
reset role;
-- expiry: a request past 24h cannot be answered
select tests.login(tests.id('OA')); set local role authenticated;
insert into tests.ids values ('r4', public.send_crew_request(tests.id('A'), tests.id('F2'), tests.id('e2'), 'Cinematographer', 9000, '', '', ''));
reset role;
update public.crew_requests set expires_at = now() - interval '1 minute' where id = tests.id('r4');
select tests.login(tests.id('F2')); set local role authenticated;
select tests.ok((select status from public.my_crew_requests() where id = tests.id('r4')) = 'expired', 'shows as expired after 24h');
select tests.fails($$select public.answer_crew_request(tests.id('r4'), 'accept', null)$$, 'expired request cannot be accepted');
reset role;
-- confirmed then cancelled by the studio: day freed, assignment removed
select tests.login(tests.id('OA')); set local role authenticated;
insert into tests.ids values ('r5', public.send_crew_request(tests.id('A'), tests.id('F2'), tests.id('e2'), 'Cinematographer', 9500, '', '', ''));
reset role;
select tests.login(tests.id('F2')); set local role authenticated;
select public.answer_crew_request(tests.id('r5'), 'accept', null);
select tests.ok((select count(*) from public.freelancer_days where date = '2099-02-09') = 1, 'accepted day busy');
reset role;
select tests.login(tests.id('OA')); set local role authenticated;
select public.studio_crew_answer(tests.id('r5'), 'cancel');
select tests.ok((select ec.deleted_at is not null from public.event_crew ec join public.crew c on c.studio_id = ec.studio_id and c.id = ec.crew_id
                 where c.freelancer_id = tests.id('F2') and ec.event_id = tests.id('e2')), 'cancel removes the event assignment');
reset role;
select tests.ok(not exists (select 1 from public.freelancer_days where freelancer_id = tests.id('F2') and date = '2099-02-09'), 'cancel frees the day');
-- block: F2 blocks studio A, then A cannot find or ask F2
select tests.login(tests.id('F2')); set local role authenticated;
select public.block_crew(tests.id('r5'));
select public.report_crew(tests.id('r5'), 'Cancelled last minute');
reset role;
select tests.login(tests.id('OA')); set local role authenticated;
select tests.ok(not exists (select 1 from public.find_crew(tests.id('A'), '{2099-02-09}', 'Mohali', '', 0) where freelancer_id = tests.id('F2')), 'blocked freelancer not shown');
select tests.fails($$select public.send_crew_request(tests.id('A'), tests.id('F2'), tests.id('e2'), 'Cinematographer', 9000, '', '', '')$$, 'cannot ask a freelancer who blocked you');
reset role;
-- 20 requests a day
insert into public.crew_requests (studio_id, freelancer_id, event_id, date, role, offered_rate, status)
select tests.id('B'), tests.id('F2'), tests.id('be'), '2099-02-10', 'Candid', 1000, 'declined' from generate_series(1, 19);
select tests.login(tests.id('OB')); set local role authenticated;
select tests.fails($$select public.send_crew_request(tests.id('B'), tests.id('F2'), tests.id('be'), 'Cinematographer', 9000, '', '', '')$$, 'max 20 requests a day');
reset role;

/* ---------- admin verify / suspend */
select tests.login(tests.id('OA')); set local role authenticated;
select tests.fails($$select public.admin_set_freelancer(tests.id('F1'), true, false)$$, 'only admin verifies');
select tests.fails($$select * from public.admin_reports()$$, 'only admin reads reports');
reset role;
select tests.login(tests.id('AD')); set local role authenticated;
select tests.ok((select count(*) from public.admin_reports()) = 1, 'admin sees the report');
select public.admin_set_freelancer(tests.id('F1'), true, false);
select public.admin_set_freelancer(tests.id('F2'), null, true);
select tests.ok((select reports from public.admin_freelancers('') where user_id = tests.id('F2')) = 0, 'report was about the studio, not F2');
reset role;
select tests.ok((select verified from public.freelancers where user_id = tests.id('F1')), 'admin verified F1');
select tests.login(tests.id('OB')); set local role authenticated;
select tests.ok(not exists (select 1 from public.find_crew(tests.id('B'), '{2099-03-01}', 'Mohali', '', 0) where freelancer_id = tests.id('F2')), 'suspended freelancer hidden');
reset role;
-- hidden profile
select tests.login(tests.id('F1')); set local role authenticated;
select public.save_freelancer('Ravi Kumar', 'Mohali', '{Candid}', 5, 6000, 9000, '', '{}', '{}', '9811111111', true);
reset role;
select tests.ok((select verified from public.freelancers where user_id = tests.id('F1')), 'saving the profile keeps the blue tick');
select tests.login(tests.id('OB')); set local role authenticated;
select tests.ok((select count(*) from public.find_crew(tests.id('B'), '{2099-03-01}', 'Mohali', '', 0)) = 0, 'hidden profile not in search');
reset role;

/* ---------- booking pass now needs Pro; notifications + push tokens are private */
update public.studio_plan set plan = 'free' where studio_id = tests.id('B');
select tests.login(tests.id('OB')); set local role authenticated;
select tests.fails($$select public.create_pass(tests.id('B'), '{2099-03-10}', 'Mohali', 'Wedding', 0, 0, 'percent', 10, 'X', '9800000001', true)$$, 'free studio cannot post a booking pass');
select public.save_push_token('ExponentPushToken[abcdefghijklmnop]', 'android');
select tests.fails($$select public.save_push_token('not-a-token', 'android')$$, 'push token format checked');
select tests.ok(not exists (select 1 from public.notifications where user_id <> auth.uid()), 'only own notifications');
reset role;
select tests.login(tests.id('OA')); set local role authenticated;
select tests.fails($$select * from public.push_tokens$$, 'push tokens not readable');
select tests.fails($$update public.studio_plan set valid_until = '2001-01-01' where studio_id = tests.id('A')$$, 'studio cannot edit its plan row');
reset role;
update public.studio_plan set valid_until = '2001-01-01' where studio_id = tests.id('A');
select tests.login(tests.id('OA')); set local role authenticated;
select tests.ok((select plan from public.studio_features(tests.id('A'))) = 'free', 'expired Pro falls back to Free');
reset role;

/* ---------- push dispatch: service role only */
select tests.login(tests.id('OA')); set local role authenticated;
select tests.fails($$select * from public.push_batch()$$, 'phones cannot claim pushes');
reset role;
insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[ownerAphone123]', tests.id('OA'), 'android');
set local role service_role;
select tests.ok((select count(*) from public.push_batch() where token = 'ExponentPushToken[ownerAphone123]') >= 1, 'push batch returns studio A''s updates');
select tests.ok((select count(*) from public.push_batch()) = 0, 'each update is pushed once');
select public.drop_push_tokens(array['ExponentPushToken[ownerAphone123]']);
reset role;
select tests.ok(not exists (select 1 from public.push_tokens where user_id = tests.id('OA')), 'dead token removed');

select 'ALL CREW NETWORK TESTS PASSED';
rollback;
