/** A fake cloud that behaves like supabase/schema.sql: per-table rows, server clock, last-write-wins. */
import type { Remote } from '../sync';
import { type RowData, TABLES, type TableName } from '../tables';

export function memoryRemote(): Remote & { rows: Map<string, Map<string, RowData>>; failNext?: boolean } {
  const rows = new Map<string, Map<string, RowData>>();
  let clock = Date.parse('2026-12-03T00:00:00.000Z');
  const tick = () => new Date(++clock).toISOString();
  const r: Remote & { rows: typeof rows; failNext?: boolean } = {
    rows,
    async push(table, list) {
      if (r.failNext) {
        r.failNext = false;
        throw new Error('network down');
      }
      const t = rows.get(table) ?? new Map<string, RowData>();
      rows.set(table, t);
      for (const row of list) {
        const key = TABLES[table].pk.map((k) => String(row[k])).join('|');
        const old = t.get(key);
        if (old && String(row.updated_at) <= String(old.updated_at)) continue; // LWW trigger
        t.set(key, { ...row, owner_id: 'u1', server_updated_at: tick() });
      }
    },
    async pull(table: TableName, since, limit) {
      return [...(rows.get(table)?.values() ?? [])]
        .filter((x) => since === null || String(x.server_updated_at) > since)
        .sort((a, b) => String(a.server_updated_at).localeCompare(String(b.server_updated_at)))
        .slice(0, limit);
    },
    async hasData() {
      return (rows.get('settings')?.size ?? 0) > 0;
    },
  };
  return r;
}
