-- Bayana phase 10e: Profit per booking (spec 12.5).
-- Profit is worked out on owner/manager phones from data that RLS already keeps office-only (bookings, milestones,
-- payments, expenses, crew_payouts, packages). This adds the synced inputs: package cost defaults and the studio's
-- profit warning / target. Crew, editors and Crew Network freelancers can read none of it (tests: profit_test.sql).
-- Run after 20261204000010_status_link.sql.

alter table public.packages add column crew_count integer not null default 2 check (crew_count between 0 and 20);
alter table public.packages add column album_cost bigint not null default 0 check (album_cost between 0 and 10000000);
alter table public.packages add column other_cost bigint not null default 0 check (other_cost between 0 and 10000000);

alter table public.studio_settings add column profit_warn integer not null default 20 check (profit_warn between 0 and 90);
alter table public.studio_settings add column profit_target integer not null default 35 check (profit_target between 1 and 90);
