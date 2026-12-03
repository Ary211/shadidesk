import * as Crypto from 'expo-crypto';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { todayYMD } from '@/lib/dates';
import { buildSampleData } from '@/lib/sample';
import type { Data } from '@/lib/types';
import { loadAll, replaceAll } from './repo';
import { migrate } from './schema';

export const newId = () => Crypto.randomUUID();

let dbPromise: Promise<SQLiteDatabase> | null = null;

/** One shared DB connection for the whole app, migrated before first use. */
export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await openDatabaseAsync('shaadidesk.db');
      await migrate(db);
      return db;
    })();
    dbPromise.catch(() => {
      dbPromise = null; // let the next call retry
    });
  }
  return dbPromise;
}

/** Load all data; on the very first launch (no settings row yet) seed the sample data. */
export async function bootstrap(): Promise<Data> {
  const db = await getDb();
  const existing = await loadAll(db);
  if (existing) return existing;
  await replaceAll(db, buildSampleData(todayYMD(), newId));
  const seeded = await loadAll(db);
  if (!seeded) throw new Error('Sample data save nahi hua');
  return seeded;
}
