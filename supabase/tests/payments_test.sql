-- Payments tests: partial payments, Razorpay webhook (idempotent), secrets, permissions, receipt numbers. Runs in one transaction and ROLLS BACK.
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
  ('b1000000-0000-0000-0000-00000000000b', 'owner@pay.in', now()),
  ('b2000000-0000-0000-0000-00000000000b', 'manager@pay.in', now()),
  ('b3000000-0000-0000-0000-00000000000b', 'crew@pay.in', now()),
  ('b4000000-0000-0000-0000-00000000000b', 'other@pay.in', now());

select tests.login('b1000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into tests.ids values ('s', public.create_studio('Pay Studio', 'Mohali', '9876543210', 'Owner'));
reset role;
select tests.login('b4000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into tests.ids values ('s2', public.create_studio('Other', 'Delhi', '9876543211', 'Other'));
reset role;
insert into studio_members (studio_id, user_id, role) values (tests.id('s'), 'b2000000-0000-0000-0000-00000000000b', 'manager');
insert into studio_members (studio_id, user_id, role, crew_id) values (tests.id('s'), 'b3000000-0000-0000-0000-00000000000b', 'crew', gen_random_uuid());
insert into tests.ids values ('b', gen_random_uuid()), ('m', gen_random_uuid()), ('m2', gen_random_uuid());
insert into bookings (studio_id, id, client, phone, total, updated_at)
  values (tests.id('s'), tests.id('b'), 'Rohit & Simran', '9876500000', 100000, '2099-01-01T00:00:00.000Z');
insert into milestones (studio_id, id, booking_id, label, amount, due, updated_at) values
  (tests.id('s'), tests.id('m'), tests.id('b'), 'Advance', 30000, '2099-01-10', '2099-01-01T00:00:00.000Z'),
  (tests.id('s'), tests.id('m2'), tests.id('b'), 'Final', 70000, '2099-02-10', '2099-01-01T00:00:00.000Z');

-- ---------------------------------------------------------------- manual partial payments (office)
select tests.login('b2000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into payments (studio_id, id, booking_id, milestone_id, amount, mode, paid_on, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('b'), tests.id('m'), 10000, 'Cash', '2099-01-05', '2099-01-05T00:00:00.000Z');
select tests.ok((select count(*) from payments where milestone_id = tests.id('m')) = 1, 'manager records a partial payment');
select tests.fails($$insert into payments (studio_id, id, booking_id, milestone_id, amount, mode, source, ref, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('b'), tests.id('m'), 20000, 'UPI', 'razorpay', 'pay_FAKE123456', '2099-01-05T00:00:00.000Z')$$,
  'phone cannot fake an online (Razorpay) payment');
select tests.fails($$insert into payments (studio_id, id, booking_id, milestone_id, amount, updated_at)
  values (tests.id('s'), gen_random_uuid(), tests.id('b'), tests.id('m'), 0, '2099-01-05T00:00:00.000Z')$$, 'zero amount refused');
select tests.ok(array_length(public.claim_receipt_nos(tests.id('s'), 2), 1) = 2, 'office claims receipt numbers');
select tests.ok((public.claim_receipt_nos(tests.id('s'), 1))[1] like 'BAY-____-0003', 'numbers keep counting (no repeats)');
select tests.fails($$select public.claim_receipt_nos(tests.id('s2'), 1)$$, 'cannot claim numbers of another studio');
select tests.fails($$select * from public.payment_link_context(tests.id('m'), 'b2000000-0000-0000-0000-00000000000b')$$,
  'phones cannot call service-only functions');
select tests.fails($$select * from private.payment_accounts$$, 'secrets table is not readable');
select tests.fails($$select public.disconnect_razorpay(tests.id('s'))$$, 'manager cannot disconnect payments');
reset role;

-- ---------------------------------------------------------------- crew: no money at all
select tests.login('b3000000-0000-0000-0000-00000000000b');
set local role authenticated;
select tests.ok((select count(*) from payments) = 0, 'crew sees no payments');
select tests.ok((select count(*) from payment_links) = 0, 'crew sees no payment links');
select tests.fails($$select public.claim_receipt_nos(tests.id('s'), 1)$$, 'crew cannot claim receipt numbers');
select tests.ok(not exists (select 1 from public.payment_status(tests.id('s'))), 'crew gets no payment status');
select tests.fails($$select public.record_razorpay_payment(tests.id('s'), tests.id('m'), 'pay_AAAAAAAAAAAA', 2000000, 'upi', 0, '')$$,
  'crew cannot record an online payment');
reset role;

-- ---------------------------------------------------------------- Edge Function side (service role)
set local role service_role;
select tests.fails($$select * from public.payment_link_context(tests.id('m'), 'b3000000-0000-0000-0000-00000000000b')$$,
  'create-payment-link: crew refused');
select tests.fails($$select * from public.payment_link_context(tests.id('m'), 'b4000000-0000-0000-0000-00000000000b')$$,
  'create-payment-link: other studio refused');
select tests.ok((select due from public.payment_link_context(tests.id('m'), 'b2000000-0000-0000-0000-00000000000b')) = 20000,
  'link amount comes from the database: 30000 - 10000 already paid');
select tests.fails($$select public.save_payment_account(tests.id('s'), 'b2000000-0000-0000-0000-00000000000b', 'rzp_test_ABCDEF123', 'x', 'y')$$,
  'only the owner connects Razorpay');
select public.save_payment_account(tests.id('s'), 'b1000000-0000-0000-0000-00000000000b', 'rzp_test_ABCDEF123', 'enc1', 'enc2');
select tests.ok((select key_id from public.payment_account(tests.id('s'))) = 'rzp_test_ABCDEF123', 'owner connected');
select public.record_payment_link(tests.id('s'), 'b2000000-0000-0000-0000-00000000000b', tests.id('m'), 'plink_1', 'r1', 'https://rzp.io/x', 20000);
select tests.ok(public.record_razorpay_payment(tests.id('s'), tests.id('m'), 'pay_AAAAAAAAAAAA', 2000000, 'upi', 4070908800, 'plink_1') = 'recorded',
  'webhook records the payment');
select tests.ok(public.record_razorpay_payment(tests.id('s'), tests.id('m'), 'pay_AAAAAAAAAAAA', 2000000, 'upi', 4070908800, 'plink_1') = 'duplicate',
  'same webhook again: nothing new (idempotent)');
select tests.ok((select count(*) from payments where milestone_id = tests.id('m') and source = 'razorpay') = 1, 'one row only');
select tests.ok((select paid = 1 and mode = 'UPI' from milestones where id = tests.id('m')), 'partial + online covers the milestone: paid');
select tests.ok((select receipt_no from payments where ref = 'pay_AAAAAAAAAAAA') like 'BAY-____-0004', 'online payment gets the next receipt number');
select tests.ok((select status from payment_links where razorpay_link_id = 'plink_1') = 'paid', 'link marked paid');
select tests.ok(exists (select 1 from activity_log where action = 'payment_received' and studio_id = tests.id('s')), 'activity log entry');
select tests.fails($$select * from public.payment_link_context(tests.id('m'), 'b1000000-0000-0000-0000-00000000000b')$$, 'no link for a paid milestone');
select tests.ok(public.record_razorpay_payment(tests.id('s2'), tests.id('m2'), 'pay_BBBBBBBBBBBB', 100, 'card', 0, '') = 'unknown milestone',
  'milestone of another studio is not touched');
reset role;

-- ---------------------------------------------------------------- the app only sees status, never secrets
select tests.login('b1000000-0000-0000-0000-00000000000b');
set local role authenticated;
select tests.ok((select test_mode and key_hint = 'F123' from public.payment_status(tests.id('s'))), 'owner sees connected + TEST MODE');
select tests.ok((select count(*) from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
  where r.routine_name = 'payment_status' and p.parameter_name like '%secret%') = 0, 'status never returns secrets');
select tests.ok(tests.touched($$update payments set amount = 1, updated_at = '2100-01-01T00:00:00.000Z' where source = 'razorpay'$$) = 0,
  'online payment rows are read-only for phones');
select public.disconnect_razorpay(tests.id('s'));
select tests.ok(not exists (select 1 from public.payment_status(tests.id('s'))), 'owner disconnected');
reset role;

select 'ALL PAYMENT TESTS PASSED';
rollback;
