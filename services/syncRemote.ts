/**
 * The cloud side of sync for one studio: upserts add studio_id, pulls read by server_updated_at.
 * Row Level Security on the server decides what this login may read/write; this file adds nothing to that.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { conflictCols, remoteTable, type Remote } from '@/db/sync';
import type { RowData, TableName } from '@/db/tables';
import { supabase } from './supabase';

/** Server-only columns (studio_id, server_updated_at) are dropped by db/sync when rows come down. */
export function studioRemote(studioId: string): Remote {
  const sb = supabase();
  return {
    async push(table: TableName, rows: RowData[]) {
      if (!rows.length) return;
      const { error } = await withTimeout((signal) =>
        sb
          .from(remoteTable(table))
          .upsert(
            rows.map((r) => ({ ...r, studio_id: studioId })),
            { onConflict: conflictCols(table) },
          )
          .abortSignal(signal),
      );
      if (error) throw new SyncError(error.message, table);
    },
    async pull(table: TableName, since: string | null, limit: number) {
      let q = sb
        .from(remoteTable(table))
        .select('*')
        .eq('studio_id', studioId)
        .order('server_updated_at', { ascending: true })
        .limit(limit)
        .retry(false); // our own loop retries; don't sit on a dead connection
      if (since) q = q.gt('server_updated_at', since);
      const { data, error } = await withTimeout((signal) => q.abortSignal(signal));
      if (error) throw new SyncError(error.message, table);
      return (data ?? []) as RowData[];
    },
    async hasData() {
      const { count, error } = await sb.from('bookings').select('id', { count: 'exact', head: true }).eq('studio_id', studioId);
      if (error) throw new SyncError(error.message, 'bookings');
      return (count ?? 0) > 0;
    },
  };
}

const TIMEOUT_MS = 30_000;

/** A slow or dead network fails after 30 s (as "offline") instead of leaving "Syncing…" up forever. */
async function withTimeout<T>(run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    return await run(ctl.signal);
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('network timeout');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly table: string,
  ) {
    super(message);
  }
}

/** Tables that change live on other phones (spec: bookings, events, milestones, payments, leads, referrals). */
export const LIVE_TABLES = ['bookings', 'events', 'milestones', 'payments', 'leads', 'quotes'];

/** Calls `onChange` whenever another phone changes one of the studio's live tables. Returns an unsubscribe. */
export function watchStudio(studioId: string, onChange: () => void, tables: string[] = LIVE_TABLES): () => void {
  const sb = supabase();
  let ch: RealtimeChannel = sb.channel(`studio-${studioId}`);
  for (const table of tables)
    ch = ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `studio_id=eq.${studioId}` }, onChange);
  ch.subscribe();
  return () => void sb.removeChannel(ch);
}

/** Is this failure "no internet" (wait and retry) rather than a real problem? */
export function isOfflineError(e: unknown): boolean {
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  return /network|fetch|timed? ?out|offline|socket|abort|connection/.test(m);
}
