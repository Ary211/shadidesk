/** Date Hold Token calls. Every rule is on the server (create_date_hold, confirm_hold_paid, hold-link). */
import { type Hold, parseHolds } from '@/lib/holds';
import { supabase } from './supabase';

export class HoldError extends Error {}

// Server messages written for people (see the migration); anything else becomes a generic line.
const SERVER_TEXT =
  /^(Token must be|Hold time must be|Lead not found|This lead is already|Set the wedding date|That date has passed|This lead already has a hold|Date is already on hold|Too many holds|Hold is not active|Hold is already closed|Date is now held|Hold ends too soon|Razorpay|Log in again|pick UPI)/;

function toError(e: unknown): HoldError {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/pro feature/i.test(m)) return new HoldError('Date hold is a Pro feature.');
  if (/not allowed/i.test(m)) return new HoldError('Not allowed for your role.');
  if (SERVER_TEXT.test(m)) return new HoldError(m.slice(0, 200));
  return new HoldError(/fetch|network/i.test(m) ? 'No internet. Try again when online.' : 'Could not reach the server. Try again.');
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

export const listHolds = async (sid: string): Promise<Hold[]> => parseHolds(await rpc('date_holds_list', { sid }));
export const createHold = async (sid: string, leadId: string, amount: number, hours: number): Promise<string> => {
  const r = (await rpc('create_date_hold', { sid, lid: leadId, amt: amount, hours })) as { id?: string } | null;
  return String(r?.id ?? '');
};
export const cancelHold = (id: string) => rpc('cancel_date_hold', { hid: id });
export const confirmHold = async (id: string, mode: 'UPI' | 'Cash' | 'Bank'): Promise<string> =>
  String((await rpc('confirm_hold_paid', { hid: id, pay_mode: mode })) ?? '');

/** Razorpay link that expires with the hold. Throws HoldError (e.g. Razorpay not connected -> use UPI). */
export async function holdLink(id: string): Promise<{ url: string; testMode: boolean }> {
  const { data, error } = await supabase().functions.invoke('hold-link', { body: { hold_id: id } });
  if (!error) return { url: String(data?.short_url ?? ''), testMode: !!data?.test_mode };
  let msg = '';
  try {
    const ctx = (error as { context?: Response }).context;
    const j = ctx && typeof ctx.json === 'function' ? await ctx.json() : null;
    msg = typeof j?.error === 'string' ? j.error : '';
  } catch {
    msg = '';
  }
  throw toError(msg || error);
}
