# Bayana: zero se phone tak (poori setup guide)

Yeh guide shuru se end tak hai: computer taiyaar karo → code lo → app chalao → cloud (Supabase) → Razorpay →
APK → phone pe update. Har step ek baar karna hai. Jo part optional hai, uspe **(optional)** likha hai.

**Order yahi rakho:** Part 1 → 2 → 3 → 4 → 5 → 6. Part 7–9 baad mein, jab zaroorat ho.

| Part | Kya | Zaroori? |
|---|---|---|
| 1 | Computer pe tools install | Haan |
| 2 | GitHub se latest code | Haan |
| 3 | Supabase project + database | Cloud chahiye toh haan (do phone, team, online features) |
| 4 | `.env` file | Cloud ke saath haan |
| 5 | GitHub Pages (client pages) | Agreement / status link ke liye |
| 6 | APK build + phone pe update | Haan |
| 7 | Razorpay | Optional (UPI bina iske chalta hai) |
| 8 | Push notifications + cron | Optional, Autopilot / Date Hold ke liye chahiye |
| 9 | WhatsApp auto-send | Optional (Pro) |

> **3 rules jo kabhi mat todna**
> 1. `service_role` key, Razorpay Key Secret, WhatsApp token, `PAYMENT_SECRETS_KEY`, `CRON_SECRET` — yeh **kabhi**
>    `.env` mein, app mein, GitHub pe ya WhatsApp pe nahi jaate. Sirf Supabase dashboard ke "Secrets" mein.
> 2. `.env` file kabhi commit nahi hoti (`.gitignore` mein already hai).
> 3. Phone pe purana app **uninstall mat karo** jab tak backup na ho.

---

## Part 1: Computer pe tools (ek baar, ~20 min)

Windows ya Mac dono chalega. Teen cheezein chahiye:

1. **Node.js (LTS)** — https://nodejs.org → bada green "LTS" button → install (Next, Next, Finish).
2. **Git** — https://git-scm.com/downloads → install (saare default options theek hain).
3. **Expo account** (free) — https://expo.dev/signup. APK yahi banata hai.

Check karo ki sab aa gaya. Terminal kholo (Windows: Start → "PowerShell"; Mac: "Terminal") aur chalao:

```bash
node -v
```

```bash
git -v
```

Dono version number dikhayein (jaise `v22.x` aur `git version 2.x`) toh sahi hai. Error aaye toh terminal band
karke dobara kholo (install ke baad naya terminal chahiye).

EAS (APK banane wala tool) install karo:

```bash
npm install -g eas-cli
```

```bash
eas login
```

Mac pe "permission denied" aaye toh pehle wale command ke aage `sudo ` lagao.

---

## Part 2: Latest code computer pe lao

Code GitHub pe hai: https://github.com/Ary211/shadidesk (branch `main`). Saare naye features (Autopilot, Date Hold,
Status link, Profit) wahan push ho chuke hain.

**Pehli baar (computer pe folder nahi hai):**

```bash
git clone https://github.com/Ary211/shadidesk.git
```

```bash
cd shadidesk
```

```bash
npm install
```

**Folder pehle se hai (purana code pada hai):**

```bash
cd shadidesk
```

```bash
git pull
```

```bash
npm install
```

`git pull` bole "local changes would be overwritten" → tumne koi file badli hai. Woh file ka naam mujhe bhejo,
saath mein dekhenge. Kuch delete mat karna.

Kaam ka hai ya nahi, test karo (optional, 1-2 min):

```bash
npm test
```

---

## Part 3: Supabase (cloud database) — ek baar

Supabase = tumhara online database. Iske bina app phone pe akela chalta hai; iske saath do phone, team login,
client links, Razorpay sab chalte hain.

### 3.1 Project banao (agar pehle se hai toh 3.3 pe jao)

1. https://supabase.com → Sign in (GitHub se ho jaata hai) → **New project**.
2. Name: `bayana`. **Database password**: strong rakho aur kahin safe likh lo. Region: **South Asia (Mumbai)**.
   Plan: Free → **Create**. 2 minute lagte hain.

### 3.2 Login settings

1. **Authentication → Sign In / Providers → Email**: **Confirm email** ON rehne do.
2. **Authentication → URL Configuration**:
   - **Site URL**: `shaadidesk://auth`
   - **Redirect URLs** → Add: `shaadidesk://**`

   (App ka andar ka naam abhi bhi `shaadidesk` hai, isliye email wala verify link seedha app kholta hai.)

### 3.3 Database tables banao (migrations)

`supabase/migrations/` folder mein 11 files hain. Inhe **naam ke order mein, har file ek hi baar** chalana hai.

**Pehle check karo kaun si already chal chuki hain** (purana project hai toh zaroor karo). Dashboard → **SQL
Editor** → **New query** → yeh paste → **Run**:

```sql
select m, ok from (values
  ('01_core',            to_regclass('public.studios') is not null),
  ('02_muhurat',         to_regclass('public.muhurat_dates') is not null),
  ('03_payments',        to_regclass('public.payments') is not null),
  ('04_booking_pass',    to_regclass('public.booking_passes') is not null),
  ('05_invoice_quotes',  to_regclass('public.quotes') is not null),
  ('06_payouts',         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'event_crew' and column_name = 'rate')),
  ('07_plans_crew',      to_regclass('public.plans') is not null),
  ('08_autopilot',       to_regclass('public.autopilot_tasks') is not null),
  ('09_date_hold',       to_regclass('public.date_holds') is not null),
  ('10_status_link',     to_regclass('public.status_links') is not null),
  ('11_profit',          exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'packages' and column_name = 'crew_count'))
) t(m, ok);
```

Jo line `false` dikhaye, sirf woh files chalani hain (pehli `false` se aage, order mein).

**Chalane ka tareeka (SQL Editor, kuch install nahi karna):**

1. Computer pe `shadidesk/supabase/migrations/` folder kholo.
2. Pehli `false` wali file Notepad / TextEdit mein kholo → sab select (Ctrl+A) → copy.
3. SQL Editor → **New query** → paste → **Run**. Neeche "Success. No rows returned" aana chahiye.
4. Agli file, same tareeka. Order mat todna (`…09` ke baad `…10`, phir `…11`).

Error aaye:
- `already exists` → woh file pehle chal chuki thi. Ruko, check query dobara chalao, aage wali se shuru karo.
- Kuch aur → wahin ruko, error ka screenshot mujhe bhejo. Aage ki file mat chalana.

Purana data safe hai: yeh files sirf naye tables / columns jodti hain, kuch delete nahi karti.

> `supabase/legacy/` folder ki file **mat** chalana — woh purana ShaadiDesk schema hai, sirf reference ke liye.

### 3.4 Security check (5 min, karna chahiye)

SQL Editor mein `supabase/tests/rls_test.sql` paste → Run. Aakhri line: **ALL RLS TESTS PASSED**. Yeh test
users banake sab rollback kar deta hai, kuch bachta nahi. Baaki `supabase/tests/*.sql` bhi isi tarah chal sakte
hain (`local_stub.sql` chhod ke — woh sirf computer wale test ke liye hai).

### 3.5 Khud ko admin banao

Pehle app mein sign up karo (Part 6 ke baad). Phir SQL Editor (apna email daalo):

```sql
insert into public.app_admins (user_id)
select id from auth.users where email = 'tumhara@email.com'
on conflict (user_id) do nothing;
```

Ab app → More → **Admin** dikhega (plans, muhurat dates, freelancers).

### 3.6 Supabase CLI (Part 7–9 ke liye, Edge Functions deploy karne ko)

Edge Functions = server pe chalne wale chhote programs (Razorpay link, WhatsApp, push). Inhe computer se deploy
karte hain. `shadidesk` folder mein:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <project-ref>
```

`<project-ref>` = dashboard URL mein `/project/` ke baad wala code (jaise `abcdxyzqwerty`). Database password
poochega (3.1 wala).

> Migrations ke liye `npx supabase db push` **mat** chalana agar tumne pehle SQL Editor use kiya hai — CLI ko
> pata nahi ki kya chal chuka hai aur woh sab dobara chalane ki koshish karega. Ek tareeka pakdo: SQL Editor.

---

## Part 4: `.env` file (app ko cloud ka pata dena)

1. Supabase → **Project Settings → API** (ya "Data API" / "API Keys"): **Project URL** aur **anon public** key copy.
2. `shadidesk` folder mein `.env.example` ki copy banao, naam `.env` rakho. Bharo:

```
EXPO_PUBLIC_SUPABASE_URL=https://abcdxyzqwerty.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...(anon key)
EXPO_PUBLIC_CONTRACT_PAGE_URL=https://ary211.github.io/shadidesk/accept.html
```

- **anon** key public hone ke liye bani hai (RLS data bachata hai). **service_role** key yahan kabhi nahi.
- `.env` badla → APK dobara build karna padta hai (Part 6). `.env` EAS build mein jaata hai, GitHub pe nahi.

---

## Part 5: GitHub Pages (client ke liye 2 web pages)

Client agreement accept page (`accept.html`) aur "photos kahan tak pahunche" page (`status.html`) — dono free
GitHub Pages pe chalte hain.

1. https://github.com/Ary211/shadidesk → **Settings → Pages**.
2. Source: **Deploy from a branch** → Branch **main**, folder **/docs** → **Save**.
3. 2-3 minute baad yeh khulna chahiye: https://ary211.github.io/shadidesk/status.html → "This link is
   incomplete" dikhe toh sahi hai (bina link ke aisa hi dikhta hai).

Pehle se on hai toh kuch nahi karna — `git push` hote hi naya page live.

---

## Part 6: APK banao aur phone pe update karo

### 6.1 Purane app ka backup (sabse pehle!)

Phone pe purana app → **More → Settings → Backup → "Create & share backup file"** → apne WhatsApp / Drive pe
bhej do.

### 6.2 EAS project link (ek baar)

`app.json` mein abhi `projectId` nahi hai. `shadidesk` folder mein:

```bash
eas init
```

- Pooche "existing project" → **wahi project chuno jisse purana APK bana tha** (same Expo account). Signing key
  usi project ke saath EAS pe saved hai; dusra project = dusri key = purane app pe update nahi hoga.
- Yeh `app.json` mein `extra.eas.projectId` likhta hai. Phir commit karo:

```bash
git add app.json
```

```bash
git commit -m "EAS project id"
```

```bash
git push
```

### 6.3 Version badhao

`app.json` kholo:
- `"versionCode": 1` → `"versionCode": 2` (har naye APK pe +1: 3, 4, 5…)
- `"version": "1.0.0"` → `"1.1.0"` (sirf dikhane ke liye)

Chhota versionCode = Android update mana kar deta hai. Isliye har baar badhao.

### 6.4 Build

```bash
eas build --platform android --profile preview
```

Pehli baar keystore ka pooche ("Generate a new Android Keystore?") → sirf tab **Yes** jab yeh is project ka
pehla build ho. Purana APK isi project se bana tha toh woh poochega hi nahi (key already hai).

10-20 minute → link + QR milega.

### 6.5 Phone pe install

Phone pe link kholo → APK download → **Install / Update**. Pehli baar "unknown sources" allow karna padega.

- Purane app ke upar install hoga, data safe. Pehli baar khulne pe app apna database khud naye format mein le
  jaata hai.
- **"App not installed" / "package conflicts"** aaye → signing key alag hai (dusra account/project). Tab: backup
  pakka hai? → purana app uninstall → naya install → More → Settings → **Restore from backup file** (ya cloud
  login karo, data cloud pe tha toh wahin se aa jayega).

### 6.6 Cloud login

App → sign up (email + password) → email mein link → **isi phone pe** tap karo → app mein login. Studio banao.
Phone pe purana local data hai toh app poochega "Upload old data?" → haan karo, sab cloud pe chala jayega.

Doosre phone pe: same APK install → same email se login (ya owner Team se invite kare).

---

## Part 7: Razorpay (optional)

**Bina Razorpay:** UPI link (tumhari UPI ID) se paisa aata hai, office "paid" mark karta hai. Kaafi studios
ke liye yahi kaafi hai.

**Razorpay ke saath:** client ko link jaata hai, payment hote hi app mein apne aap "paid" + receipt. Paisa
**seedha studio ke apne Razorpay account** mein jaata hai.

### 7.1 Server side (ek baar, tum karoge)

1. Ek encryption key banao. Terminal mein (Windows pe Git Bash mein chalega, jo Git ke saath aata hai):

   ```bash
   openssl rand -base64 32
   ```

   Jo output aaye, usko Supabase → **Edge Functions → Secrets** → Add: name `PAYMENT_SECRETS_KEY`, value woh
   output. Kahin aur mat rakhna. **Isko baad mein kabhi mat badalna** — badla toh har studio ko Razorpay dobara
   connect karna padega.
2. Functions deploy karo (`shadidesk` folder mein, Part 3.6 ke baad):

   ```bash
   npx supabase functions deploy create-payment-link
   ```

   ```bash
   npx supabase functions deploy razorpay-connect
   ```

   ```bash
   npx supabase functions deploy razorpay-webhook --no-verify-jwt
   ```

   ```bash
   npx supabase functions deploy hold-link
   ```

   Docker ke baare mein error aaye toh har command ke end mein ` --use-api` jod ke dobara chalao.

### 7.2 Razorpay account (har studio, ek baar)

1. https://razorpay.com → sign up → KYC poora karo (PAN, bank account, business details). Bina KYC sirf **Test
   mode** chalta hai.
2. Razorpay Dashboard → **Account & Settings → API Keys** → **Generate Key**. Key ID (`rzp_live_…` ya
   `rzp_test_…`) aur Key Secret copy karo. Secret sirf ek baar dikhta hai.
3. Ek **webhook secret** khud socho (koi bhi lamba random text, jaise 20+ letters/numbers). Isko yaad rakhna
   nahi padta, bas do jagah ek jaisa daalna hai.
4. Bayana app → More → **Settings → Payments → Connect Razorpay** → Key ID + Key Secret + webhook secret →
   Connect. App secret ko encrypt karke server pe rakhta hai; phone pe wapas kabhi nahi aata.
5. Usi card mein **Copy webhook URL**. Razorpay → **Account & Settings → Webhooks → Add New Webhook**:
   - URL: jo copy kiya
   - Secret: step 3 wala same
   - Events: ✅ `payment_link.paid` aur ✅ `payment.captured`
   - Save.

**Pehle test mode mein try karo:** `rzp_test_` keys se connect → app mein TEST MODE badge → apne aap ko ₹1 ka
link bhejo → Razorpay test card se pay → app mein paid dikhe. Sab theek → live keys se dobara connect.

---

## Part 8: Push notifications + cron (optional, Autopilot / Date Hold ke liye)

Iske bina bhi app chalta hai (updates app ke andar dikhte hain). Iske saath phone pe notification aata hai, aur
server khud time pe kaam karta hai (reminder banana, expired hold chhodna).

1. **Firebase (Android push):** https://console.firebase.google.com → Add project → Project settings →
   **Service accounts** → **Generate new private key** → JSON file download. **Is file ko GitHub pe mat daalna.**

   ```bash
   eas credentials
   ```

   Android → production → **Google Service Account** → *Push Notifications (FCM V1)* → woh JSON upload.
2. **Cron secret:**

   ```bash
   openssl rand -hex 24
   ```

   Supabase → Edge Functions → Secrets → `CRON_SECRET` = woh output.
3. Deploy:

   ```bash
   npx supabase functions deploy push-dispatch --no-verify-jwt
   ```

   ```bash
   npx supabase functions deploy autopilot-run --no-verify-jwt
   ```

4. Supabase → **Database → Extensions** → `pg_cron` aur `pg_net` ON.
5. SQL Editor → yeh teen chalao (`<project-ref>` aur `<CRON_SECRET>` apne daalo):

   ```sql
   select cron.schedule('bayana-push', '* * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/push-dispatch',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
       body := '{}'::jsonb)
   $$);
   ```

   ```sql
   select cron.schedule('bayana-autopilot', '*/15 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/autopilot-run',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
       body := '{}'::jsonb)
   $$);
   ```

   ```sql
   select cron.schedule('bayana-holds', '*/5 * * * *', $$ select public.release_expired_holds() $$);
   ```

6. Check: `select * from cron.job_run_details order by start_time desc limit 5;` → status `succeeded`.

---

## Part 9: WhatsApp auto-send (optional, Pro)

Default (free) mode mein Autopilot tumhe notification + "Bhejna hai" card deta hai, ek tap pe WhatsApp message
ready. Wahi kaafi hai shuru mein.

Poora automatic (tumhare tap ke bina) chahiye toh studio ka apna **WhatsApp Business Platform** number lagta hai —
Meta account, template approval, per-message charge Meta ka. Steps lambe hain:
`supabase/README.md` → section 7, "Mode B". Pehle Part 8 poora karo, phir:

```bash
npx supabase functions deploy whatsapp-connect
```

```bash
npx supabase functions deploy whatsapp-webhook --no-verify-jwt
```

---

## Kuch gadbad? Yahan dekho

| Problem | Matlab / fix |
|---|---|
| "App not installed" | Signing key alag. Backup → uninstall → install → restore (6.5) |
| Login email ka link browser mein khulta hai, app nahi | 3.2 wale Redirect URLs check karo; link usi phone pe kholo jisme app hai |
| Cloud sync "error" | Supabase project paused? (Free project 7 din use na ho toh pause) → dashboard → Resume |
| Razorpay link nahi banta | 7.1 functions deploy hue? `PAYMENT_SECRETS_KEY` secret hai? App → Payments card kya bolta hai? |
| Payment hua par app mein paid nahi | Razorpay webhook: URL, secret aur dono events check. Supabase → Edge Functions → razorpay-webhook → Logs |
| Status link "not active" | Link off/naya bana diya gaya. Booking → Client status link → share again |
| `.env` badla par app mein asar nahi | APK dobara build karo (6.3 → 6.4) |

Abhi tak jo **test nahi hua** (imaandari se): asli Razorpay aur asli Meta/WhatsApp APIs ke saath end-to-end.
Isliye Part 7 pehle **test mode** mein karna.
