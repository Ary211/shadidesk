/** Client status link calls (office only on the server). */
import { supabase } from './supabase';

export class StatusLinkError extends Error {}

function toError(e: unknown): StatusLinkError {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/not allowed/i.test(m)) return new StatusLinkError('Not allowed for your role.');
  if (/^Booking not found/.test(m)) return new StatusLinkError(m.slice(0, 120));
  return new StatusLinkError(/fetch|network/i.test(m) ? 'No internet. Try again when online.' : 'Could not reach the server. Try again.');
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  let res;
  try {
    res = await supabase().rpc(fn, args);
  } catch (e) {
    throw toError(e);
  }
  if (res.error) throw toError(res.error);
  return res.data;
}

export const statusToken = async (sid: string, bid: string, regenerate = false) =>
  String((await rpc('status_link', { sid, bid, regenerate })) ?? '');
export const revokeStatus = (sid: string, bid: string) => rpc('revoke_status_link', { sid, bid });
export async function statusInfo(sid: string, bid: string): Promise<{ hasLink: boolean; views: number; lastViewed: string } | null> {
  const r = (await rpc('status_link_info', { sid, bid })) as { has_link?: boolean; views?: number; last_viewed_at?: string | null }[] | null;
  const x = Array.isArray(r) ? r[0] : null;
  return x ? { hasLink: !!x.has_link, views: Number(x.views ?? 0), lastViewed: String(x.last_viewed_at ?? '') } : null;
}
