/**
 * Date holds of the signed-in studio (owner/manager), cached per studio so the calendar shows "On hold" offline.
 * Refreshed by CloudHost every few minutes and after every hold action.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { type Hold, parseHolds } from '@/lib/holds';
import { listHolds } from '@/services/holds';

const key = (sid: string) => `bayana_holds_${sid}`;

interface HoldsState {
  sid: string | null;
  holds: Hold[];
  load: (sid: string | null) => Promise<void>;
}

export const useHolds = create<HoldsState>((set, get) => ({
  sid: null,
  holds: [],
  load: async (sid) => {
    if (!sid) return set({ sid: null, holds: [] });
    if (get().sid !== sid) {
      const cached = await AsyncStorage.getItem(key(sid)).catch(() => null);
      let holds: Hold[] = [];
      try {
        holds = cached ? (JSON.parse(cached) as Hold[]) : [];
      } catch {
        holds = [];
      }
      set({ sid, holds: Array.isArray(holds) ? holds : [] });
    }
    try {
      const holds = await listHolds(sid);
      if (get().sid !== sid) return;
      set({ holds });
      await AsyncStorage.setItem(key(sid), JSON.stringify(holds)).catch(() => undefined);
    } catch {
      // offline or not office: keep what we have
    }
  },
}));

export const reloadHolds = () => useHolds.getState().load(useHolds.getState().sid);
export { parseHolds };
