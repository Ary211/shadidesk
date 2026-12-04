/**
 * Cloud sync for the active studio (owner / manager only: crew and editors have no table access and
 * use their own screens). SQLite stays the app's database; the cloud is the shared copy.
 *
 * When it runs: on start, when the app comes back to the foreground, ~3 s after a local change,
 * when another phone changes something (realtime), and every minute while offline or failing.
 * Offline writes simply wait in SQLite (rows newer than the last push) and go up on the next run.
 */
import { AppState, type NativeEventSubscription } from 'react-native';
import { create } from 'zustand';
import { getDb, newId } from '@/db';
import { getMeta, loadAll } from '@/db/repo';
import {
  bindStudio,
  boundStudio,
  clearForStudio,
  dropTombstones,
  hasRealData,
  normalizeIds,
  pendingCount,
  planStudioSync,
  resetSyncState,
  syncOnce,
} from '@/db/sync';
import { TABLES } from '@/db/tables';
import { isOffice } from '@/lib/auth';
import { emptyData } from '@/lib/sample';
import { FEATURES } from '@/src/config/features';
import { cachedCityDemand, refreshMuhurat } from '@/services/muhurat';
import { isOfflineError, SyncError, studioRemote, watchStudio } from '@/services/syncRemote';
import { saveSafetyCopy } from '@/utils/backupIO';
import { useAuth } from './useAuth';
import { useMuhurat } from './useMuhurat';
import { useStore } from './useStore';

export type SyncStatus = 'off' | 'synced' | 'syncing' | 'offline' | 'error';

interface SyncState {
  status: SyncStatus;
  /** Changes on this phone not in the cloud yet. */
  pending: number;
  lastSync: string | null;
  /** Short English reason when status is 'error' (no personal data). */
  message: string;
  /** First login with old data on this phone: waiting for "Upload old data?" */
  askUpload: boolean;
  /** Name of the safety copy saved before the phone was cleared (shown once). */
  safetyCopy: string | null;
  start: () => void;
  stop: () => void;
  syncNow: () => Promise<void>;
  answerUpload: (upload: boolean) => Promise<void>;
  fullResync: () => Promise<void>;
}

let debounce: ReturnType<typeof setTimeout> | null = null;
let retry: ReturnType<typeof setInterval> | null = null;
let appState: NativeEventSubscription | null = null;
let unwatch: (() => void) | null = null;
let unsubStore: (() => void) | null = null;
let quiet = false; // true while the store reloads because of a pull (that's not a local change)
let running: Promise<void> | null = null;
let again = false;

/** The studio this phone syncs with right now, or null (logged out, local mode, crew/editor). */
function activeStudio(): string | null {
  const a = useAuth.getState();
  return a.status === 'signedIn' && a.studio && isOffice(a.studio.role) ? a.studio.id : null;
}

function schedule(ms: number) {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => void useSync.getState().syncNow(), ms);
}

const defaultSettingsRow = () => TABLES.settings.toRow({ ...emptyData().settings, isSample: false });

function explain(e: unknown): string {
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  const where = e instanceof SyncError ? ` (${e.table.replace(/_/g, ' ')})` : '';
  if (m.includes('row-level security') || m.includes('permission denied') || m.includes('jwt'))
    return `Not allowed for your login${where}. Log out and in again.`;
  return `Could not sync${where}. Will retry.`;
}

async function reloadQuietly() {
  quiet = true;
  try {
    await useStore.getState().reload();
  } finally {
    quiet = false;
  }
}

export const useSync = create<SyncState>((set, get) => ({
  status: 'off',
  pending: 0,
  lastSync: null,
  message: '',
  askUpload: false,
  safetyCopy: null,

  start: () => {
    get().stop();
    const studio = activeStudio();
    if (!studio) return;
    appState = AppState.addEventListener('change', (s) => s === 'active' && void get().syncNow());
    unsubStore = useStore.subscribe((st, prev) => {
      if (st.data === prev.data || quiet) return;
      set({ pending: get().pending + 1 });
      schedule(3000);
    });
    try {
      unwatch = watchStudio(studio, () => schedule(1500));
    } catch {
      unwatch = null; // realtime is a nice-to-have; the timer and foreground sync still run
    }
    retry = setInterval(() => {
      const s = get().status;
      if (s === 'offline' || s === 'error' || get().pending > 0) void get().syncNow();
    }, 60_000);
    void useMuhurat.getState().loadCached();
    void useMuhurat.getState().checkAdmin();
    void (async () => {
      const db = await getDb();
      set({ lastSync: await getMeta(db, 'sync_last_ok'), pending: await pendingCount(db) });
      await get().syncNow();
    })();
  },

  stop: () => {
    if (debounce) clearTimeout(debounce);
    if (retry) clearInterval(retry);
    appState?.remove();
    unwatch?.();
    unsubStore?.();
    debounce = retry = null;
    appState = null;
    unwatch = unsubStore = null;
    set({ status: 'off', askUpload: false });
  },

  syncNow: async () => {
    // One run at a time; a request during a run triggers one more run after it.
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await runOnce();
      } while (again);
    })().finally(() => (running = null));
    return running;

    async function runOnce() {
      const studio = activeStudio();
      if (!studio || get().askUpload) return;
      set({ status: 'syncing' });
      try {
        const db = await getDb();
        const plan = planStudioSync(await boundStudio(db), studio, await hasRealData(db));
        if (plan === 'ask') {
          set({ askUpload: true, status: 'off' });
          return;
        }
        if (plan === 'fresh' || plan === 'switch') {
          const data = await loadAll(db);
          if (plan === 'switch' && data) set({ safetyCopy: await saveSafetyCopy(data, 'before-switch') }); // never clear without a copy
          if (plan === 'switch' || data?.settings.isSample) await clearForStudio(db, defaultSettingsRow());
          else await dropTombstones(db); // never synced: nobody needs to hear about old deletes
          await bindStudio(db, studio);
        }
        const r = await syncOnce(db, studioRemote(studio));
        const t = new Date().toISOString();
        await db.runAsync(
          "INSERT INTO app_meta (key, value) VALUES ('sync_last_ok', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          t,
        );
        let muhuratNew = false;
        if (FEATURES.muhurat) {
          muhuratNew = await refreshMuhurat(db, studio, useAuth.getState().studio?.region ?? '').catch(() => false);
          if (muhuratNew) useMuhurat.getState().setCityBusy(await cachedCityDemand(db));
        }
        if (r.pulled > 0 || plan !== 'sync' || muhuratNew) await reloadQuietly();
        set({ status: 'synced', lastSync: t, message: '', pending: await pendingCount(db) });
      } catch (e) {
        const db = await getDb().catch(() => null);
        const pending = db ? await pendingCount(db).catch(() => get().pending) : get().pending;
        set(isOfflineError(e) ? { status: 'offline', message: '', pending } : { status: 'error', message: explain(e), pending });
      }
    }
  },

  answerUpload: async (upload) => {
    const studio = activeStudio();
    if (!studio) return;
    const db = await getDb();
    const data = await loadAll(db);
    if (!data) return;
    // A safety copy either way: uploading merges with the studio's cloud data, "No" clears this phone.
    set({ safetyCopy: await saveSafetyCopy(data, upload ? 'before-upload' : 'before-clear') });
    if (upload) {
      await dropTombstones(db);
      await normalizeIds(db, newId, new Date().toISOString());
    } else {
      await clearForStudio(db, defaultSettingsRow());
    }
    await bindStudio(db, studio);
    await reloadQuietly();
    set({ askUpload: false });
    await get().syncNow();
  },

  fullResync: async () => {
    const db = await getDb();
    await resetSyncState(db);
    set({ pending: await pendingCount(db) });
    await get().syncNow();
  },
}));
