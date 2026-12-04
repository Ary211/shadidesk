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
| 7 | Payments: payments table (partial payments), UPI link, Razorpay links + webhook Edge Functions | 7 | |
| 8 | Booking pass (studio-to-studio referrals) | 8 | |
| 9 | UI clean-up: 4 tabs + More, theme in src/theme, empty states, forms | 9 | |
| 10 | Splash animation, skeletons, transitions, haptics, reduce-motion | 10 | |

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

