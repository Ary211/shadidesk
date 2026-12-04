/**
 * Pure helpers for the push-dispatch Edge Function (no Deno / npm imports, so Jest tests them too).
 * Expo push API: https://exp.host/--/api/v2/push/send (max 100 messages per request).
 */

export interface PushRow {
  id: string;
  token: string;
  title: string;
  body: string;
  route: string;
}

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  channelId: 'default';
  priority: 'high';
  data: { route: string };
}

const TOKEN = /^ExponentPushToken\[[A-Za-z0-9_-]{10,100}\]$/;
const ROUTE = /^(\/[a-z-]+(\/[A-Za-z0-9-]+)?)?$/;

/** Rows -> Expo messages in chunks of 100. Bad tokens / routes are dropped or blanked. */
export function pushMessages(rows: readonly PushRow[]): ExpoMessage[][] {
  const msgs = rows
    .filter((r) => TOKEN.test(r.token))
    .map<ExpoMessage>((r) => ({
      to: r.token,
      title: String(r.title).slice(0, 120),
      body: String(r.body).slice(0, 400),
      sound: 'default',
      channelId: 'default',
      priority: 'high',
      data: { route: ROUTE.test(r.route) ? r.route : '' },
    }));
  const out: ExpoMessage[][] = [];
  for (let i = 0; i < msgs.length; i += 100) out.push(msgs.slice(i, i + 100));
  return out;
}

/** Tokens Expo says are gone (app uninstalled), from one chunk's response. */
export function deadTokens(chunk: readonly ExpoMessage[], response: unknown): string[] {
  const data = (response as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((t, i) =>
    t && typeof t === 'object' && (t as { details?: { error?: string } }).details?.error === 'DeviceNotRegistered' && chunk[i]
      ? [chunk[i]!.to]
      : [],
  );
}

/** Constant-time compare for the cron secret header. */
export function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
