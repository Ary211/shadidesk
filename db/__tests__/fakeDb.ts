/**
 * Test-only stand-in for expo-sqlite's SQLiteDatabase, backed by Node's built-in SQLite.
 * Implements just the methods db/ uses, so the real SQL in schema.ts and repo.ts is exercised.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

type P = unknown[];
const flat = (params: P): P => (params.length === 1 && Array.isArray(params[0]) ? (params[0] as P) : params);
const norm = (row: unknown) => (row == null ? null : { ...(row as object) });

export function fakeDb(): SQLiteDatabase {
  const d = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql: string) => d.exec(sql),
    runAsync: async (sql: string, ...params: P) => {
      const r = d.prepare(sql).run(...(flat(params) as never[]));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    getFirstAsync: async (sql: string, ...params: P) => norm(d.prepare(sql).get(...(flat(params) as never[]))),
    getAllAsync: async (sql: string, ...params: P) =>
      d
        .prepare(sql)
        .all(...(flat(params) as never[]))
        .map(norm),
    withTransactionAsync: async (task: () => Promise<void>) => {
      d.exec('BEGIN');
      try {
        await task();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
    withExclusiveTransactionAsync: async (task: (txn: unknown) => Promise<void>) => db.withTransactionAsync(() => task(db)),
  };
  return db as unknown as SQLiteDatabase;
}
