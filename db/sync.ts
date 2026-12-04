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

/** Settings first, then parents before children (foreign keys). */
export const SYNC_TABLES: readonly TableName[] = ['settings', ...DATA_TABLES];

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
const META_USER = 'sync_user';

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

export async function pushChanges(db: SQLiteDatabase, remote: Remote): Promise<number> {
  const since = await getMeta(db, META_PUSH);
  let maxSeen = since ?? '';
  let count = 0;
  for (const table of SYNC_TABLES) {
    const rows = since
      ? await db.getAllAsync<RowData>(`SELECT * FROM ${table} WHERE updated_at > ? ORDER BY updated_at`, since)
      : await db.getAllAsync<RowData>(`SELECT * FROM ${table} ORDER BY updated_at`);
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

/** Erase every local row (no soft delete: nothing here should ever sync). Used when sample data makes way for cloud data. */
export async function wipeLocal(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const t of [...DATA_TABLES].reverse()) await db.runAsync(`DELETE FROM ${t}`);
    await db.runAsync('DELETE FROM settings');
    await db.runAsync("DELETE FROM app_meta WHERE key LIKE 'sync_%'");
  });
}

export async function resetSyncState(db: SQLiteDatabase): Promise<void> {
  await db.runAsync("DELETE FROM app_meta WHERE key LIKE 'sync_%'");
}

export type FirstSyncPlan = 'keep-sample' | 'replace-sample' | 'merge';

/**
 * What to do the first time this phone syncs with an account.
 *  - Sample data never goes to the cloud.
 *  - Phone has sample + cloud has data -> drop the sample, download the cloud data.
 *  - Phone has sample + cloud empty    -> keep the sample locally, sync nothing yet.
 *  - Phone has real data               -> merge both ways.
 */
export function planFirstSync(isSample: boolean, cloudHasData: boolean): FirstSyncPlan {
  if (!isSample) return 'merge';
  return cloudHasData ? 'replace-sample' : 'keep-sample';
}

export async function prepareForUser(db: SQLiteDatabase, userId: string): Promise<void> {
  const prev = await getMeta(db, META_USER);
  if (prev !== userId) {
    // New account on this phone: start the cursors over so everything is exchanged once.
    await resetSyncState(db);
    await setMeta(db, META_USER, userId);
  }
}
