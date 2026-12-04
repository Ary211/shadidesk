/**
 * Cloud sync state + triggers. Sync runs: on app start, when the app comes back to the foreground,
 * and a few seconds after any local change. Every failure is quiet and retried later:
 * the app keeps working offline, SQLite has everything.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { getDb } from '@/db';
import { getMeta } from '@/db/repo';
import { planFirstSync, prepareForUser, resetSyncState, syncOnce, wipeLocal } from '@/db/sync';
import {
  cloudConfigured,
  currentSession,
  type Membership,
  myMemberships,
  sendCode,
  signOut,
  supabaseRemote,
  verifyCode,
} from '@/services/cloud';
import { useStore } from './useStore';

type Status = 'off' | 'idle' | 'syncing' | 'error';

interface SyncState {
  configured: boolean;
  email: string | null;
  userId: string | null;
  status: Status;
  /** Last successful sync (ISO). */
  lastSync: string | null;
  /** Short message for the Studio card. */
  message: string;
  /** Set when this login is a team photographer (not an owner): the app shows only their events. */
  member: Membership | null;
  init: () => Promise<void>;
  sendCode: (email: string) => Promise<void>;
  verify: (email: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  syncNow: () => Promise<void>;
  /** Forget cursors and exchange everything again (repair button). */
  fullResync: () => Promise<void>;
  /** Owner or team photographer? A login with its own studio data is always the owner. */
  detectRole: () => Promise<void>;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let quiet = false; // true while the store reloads because of a pull (that's not a local change)
let wired = false;
const MEMBER_KEY = 'sd_member';

export const useSync = create<SyncState>((set, get) => ({
  configured: cloudConfigured(),
  email: null,
  userId: null,
  status: 'off',
  lastSync: null,
  message: '',
  member: null,

  init: async () => {
    if (!cloudConfigured()) return;
    if (!wired) {
      wired = true;
      AppState.addEventListener('change', (s) => s === 'active' && void get().syncNow());
      // Debounced sync after local edits.
      useStore.subscribe((st, prev) => {
        if (st.data === prev.data || quiet || !get().userId) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void get().syncNow(), 4000);
      });
    }
    try {
      const s = await currentSession();
      if (!s) return;
      const db = await getDb();
      // Last known role first, so an offline start never treats a photographer as an owner.
      const cached = await AsyncStorage.getItem(MEMBER_KEY).catch(() => null);
      const member = cached ? (JSON.parse(cached) as Membership) : null;
      set({ email: s.user.email ?? null, userId: s.user.id, status: 'idle', lastSync: await getMeta(db, 'sync_last_ok'), member });
      await get().detectRole();
      await get().syncNow();
    } catch {
      // offline at start: fine, we'll try again on foreground / next change
    }
  },

  sendCode: (email) => sendCode(email),

  verify: async (email, code) => {
    const s = await verifyCode(email, code);
    set({ email: s.user.email ?? email, userId: s.user.id, status: 'idle', message: '' });
    await get().detectRole();
    await get().syncNow();
  },

  logout: async () => {
    if (timer) clearTimeout(timer);
    await signOut();
    await AsyncStorage.multiRemove([MEMBER_KEY, 'sd_assignments', 'sd_member_ticks']).catch(() => undefined);
    set({ email: null, userId: null, status: 'off', message: '', lastSync: null, member: null });
  },

  syncNow: async () => {
    const { userId, status } = get();
    if (!userId || status === 'syncing' || get().member) return;
    set({ status: 'syncing' });
    try {
      const db = await getDb();
      const remote = supabaseRemote(userId);
      await prepareForUser(db, userId);
      const plan = planFirstSync(
        useStore.getState().data.settings.isSample,
        useStore.getState().data.settings.isSample && (await remote.hasData()),
      );
      if (plan === 'keep-sample') {
        set({
          status: 'idle',
          message:
            'You have sample data, which does not go to the cloud. Use Studio > "Clear all data", add your own data, then it will sync.',
        });
        return;
      }
      if (plan === 'replace-sample') {
        await wipeLocal(db);
        await prepareForUser(db, userId);
      }
      const r = await syncOnce(db, remote);
      const t = new Date().toISOString();
      await db.runAsync(
        "INSERT INTO app_meta (key, value) VALUES ('sync_last_ok', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        t,
      );
      if (r.pulled > 0 || plan === 'replace-sample') {
        quiet = true;
        try {
          await useStore.getState().reload();
        } finally {
          quiet = false;
        }
      }
      set({ status: 'idle', lastSync: t, message: r.pulled || r.pushed ? `${r.pushed} sent, ${r.pulled} received` : 'All synced ✓' });
    } catch (e) {
      set({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  },

  detectRole: async () => {
    const { userId } = get();
    if (!userId) return;
    try {
      const [mine, owns] = await Promise.all([myMemberships(), supabaseRemote(userId).hasData()]);
      const member = !owns && mine[0] ? mine[0] : null;
      set({ member });
      if (member) await AsyncStorage.setItem(MEMBER_KEY, JSON.stringify(member));
      else await AsyncStorage.removeItem(MEMBER_KEY);
    } catch {
      // offline: keep whatever we knew
    }
  },

  fullResync: async () => {
    const db = await getDb();
    await resetSyncState(db);
    await get().syncNow();
  },
}));
