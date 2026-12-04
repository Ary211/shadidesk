/**
 * Local reminders on this phone (expo-notifications). What and when comes from lib/reminders.ts (tested);
 * this file only asks permission, schedules, and opens WhatsApp / a screen when a reminder is tapped.
 * Nothing leaves the phone. Off on web. The owner can turn it off in Settings.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';
import type { Planned } from '@/lib/reminders';

const KEY_ON = 'bayana_reminders_on';
const KEY_SIG = 'bayana_reminders_sig';
const CHANNEL = 'reminders';
const supported = Platform.OS === 'android' || Platform.OS === 'ios';

let handlerSet = false;
function setHandler() {
  if (handlerSet || !supported) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

export async function remindersOn(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY_ON).catch(() => null)) !== '0';
}

/** Turn reminders on/off. Turning on asks for permission; returns false if the phone said no. */
export async function setRemindersOn(on: boolean): Promise<boolean> {
  await AsyncStorage.setItem(KEY_ON, on ? '1' : '0').catch(() => undefined);
  await AsyncStorage.removeItem(KEY_SIG).catch(() => undefined);
  if (!supported) return false;
  if (!on) {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
    return true;
  }
  return askPermission();
}

async function askPermission(): Promise<boolean> {
  if (!supported) return false;
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * Replace this app's scheduled reminders with `plan`. Skips the work when nothing changed since last time
 * (data changes often; the plan rarely does).
 */
export async function scheduleReminders(plan: Planned[]): Promise<void> {
  if (!supported || !(await remindersOn())) return;
  setHandler();
  const sig = JSON.stringify(plan.map((p) => [p.key, p.at.getTime(), p.title, p.body]));
  if ((await AsyncStorage.getItem(KEY_SIG).catch(() => null)) === sig) return;
  if (!(await askPermission())) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.HIGH,
    }).catch(() => undefined);
  }
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const p of plan) {
    await Notifications.scheduleNotificationAsync({
      identifier: p.key,
      content: { title: p.title, body: p.body, data: { url: p.url ?? '', route: p.route ?? '' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at, channelId: CHANNEL },
    }).catch(() => undefined);
  }
  await AsyncStorage.setItem(KEY_SIG, sig).catch(() => undefined);
}

/** Only links we made: WhatsApp chats and the app's own screens. */
function openFrom(data: unknown) {
  const d = (data ?? {}) as { url?: unknown; route?: unknown };
  const url = typeof d.url === 'string' ? d.url : '';
  const route = typeof d.route === 'string' ? d.route : '';
  if (/^https:\/\/wa\.me\//.test(url)) void Linking.openURL(url).catch(() => undefined);
  else if (/^\/[a-z-]+(\/[A-Za-z0-9-]+)?$/.test(route)) router.push(route as never);
}

/** Tap on a reminder -> WhatsApp / screen. Call once from the root layout; returns the unsubscribe. */
export function listenForTaps(): () => void {
  if (!supported) return () => undefined;
  setHandler();
  const last = Notifications.getLastNotificationResponse();
  if (last) openFrom(last.notification.request.content.data);
  const sub = Notifications.addNotificationResponseReceivedListener((r) => openFrom(r.notification.request.content.data));
  return () => sub.remove();
}
