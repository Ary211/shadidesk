-- Phase 10c tests: Date Hold Token (Pro only, one hold per date, paid -> booking, expiry, late payment, roles).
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
  ('e1000000-0000-0000-0000-00000000000e', 'owner@dh.in', now()),
  ('e2000000-0000-0000-0000-00000000000e', 'manager@dh.in', now()),
  ('e3000000-0000-0000-0000-00000000000e', 'crew@dh.in', now()),
  ('e4000000-0000-0000-0000-00000000000e', 'other@dh.in', now());
insert into tests.ids values ('O', 'e1000000-0000-0000-0000-00000000000e'), ('M', 'e2000000-0000-0000-0000-00000000000e'),
  ('C', 'e3000000-0000-0000-0000-00000000000e'), ('X', 'e4000000-0000-0000-0000-00000000000e');
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids values ('A', public.create_studio('Studio A', 'Mohali', '9876543210', 'Owner'));
reset role;
select tests.login(tests.id('X')); set local role authenticated;
insert into tests.ids values ('B', public.create_studio('Studio B', 'Delhi', '9876543211', 'Other'));
reset role;
insert into public.studio_members (studio_id, user_id, role) values (tests.id('A'), tests.id('M'), 'manager'), (tests.id('A'), tests.id('C'), 'crew');
insert into public.studio_plan (studio_id, plan) values (tests.id('A'), 'pro');
insert into tests.ids select k, gen_random_uuid() from unnest(array['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'lb', 'q3']) k;
insert into public.leads (studio_id, id, name, phone, date, events_text, budget, source, updated_at) values
  (tests.id('A'), tests.id('l1'), 'Ananya Mehra', '9810011223', '2027-05-10', 'Haldi, Wedding', 300000, 'Instagram', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('l2'), 'Kabir Sethi', '9810022334', '2027-05-10', 'Wedding', 200000, 'Referral', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('l3'), 'Riya Kapoor', '9810033445', '2027-06-02', 'Sangeet, Wedding', 0, 'Website', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('l4'), 'Dev Arora', '9810044556', '2027-05-11', 'Wedding', 150000, 'Instagram', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('l5'), 'Late Payer', '9810055667', '2027-05-11', 'Wedding', 150000, 'Instagram', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('l6'), 'Free Day', '9810066778', '2027-07-01', 'Reception', 100000, 'Instagram', '2027-01-01T00:00:00.000Z'),
  (tests.id('A'), tests.id('l7'), 'No Price', '9810077889', '2027-08-01', 'Wedding', 0, 'Instagram', '2027-01-01T00:00:00.000Z'),
  (tests.id('B'), tests.id('lb'), 'Free Studio Lead', '9810088990', '2027-05-10', 'Wedding', 100000, 'Instagram', '2027-01-01T00:00:00.000Z');
insert into public.quotes (studio_id, id, lead_id, created, valid_until, items, discount, events_json, split, status, updated_at) values
  (tests.id('A'), tests.id('q3'), tests.id('l3'), '2027-01-01', '2027-01-15',
   '[{"name":"Gold","details":"2 albums","amount":200000,"packageId":null},{"name":"Drone","details":"","amount":50000,"packageId":null}]',
   10000, '[{"type":"Wedding","date":"2027-06-02"},{"type":"Sangeet","date":"2027-06-01"}]', '50-50', 'sent', '2027-01-01T00:00:00.000Z');

/* ---------- who may hold */
select tests.login(tests.id('C')); set local role authenticated;
select tests.fails($$select public.create_date_hold(tests.id('A'), tests.id('l1'), 5000, 48)$$, 'crew cannot hold a date');
select tests.ok(not exists (select 1 from public.date_holds), 'crew cannot read holds');
select tests.fails($$select * from public.date_holds_list(tests.id('A'))$$, 'crew cannot list holds');
reset role;
select tests.login(tests.id('X')); set local role authenticated;
select tests.fails($$select public.create_date_hold(tests.id('A'), tests.id('l1'), 5000, 48)$$, 'other studio cannot hold my lead');
select tests.fails($$select public.create_date_hold(tests.id('B'), tests.id('lb'), 5000, 48)$$, 'Free studio: Pro feature');
reset role;
select tests.login(tests.id('O')); set local role authenticated;
select tests.fails($$select public.create_date_hold(tests.id('A'), tests.id('l1'), 0, 48)$$, 'token must be more than 0');
select tests.fails($$select public.create_date_hold(tests.id('A'), tests.id('l1'), 5000, 500)$$, 'hold time max 7 days');
select tests.fails($$select public.create_date_hold(tests.id('A'), gen_random_uuid(), 5000, 48)$$, 'unknown lead');
insert into tests.ids select 'h1', (public.create_date_hold(tests.id('A'), tests.id('l1'), 5000, 48)).id;
select tests.ok((select status from public.date_holds where id = tests.id('h1')) = 'active', 'owner holds the date');
select tests.ok((select expires_at from public.date_holds where id = tests.id('h1')) between now() + interval '47 hours' and now() + interval '49 hours', '48 h hold');
select tests.fails($$select public.create_date_hold(tests.id('A'), tests.id('l2'), 5000, 48)$$, 'same date cannot be held twice');
select tests.fails($$select public.create_date_hold(tests.id('A'), tests.id('l1'), 5000, 48)$$, 'same lead cannot be held twice');
select tests.fails($$update public.date_holds set status = 'paid' where id = tests.id('h1')$$, 'phones cannot change a hold directly');
select tests.fails($$select public.record_hold_payment(tests.id('A'), tests.id('h1'), 'pay_FAKE12345', 500000, 'upi', 0)$$, 'phones cannot fake a Razorpay payment');
select tests.fails($$select public.release_expired_holds()$$, 'phones cannot run expiry');
select tests.fails($$select * from public.hold_link_context(tests.id('h1'), tests.id('O'))$$, 'phones cannot read link context');
reset role;
select tests.login(tests.id('M')); set local role authenticated;
select tests.ok((select client || '|' || status || '|' || amount from public.date_holds_list(tests.id('A'))) = 'Ananya Mehra|active|5000', 'manager sees the hold');
reset role;
select tests.login(tests.id('X')); set local role authenticated;
select tests.ok(not exists (select 1 from public.date_holds), 'other studio cannot read holds');
reset role;

/* ---------- Razorpay link context (Edge Function) */
set local role service_role;
select tests.fails($$select * from public.hold_link_context(tests.id('h1'), tests.id('C'))$$, 'crew cannot make a token link');
select tests.ok((select amount from public.hold_link_context(tests.id('h1'), tests.id('O'))) = 5000, 'link amount read from the hold');
select public.record_hold_link(tests.id('h1'), tests.id('O'), 'plink_H1', 'https://rzp.io/i/h1');
select public.record_hold_link(tests.id('h1'), tests.id('O'), 'plink_H1b', 'https://rzp.io/i/other');
reset role;
select tests.ok((select link_url from public.date_holds where id = tests.id('h1')) = 'https://rzp.io/i/h1', 'link saved once');

/* ---------- paid by webhook -> booking */
set local role service_role;
select tests.ok(public.record_hold_payment(tests.id('A'), tests.id('h1'), 'pay_HOLD000001', 500000, 'upi', 0) = 'booked', 'webhook: booked');
select tests.ok(public.record_hold_payment(tests.id('A'), tests.id('h1'), 'pay_HOLD000001', 500000, 'upi', 0) = 'duplicate', 'webhook twice: once');
select tests.ok(public.record_hold_payment(tests.id('B'), tests.id('h1'), 'pay_HOLD000009', 500000, 'upi', 0) = 'unknown hold', 'wrong studio in the URL: ignored');
reset role;
insert into tests.ids select 'b1', converted_booking_id from public.leads where id = tests.id('l1');
select tests.ok(tests.id('b1') is not null, 'lead converted');
select tests.ok((select stage from public.leads where id = tests.id('l1')) = 2, 'lead moved to Confirmed');
select tests.ok((select total from public.bookings where id = tests.id('b1')) = 300000, 'booking total from the lead budget');
select tests.ok((select string_agg(type || ' ' || date, ',') from public.events where booking_id = tests.id('b1')) = 'Haldi 2027-05-10', 'event on the held date');
select tests.ok((select string_agg(label || '=' || amount, ',' order by due) from public.milestones where booking_id = tests.id('b1'))
  = 'Advance (30%)=90000,Before wedding (40%)=120000,On delivery (30%)=90000', 'milestones like the app (30-40-30)');
select tests.ok((select count(*) from public.payments where booking_id = tests.id('b1')) = 1, 'one payment');
select tests.ok((select p.amount = 5000 and p.source = 'razorpay' and p.mode = 'UPI' and p.receipt_no <> '' and m.label = 'Advance (30%)'
                   from public.payments p join public.milestones m on m.id = p.milestone_id where p.booking_id = tests.id('b1')), 'token recorded against the advance');
select tests.ok((select status = 'paid' and booking_id = tests.id('b1') and paid_amount = 5000 from public.date_holds where id = tests.id('h1')), 'hold closed as paid');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('O') and title = 'Token mila: Ananya' and route = '/booking/' || tests.id('b1')), 'owner told: Token mila');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('M') and title like 'Token mila%'), 'manager told');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('C')), 'crew not told');
select tests.ok(exists (select 1 from public.activity_log where action = 'hold_paid' and entity_id = tests.id('b1')::text), 'logged');
select tests.login(tests.id('O')); set local role authenticated;
select tests.ok((select receipts <> '' and status = 'paid' from public.date_holds_list(tests.id('A')) where id = tests.id('h1')), 'list shows receipt for the confirmation');
reset role;

/* ---------- quote lead, UPI confirmed by the office */
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids select 'h3', (public.create_date_hold(tests.id('A'), tests.id('l3'), 5000, 24)).id;
reset role;
select tests.login(tests.id('C')); set local role authenticated;
select tests.fails($$select public.confirm_hold_paid(tests.id('h3'), 'UPI')$$, 'crew cannot confirm a token');
reset role;
select tests.login(tests.id('M')); set local role authenticated;
select tests.fails($$select public.confirm_hold_paid(tests.id('h3'), 'Cheque??')$$, 'mode checked');
insert into tests.ids select 'b3', public.confirm_hold_paid(tests.id('h3'), 'UPI');
select tests.fails($$select public.confirm_hold_paid(tests.id('h3'), 'UPI')$$, 'confirm twice refused');
reset role;
select tests.ok((select total from public.bookings where id = tests.id('b3')) = 240000, 'quote total (items - discount)');
select tests.ok((select string_agg(type || ' ' || date, ',' order by date) from public.events where booking_id = tests.id('b3')) = 'Sangeet 2027-06-01,Wedding 2027-06-02', 'quote events');
select tests.ok((select string_agg(amount::text, ',' order by due) from public.milestones where booking_id = tests.id('b3')) = '120000,120000', 'quote split 50-50');
select tests.ok((select due from public.milestones where booking_id = tests.id('b3') and label like 'On delivery%') = '2027-07-02', 'last due 30 days after the last event');
select tests.ok((select status = 'accepted' and booking_id = tests.id('b3') from public.quotes where id = tests.id('q3')), 'quote accepted');
select tests.ok((select source = 'manual' and mode = 'UPI' and amount = 5000 from public.payments where booking_id = tests.id('b3')), 'manual token, amount from the hold');
select tests.ok((select package from public.bookings where id = tests.id('b3')) = 'Gold + Drone', 'package text from quote lines');

/* ---------- not paid -> released; late payment */
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids select 'h4', (public.create_date_hold(tests.id('A'), tests.id('l4'), 5000, 2)).id;
reset role;
update public.date_holds set expires_at = now() - interval '1 minute' where id = tests.id('h4');
select tests.login(tests.id('O')); set local role authenticated;
select tests.ok((select status from public.date_holds_list(tests.id('A')) where id = tests.id('h4')) = 'released', 'ran out: shown as released before the cron');
insert into tests.ids select 'h5', (public.create_date_hold(tests.id('A'), tests.id('l5'), 5000, 48)).id;
reset role;
set local role service_role;
select tests.ok(public.release_expired_holds() = 1, 'cron releases one hold');
select tests.ok(public.release_expired_holds() = 0, 'and only once');
reset role;
select tests.ok((select status from public.date_holds where id = tests.id('h4')) = 'released', 'hold released');
select tests.ok((select stage = 0 and converted_booking_id is null from public.leads where id = tests.id('l4')), 'lead stays a lead');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('O') and title = 'Date khaali ho gayi' and route = '/leads'), 'owner told: Date khaali ho gayi');
set local role service_role;
select tests.ok(public.record_hold_payment(tests.id('A'), tests.id('h4'), 'pay_LATE000001', 500000, 'card', 0) = 'late', 'late token while another lead holds the date');
reset role;
select tests.ok((select status from public.date_holds where id = tests.id('h4')) = 'late_paid', 'marked late_paid');
select tests.ok((select converted_booking_id is null from public.leads where id = tests.id('l4')), 'no double booking');
select tests.ok(exists (select 1 from public.notifications where title = 'Token aaya, par date hold pe hai'), 'office told to refund');
-- late but the date is still free -> booked
select tests.login(tests.id('O')); set local role authenticated;
select public.cancel_date_hold(tests.id('h5'));
select tests.ok((select status from public.date_holds where id = tests.id('h5')) = 'cancelled', 'owner cancels a hold');
select tests.fails($$select public.cancel_date_hold(tests.id('h5'))$$, 'cancel twice refused');
reset role;
set local role service_role;
select tests.ok(public.record_hold_payment(tests.id('A'), tests.id('h5'), 'pay_LATE000002', 500000, 'card', 0) = 'booked', 'paid after cancel, date free: booked');
reset role;

/* ---------- crew cannot cancel; lead with no price */
select tests.login(tests.id('O')); set local role authenticated;
insert into tests.ids select 'h6', (public.create_date_hold(tests.id('A'), tests.id('l6'), 5000, 48)).id;
insert into tests.ids select 'h7', (public.create_date_hold(tests.id('A'), tests.id('l7'), 2500, 48)).id;
reset role;
select tests.login(tests.id('C')); set local role authenticated;
select tests.fails($$select public.cancel_date_hold(tests.id('h6'))$$, 'crew cannot cancel');
reset role;
set local role service_role;
select tests.ok(public.record_hold_payment(tests.id('A'), tests.id('h7'), 'pay_NOPRICE001', 250000, 'upi', 0) = 'booked', 'no-price lead booked');
reset role;
select tests.ok((select string_agg(label || '=' || amount || '=' || paid, ',') from public.milestones m join public.leads l on l.converted_booking_id = m.booking_id
                  where l.id = tests.id('l7')) = 'Date hold token=2500=1', 'no price: a paid "Date hold token" milestone');
select tests.ok(private.event_type_of('Pre wedding shoot') = 'Pre-wedding' and private.event_type_of('Shaadi') = 'Wedding'
  and private.event_type_of('Mehendi + Sangeet') = 'Mehendi', 'event type guess like the app');

select 'DATE HOLD TESTS PASSED';
rollback;
