# ShaadiDesk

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
