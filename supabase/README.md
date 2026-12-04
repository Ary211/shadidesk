# Bayana cloud (Supabase) setup

Everything the server needs is in `migrations/` (run in file-name order). `legacy/` is the old ShaadiDesk
schema, kept only for reference: do not run it.

## 1. Create the project (once)

1. https://supabase.com → **New project**. Region: **Mumbai (ap-south-1)**. Plan: Free. Save the database password somewhere safe.
2. **Project Settings → API**: copy the **Project URL** and the **anon public** key into the app's `.env`
   (copy `.env.example` to `.env`):
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
   Never put the **service_role** key in `.env` or anywhere in the app.
3. **Authentication → Sign In / Providers → Email**: keep **Confirm email** ON.
4. **Authentication → URL Configuration**: set **Site URL** to `shaadidesk://auth` and add `shaadidesk://**`
   to **Redirect URLs**. (The app's hidden link name is still `shaadidesk`, so email links open the installed app.)

## 2. Run the migrations

**Option A: SQL Editor (no install).** Dashboard → **SQL Editor** → **New query** → paste each file from
`supabase/migrations/` in name order → **Run**. Run each file once.

**Option B: Supabase CLI.**
```bash
npx supabase login
```
```bash
npx supabase link --project-ref <your-project-ref>
```
```bash
npx supabase db push
```

## 3. Check the security rules

SQL Editor → paste `supabase/tests/rls_test.sql` → **Run**. The last line must say **ALL RLS TESTS PASSED**.
Then the same with `supabase/tests/muhurat_test.sql` (**ALL MUHURAT TESTS PASSED**), `payments_test.sql` and
`booking_pass_test.sql`, `invoice_quotes_test.sql`, `payouts_delivery_test.sql` and `crew_network_test.sql`.
It creates test users and studios inside a transaction and rolls everything back, so nothing is left behind.

On a computer with PostgreSQL installed you can run the same tests without Supabase:
```bash
bash scripts/db-test.sh
```

## 4. Make yourself an app admin (Admin screen: plans, freelancers, muhurat dates)

Sign up in the app first, then in the SQL Editor (put your own email):
```sql
insert into public.app_admins (user_id)
select id from auth.users where email = 'you@example.com'
on conflict (user_id) do nothing;
```
Then open the app → More → **Admin**. Studio plans: give a studio Pro (with an end date) or move it back to Free.
Freelancers: verify (blue tick) or suspend. Reports: what studios/freelancers reported. Muhurat dates: paste lines like
`2027-01-22,north,Drik Panchang` (one date per line; region north/south/east/west).

## 5. Payments: Razorpay Edge Functions (optional; UPI links work without this)

Money goes to **each studio's own Razorpay account**. The app never sees the Key Secret after it is typed;
the Edge Function encrypts it (AES-256-GCM) and only Edge Functions can read it back.

1. Make an encryption key once (keep it secret, never put it in the app or git):
   ```bash
   openssl rand -base64 32
   ```
2. Dashboard → **Edge Functions → Secrets** → add `PAYMENT_SECRETS_KEY` = that value.
   (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are already there for Edge Functions.)
3. Deploy the three functions (from the repo folder, after `npx supabase link`):
   ```bash
   npx supabase functions deploy create-payment-link
   ```
   ```bash
   npx supabase functions deploy razorpay-connect
   ```
   ```bash
   npx supabase functions deploy razorpay-webhook --no-verify-jwt
   ```
   The webhook has no user login (Razorpay calls it); its security is the `X-Razorpay-Signature` check.
4. Each studio owner then: app → Settings → Payments → **Connect Razorpay** (Key ID + Key Secret + a webhook
   secret they choose), and in Razorpay → Settings → Webhooks adds the URL the app shows, the same secret,
   and the events `payment_link.paid` and `payment.captured`. Test keys (`rzp_test_…`) show a TEST MODE badge.
5. Check: SQL Editor → paste `supabase/tests/payments_test.sql` → Run → **ALL PAYMENT TESTS PASSED**.

If `PAYMENT_SECRETS_KEY` is ever changed, every studio must connect Razorpay again (old secrets can't be read).

## 6. Push notifications (Crew Network requests; later Autopilot and Date Hold)

Without this the app still works: updates show inside the app. With it, phones get a push.

1. **EAS project id** (once, on your computer, in the repo folder): `npx eas init`. This writes
   `extra.eas.projectId` into app.json — commit that change yourself, then build a new APK.
2. **Android push key (FCM)**: Firebase console → create a project → Project settings → **Service accounts** →
   **Generate new private key** (a JSON file; keep it out of git). Then:
   ```bash
   npx eas credentials
   ```
   Android → production → **Google Service Account** → *Manage your Google Service Account Key for Push
   Notifications (FCM V1)* → upload that JSON.
3. **Cron secret**: make one and add it as an Edge Function secret `CRON_SECRET`:
   ```bash
   openssl rand -hex 24
   ```
4. Deploy the function:
   ```bash
   npx supabase functions deploy push-dispatch --no-verify-jwt
   ```
5. Run it every minute. Dashboard → **Database → Extensions**: turn on `pg_cron` and `pg_net`. Then SQL Editor
   (put your project ref and the same secret):
   ```sql
   select cron.schedule('bayana-push', '* * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/push-dispatch',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
       body := '{}'::jsonb)
   $$);
   ```
   Check: Dashboard → Edge Functions → push-dispatch → Logs shows `sent N` every minute.

## 7. Wasooli Autopilot (Pro: payment reminders that send themselves)

Needs section 6 (cron secret, pg_cron, pg_net) and `PAYMENT_SECRETS_KEY` from section 5 (it also encrypts the
WhatsApp token). Without Razorpay the reminder carries the studio's UPI link instead.

1. Deploy:
   ```bash
   npx supabase functions deploy autopilot-run --no-verify-jwt
   ```
   ```bash
   npx supabase functions deploy whatsapp-connect
   ```
   ```bash
   npx supabase functions deploy whatsapp-webhook --no-verify-jwt
   ```
2. Run it every 15 minutes (SQL Editor, same project ref and secret as section 6):
   ```sql
   select cron.schedule('bayana-autopilot', '*/15 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/autopilot-run',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
       body := '{}'::jsonb)
   $$);
   ```
   It only picks reminders between 10:00 and 19:59 India time, so runs at night do nothing.

**Mode A (default, free):** the owner/manager gets a push + a "Bhejna hai" card on Home; one tap opens
WhatsApp with the message ready. Nothing more to set up.

**Mode B (optional, fully automatic): the studio's own WhatsApp Business Platform (Cloud API) number.**
Each studio does this once with their own Meta account. Bayana never uses one shared number.

1. business.facebook.com → create/choose a **Meta Business** account (verify the business if Meta asks).
2. developers.facebook.com → **Create app** → type **Business** → add the **WhatsApp** product.
3. WhatsApp → **API Setup** → **Add phone number**. Use a number that is NOT on the normal WhatsApp app (or
   delete it there first) and verify it by SMS/call. Copy the **Phone number ID**.
4. **Permanent token:** Business settings → Users → **System users** → Add (Admin) → **Assign assets**: the app
   (full control) and the WhatsApp account → **Generate token** with `whatsapp_business_messaging` and
   `whatsapp_business_management`, expiry **Never**. (The 24-hour token on API Setup stops working next day.)
5. App settings → Basic → **App secret** → Show → copy.
6. **Template:** WhatsApp Manager → Message templates → **Create template**:
   - Category **Utility**, name `payment_reminder`, language **English** (`en`).
   - Body (exactly 6 variables, in this order):
     `Hi {{1}}, a gentle reminder from {{2}}: {{3}} for {{4}} is due on {{5}}. Pay here: {{6}}. Thank you!`
   - Sample values: `Ananya`, `Lens Studio`, `₹90,000`, `Second instalment`, `10 Mar 2027`, `https://rzp.io/i/abc`.
   - Optional footer: `Reply STOP to stop these reminders.`
   - Submit. Meta reviews it (often minutes, sometimes up to a day). Status must be **Active/Approved**.
     If Meta changes the category to Marketing, edit the text to stay a plain payment notice and resubmit.
7. In Bayana: Settings → **Wasooli Autopilot** → *Send automatically* → paste Phone number ID, token, app secret,
   template name and language → **Connect**. The server checks them with Meta, then stores the token and secret
   encrypted. Nobody can read them back from the app.
8. **STOP replies:** in the same card copy the **webhook URL** and **verify token**. Meta app → WhatsApp →
   **Configuration** → Webhook → Edit → paste both → **Verify and save** → Webhook fields → subscribe **messages**.
   Now a client who replies STOP has Autopilot turned off for their bookings, and the office is told.
9. **Cost:** Meta charges per delivered template message (utility category), billed to the studio's own Meta
   account with a payment method added in WhatsApp Manager. Rates change; see Meta's WhatsApp pricing page for India.
   Bayana adds nothing on top.

Check: Activity log shows "Reminder sent"/"queued"; Edge Functions → autopilot-run → Logs shows `claimed N`.

## 8. Date Hold Token (Pro)

Works with UPI alone (office taps "Token mila" when the money is in). With Razorpay (section 5) the token link
expires with the hold and a paid token turns the lead into a booking by itself, even if every phone is off.

1. Deploy the link function (the Razorpay webhook from section 5 already handles hold payments; redeploy it once):
   ```bash
   npx supabase functions deploy hold-link
   ```
   ```bash
   npx supabase functions deploy razorpay-webhook --no-verify-jwt
   ```
2. Release holds that ran out, every 5 minutes (SQL Editor; `pg_cron` is on from section 6). This runs inside the
   database, no secret needed:
   ```sql
   select cron.schedule('bayana-holds', '*/5 * * * *', $$ select public.release_expired_holds() $$);
   ```
   Check: `select * from cron.job_run_details order by start_time desc limit 5;`
3. Razorpay webhook events: keep **payment_link.paid** ticked (same webhook URL as section 5).

What the server does when the token arrives: booking + events + milestones from the lead (or its latest quote),
token recorded against the advance with a receipt number, lead → Confirmed, quote → accepted, office notified
"Token mila". Late token after the date went to another lead: nothing is booked, the office is told to refund.

## 9. Client status link (free plan too)

The client page is `docs/status.html`, served by the same **GitHub Pages** site as the agreement page (README:
"Client se online agreement accept"). Nothing to deploy on Supabase except the migration.

1. GitHub Pages on (`main`, folder `/docs`) if not already. Page: `https://<github-username>.github.io/shadidesk/status.html`.
2. `.env`: nothing new if `EXPO_PUBLIC_CONTRACT_PAGE_URL` is set (the app uses `status.html` next to `accept.html`).
   Different place? Set `EXPO_PUBLIC_STATUS_PAGE_URL=https://.../status.html`. Rebuild the APK after changing `.env`.
3. Booking → **Client status link** → *Create + share link*. *New link* = old one dies; *Turn off* = 404.

Why GitHub Pages and not an Edge Function: Supabase serves Edge Function HTML on the free `*.supabase.co` domain as
plain text (anti-phishing rule), so a real web page there needs a paid custom domain. GitHub Pages is free, already
used for the agreement page, and the secret sits after `#` in the link, so it never reaches GitHub's or
Supabase's logs. The page only calls `booking_status(token)` with the public anon key; that function is the
security boundary (no private fields, 404 when revoked, 30 lookups/minute per IP, 60 per link).

## How access works

| Role | Sees | Can change |
|------|------|------------|
| Owner | everything in the studio | everything, team, payment settings, delete studio |
| Manager | everything in the studio | everything except team, payment settings, deleting the studio |
| Crew | only their assigned events (date, time, venue, client name + phone, shot list) through `crew_assignments()` | mark their event done |
| Editor | only bookings assigned to them for delivery through `editor_deliveries()` | delivery stage (server refuses "Delivered" while money is due) |
| Freelancer (Crew Network) | own profile, own days, own requests (date, event type, venue area, call time, rate; studio phone only once confirmed) | own profile and calendar; accept / decline / counter / cancel; rate, block, report |
| App admin | the Admin screen lists (studios + plans, freelancers, reports) | studio plans, verify / suspend freelancers, muhurat dates |

Crew and editors have **no read access to any table**, so money columns can never reach their phones.
