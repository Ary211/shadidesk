# Bayana: phase plan and decisions

The master spec is [SPEC.md](SPEC.md). Each phase ends with typecheck + tests, a phone test list and a setup list,
then waits for the owner to say "Phase N karo". (2026-12-04: the owner asked for phases 2–10 in one go, so
phases are committed one after another and decisions are written here instead of asked.)

## Phases

| # | What | Spec sections | Status |
|---|------|---------------|--------|
| 1 | Rename to Bayana (one brand file, icon, splash, headers) + English receipts/documents, receipt numbers BAY-YYYY-NNNN | 1, 2 | ✅ done |
| 2 | Supabase backend v2: migrations folder, studios + members + roles, RLS on every table, money-safe views/RPCs for Crew/Editor, policy test script | 3 (schema), 5 (server side) | ✅ done |
| 3 | Accounts: welcome, sign up, email verify, login, password reset, session in secure store, onboarding | 4 | ✅ done |
| 4 | Sync v2: offline write queue, realtime, sync status chip, "Purana data upload karein?" | 3 (sync) | ✅ done |
| 5 | Team in the app: invites (7 days), roles, crew/editor home, activity log | 5 | ✅ done |
| 6 | Muhurat: central dates + admin screen, regions, studio overrides, demand day, city demand | 6 | ✅ done |
| 7 | Payments: payments table (partial payments), UPI link, Razorpay links + webhook Edge Functions | 7 | ✅ done |
| 8 | Booking pass (studio-to-studio referrals) | 8 | ✅ done |
| 9 | UI clean-up: 4 tabs + More, theme in src/theme, empty states, forms | 9 | ✅ done |
| 10 | Splash animation, skeletons, transitions, haptics, reduce-motion | 10 | ✅ done |
| 9a | Parity: GST invoice, packages, quotation | 11 a–c | ✅ done |
| 9b | Parity: crew payouts, delivery tracking, reminders, expenses report, terms acceptance | 11 d–h | ✅ done |
| 10a | Plans (Free/Pro) + Crew Network (freelancer marketplace) + server push | 12.0, 12.1 | ✅ done |
| 10b | Wasooli Autopilot: auto payment reminders (tap-to-send or WhatsApp Cloud API) | 12.2 | ✅ done |
| 10c | Date Hold Token: token link, "On hold" dates, paid → booking on the server, auto release | 12.3 | ✅ done |
| 10d | Client status link: secret revocable page (GitHub Pages), progress, files, balance + Pay | 12.4 | ✅ done |
| 10e | Profit per booking: card, warning, estimate + minimum price, profit by month/package/source | 12.5 | ✅ done |

The order puts the server (2) before login (3) because login needs the studios/members tables,
and sync (4) before team (5) because team members only see data once it syncs.

## Decisions (owner's answers override the spec where they differ)

- **App UI language: English.** The spec says Hinglish UI; the owner chose to keep the English UI (2026-12-04).
- **WhatsApp messages: Hinglish**, except the receipt message, whose booking details are English
  (greeting/closing stay Hinglish). **Receipt PDF and all other PDFs: English.**
- **Hidden ids unchanged:** Android package `com.shaadidesk.app`, Expo slug `shaadidesk`, URL scheme and the
  backup-file id stay, so the new APK installs over the old app and keeps its data. Only the visible name changes.
- **Brand file:** `src/config/brand.ts`. `app.config.ts` reads it as text (works on any Node version on EAS);
  a test checks they match. Icons: `python3 scripts/make-icons.py` redraws them from the brand's monogram.
- **Receipt numbers:** one number per payment (paid milestone), given the first time a receipt showing it is
  made; a receipt shows its latest payment's number. Counter per studio, restarts at 0001 each calendar year,
  numbers never reused. Phase 7 moves numbering to the server so two phones offline can't clash.
- **GST invoice numbers** keep their own series (`PREFIX/2026-27/001`). New studios get prefix `BAY`;
  existing studios keep `SD` because issued invoice numbers must not change.
- **Cloud model switched from "one account = its own rows" (owner_id) to studios (studio_id + members).**
  Safe because no cloud project was ever set up: there was no cloud data to move. The old schema is in
  `supabase/legacy/` for reference only.
- **Crew and editors get no table access at all**; they read through `crew_assignments()` /
  `editor_deliveries()` and write through `mark_event_done()` / `set_delivery_stage()`. Simpler and safer
  than column-level policies: there is no query that can return money to them.
- **Editors are linked to a crew row** (like photographers): `bookings.editor_crew_id` says who delivers it.
- **Synced rows keep the phone's `updated_at` (text ISO)** for last-write-wins; `server_updated_at` drives
  pulls. Changes made on the server use `private.next_ts()` so they are never older than the row.
- **Activity log is written by database triggers/functions**, so it can't be faked from a phone:
  booking edited/deleted, marked paid/unpaid, event done, member invited/joined/removed, role changed
  (payment links are added in phase 7). Creating rows is not logged, so uploading old data doesn't flood it.
- **One studio per account for v1** (`create_studio` is idempotent). A person can still be a member of
  other studios through invites.
- **Account screens are in English** (like the rest of the UI); error texts are short English sentences.
  Unknown server errors show a generic message so server text (which can contain emails) is never shown.
- **Login session lives in expo-secure-store**, split into ~1.8 KB chunks (SecureStore's size limit is smaller
  than a Supabase session). Web preview uses AsyncStorage.
- **Studio is created at first login, not at sign-up**: the sign-up form's studio name/city/phone are saved in
  the account's metadata, because before email verification there is no logged-in user to own a studio.
- **"I'm joining a studio team" switch on sign-up** hides the studio fields; that person joins through the invite
  (`accept_my_invites()` runs after every login). A logged-in person with no studio sees "Your studio": check
  again for an invite, or start their own.
- **Email links open the app** at `shaadidesk://auth/callback` (verify, password reset). Supabase must allow
  that redirect URL (supabase/README.md). After verifying, the person logs in with their password (spec);
  if the link already opened a session, they go straight in.
- **Existing phones are never locked out**: if the phone already has real (non-sample) bookings or leads, the
  Welcome screen offers "Continue without account (this phone only)". Settings → Account can log in later.
  If the build has no Supabase keys at all, the app runs offline exactly as before (no login screens).
- **Onboarding** (3 skippable steps) shows only for the owner whose studio was just created.
- **One active studio at a time**; if someone belongs to several, Settings → Account switches. The choice
  (and the studio list) is cached so the app opens offline.
- **Only owners and managers sync tables.** Crew and editors have no table access on the server, so their
  phones never download studio data; they get their own home screens (phase 5).
- **Sync status chip texts are English** ("Synced", "Syncing…", "Offline — will sync later",
  "Sync problem — tap to retry"), matching the English UI decision. Tapping it syncs now.
- **Offline queue = SQLite itself**: every row newer than the last upload is waiting; the chip shows how many.
  Sync runs on start, on foreground, 3 s after a change, on realtime events and every minute while offline.
  Requests give up after 30 s (shown as offline) and the client's own retries are off (our loop retries).
- **Realtime** listens to bookings, events, milestones, leads (payments/referrals join in phases 7–8) and
  pulls changes; RLS also applies to realtime, so other studios' changes never arrive.
- **Which studio a phone's data belongs to is remembered** (`sync_studio`). First login decides:
  empty or sample phone → start fresh (sample is cleared, never uploaded); phone with real data →
  **"Upload old data?"** (Yes: upload and merge; No: start empty). A different studio later → the phone's
  data is replaced by that studio's.
- **Nothing is cleared without a safety copy**: before "No, start empty" or a studio switch (and before an
  upload too), the full data is saved as a backup file inside the app (Settings → Cloud sync → Share).
- **Old ids are converted** (e.g. `b1` from prototype backups) to uuids everywhere they're used, before the
  first upload. Uploads are upserts by id, so pressing upload twice can't duplicate anything.
- **Deletes made before the phone ever synced are not uploaded** (no dead rows in the cloud).
- **Muhurat dates typed on the phone stay on the phone** (not synced): phase 6 brings central dates.
- A test (`db/__tests__/serverParity.test.ts`) fails if a phone column is missing on the server table.
- **Team lives at Settings → Team & roles** (moves to More in phase 9). Only the owner sees invite/role/remove
  buttons; managers see the list read-only (the server refuses them anyway).
- **Invites are by email and need a crew member for Crew/Editor roles** (that link decides which events and
  deliveries they see). The app has no email server of its own, so after inviting it offers a **WhatsApp
  message** (Hinglish) telling the person to sign up with that email. Supabase sends only account emails.
- **Crew and editors open "My work"** instead of the tabs: crew see their events (today/past ones get
  "Mark done"), editors also see their deliveries with the stage buttons. "Delivered" is refused by the server
  while money is due and the booking's payment lock is on. Shot-list ticks stay on that phone.
- **Booking screen:** office can pick the booking's Editor and mark events done (synced like any edit).
- **Delete studio:** owner only, two steps (warning, then type the exact studio name; the server checks the
  name too). The phone keeps its local copy.
- Local DB v6 adds `bookings.editor_crew_id` and `events.done` (server already had them).

### Phase 6: muhurat

- **No more typing dates.** Bayana admins paste central dates per region once a year (More/Settings →
  "Admin: central muhurat dates", visible only to app admins; the server refuses everyone else via RLS).
  Studios get their region's dates on sync (at most every 12 h, or right away when the region changes).
- **Region** comes from the city at sign-up (north/south lists; same lists on the server). East/West or an
  unknown city: the owner picks the region in Settings → Muhurat dates. Until the first download (or with no
  account) the phone's old list is used, so nothing changes for offline users.
- **Long-press a calendar date** (owner/manager) = mark or unmark it as muhurat **for my studio only**
  (`Muhurat*` in the calendar). It syncs to the team like any other edit; long-press again to undo.
- **Peak date** = muhurat OR **demand day** (2+ of my own live inquiries/bookings on that date; one booking
  with 2 events counts once) OR **city busy** (3+ different studios in my city have a lead/event that day:
  the server returns only the date and the count, never names, clients or money). Calendar shows 🔥.
- **Pricing:** peak date → markup % (new studios default **15%**, existing settings kept); +10% if I already
  have an event that day. Normal dates: no markup (before, a normal date with 2+ events got +10%; now that
  case is a demand day so it gets the full peak price). The booking form shows
  "Peak date — suggested price ₹X" with one-tap "Use this price"; leads and quote PDFs use the same rule.
- **Feature switch:** `src/config/features.ts` (`FEATURES.muhurat`).
- Local DB v7: `muhurat_overrides` (synced as `studio_muhurat_overrides`) and `muhurat_central` (download cache).
- Server: `supabase/migrations/20261204000002_muhurat.sql`, tests `supabase/tests/muhurat_test.sql`.

### Phase 7: payments

- **Part-payments** are a new synced table `payments` (one row per amount received against a milestone).
  A milestone is "paid" when its parts cover it. Paying the whole due in one go keeps the old simple way
  (milestone marked paid, no extra row), so old data and old backups need no conversion.
- **Manual modes:** Cash, UPI, Card, Netbanking, Cheque, Bank transfer (stored as the old value `Bank`, so old
  data still reads). Online payments also show Wallet / Online.
- **"Payment lo"** on every due milestone (booking screen and Today): UPI link (free, straight to the studio's UPI
  ID, with QR) · Razorpay link (fee estimate first: settings % + 18% GST, default 2%) · or mark paid by hand with
  any amount (part payment allowed; the balance stays due). WhatsApp text for links is English (spec wording).
  The reminder message asks only for what is still due.
- **Razorpay:** money goes to each studio's own account. Owner connects in Settings → Payments; the Edge Function
  checks the keys with Razorpay, encrypts Key Secret + webhook secret with `PAYMENT_SECRETS_KEY`
  (AES-256-GCM) and stores ciphertext in `private.payment_accounts`, which no API role can read. The app only
  gets connected / TEST MODE / last 4 of the key id. Managers can send links but not connect/disconnect.
- **create-payment-link** takes only the milestone id; the server checks owner/manager and reads the balance
  from the database (`payment_link_context`). A link for the same balance made in the last 7 days is re-sent
  instead of making a new one. `reference_id` = milestone id without dashes + attempt number (Razorpay allows
  40 characters and a reference can't be reused); the milestone id is also in the link's notes.
- **razorpay-webhook** (`?studio=<id>` in the URL so it knows whose secret to check): verifies
  `X-Razorpay-Signature` (HMAC-SHA256 of the raw body, constant-time compare), handles `payment_link.paid` and
  `payment.captured`, and records the payment in ONE database function: idempotent (unique Razorpay payment id),
  gives a receipt number, marks the milestone paid when covered, writes the activity log. Realtime brings it to
  every phone. Online payment rows are written only by the server: phones can't create, edit or delete them
  (RLS), and sync never pushes them back.
- **Receipt numbers now come from the server** when logged in (`claim_receipt_nos`, one counter per studio per
  year, seeded from the phone's old counter), so two phones can't print the same number. Offline, the receipt
  is sent without a number and the payment gets one the next time. Not logged in: the phone's own counter as
  before. Each part-payment gets its own number.
- Local DB v8: `payments` table, `settings.gateway_fee`.
- Tests: `supabase/tests/payments_test.sql` (permissions, server-side amount, idempotency, secrets unreadable,
  crew sees no money), `lib/__tests__/razorpay.test.ts` (signature, encryption, link request, webhook parsing),
  `db/__tests__/payments.test.ts`, `lib/__tests__/payments.test.ts`.
- Edge Functions are Deno code; this repo's checks type-test only their shared pure helpers. They were not run
  against real Razorpay here (needs the owner's keys): first try with test keys.

### Phase 8: booking pass

- **Server-only:** passes live in `booking_passes` with NO table access for phones; everything goes through
  functions (`create_pass`, `available_passes`, `my_passes`, `accept_pass`, `share_pass`, `pass_booked`,
  `pass_fee_paid`, `pass_fee_received`, `end_pass`). Client name/phone sit in `private.pass_contacts` and come
  out only to the sending studio, or to the taker after the sender shares them.
- **Rules enforced by the server:** owner/manager only; consent tick required; dates today or later; max 10 passes
  per studio per 24 h; open for 48 h then Expired; you can't see or take your own pass; only studios in the same
  city (case/space ignored) or with that city in their "nearby cities" see it, and only if they have no event on
  any of its dates (checked again on accept).
- **Flow:** Offered → Accepted (taker) → Client shared (sender confirms; the client arrives as a new lead in the
  taker's studio, source "Booking pass") → Client booked (taker enters the final value; fee = % of it or the fixed
  ₹) → Fee paid (taker) → Closed (sender confirms the money arrived). Also Cancelled (sender, before sharing),
  "Client ne mana kiya" (either side, after accepting), Expired.
- **Money is not moved by the app (v1):** the taker gets "Pay ₹X by UPI" (UPI link to the sender's UPI ID), the
  sender gets "Remind fee" (Hinglish WhatsApp). **Referral hisaab:** earned (closed), to pay, pending to me.
- Entry points: "Booking pass" on a lead (New / Quote sent) and on a booking, and Settings → Team → Booking pass
  (moves to More in phase 9). Needs login + internet (the screens say so offline).
- "Nearby cities" has no editing screen yet; the server column exists (`studios.nearby_cities`) and can be set in
  SQL. Decision: keep v1 to same-city matching in the app UI.
- Tests: `supabase/tests/booking_pass_test.sql` (28 checks), `lib/__tests__/passes.test.ts`.


### Phase 9: UI clean-up

- **4 tabs:** Home, Bookings, Calendar, More. Leads, Crew and Settings moved out of the tab bar into
  `app/leads.tsx`, `app/crew.tsx`, `app/studio.tsx` (stack screens with a back arrow and the sync chip).
  Reason: 6 tabs were too cramped on small phones; daily work is Home/Bookings/Calendar.
- **More tab:** one list of big rows: Leads (badge: new leads), Crew (badge: clash), Team, Booking pass, Activity
  (login only), Reports, Settings, Admin (app admins only). The More tab icon shows "!" on a crew clash, else the
  new-leads count.
- **Office-only screens** (booking detail, leads, crew, settings, team, activity, passes, reports, admin) sit in a
  `Stack.Protected guard={isOffice(role)}` group, so crew/editor logins can't even open them by URL. The server
  (RLS / functions) still checks every permission; this only hides screens.
- **Theme:** `src/theme/index.ts` is the single source (colours light/dark, `space`, `type`, `radius`, fonts,
  `TOUCH`). `constants/theme.ts` re-exports it so old imports keep working. No hard-coded colours left in screens.
  Light background is a warmer `#fbf7f4`.
- **Empty states:** every list that can be empty says what to do and has a button (first booking, first crew
  member, clear search, go to leads, Home "Getting started" with Settings/Crew buttons).
- Home keeps the big "Still to collect" figure, "+ New booking" and "Payment lo" on each due row.

### Phase 10: animations + loading

- **Libraries:** `react-native-reanimated` 4.7.1 + `react-native-worklets` 0.13.0 + `expo-haptics` ~58.0.8, the exact
  versions Expo SDK 58 ships with (`bundledNativeModules.json`), so a dev/EAS build needs no extra config
  (`babel-preset-expo` adds the worklets plugin itself). Moti was skipped: reanimated alone covers the spec and
  one fewer dependency.
- **Splash:** the native splash (maroon + logo, app.json) stays up until `components/Splash.tsx` draws its first
  frame, which is pixel-identical (same colour, same 200 px logo), so no white flash. Then the logo settles
  slightly and a gold ring draws around it; once local data, fonts and the session are ready it fades (~280 ms)
  into the app. The app tree mounts underneath while it fades.
- **Skeletons:** `Skeleton` / `SkeletonList` (gentle pulse) replace "Loading…" text and spinners on the network
  screens: Team, Activity, Booking pass, Muhurat admin. Local screens load instantly from SQLite and need none.
  Button spinners stay (they show a tap is being processed).
- **Transitions:** native stack `slide_from_right` (250 ms). Bottom sheets: backdrop fades, panel springs up.
  Booking list rows fade/slide in with a 30 ms stagger (capped at 8 rows so long lists don't wait).
- **"Paid" success:** after saving a payment: green flash + check pop + a success haptic (phones only). Says
  "Paid" or "₹X received" for a part payment. It never blocks touches. Mounted once (`PaidHost`) at the root.
- **Pull-to-refresh** on Home and Bookings = "sync now" (hidden in local-only mode, where there is nothing to
  pull). The crew/editor home already had it.
- **Reduce motion:** with the OS setting on, screens fade instead of sliding, sheets appear without the spring,
  list rows and the skeleton pulse don't animate, the splash ring is drawn at once and the celebration just
  appears. Everything stays ≤ 300 ms.
- Not verifiable here: 60 fps on a mid-range Android needs a real phone (see the test list).

### Phase 9a: parity — GST invoice, packages, quotation

Numbered 9a/9b as asked, although it was built after the UI (9) and animation (10) phases above. Nothing new
became a tab: everything sits inside Settings, the booking screen and the lead card.

**What already existed (phase 6 of the old app) and was kept:** GSTIN + address + GST % + invoice prefix,
FY-wise invoice series, GST-inclusive maths, amount in words, packages (name, events, inclusions, price),
quote PDF and WhatsApp quote text.

**GST invoice**
- New settings: studio **state** (GST state code; filled from the GSTIN's first 2 digits), **SAC** (default
  998383 = event photography & videography, usually 18% — the owner should confirm SAC and rate with their CA;
  both are editable), quotation terms.
- New booking fields: client GSTIN (B2B), client state (place of supply), client address. IGST vs CGST+SGST is
  now decided by studio state ≠ client state; the old manual "IGST" switch is only used when the client's state
  is unknown (old bookings keep working).
- Three documents: **Tax Invoice** (GSTIN + GST on), **Bill of Supply** (GSTIN but GST off — composition/exempt),
  plain **Bill** (no GSTIN, "not registered under GST"). A GST-registered studio's new bookings start with GST on.
- Tax invoice shows: number, date, place of supply, reverse charge No, both GSTINs + states, SAC, inclusions,
  taxable value, CGST/SGST or IGST, total in words.
- **Invoice numbers come from the server** for a logged-in studio (`claim_invoice_no`): one counter per studio
  per financial year (Asia/Kolkata), PREFIX/2026-27/001. Two phones can never issue the same number. The first
  server number starts after the phone's old counter and after any number already on a booking. A trigger keeps
  an issued number forever (a phone can't clear or change it). It needs internet; the app syncs first so the
  booking exists on the server. Phone-only (no login) mode keeps the local counter.
- New prefixes are limited to 4 letters/digits so a number stays within GST's 16 characters; an existing longer
  prefix is left alone (issued numbers never change).
- Server-side checks: client GSTIN format, state codes, SAC format, lengths. Studio GSTIN format is checked in the
  app only (an old invalid value on the server would otherwise block every settings sync).
- Owner/manager only: the booking screen is office-only (phase 9) and the server function checks the role.

**Packages**
- Default events are picked with chips (stored as the same comma text, so old packages still work).
  "Includes" is now "Inclusions".
- New booking: picking a package fills price, package text, inclusions and **all its events** (on the first
  date; each date editable, add/remove events). Inclusions are saved on the booking (shown on the booking
  screen and invoice). The payment schedule uses the first and last event dates.

**Quotation**
- New synced table `quotes` (owner/manager only, like leads; crew/editors can't read it): items (package or
  custom, with inclusions and price), flat discount, valid-till date, events, payment split, terms, status
  (draft / sent / accepted), booking id. JSON shape and sizes checked by the server.
- Lead card: **Quote banao** opens the sheet. Adding a package also adds its default events. On a peak/muhurat
  date it offers "Use peak prices". "Save & share PDF" opens the share sheet (WhatsApp) and moves a New lead to
  "Quote sent". The card shows the latest quote: total, Draft / Sent till … / Expired / Accepted.
- **✓ Quote accepted → Create booking**: booking, every event, inclusions, total after discount and the payment
  schedule come from the quote — nothing typed twice. Lead becomes Confirmed and linked; quote marked accepted.
- PDF (English): monogram logo from the studio's initials (no logo upload in v1 — it would need an image picker
  and storage; decided against for now), studio details + GSTIN, valid till, events, items with inclusions,
  subtotal/discount/total, total in words ("inclusive of GST" if registered), payment terms, terms.
- A studio with packages starts a lead's quote empty (pick a package) instead of guessing from the budget.
- Local DB v9; server migration `20261204000005_invoice_quotes.sql`; tests: `supabase/tests/invoice_quotes_test.sql`
  (21 checks), `lib/__tests__/quotes.test.ts`.

### Phase 9b: parity — payouts, delivery, reminders, expenses, terms

**d) Crew / freelancer payouts per event.**
- Agreed rate per crew member per event: `event_crew.rate` (empty = their normal rate per event, so nothing old
  changes). Payouts carry `event_id` (optional) and `mode` (Cash/UPI/Card/Netbanking/Cheque/Bank).
- Earned = agreed rates of events whose date has come; balance = earned − everything paid. A payout not tied to an
  event (old ones, "advance to Rohit") still counts against the balance. Paying for an event also books it as a cost
  of that event's booking (profit stays right).
- Crew screen: **"Kisko kitna dena hai"** card (everyone with a balance, biggest first, total) → tap a person →
  per-event list (rate / paid / due, "Rate" to change the agreed rate, "Pay"), payout history with mode, delete.
- Crew/editor phones: **"Meri kamaai"** card from the new server function `my_earnings()` — only their own events,
  agreed rate and what was paid; no booking totals, no client payments, no other crew, no client phone (tested by
  checking the function's result columns). Crew still cannot read `crew_payouts`, `event_crew` or `expenses` tables.

**e) Delivery tracking — 7 stages.** Shoot done → Data backup → Photo selection → Editing → Album design →
Album print → Delivered.
- Old bookings had 6 stages. Decision: **same label keeps the same meaning** (old Editing → Editing, old
  "Client selection" → Photo selection, Album design/print/Delivered move up by one). Done by the phone's DB
  migration (v10) and the server migration the same way, **without** bumping `updated_at` (every copy remaps
  itself, so nothing needs to sync and no edit is logged). Old backup files (version 1) are remapped on restore;
  new backups are version 2.
- SQLite cannot change a CHECK constraint, so v10 rebuilds `bookings` (and `expenses`, `contracts` for nullable
  booking ids) with SQLite's official 12-step method: foreign keys off, copy every row, swap tables, indexes back,
  foreign keys on. Tested: rows, invoice numbers and `updated_at` unchanged, `PRAGMA foreign_key_check` clean.
- Due date per stage: default N days after the last event (0, 2, 10, 25, 40, 50, 60 — editable per booking in
  "Edit due dates"; only changed dates are stored in `stage_dues`, so moving an event moves the rest).
- "Late" = the stage being worked on is past due, shoot over, not delivered. Home shows a **Delivery late** card
  with a count badge; the booking shows "Next: … by …" or a red "Late" banner; editors see it on their home.
- Delivery links (Google Drive / WeTransfer), one per line, https only, max 10 — links only, no hosting.
  "Send links on WhatsApp" for the owner; editors save links through `set_delivery_links()` (only their bookings).
- **Security fix found by the new tests:** the phase-2 `set_delivery_stage` check let *any* editor move a booking
  that had **no editor assigned** (SQL `NULL` is not "false"). Fixed with `coalesce(…, false)` in both functions.

**f) Reminders (local notifications, `expo-notifications`).**
- Decision: **local** notifications scheduled on the phone, not server push, for 9b. They work offline, need no
  Firebase/FCM setup and send no personal data anywhere. Server push (to Owner/Manager when the server does
  something) comes with 10b Autopilot, which needs it anyway.
- Owner/manager phones (and phones without login): payment due → 9:30 am on the due date; already overdue → once,
  next 9:30 am (up to 60 days late); delivery stage late → 10 am the day after it was due. Tapping opens WhatsApp
  with the reminder text ready (`wa.me` link) or the booking.
- Crew/editor phones: 7 pm the evening before each of *their* shoots ("Kal shoot: Wedding · 18:00"), tap to
  message the client; editors also get late-stage reminders for their bookings.
- At most 40 scheduled; rescheduled only when the plan changes; nothing for sample data. Settings → Reminders
  toggle (this phone only). Taps open only `https://wa.me/…` links or the app's own screens.
- New native module → needs a new APK build (EAS). No `app.json` change was needed.

**g) Expenses + report.**
- General expenses (no booking): rent, software, ads — Reports → "+ Studio expense". Counted in that month's
  costs and profit, never in a booking's profit. `expenses.booking_id` is now nullable (server + phone).
- Report is **Owner only** (spec): hidden from More for others and the screen itself refuses. Managers can still
  see each booking's money (they need it to collect payments) — the owner-only part is the studio totals/profit.
  Month view: income received, pending (unpaid part of payments due that month), booking expenses, studio
  expenses, crew payouts, profit, new bookings; plus top lead sources.

**h) Terms acceptance.**
- Quotes now get an accept link too ("Terms link" on the lead card): total, payment terms, the quote's terms.
  Bookings keep their "Send accept link" (Agreement card). Same page `docs/accept.html`.
- On "I accept" the **server** stores name, time, **IP and device** — read from the request headers inside
  `accept_contract()`, never from the page, so they can't be faked. A trigger keeps acceptance permanent: a phone
  syncing an old copy can't clear or change it, and phones can't write IP/device at all. Shown as
  "Accepted by Ananya Mehra on 4 Dec 2026, 6:10 pm IST · IP 49.36.1.2 · Android phone · Chrome" in the app and on
  the agreement PDF. When the quote is accepted, its terms record is linked to the new booking.
- The page now tells the client that name, time, IP and device type are saved (honest notice).

**Files / tests.** Local DB v10; server migration `20261204000006_payouts_delivery_terms.sql`; tests:
`supabase/tests/payouts_delivery_test.sql` (42 checks), `lib/__tests__/phase9b.test.ts` (15), DB migration tests in
`db/__tests__/repo.test.ts`. **Run the server migration before installing the new APK** on team phones (an old
APK talking to the migrated server would show the old 6 stage names for a short while — harmless, labels only).

### Phase 10a: plans (Free / Pro) + Crew Network

**Plans (12.0).**
- Tables `plans` (free, pro + feature list) and `studio_plan` (plan, `valid_until`, note, set_by). Members can read
  their own studio's row; **nobody can write it except `admin_set_plan`** (app admins). Expired Pro = Free
  automatically (`private.plan_of` compares `valid_until` with today in IST).
- Server gate `private.has_feature(studio, key)`; the app's `hasFeature()` (lib/plans.ts) only hides buttons.
  Pro features: `autopilot`, `date_hold`, `crew_network`, `booking_pass`.
- **Booking Pass**: *posting* a pass needs Pro (trigger on `booking_passes` insert, so no API path skips it).
  *Taking* another studio's pass stays free — decided so Free studios still get value from the network and the
  studios who pay for posting get more takers.
- **Existing Booking Pass users keep it**: studios that had already posted a pass get 90 days of Pro from the
  migration (note "Existing Booking Pass user"). Nothing they started breaks; nothing is deleted.
- **Crew Network searching is free** for every studio (shows the value); **sending requests is Pro**.
- No billing yet (spec: admin sets plans by hand). "Ask for Pro" (`request_pro`, owner/manager) puts the studio on
  top of the admin list with an "Asked for Pro" chip. `TODO(billing)` left in lib/plans.ts and app/upgrade.tsx.
- Upgrade screen (More → Upgrade to Pro / Bayana Pro): what Pro gives, what stays free, valid-till date. No prices,
  no numbers, no testimonials (none exist yet).
- Admin screen is now **More → Admin** with three tabs (Studio plans / Freelancers / Reports) and a link to the
  muhurat dates screen.

**Crew Network (12.1).**
- **Account type at sign-up**: "Main studio hoon" / "Main freelancer hoon" / "Team invite mila hai" (the old
  "joining" switch became the third choice). Freelancer sign-up asks city + phone, no studio name; stored as
  `account_type: 'freelancer'` in the user's metadata. A logged-in person with no studio can also tap
  "Main freelancer hoon" on the "Your studio" screen. Freelancers get their own home screen (`/freelancer`:
  Requests | Calendar | Profile), not the studio tabs.
- **Freelancers are NOT added as studio members.** That was the alternative (re-use crew logins) but it would make
  them part of the studio's team list and let a studio's data rules apply to them. Instead the confirmed request
  itself is their record: date, event type, venue area, call time, role, agreed rate, and the studio's name and
  phone. They never get rows from `bookings`, `events`, `milestones`, `crew` (tested).
- **Requests are always for one of the studio's own events** (picked from upcoming events on the phone; the server
  reads the date / type / time from the event, never from the phone). This is what lets "on accept: added as crew
  on that event" work. The event must have synced first ("Sync and try again" otherwise).
- **On accept** (`private.confirm_request`): a studio crew row is created (or re-used, matched by
  `crew.freelancer_id`, a server-only column) with the freelancer's name and phone; the crew row is assigned to
  the event with `event_crew.rate` = agreed rate — that *is* the payout entry in the 9b crew ledger (earned −
  paid = balance), so no separate table; the day is marked busy (linked to the request); other studios' open
  requests for that day are auto-declined; both sides get a notification; the studio activity log gets a line.
- **Counter**: the freelancer may counter once; the studio then has 24 h to accept it. Either side can cancel a
  confirmed booking until the event day; cancelling frees the day and removes the event assignment (soft delete,
  so phones hear about it). After the event, ratings: studio rates the freelancer (1–5 + note), freelancer rates
  the studio ("paid on time?"). Only average + count are ever shown; notes are readable by nobody through the API.
- **24 h expiry** is lazy: no cron. Requests past `expires_at` show as "Expired" and can't be answered.
- **Availability**: no row = free; Busy / Tentative rows per date. Tentative still shows in search with a chip;
  Busy hides the freelancer. Booked days can't be freed by hand. Studios never read `freelancer_days`.
- **Privacy**: phones (both ways) only after confirm. Hidden or suspended profiles never appear in search.
  Studio B never sees studio A's requests (RLS `parties_read` + office checks in every function; tested).
- **Abuse**: max 20 requests per studio per 24 h; max 5 reports per person per day; block (either side) cancels
  open requests and hides them from each other's search; admin verify (blue tick ✔, search shows verified first)
  and suspend (cancels their open requests). A freelancer can't set their own tick (trigger + no update grant).
- **Search order**: verified first, then rating, then number of ratings, then name. Max 50 results. City match is
  case/space-insensitive exact match (nearby cities: later).

**Notifications + push (shared with 10b/10c).**
- `notifications` table (per user, read by the owner only) + `my_notifications` / `read_notifications`. The app
  shows unread ones as a "New updates" card on the freelancer screen and Crew dhoondo.
- Push: the phone saves its Expo push token (`save_push_token`, max 5 phones per person). Edge Function
  `push-dispatch` (cron every minute, `x-cron-secret` header) claims unsent notifications (`push_batch`, service
  role only, each row once) and sends them through Expo's push service; dead tokens are removed. Tapping a push
  opens the screen in its `route` (only app routes are accepted). Without an EAS project id (`eas init`) the app
  skips push quietly and the in-app list still works.
- The tap handler moved from ReminderHost to a new always-on `CloudHost`, which also keeps the plan fresh.

**Files / tests.** Server migration `20261204000007_plans_crew_network.sql`; tests
`supabase/tests/crew_network_test.sql` (91 checks: plan gating through the API, freelancer can't read studio
bookings/events/money/crew, studio B can't read or cancel A's requests, counter, expiry, confirm effects,
ratings, blocks, reports, admin, push batch), `booking_pass_test.sql` now also checks a Free studio can't post;
`lib/__tests__/phase10a.test.ts` (18). No local DB change (v10 stays).

### Phase 10b: Wasooli Autopilot (spec 12.2)

- **Two modes, Mode A by default.** Mode A (free to run): the server writes the message and the office gets a
  push + a "Bhejna hai" card on Home; one tap opens WhatsApp, then the task is marked sent. Mode B: fully
  automatic through the **studio's own** WhatsApp Business Platform (Cloud API) number and an approved Utility
  template `payment_reminder` with 6 variables. Bayana never sends from a shared number, so each studio's
  messages, sender name and Meta bill are their own. Mode B turns on as soon as the owner connects a number.
- **Secrets.** Phone number id + token + app secret go through the `whatsapp-connect` Edge Function (owner only,
  checked with Meta first) and are stored AES-GCM-encrypted with `PAYMENT_SECRETS_KEY` in
  `private.whatsapp_accounts` (no client can select it). `whatsapp_status` returns only the display number,
  template name and, for the owner, the webhook verify token.
- **Schedule.** Default days `-3, 0, +3, +7` against each milestone's due date, editable in Settings (max 6,
  -30..60, same rule checked in the DB). Cron every 15 min; it only claims reminders **10:00–19:59 IST**.
- **Catch-up.** A step is due if its day is within the last 2 days. If several steps are due for one milestone
  (phone off, cron down), only the latest is sent and the older ones are marked skipped: a client never gets
  "3 days before" after the due date.
- **One message per client per day** (client = phone number, else the booking): the earliest-due milestone wins,
  the rest wait for tomorrow. One row per (milestone, step), unique, so nothing is ever sent twice.
- **Stops when:** the balance is 0 (amount read from the DB at send time and again when listing), the booking's
  Autopilot switch is off, the studio is on Free, the client replies STOP (webhook signed with the app secret;
  turns autopilot off for every booking of that phone in that studio and tells the office), or the booking/
  milestone is deleted.
- **Pay link.** If Razorpay is connected: reuse an open link for the same milestone + amount from the last 7 days,
  else create one (recorded like an office-made link). Otherwise the studio's UPI deep link. No link → the
  message just leaves out "Pay here".
- **Message** is English, word for word as the spec (owner's earlier choice), e.g. "Hi Ananya, a gentle reminder
  from Lens Studio: ₹90,000 for Second instalment is due on 10 Mar 2027. Pay here: <link>. Thank you!"
- **Phone reminders.** On Pro + cloud the phone's own 9:30 "payment due" notification is skipped for bookings with
  Autopilot on (the server reminds instead), so the office isn't pinged twice. Free/offline phones are unchanged.
- **Logging.** Every queued/sent/failed/skipped reminder and every STOP is in the Activity log; a failed Mode B
  send notifies the office with Meta's reason (never the token).
- **Who sees what.** Task list and marking: owner/manager only (RLS + function checks). Connect/disconnect: owner
  only. Crew/editors never see it.
- **Cost.** Mode B messages are charged by Meta per delivered utility template, billed to the studio's Meta account.
  The Settings card says so and points to Meta's pricing page; Bayana shows no invented rates.

**Files / tests.** Migration `20261204000008_autopilot.sql`; Edge Functions `autopilot-run`, `whatsapp-connect`,
`whatsapp-webhook`, `_shared/autopilot.ts`; app `lib/autopilot.ts`, `services/autopilot.ts`,
`components/Autopilot.tsx` (Home card, booking switch, Settings card). Local DB **v11** (`bookings.autopilot`,
`settings.autopilot_days`; synced). Tests: `supabase/tests/autopilot_test.sql` (41 checks: quiet hours, one per
client per day, latest step only, toggle/paid/Free skip, no double claim, office-only list, STOP, owner-only
connect), `lib/__tests__/phase10b.test.ts` (11).

### Phase 10c: Date Hold Token (spec 12.3)

- **Where.** On a lead card (New / Quote sent, with a date): "Date hold karo" → token (default ₹5,000) + hours
  (default 48, max 168) → the hold is made on the server, then WhatsApp opens with the token message. Owner/manager
  only, Pro only (server checks both), cloud only (it needs the server clock and the webhook).
- **Holds live on the server** (`public.date_holds`), not in the phone database: the server must release them on
  time and turn them into bookings while phones are off. Phones read them through `date_holds_list` and cache the
  list per studio, so the calendar still shows "Hold: <name>" offline. No local table, no sync change for holds.
- **One live hold per date per studio, one per lead** (advisory lock, so two phones can't hold the same day).
  An existing booking on that date does not block a hold: studios run several teams a day. Instead every date check
  in the app treats a held date as taken: calendar chip, "On hold (tentative)" on the day, and "Date hold pe hai —
  N ghante baaki" on the new-lead form, booking form and event form.
- **Pay link.** Razorpay connected → `hold-link` makes a payment link whose `expire_by` is the hold's end (amount and
  expiry read from the hold, never sent by the phone; link reused if asked again). Else the studio's UPI link, and
  the office taps "Token mila" → UPI / Cash / Bank. No UPI and no Razorpay → the message goes without a link and
  the sheet says so.
- **Paid → booking, on the server**, same rules as the app's "Create booking": from the latest quote if the lead has
  one (items − discount, its events, its split; quote → accepted), else from the lead (budget or package price,
  studio split, one event on the lead date with the same event-type guess). Token → payment(s) against the earliest
  unpaid milestones (advance first) with server receipt numbers; no price yet → a paid "Date hold token" milestone.
  Lead → Confirmed. Idempotent on the Razorpay payment id; a lead that was already converted gets the payment on
  its booking instead of a second booking.
- **Not paid by the end** → `release_expired_holds()` (pg_cron, 5 min) marks it released, logs it and notifies the
  office "Date khaali ho gayi"; the lead stays a lead. The list already shows a run-out hold as released before
  the cron runs.
- **Late token.** Paid after release/cancel: if the date is still free, it books as normal. If another lead holds
  the date now: nothing is booked, the hold becomes `late_paid` and the office is told to refund. A second payment
  for the same hold is never booked twice; the office is told.
- **Messages** are English (client-facing): token request with the full date, deadline, link and the studio's
  refund policy (Settings → Date hold token, synced, empty = not shown); confirmation with the receipt number via
  "Send confirmation" on the lead after payment (one tap; the office also gets a push "Token mila").
- **Logging.** Hold created, link sent, paid (with receipt), released, cancelled, late/twice: all in Activity.

**Files / tests.** Migration `20261204000009_date_hold.sql`; Edge Function `hold-link`; `razorpay-webhook` now
also takes `notes.hold_id`; app `lib/holds.ts`, `services/holds.ts`, `store/useHolds.ts`, `components/DateHold.tsx`.
Local DB **v12** (`settings.hold_refund_policy`). Tests: `supabase/tests/date_hold_test.sql` (64 checks: roles,
Pro, one per date/lead, link context, webhook booking + idempotency, quote booking, UPI confirm, expiry + notify,
late payment, cancel, no-price lead), `lib/__tests__/phase10c.test.ts` (7).

### Phase 10d: Client status link (spec 12.4)

- **Hosting: GitHub Pages (`docs/status.html`)**, the same free site as the agreement page. Supabase Edge Functions
  on the free `*.supabase.co` domain return HTML as `text/plain` (Supabase's anti-phishing rule), so an Edge
  Function page would show raw HTML unless the studio pays for a custom domain. An Expo web route would mean
  hosting the whole web app. A static page + one database function is the simplest free option.
- **Secret link.** One per booking: 64 hex chars from two random UUIDs (~244 random bits), stored server-side in
  `public.status_links` that no phone can read directly; office gets it through `status_link()`. *New link*
  replaces it (old link dies at once), *Turn off* deletes it. Not a Pro feature (plain client service).
- **The token sits after `#`** (`status.html#t=…&u=…&k=…`): browsers never send it to GitHub Pages or in
  referrers. The page uses the public anon key (already in the app) to call `booking_status(token)`.
- **What the page shows (and only this):** studio name + WhatsApp number, client first name, event types + dates
  (no venues/times), the 7 delivery stages with done / now / next and their dates (the booking's own stage dates,
  else the default days after the last event), delivery links, balance + Pay button, WhatsApp button. Logo: the
  app has no studio logo yet, so the page shows the name in the studio colours.
- **Files only when allowed:** with "payment before delivery" on and money due, only the gallery link shows; the
  final delivery links appear once paid (or the lock is off). Same rule as the app.
- **Pay button:** an open Razorpay link for the next unpaid milestone at its exact balance, else the studio's UPI
  link for the whole balance. Balance read from the database.
- **404 / rate limit:** unknown, revoked or regenerated token, or a deleted booking → HTTP 404 (PostgREST
  `response.status`). 30 lookups/minute per IP, 60 per link → 429. These return a status instead of raising an
  error on purpose: an error would roll back the counters and let guessing go uncounted. `noindex, nofollow` and
  `no-referrer` on the page; all text inserted with `textContent` (no HTML from data).
- **Sharing:** "Hi <first>, track your photos here: <link>" (English). After a delivery stage change on the booking
  screen, a one-tap "Tell the client on WhatsApp": "your album is now at the "Album print" stage. Track here: …".
  This is the Mode A way; automatic sending through WhatsApp Cloud API would need a second approved template, so it
  is not done here.
- The card shows how many times the client opened the page.

**Files / tests.** Migration `20261204000010_status_link.sql`; page `docs/status.html`; app `lib/statusLink.ts`,
`services/statusLink.ts`, `components/StatusLink.tsx` (booking screen), `STATUS_PAGE_URL` in `services/cloud.ts`.
Tests: `supabase/tests/status_link_test.sql` (36 checks: office-only, no private data in the JSON, stages/dates,
balance, files held back, Razorpay/UPI pay link, regenerate/revoke/deleted → 404, per-IP limit),
`lib/__tests__/phase10d.test.ts` (3). No local DB change.

### Phase 10e: Profit per booking (spec 12.5)

- **Worked out on the office phone, not the server.** Every input (booking total, milestones, payments, expenses,
  crew payouts, crew rates, packages) is already synced to owner/manager phones and already office-only in RLS,
  so profit needs no new server function. Crew, editors and freelancers never receive these rows (tests:
  `profit_test.sql`) and the screens are office-only.
- **Booking card** (the existing "Expenses & profit" card): received so far, costs so far (expenses + crew
  payouts), expected profit and %. Expected costs also count what is still coming: crew assigned to the events at
  their event rate or usual rate (if more than paid so far), and the package's album / other costs not yet
  entered (album vs "Album/Lab" expenses, other vs "Travel" + "Other"). Red + a warning when the % is below the
  studio's limit (Settings → Profit, default 20%).
- **Estimate before saving** (new/edit booking and the quote sheet): events × the package's crew per event × the
  studio's average crew rate + album + other cost → "Is price pe andaazan munafa ₹X (Y%)". Below the target
  (default 35%): "For 35% profit: at least ₹Z" (rounded up to ₹1,000), with "Use this price" on the booking form.
  No crew rates and no package costs → it says what to fill instead of showing a fake number.
- **Package costs** (Settings → Packages → edit): crew per event (default 2), album/print cost, travel/editing/other.
  Local DB **v13** + server columns with range checks; old backups get the defaults.
- **Reports:** "Profit by month / package / source" card (expected profit per booking, grouped; month = first event,
  source = the lead that became the booking, else "Direct (no lead)"). The existing cash-based "Profit each month"
  chart stays (money actually in vs out that month); the new card is per booking.

**Files / tests.** Migration `20261204000011_profit.sql`; `lib/profit.ts`, `components/ProfitEstimate.tsx`
(estimate, report card, settings card); booking card in `components/BookingExtras.tsx`; package editor in
`components/Packages.tsx`. Tests: `supabase/tests/profit_test.sql` (16 checks: office reads/edits, ranges, crew /
editor / freelancer / other studio see nothing), `lib/__tests__/phase10e.test.ts` (6, incl. a hand-calculated
booking: ₹3,00,000 − ₹63,000 = ₹2,37,000 = 79%).

### Plan ahead: 9b and the USP phases 10a–10e (spec section 12)

9b and 10a are done (above). Order and why:

1. **9b first** (payouts per event, delivery stages with due dates + editor, reminders/notifications, expenses
   report, terms acceptance). Section 12 builds on it: 10a creates a payout entry "using Phase 9 payouts",
   10d shows "Phase 9 delivery stages", 10b reuses the notification plumbing, 10e uses payouts + expenses.
2. **10a Crew Network** (+ 12.0 plans: `plans`/`studio_plan`, `hasFeature`, admin sets Pro by hand, upgrade
   screen). Plans come first because 10a–10c are Pro-gated on the server.
3. **10b Wasooli Autopilot** (Mode A in-app tasks + push; Mode B WhatsApp Cloud API with template steps).
4. **10c Date Hold Token** (needs the Razorpay webhook from phase 7).
5. **10d Client status link** (hosting choice to be decided and explained then).
6. **10e Profit per booking** (partly exists: `bookingProfit` on the booking screen; adds estimates, warnings,
   targets and profit reports).

Stop after each sub-phase. Naming: the spec calls these "PHASE 10a–10e"; the earlier "Phase 10" in this file
is the animations phase (spec section 10). They are different things — "10a–10e" always means section 12.
Spec section 11 (parity) was given in chat and is now saved in SPEC.md too, word for word.
