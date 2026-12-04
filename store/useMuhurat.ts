/** Muhurat extras that are not studio data: city-demand dates (server count) and whether I am a Bayana admin. */
import { create } from 'zustand';
import { getDb } from '@/db';
import type { YMD } from '@/lib/types';
import { cachedCityDemand, isAppAdmin } from '@/services/muhurat';

interface MuhuratState {
  cityBusy: ReadonlySet<YMD>;
  isAdmin: boolean;
  loadCached: () => Promise<void>;
  setCityBusy: (dates: YMD[]) => void;
  checkAdmin: () => Promise<void>;
  reset: () => void;
}

export const useMuhurat = create<MuhuratState>((set) => ({
  cityBusy: new Set(),
  isAdmin: false,
  loadCached: async () => set({ cityBusy: new Set(await cachedCityDemand(await getDb())) }),
  setCityBusy: (dates) => set({ cityBusy: new Set(dates) }),
  checkAdmin: async () => set({ isAdmin: await isAppAdmin().catch(() => false) }),
  reset: () => set({ cityBusy: new Set(), isAdmin: false }),
}));
