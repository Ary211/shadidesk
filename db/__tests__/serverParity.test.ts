/**
 * The phone and the server must agree on columns, or sync silently drops data.
 * Reads every synced table's columns from a migrated local DB and from the SQL in supabase/migrations.
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { migrate } from '../schema';
import { remoteTable, SYNC_TABLES } from '../sync';
import { TABLES } from '../tables';
import { fakeDb } from './fakeDb';

function serverColumns(): Map<string, Set<string>> {
  const dir = join(__dirname, '../../supabase/migrations');
  const sql = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n');
  const out = new Map<string, Set<string>>();
  for (const m of sql.matchAll(/create table public\.(\w+) \(([\s\S]*?)\n\);/g)) {
    const cols = new Set<string>();
    for (const line of m[2]!.split('\n')) {
      const c = /^\s+("?\w+"?)\s+\w/.exec(line)?.[1]?.replace(/"/g, '');
      if (c && !['primary', 'unique', 'constraint', 'check', 'foreign'].includes(c)) cols.add(c);
    }
    out.set(m[1]!, cols);
  }
  for (const m of sql.matchAll(/alter table public\.(\w+) add column (?:if not exists )?(\w+)/g)) out.get(m[1]!)?.add(m[2]!);
  return out;
}

test('every synced phone column exists on the server table', async () => {
  const db = fakeDb();
  await migrate(db);
  const server = serverColumns();
  const missing: string[] = [];
  for (const t of SYNC_TABLES) {
    const remote = server.get(remoteTable(t));
    if (!remote) {
      missing.push(`table ${remoteTable(t)}`);
      continue;
    }
    const local = (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${TABLES[t].name})`)).map((c) => c.name);
    for (const c of local) if (!remote.has(c)) missing.push(`${remoteTable(t)}.${c}`);
    for (const c of ['studio_id', 'updated_at', 'server_updated_at']) if (!remote.has(c)) missing.push(`${remoteTable(t)}.${c}`);
  }
  expect(missing).toEqual([]);
});
