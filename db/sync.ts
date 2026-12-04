/**
 * Cloud sync engine. SQLite stays the app's real database (works offline); the cloud is a mirror
 * that lets a second phone (or a new phone) see the same data.
 *
 * How it works, in plain words:
 *  - PUSH: every local row whose updated_at is newer than the last push goes up.
 *  - PULL: every cloud row changed since our last pull (by the SERVER's clock) comes down.
 *  - CONFLICT: both sides keep the row with the later updated_at (last-write-wins).
 *    The server enforces it with a trigger; locally upsertRow(..., { onlyIfNewer }) does the same.
 *  - DELETES are rows with deleted_at set, so they sync like any other change.
 *
 * The engine only talks to a `Remote` interface, so tests use an in-memory fake and the app uses Supabase.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { getMeta, setMeta } from './repo';
import { DATA_TABLES, type RowData, TABLES, type TableName, upsertRow } from './tables';

/**
 * Settings first, then parents before children (foreign keys).
 * muhurat_dates stays on the phone: muhurat dates are central on the server (admins fill them, phase 6).
 */
export const SYNC_TABLES: readonly TableName[] = ['settings', ...DATA_TABLES.filter((t) => t !== 'muhurat_dates')];

/** Server table for a phone table (the phone's single settings row is the studio's studio_settings row). */
export const remoteTable = (t: TableName): string =>
  t === 'settings' ? 'studio_settings' : t === 'muhurat_overrides' ? 'studio_muhurat_overrides' : TABLES[t].name;

/** Upsert conflict target on the server: every synced row is keyed by studio first. */
export const conflictCols = (t: TableName): string => (t === 'settings' ? 'studio_id' : ['studio_id', ...TABLES[t].pk].join(','));

export interface Remote {
  /** Upsert rows (each has updated_at, and deleted_at for soft tables). Server keeps the newer one. */
  push(table: TableName, rows: RowData[]): Promise<void>;
  /** Rows changed after `since` (server time), oldest first, at most `limit`. Each row has server_updated_at. */
  pull(table: TableName, since: string | null, limit: number): Promise<RowData[]>;
  /** Does this account already have data in the cloud? */
  hasData(): Promise<boolean>;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
}

const PAGE = 500;
const META_PUSH = 'sync_push_at';
const metaPull = (t: TableName) => 'sync_pull_' + t;

const colCache = new WeakMap<object, Map<string, string[]>>();
async function columns(db: SQLiteDatabase, table: string): Promise<string[]> {
  let m = colCache.get(db);
  if (!m) colCache.set(db, (m = new Map()));
  const hit = m.get(table);
  if (hit) return hit;
  const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  const cols = info.map((c) => c.name);
  m.set(table, cols);
  return cols;
}

/** Remote rows carry extra columns (owner_id, server_updated_at); keep only what SQLite has. */
async function toLocal(db: SQLiteDatabase, table: TableName, r: RowData): Promise<RowData> {
  const out: RowData = {};
  for (const c of await columns(db, TABLES[table].name)) if (c !== 'updated_at' && c !== 'deleted_at' && c in r) out[c] = r[c] ?? null;
  return out;
}

/** Rows the server owns: pulled, never pushed back (online payments are written only by the Razorpay webhook). */
const PUSH_ONLY: Partial<Record<TableName, string>> = { payments: "source = 'manual'" };
const pushWhere = (t: TableName) => (PUSH_ONLY[t] ? ` AND ${PUSH_ONLY[t]}` : '');

export async function pushChanges(db: SQLiteDatabase, remote: Remote): Promise<number> {
  const since = await getMeta(db, META_PUSH);
  let maxSeen = since ?? '';
  let count = 0;
  for (const table of SYNC_TABLES) {
    const rows = since
      ? await db.getAllAsync<RowData>(`SELECT * FROM ${table} WHERE updated_at > ?${pushWhere(table)} ORDER BY updated_at`, since)
      : await db.getAllAsync<RowData>(`SELECT * FROM ${table} WHERE 1 = 1${pushWhere(table)} ORDER BY updated_at`);
    for (let i = 0; i < rows.length; i += PAGE) await remote.push(table, rows.slice(i, i + PAGE));
    for (const r of rows) if (String(r.updated_at) > maxSeen) maxSeen = String(r.updated_at);
    count += rows.length;
  }
  // Remember the newest timestamp we sent (not "now"): an edit made while pushing is picked up next time.
  if (maxSeen && maxSeen !== since) await setMeta(db, META_PUSH, maxSeen);
  return count;
}

export async function pullChanges(db: SQLiteDatabase, remote: Remote): Promise<number> {
  let count = 0;
  for (const table of SYNC_TABLES) {
    let since = await getMeta(db, metaPull(table));
    for (;;) {
      const rows = await remote.pull(table, since, PAGE);
      if (!rows.length) break;
      await db.withTransactionAsync(async () => {
        for (const r of rows) {
          const deletedAt = r.deleted_at == null ? null : String(r.deleted_at);
          await upsertRow(db, table, await toLocal(db, table, r), String(r.updated_at), { deletedAt, onlyIfNewer: true });
        }
        since = String(rows[rows.length - 1]!.server_updated_at);
        await setMeta(db, metaPull(table), since);
      });
      count += rows.length;
      if (rows.length < PAGE) break;
    }
  }
  return count;
}

/** Pull first (so we don't push stale rows over newer ones needlessly), then push. */
export async function syncOnce(db: SQLiteDatabase, remote: Remote): Promise<SyncResult> {
  const pulled = await pullChanges(db, remote);
  const pushed = await pushChanges(db, remote);
  return { pushed, pulled };
}

/** Erase every synced local row (no soft delete: nothing here should ever sync). Muhurat dates typed on this phone stay. */
export async function wipeLocal(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const t of [...SYNC_TABLES].reverse()) if (t !== 'settings') await db.runAsync(`DELETE FROM ${t}`);
    await db.runAsync('DELETE FROM settings');
    await db.runAsync("DELETE FROM app_meta WHERE key LIKE 'sync_%'");
  });
}

export async function resetSyncState(db: SQLiteDatabase): Promise<void> {
  const studio = await getMeta(db, META_STUDIO);
  await db.runAsync("DELETE FROM app_meta WHERE key LIKE 'sync_%'");
  if (studio) await setMeta(db, META_STUDIO, studio); // forgetting cursors must not forget whose data this is
}

/** Rows changed on this phone that the cloud doesn't have yet (the offline queue). */
export async function pendingCount(db: SQLiteDatabase): Promise<number> {
  const since = await getMeta(db, META_PUSH);
  let n = 0;
  for (const t of SYNC_TABLES) {
    const r = since
      ? await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE updated_at > ?${pushWhere(t)}`, since)
      : await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE 1 = 1${pushWhere(t)}`);
    n += Number(r?.n ?? 0);
  }
  return n;
}

/* ---------------- which studio this phone's data belongs to ---------------- */

const META_STUDIO = 'sync_studio';

export const boundStudio = (db: SQLiteDatabase) => getMeta(db, META_STUDIO);

/** Mark this phone's data as belonging to a studio; sync cursors start over so everything is exchanged once. */
export async function bindStudio(db: SQLiteDatabase, studioId: string): Promise<void> {
  await db.runAsync("DELETE FROM app_meta WHERE key LIKE 'sync_%'");
  await setMeta(db, META_STUDIO, studioId);
}

/** Does the phone hold real data (not the built-in sample, not empty)? */
export async function hasRealData(db: SQLiteDatabase): Promise<boolean> {
  const s = await db.getFirstAsync<{ is_sample: number }>('SELECT is_sample FROM settings WHERE id = 1');
  if (s?.is_sample) return false;
  for (const t of ['bookings', 'leads', 'crew', 'packages', 'expenses', 'lab_orders', 'contracts', 'quotes'] as const) {
    const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE deleted_at IS NULL`);
    if (Number(r?.n ?? 0) > 0) return true;
  }
  return false;
}

/**
 * Clear the phone for another studio's data. A settings row stays (with an old timestamp, so the studio's
 * settings win on the first pull) — without it the app would load sample data at next start.
 */
export async function clearForStudio(db: SQLiteDatabase, defaultSettings: RowData): Promise<void> {
  await wipeLocal(db);
  await upsertRow(db, 'settings', { ...defaultSettings, is_sample: 0 }, '1970-01-01T00:00:00.000Z');
}

/**
 * Deleted rows are kept as tombstones so other phones learn about the delete. A phone that never synced
 * has nobody to tell: drop them before its first upload instead of filling the cloud with dead rows.
 */
export async function dropTombstones(db: SQLiteDatabase): Promise<number> {
  let n = 0;
  await db.withTransactionAsync(async () => {
    for (const t of [...SYNC_TABLES].reverse()) {
      if (!TABLES[t].soft) continue;
      n += (await db.runAsync(`DELETE FROM ${TABLES[t].name} WHERE deleted_at IS NOT NULL`)).changes;
    }
  });
  return n;
}

export type StudioSyncPlan =
  /** Same studio as before: normal two-way sync. */
  | 'sync'
  /** Nothing worth keeping on the phone (empty or sample): clear it and download the studio. */
  | 'fresh'
  /** Old data on the phone and this studio never synced here: ask "Upload old data?". */
  | 'ask'
  /** Phone data belongs to another studio (it's in that studio's cloud): back up, clear, download this one. */
  | 'switch';

export function planStudioSync(bound: string | null, active: string, phoneHasRealData: boolean): StudioSyncPlan {
  if (bound === active) return 'sync';
  if (bound) return 'switch';
  return phoneHasRealData ? 'ask' : 'fresh';
}

/* ---------------- ids ---------------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown) => typeof v === 'string' && UUID.test(v);

/**
 * The server keys rows by uuid. Data from the old prototype or old backups can have ids like 'b1':
 * give those new uuids everywhere they appear (the row and every *_id column pointing at it), in one
 * transaction, before the first upload. The same old id always maps to the same new id.
 * Returns how many distinct ids changed.
 */
export async function normalizeIds(db: SQLiteDatabase, newId: () => string, now: string): Promise<number> {
  const map = new Map<string, string>();
  const plan: { table: string; cols: string[] }[] = [];
  for (const t of SYNC_TABLES) {
    if (t === 'settings') continue;
    const name = TABLES[t].name;
    const cols = (await columns(db, name)).filter((c) => c === 'id' || c.endsWith('_id'));
    if (cols.length) plan.push({ table: name, cols });
  }
  for (const { table, cols } of plan)
    for (const c of cols)
      for (const r of await db.getAllAsync<{ v: string }>(`SELECT DISTINCT ${c} AS v FROM ${table} WHERE ${c} IS NOT NULL AND ${c} <> ''`))
        if (!isUuid(r.v) && !map.has(r.v)) map.set(r.v, newId());
  if (!map.size) return 0;
  await db.execAsync('PRAGMA foreign_keys = OFF');
  try {
    await db.withTransactionAsync(async () => {
      for (const [from, to] of map)
        for (const { table, cols } of plan)
          for (const c of cols) await db.runAsync(`UPDATE ${table} SET ${c} = ?, updated_at = ? WHERE ${c} = ?`, to, now, from);
    });
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON');
  }
  return map.size;
}
