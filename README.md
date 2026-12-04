# Bayana

_Booking se payment tak._ (Earlier called ShaadiDesk. The name lives in `src/config/brand.ts`.)

Booking aur paisa wasooli app for Indian wedding photographers. Expo (SDK 58) + React Native + TypeScript, offline-first on SQLite.

`prototype.html` is the original web prototype: the reference for features, sample data and copy.

## Phone pe chalao (Expo Go)

You need Node.js 20+ on your laptop, and the **Expo Go** app (latest, from Play Store) on your phone. Laptop and phone must be on the **same WiFi**.

```bash
git clone https://github.com/Ary211/shadidesk.git
cd shadidesk
npm install
npx expo start
```

Scan the QR code with Expo Go. If the phone can't connect (office/hotel WiFi often blocks it), try `npx expo start --tunnel`.

## Android APK banao (EAS)

One-time setup. You need a free Expo account (https://expo.dev/signup).

```bash
npm install -g eas-cli
eas login
eas init
```

`eas init` links the project to your Expo account (it adds a project id to `app.json`; commit that change).

Build an APK you can install directly on any Android phone:

```bash
eas build --platform android --profile preview
```

It builds in Expo's cloud (~10-20 min) and gives you a download link + QR code. Open it on the phone and install (allow "install from unknown sources" once).

For the Play Store later, use `--profile production` (makes an .aab bundle). Before every new release, increase `version` and `android.versionCode` in `app.json`.

## Cloud sync (Supabase) set karo

App bina cloud ke bhi poora chalta hai (data phone ki SQLite mein). Cloud sirf do phone / naya phone ke liye hai.

1. supabase.com pe free project banao.
2. **SQL Editor** → `supabase/schema.sql` paste karke **Run** (dobara chalana safe hai).
3. **Authentication → Email Templates → Magic Link**: body mein `{{ .Token }}` daalo, taaki email mein 6 digit code aaye (link nahi).
4. **Project Settings → API** se URL aur `anon` key lo. `.env.example` ko `.env` naam se copy karke bharo.
5. `npx expo start` dobara chalao. Studio → Cloud sync → email → code → Login.

Kaise kaam karta hai: har row pe `updated_at`; jo naya, wahi jeetega (last-write-wins). Server pe trigger yahi rule lagata hai, aur RLS se har account sirf apna data dekhta hai. Sample data kabhi cloud pe nahi jaata.

Dhyaan: free Supabase project 7 din bina use ke "pause" ho jaata hai — dashboard se resume karna padta hai.

## Team login aur online agreement (Phase 7)

Dono ke liye Cloud sync set hona chahiye (upar wala section). `supabase/schema.sql` dobara Run karo — naye tables/functions aa jayenge, purana data safe.

**Team (photographer) login**
1. Crew tab mein photographer add karo.
2. Studio → Team login → unka email + crew member chuno → "Access do".
3. Photographer app install karke Studio → Cloud sync → wahi email → code. Unhe sirf apne assigned events dikhenge (client, venue, time, shot list). Paisa, baaki bookings, leads — kuch nahi. Yeh server pe enforce hota hai, sirf app mein chhupaya nahi.

**Client se online agreement accept**
1. GitHub repo → Settings → Pages → Branch `main`, folder `/docs` → Save.
2. `.env` mein `EXPO_PUBLIC_CONTRACT_PAGE_URL=https://<github-username>.github.io/shadidesk/accept.html`.
3. Booking → Agreement → "Accept link WhatsApp pe". Client naam likh ke accept karega; agle sync mein app mein ✔ dikhega.
Bina cloud ke bhi: "PDF" bhejo aur "Haath se accept mark karo".

**Client status link (photos kahan tak pahunche)**
Upar wala GitHub Pages hi `status.html` bhi serve karta hai. Booking → "Client status link" → "Create + share link". Details: `supabase/README.md` section 9.

## Checks

```bash
npm test          # Jest: all calculation logic + real SQL against Node's SQLite
npm run typecheck # TypeScript
```

## Folders

| Folder | What |
|---|---|
| `app/` | Screens (Expo Router). `(tabs)/` = the 6 bottom tabs |
| `components/` | Reusable UI pieces |
| `lib/` | **Pure** logic (money, dates, milestones, clashes, muhurat pricing). No React, no DB. Fully tested |
| `db/` | SQLite schema, migrations, read/write |
| `store/` | Zustand state. Writes go to SQLite first, then the screen reloads from SQLite |
| `hooks/`, `constants/` | Theme, today's date, colours |

## Rules we follow

- Dates are local `YYYY-MM-DD` strings. Never `toISOString()` for a date (in IST it gives yesterday before 5:30 am).
- Money is whole rupees (integers), shown as `₹1,25,000`.
- Schema changes = append a new migration in `db/schema.ts`; never edit an old one.
- Every table has `updated_at` + `deleted_at` (soft delete) so cloud sync (Phase 6) can be added without a painful migration.
