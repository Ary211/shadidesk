/**
 * The active studio's plan (Free / Pro). Only shapes the UI; the server refuses Pro actions from Free studios itself.
 * Cached per studio so the Pro badge shows offline too.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { FREE_PLAN, type Feature, hasFeature, parsePlan, type StudioPlan } from '@/lib/plans';
import { studioPlan } from '@/services/plans';
import { useAuth } from './useAuth';

const key = (sid: string) => `bayana_plan_${sid}`;

interface PlanState {
  sid: string | null;
  plan: StudioPlan;
  load: (sid: string | null) => Promise<void>;
}

export const usePlan = create<PlanState>((set, get) => ({
  sid: null,
  plan: FREE_PLAN,
  load: async (sid) => {
    if (!sid) return set({ sid: null, plan: FREE_PLAN });
    if (get().sid !== sid) {
      const cached = await AsyncStorage.getItem(key(sid)).catch(() => null);
      set({ sid, plan: cached ? parsePlan(JSON.parse(cached)) : FREE_PLAN });
    }
    try {
      const p = await studioPlan(sid);
      if (get().sid !== sid) return;
      set({ plan: p });
      await AsyncStorage.setItem(
        key(sid),
        JSON.stringify({ plan: p.plan, valid_until: p.validUntil, features: p.features, requested: p.requested }),
      ).catch(() => undefined);
    } catch {
      // offline: keep the cached plan
    }
  },
}));

/** Signed-in studio id (any role), for plan loading. */
export const planStudioId = () => {
  const a = useAuth.getState();
  return a.status === 'signedIn' && a.studio ? a.studio.id : null;
};

export const useFeature = (f: Feature) => usePlan((s) => hasFeature(s.plan, f));
export const useIsPro = () => usePlan((s) => s.plan.plan === 'pro');
