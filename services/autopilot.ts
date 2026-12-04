/** Autopilot calls: the "Bhejna hai" list, mark sent/skip, and the WhatsApp Business Platform connection (Mode B). */
import { type AutopilotTask, parseTasks, parseWaStatus, type WaStatus } from '@/lib/autopilot';
import { supabase } from './supabase';

export class AutopilotError extends Error {}

const SERVER_TEXT = /^(Only the studio owner|Phone number ID|Paste the|App secret|Check the template|Meta did not|Log in again|Bad request)/;

function fail(e: unknown): never {
  const m = (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)).toLowerCase();
  if (/not allowed|only the owner/.test(m)) throw new AutopilotError('Not allowed for your role.');
  throw new AutopilotError(/fetch|network/.test(m) ? 'No internet. Try again when online.' : 'Could not reach the server. Try again.');
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase()
    .rpc(fn, args)
    .then((r) => r, fail);
  if (error) fail(error);
  return data;
}

export const autopilotTasks = async (sid: string): Promise<AutopilotTask[]> => parseTasks(await rpc('autopilot_list', { sid }));
export const markTask = (id: string, sent: boolean) => rpc('autopilot_mark', { task: id, sent });
export const waStatus = async (sid: string): Promise<WaStatus | null> => parseWaStatus(await rpc('whatsapp_status', { sid }));
export const disconnectWa = (sid: string) => rpc('disconnect_whatsapp', { sid });

export async function connectWa(f: {
  sid: string;
  phoneNumberId: string;
  token: string;
  appSecret: string;
  template: string;
  lang: string;
}): Promise<{ connected: boolean; display_phone: string }> {
  const { data, error } = await supabase().functions.invoke('whatsapp-connect', {
    body: {
      studio_id: f.sid,
      phone_number_id: f.phoneNumberId.trim(),
      access_token: f.token.trim(),
      app_secret: f.appSecret.trim(),
      template_name: f.template.trim(),
      template_lang: f.lang.trim(),
    },
  });
  if (!error) return data as { connected: boolean; display_phone: string };
  let msg = '';
  try {
    const ctx = (error as { context?: Response }).context;
    const j = ctx && typeof ctx.json === 'function' ? await ctx.json() : null;
    msg = typeof j?.error === 'string' ? j.error : '';
  } catch {
    msg = '';
  }
  throw new AutopilotError(SERVER_TEXT.test(msg) ? msg.slice(0, 200) : 'Could not connect. Check the details and try again.');
}

/** The webhook URL Meta must call for this studio (shown in Settings for the Meta app setup). */
export function webhookUrl(sid: string): string {
  const base = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
  return base ? `${base}/functions/v1/whatsapp-webhook?studio=${sid}` : '';
}
