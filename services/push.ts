/**
 * Push notifications from the server (Crew Network requests, later Autopilot / Date Hold). The phone registers its
 * Expo push token; the `push-dispatch` Edge Function sends queued rows of public.notifications to it.
 * Needs an EAS project id (`eas init`); without one this quietly does nothing and the in-app inbox still works.
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { cloudConfigured, supabase } from './supabase';

const supported = Platform.OS === 'android' || Platform.OS === 'ios';
let done = '';

function projectId(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as { eas?: { projectId?: string } };
  return extra.eas?.projectId ?? (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId ?? '';
}

/** Ask once (if not already allowed), get the token, save it for this login. Never throws. */
export async function registerPush(): Promise<void> {
  try {
    if (!supported || !cloudConfigured()) return;
    const pid = projectId();
    if (!pid) return;
    const { data } = await supabase().auth.getSession();
    const uid = data.session?.user.id;
    if (!uid || done === uid) return;
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Updates',
        importance: Notifications.AndroidImportance.HIGH,
      }).catch(() => undefined);
    }
    const token = (await Notifications.getExpoPushTokenAsync({ projectId: pid })).data;
    const { error } = await supabase().rpc('save_push_token', { push_token: token, os: Platform.OS });
    if (!error) done = uid;
  } catch {
    // no push on this phone: the in-app list still shows updates
  }
}
