# Bayana — master spec

> Saved verbatim from the owner's brief. This is the source of truth for all phases.
> The phase plan and decisions log live in docs/PHASES.md.

---

You are working on my EXISTING Expo + React Native + TypeScript app (wedding photographer booking + payments app, currently called "ShaadiDesk", data in local SQLite). 

FIRST: read the whole codebase. Then save this entire message as docs/SPEC.md (this is the master spec). Then do ONLY Phase 1 and stop. After every phase: run TypeScript checks + tests, tell me exactly what to test on my phone, list any setup I must do (Supabase/Razorpay), and wait for me to say "Phase N karo". Ask me before any big or irreversible decision. Never delete my existing data.

====================================================
## 1. RENAME
- New name: "Bayana", tagline "Booking se payment tak".
- Put name/tagline in ONE constant (src/config/brand.ts) and use it everywhere: app.json name/slug, splash, headers, receipts, WhatsApp messages. I must be able to rename by changing one file.

## 2. LANGUAGE
- App UI: simple Hinglish (short, clear words).
- Receipts/invoices (PDF + WhatsApp text) and client payment messages: clear professional ENGLISH. Labels: Receipt, Client, Package, Events, Payments received, Total, Paid, Balance due. Dates like "12 Dec 2026". Amounts in Indian format ₹1,25,000. Receipt number format BAY-<year>-<sequence per studio>.

## 3. BACKEND: SUPABASE (free tier, Mumbai region)
- Postgres + Auth + Realtime + Edge Functions.
- .env: EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY. Add .env to .gitignore, create .env.example. NEVER put the service_role key in the app.
- All SQL as migration files in /supabase/migrations (tables, indexes, triggers for updated_at, RLS policies, functions). Give me exact steps to run them (Supabase CLI or SQL editor).
- Tables (each with id uuid, created_at, updated_at; studio_id where relevant): studios, profiles, studio_members (role), invites, bookings, events, event_crew, milestones, payments (multiple payments per milestone allowed), crew, leads, activity_log, referrals, muhurat_dates, studio_muhurat_overrides, studio_payment_settings, app_admins.
- RLS on EVERY table: user can only access rows of studios they are a member of, with role checks (section 5). Write SQL tests for policies (or a script that checks them with 2 test users).
- Realtime: bookings, events, milestones, payments, leads, referrals update live on all devices of the same studio.
- Offline: keep local SQLite as a cache. Queue writes when offline, sync when online (last-write-wins on updated_at for v1). Small status chip: "Synced" / "Offline — baad mein sync hoga" / "Sync ho raha hai".
- Old data: on first login, if this phone has old local data, ask "Purana data upload karein?" and upload into the new studio, without duplicates.

## 4. ACCOUNTS: SIGN UP FIRST, THEN LOGIN
- Welcome screen → "Account banao" or "Login".
- Sign up: full name, email, password (min 8, show/hide), confirm password, studio name, city, phone (10 digits). Then email verification screen ("Email check karo, link pe click karo") with resend (cooldown 60s). After verification → Login.
- Login: email + password, "Password bhool gaye?" (reset by email), stay logged in (session in expo-secure-store), Logout in Settings.
- Clear Hinglish errors (galat password, email pehle se registered, internet nahi hai). Loading state on buttons, no double submit.
- First login: 3-step skippable onboarding: studio details → first crew member → first booking.

## 5. TEAM LOGIN + ROLES
- Owner invites members by email from "Team" screen. Member signs up/logs in with that email → joins studio. Invite expires in 7 days; owner can resend/cancel.
- Roles:
  - Owner: everything (team, payment settings, delete studio).
  - Manager: everything except team management, payment settings and deleting studio.
  - Photographer/Crew: ONLY events assigned to them (date, time, venue, client name, client phone); can mark event done. Sees NO money anywhere (no totals, milestones, payments, rates, other crew's payouts, referral fees).
  - Editor: bookings assigned to them for delivery; can update delivery stage. No money.
- Enforce in BOTH UI and RLS (and in Edge Functions). Money columns must not even be returned by queries for Crew/Editor (use views or column-safe RPCs).
- Owner can change role / remove member. Activity log screen: who marked paid, who edited/deleted a booking, who sent payment links (time + user).

## 6. MUHURAT + PEAK PRICING (KEEP; zero manual effort for studios)
- FEATURES.muhurat = true in src/config/features.ts.
- Studios NEVER type muhurat dates. Table muhurat_dates (date, region 'north'|'south'|'east'|'west', year, source). Readable by all logged-in users; writable ONLY by app admins (app_admins table, RLS).
- Admin-only screen "Muhurat dates (admin)" (visible only to app admins): bulk paste lines like "2027-01-22,north", preview, validate, save, delete. I will fill it once a year. Make my account admin via a SQL snippet you give me.
- Region auto from studio city (Chandigarh/Mohali/Panchkula/Delhi/Punjab/Haryana/HP/UP/Rajasthan → north; Hyderabad/Telangana/AP/Karnataka/TN/Kerala → south; others ask). Editable in Settings.
- Studio overrides (studio_muhurat_overrides: date, action 'add'|'hide'): long-press a calendar date → "Muhurat mark karo / hatao". Only affects that studio.
- "Demand day" (automatic, works for non-muhurat weddings too, e.g. Sikh/Christian/Muslim weddings, weekends): a date with 2+ leads/bookings for this studio gets a "High demand" badge.
- "City demand": Postgres SECURITY DEFINER function returns per date + city the COUNT of distinct studios with a lead/booking on that date, ONLY if count >= 3. Show "Is date pe city mein demand high hai". Never expose other studios' names, clients or amounts.
- Calendar: muhurat dates (gold ring), demand days (badge), my bookings (dot), crew clashes (red).
- New booking/quote: if any event date is muhurat or demand day → hint "Peak date — suggested price ₹X" with one tap to apply. Markup setting (default 15%, extra +10% if 2+ events on peak dates), rounded to nearest ₹500. Owner/Manager only.
- Cache muhurat dates locally for offline. Keep/adjust existing muhurat tests.

## 7. PAYMENTS: UPI + CARD + NETBANKING + WALLETS
- Option 1 (free): direct UPI deep link upi://pay?pa=<studio upi>&pn=<studio>&am=<amt>&cu=INR&tn=<label>.
- Option 2: Razorpay Payment Links (UPI, cards, netbanking, wallets).
- Money must go to EACH STUDIO'S OWN Razorpay account, never a platform account. v1: Owner enters own Razorpay Key ID + Key Secret + webhook secret in Settings → Payments. Secrets stored ONLY server-side (Supabase Vault or encrypted column readable only by Edge Functions). The app never reads secrets back; shows "Connected ✓ / Disconnect" and a "TEST MODE" badge if test keys.
- Edge Function create-payment-link(milestone_id): verify JWT + caller is Owner/Manager of that studio; read amount from the DB (never trust client amount); create Razorpay Payment Link with reference_id = milestone_id, customer name/phone, description "Bayana · <studio> · <milestone>"; save link id + short_url; return short_url.
- Edge Function razorpay-webhook: verify X-Razorpay-Signature; on payment_link.paid / payment.captured record a payment (amount, method upi/card/netbanking/wallet, razorpay payment id, time); idempotent; mark milestone paid or partially paid; auto-generate receipt; activity log entry. Realtime updates devices.
- UI: "Payment lo" on a milestone → choose "UPI link (free)" or "Card / Netbanking / UPI (Razorpay fee lagegi)". Show estimated gateway fee before sending (setting, default 2% + 18% GST). Send via WhatsApp (wa.me, add 91 to 10-digit numbers) with English text: "Hi <client>, please pay ₹<amt> for <milestone> here: <link>. Thank you, <studio>".
- Manual "Mark paid" stays: Cash, UPI, Card, Netbanking, Cheque, Bank transfer; partial amounts allowed; balance stays due.
- Tests: signature verification, idempotency, permissions (Crew/Editor can't create links or see amounts), server-side amount.

## 8. BOOKING PASS (studio-to-studio referral, cash fee)
- When a studio is full on a date it can pass the client to another Bayana studio and earn a referral fee.
- "Booking pass karo" on a lead/booking: date(s), city, event types, budget range, fee (% or fixed ₹, default 10%).
- Mandatory checkbox: "Client se pooch liya hai ki unka number doosre studio ko de sakte hain". No consent → cannot pass.
- Other studios see passes in "Passes" only if same city (or configured nearby cities) AND no clash on that date. They see date, city, events, budget, fee — NOT client name/phone.
- Accept → passing studio confirms → only then client name/phone shared and a lead created in the accepting studio.
- Status: Offered → Accepted → Client booked → Fee paid (accepting studio marks, passing studio confirms received) → Closed; also Cancelled / Client ne mana kiya / Expired.
- Fee from final booking value; app doesn't move money in v1: show due amount + UPI deep link to passing studio + reminders.
- "Referral hisaab": earned, to pay, pending.
- Abuse rules: expires in 48h if not accepted; can't accept own pass; max 10 passes/day per studio; only Owner/Manager can pass/accept; all enforced server-side.

## 9. CLEAN, SIMPLE UI/UX
- 4 bottom tabs: Home, Bookings, Calendar, More. More = Leads, Crew, Team, Passes, Reports (if exists), Settings, Admin (admins only).
- Home: money due (big), today/tomorrow events, overdue payments with one-tap "Payment lo", "+ Nayi booking" button. Crew/Editor see a Home with only their assignments.
- One primary button per screen. 8pt spacing grid. Body 16–17, titles 22–28. 48dp touch targets. One icon set (lucide-react-native or @expo/vector-icons).
- Forms: one column, labels above, number keypad for amounts/phone, defaults, inline validation, amounts formatted as you type.
- Empty states (one line + action button) for every list.
- Colours: maroon #6B0F2E primary, marigold #F2A900 accent, warm light bg #FBF7F4; proper dark mode; contrast checked.
- All colours/spacing/type in src/theme; no hard-coded colours in screens.

## 10. ANIMATIONS + LOADING
- react-native-reanimated (+ moti if useful).
- Splash: native splash (expo-splash-screen) matches first frame (no white flash) → animated logo (mark scales in, gold ring draws) → smooth fade into app while session + data load.
- Skeleton shimmer loaders instead of spinners.
- Native stack slide transitions; spring bottom sheets; list items fade/slide in with small stagger; "Paid" success animation (check + green flash + light haptic); pull-to-refresh.
- Interactions under ~300ms; respect OS "Reduce motion"; 60fps on mid-range Android.

====================================================

## 11. PARITY FEATURES (competitors have these; add without cluttering the UI)
Keep the 4-tab layout. Put new things inside existing screens or under "More", never as new tabs.

a) GST INVOICE
- Studio settings: GSTIN (optional, validate format), business address, state, invoice prefix, HSN/SAC code (default 998383 for photography — let me confirm), GST rate (default 18%).
- If GSTIN set: generate proper tax invoice PDF (English): invoice no (sequential per financial year), date, studio + client details (client GSTIN optional), SAC, taxable value, CGST+SGST (same state) or IGST (different state), total in words. If no GSTIN: plain "Bill of Supply"/receipt.
- Share via WhatsApp/PDF. Owner/Manager only.

b) PACKAGES
- Package list: name, price, inclusions (e.g. "2 photographers, 1 cinematographer, drone, 40-page album, highlight film"), default events.
- New booking: pick a package → auto-fills price, inclusions, events; editable.

c) QUOTATION PDF
- From a lead: "Quote banao" → pick package(s) / custom items, discount, validity date, payment terms → branded English PDF (logo, studio details, inclusions, total, terms).
- Share on WhatsApp. "Quote accepted" converts the lead into a booking with one tap (no re-typing).

d) CREW / FREELANCER PAYOUTS
- Per event per crew member: agreed rate, paid amount, balance, payment mode/date.
- Crew screen: "Kisko kitna dena hai" total. Crew members see ONLY their own earnings (not others, not client money).

e) DELIVERY TRACKING
- Per booking stages: Shoot done → Data backup → Photo selection → Editing → Album design → Album print → Delivered. Due date per stage, assigned Editor, overdue badge on Home.
- Fields for delivery links (Google Drive/WeTransfer) — no photo hosting in v1.

f) REMINDERS
- Local/push notifications: payment due today/overdue, event tomorrow (to assigned crew), delivery stage overdue. One-tap WhatsApp from the notification.

g) EXPENSES + SIMPLE REPORT
- Expenses per booking (travel, crew, album print) and general.
- Report (Owner only): month-wise income received, pending, expenses, profit, bookings count, top lead sources.

h) TERMS ACCEPTANCE (instead of full e-sign)
- Studio sets terms text. Quote/booking share includes a link where the client taps "I accept"; store name, time, and IP/device info.

Put these in a new PHASE 9 (after Phase 8), and split into 9a (invoice, packages, quotation) and 9b (payouts, delivery, reminders, expenses, terms). Stop after each.

====================================================

## 12. USP FEATURES
PHASE 10 (split into 10a–10e, stop after each). Do not start Phase 10 until Phases 1–6 are done. Keep the 4-tab layout; new things go inside existing screens or under "More".

### 12.0 Plans (free vs paid)
- Table `plans` + `studio_plan` (studio_id, plan 'free'|'pro', valid_until). Feature gating helper `hasFeature(studio, key)` used in UI AND enforced in RLS/Edge Functions.
- FREE: bookings, calendar, crew, leads, manual WhatsApp, receipts, client status link, profit per booking.
- PRO: Wasooli Autopilot (automatic sends), Date Hold Token, Crew Network booking requests (posting + booking freelancers), Booking Pass.
- Freelancers: always free.
- v1: I (app admin) set plan manually from the admin screen. Leave a TODO for subscription billing later.
- "Pro" badge + simple upgrade screen showing what Pro gives (no fake numbers, no fake testimonials).

### 12.1 CREW NETWORK (freelancer marketplace, per city)  — Phase 10a
- New account type at sign up: "Main studio hoon" / "Main freelancer hoon".
- Freelancer profile: name, city, roles (Photographer, Cinematographer, Drone, Candid, Editor, Assistant), experience years, day rate range, equipment list, portfolio links (Instagram/Drive/YouTube — links only, no uploads), languages, phone (hidden until booking confirmed).
- Freelancer availability calendar: mark dates Free / Busy / Tentative. Dates auto-busy when they accept a booking.
- Studio side: "Crew dhoondo" → pick date(s), city, role, budget → list of AVAILABLE freelancers (verified first, then rating). Send a booking request with date, venue area, event type, call time, offered rate.
- Freelancer gets push notification → Accept / Decline / Counter rate. Request expires in 24h.
- On accept: phone numbers shared both ways, freelancer added as crew on that event in the studio's booking, date marked busy, and a payout entry is created (agreed rate, paid, balance — uses Phase 9 payouts).
- After the event: studio rates freelancer (1–5 + short note), freelancer rates studio (paid on time? 1–5). Show average + count only.
- Privacy: freelancers never see the studio's client money or other bookings. Studios see only availability, not freelancers' other clients. Freelancer can hide profile.
- Abuse: max 20 open requests per studio per day; report/block user; admin can verify (blue tick) or suspend profiles from admin screen.
- RLS for all of the above; write tests (freelancer can't read studio bookings, studio can't read another studio's requests).

### 12.2 WASOOLI AUTOPILOT (automatic payment reminders) — Phase 10b
- Per booking toggle "Autopilot on" (default on for Pro). Schedule per milestone: 3 days before due, on due date, 3 days after, 7 days after (editable in Settings). Quiet hours: send only 10am–8pm IST.
- Message (English, polite): "Hi <client>, a gentle reminder from <studio>: ₹<amt> for <milestone> is due on <date>. Pay here: <payment link>. Thank you!" — payment link = Razorpay link if connected, else UPI link.
- Sending: Supabase scheduled Edge Function (cron) every 15 min picks due reminders.
  - Mode A (default until set up): creates an in-app "Bhejna hai" task + push notification to Owner/Manager with one-tap wa.me send. Mark as sent when they tap.
  - Mode B (when WhatsApp Business Platform / Meta Cloud API is configured): send via approved template messages automatically. Store WABA phone number id + access token server-side only. Give me exact steps to create the templates and get approval. Show per-message cost note in Settings.
- Stop automatically when milestone is paid. Never send more than 1 message per client per day. Client reply "STOP" (Mode B) → disable for that booking.
- Log every reminder (time, mode, status) in the booking's activity log.

### 12.3 DATE HOLD TOKEN — Phase 10c
- On a lead/quote: "Date hold karo" → token amount (default ₹5,000, editable) + hold time (default 48h).
- Date shows as "On hold (tentative)" on the calendar; crew clash checks treat it as booked.
- Send token payment link (Razorpay link with expiry = hold time, or UPI link + manual confirm).
- Paid (webhook) → lead converts to booking automatically, token recorded as first payment against the advance milestone, date confirmed, client gets English confirmation + receipt.
- Not paid by expiry → hold released automatically, Owner gets notification "Date khaali ho gayi", lead stays as lead.
- If another enquiry comes for a held date, show "Date hold pe hai — <hours> ghante baaki".
- Refund policy text (studio setting) shown on the payment message.

### 12.4 CLIENT STATUS LINK — Phase 10d
- Each booking gets a secret link (long random token, revocable, regenerate button).
- Public page (Supabase Edge Function returning simple mobile HTML, or Expo web route — pick the simplest free hosting and tell me) shows ONLY: studio name/logo, client first name, event dates, delivery stage timeline (from Phase 9 delivery stages) with dates, delivery links when ready, balance due + Pay button (if balance > 0), studio WhatsApp button.
- No crew details, no internal notes, no other bookings. noindex. Rate-limited.
- Share via WhatsApp: "Track your photos here: <link>". When a stage changes, optional auto message (Autopilot rules) "Your album is now at printing stage".

### 12.5 PROFIT PER BOOKING — Phase 10e
- For each booking: Revenue (total) − Crew/freelancer payouts − Expenses (travel, album print, editing, other) = Profit and Profit %.
- Booking screen card (Owner/Manager only): received so far, costs so far, expected profit. Red warning if profit % < 20% (setting).
- Before saving a new quote/booking: estimate costs from package defaults (crew count × rates, album cost) → "Is price pe andaazan munafa ₹X (Y%)". Suggest minimum price for target margin (setting, default 35%).
- Report: profit by month, by package, by lead source.
- Crew/Editor/Freelancer never see any of this (UI + RLS).

### Tests for Phase 10
- Plan gating (free studio can't use Pro features via API).
- Freelancer/studio data isolation.
- Reminder scheduler: quiet hours, stop on paid, max 1/day.
- Hold expiry and webhook conversion (idempotent).
- Status link shows no private data; revoked token returns 404.
- Profit numbers match a hand-calculated example.

====================================================

## SECURITY RULES (always)
- Never commit keys. .env in .gitignore.
- No service_role key or Razorpay secrets in the app bundle, logs or client responses.
- Every permission check also in RLS / Edge Functions, never only in UI.
- Validate all inputs server-side. Amounts always read from DB server-side.
- Don't log personal data (phone, email, client names) to console.
