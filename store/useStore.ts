/**
 * App state. SQLite is the source of truth: actions write to the DB first, then reload.
 * If a write fails, the screen keeps showing what is really saved (nothing "looks" saved that isn't).
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert } from 'react-native';
import { create } from 'zustand';
import { bootstrap, getDb, newId } from '@/db';
import { getMeta, loadAll, replaceAll } from '@/db/repo';
import { todayYMD } from '@/lib/dates';
import { buildSampleData, emptyData } from '@/lib/sample';
import type { Data } from '@/lib/types';

interface State {
  ready: boolean;
  error: string | null;
  data: Data;
  /** ISO timestamp of the last full data load (sample/reset/import). */
  loadedAt: string | null;
  init: () => Promise<void>;
  reload: () => Promise<void>;
  loadSample: () => Promise<void>;
  clearAll: () => Promise<void>;
  /** Run a DB write, then reload. Returns false (and shows an alert) if it failed. */
  run: (fn: (db: SQLiteDatabase) => Promise<void>) => Promise<boolean>;
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  error: null,
  data: emptyData(),
  loadedAt: null,

  init: async () => {
    try {
      const data = await bootstrap();
      const loadedAt = await getMeta(await getDb(), 'data_loaded_at');
      set({ data, loadedAt, ready: true, error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), ready: false });
    }
  },

  reload: async () => {
    const db = await getDb();
    const data = await loadAll(db);
    if (data) set({ data, loadedAt: await getMeta(db, 'data_loaded_at') });
  },

  loadSample: async () => {
    await replaceAll(await getDb(), buildSampleData(todayYMD(), newId));
    await get().reload();
  },

  /** "Sab khaali karo": wipe bookings, crew, leads. Keeps settings and muhurat dates. */
  clearAll: async () => {
    const { settings } = get().data;
    await replaceAll(await getDb(), emptyData({ ...settings, isSample: false }), { keepMuhurat: true });
    await get().reload();
  },

  run: async (fn) => {
    try {
      const db = await getDb();
      await fn(db);
      await get().reload();
      return true;
    } catch (e) {
      Alert.alert('Save nahi hua', e instanceof Error ? e.message : String(e));
      await get()
        .reload()
        .catch(() => undefined);
      return false;
    }
  },
}));
