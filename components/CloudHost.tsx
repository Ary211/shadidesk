/**
 * Always mounted (after loading): opens the right screen when a notification is tapped, keeps the active studio's
 * plan (Free / Pro) fresh, and registers this phone for server push once someone is logged in.
 */
import { useEffect } from 'react';
import { listenForTaps } from '@/services/notifications';
import { registerPush } from '@/services/push';
import { useAuth } from '@/store/useAuth';
import { usePlan } from '@/store/usePlan';

export function CloudHost() {
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const sid = useAuth((s) => (s.status === 'signedIn' ? (s.studio?.id ?? null) : null));
  useEffect(() => listenForTaps(), []);
  useEffect(() => {
    void usePlan.getState().load(sid);
  }, [sid]);
  useEffect(() => {
    if (signedIn) void registerPush();
  }, [signedIn]);
  return null;
}
