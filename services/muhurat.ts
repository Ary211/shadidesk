/**
 * Muhurat cloud calls. Central dates and city demand are read-only for studios; the admin calls
 * are checked by RLS (public.is_app_admin()) on the server, the app only hides the screen.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { getMeta, setMeta } from '@/db/repo';
import { addDays, isValidYMD, todayYMD } from '@/lib/dates';
import { type AdminRow, isRegion, type Region } from '@/lib/muhurat';
import type { YMD } from '@/lib/types';
import { supabase } from './supabase';

export class MuhuratError extends Error {}
const fail = (e: unknown): never => {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  throw new MuhuratError(/row-level security|permission/i.test(m) ? 'Only Bayana admins can change central dates.' : 'Could not reach the server. Try again.');
};

const REFRESH_MS = 12 * 3600_000;

/** Download the region's central dates (last 30 days onwards) into muhurat_central. */
export async function fetchCentral(db: SQLiteDatabase, region: Region): Promise<number> {
  const { data, error } = await supabase()
    .from('muhurat_dates')
    .select('date')
    .eq('region', region)
    .gte('date', addDays(todayYMD(), -30))
    .order('date')
    .limit(2000);
  if (error) fail(error);
  const dates = (data ?? []).map((r: { date: unknown }) => String(r.date)).filter(isValidYMD);
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM muhurat_central WHERE region = ?', region);
    for (const d of dates) await db.runAsync('INSERT OR IGNORE INTO muhurat_central (date, region) VALUES (?, ?)', d, region);
  });
  return dates.length;
}

/** Busy dates in my city (3+ studios) for the next year. Only dates come back, never who. */
export async function fetchCityDemand(db: SQLiteDatabase, studioId: string): Promise<YMD[]> {
  const from = todayYMD();
  const { data, error } = await supabase().rpc('city_demand', { sid: studioId, from_date: from, to_date: addDays(from, 365) });
  if (error) fail(error);
  const dates = (Array.isArray(data) ? data : []).map((r: { date?: unknown }) => String(r?.date ?? '')).filter(isValidYMD);
  await setMeta(db, 'city_demand', JSON.stringify(dates));
  return dates;
}

export async function cachedCityDemand(db: SQLiteDatabase): Promise<YMD[]> {
  try {
    const v = JSON.parse((await getMeta(db, 'city_demand')) ?? '[]');
    return Array.isArray(v) ? v.filter(isValidYMD) : [];
  } catch {
    return [];
  }
}

/**
 * After a good sync: refresh central dates + city demand at most every 12 h (or now if the region changed).
 * Returns true when something was downloaded (the caller reloads the store).
 */
export async function refreshMuhurat(db: SQLiteDatabase, studioId: string, region: string, force = false): Promise<boolean> {
  const r = isRegion(region) ? region : '';
  const last = Number((await getMeta(db, 'muhurat_fetched_at')) ?? 0);
  const lastRegion = (await getMeta(db, 'muhurat_region')) ?? '';
  if (!force && lastRegion === r && Date.now() - last < REFRESH_MS) return false;
  await setMeta(db, 'muhurat_region', r);
  if (r) await fetchCentral(db, r);
  await fetchCityDemand(db, studioId).catch(() => []); // nice-to-have
  await setMeta(db, 'muhurat_fetched_at', String(Date.now()));
  return true;
}

/* ---------- admin ---------- */

export async function isAppAdmin(): Promise<boolean> {
  const { data, error } = await supabase().rpc('is_app_admin');
  return !error && data === true;
}

export interface CentralRow {
  id: string;
  date: YMD;
  region: Region;
  source: string;
}

export async function listCentral(region: Region, year: number): Promise<CentralRow[]> {
  const { data, error } = await supabase()
    .from('muhurat_dates')
    .select('id, date, region, source')
    .eq('region', region)
    .eq('year', year)
    .order('date');
  if (error) fail(error);
  return (data ?? []) as CentralRow[];
}

/** Insert or update (same date + region keeps one row). */
export async function saveCentral(rows: AdminRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase()
      .from('muhurat_dates')
      .upsert(rows.slice(i, i + 200), { onConflict: 'date,region' });
    if (error) fail(error);
  }
}

export async function deleteCentral(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase().from('muhurat_dates').delete().in('id', ids);
  if (error) fail(error);
}
