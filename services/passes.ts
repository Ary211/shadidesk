/** Booking pass calls. Every rule is checked by the server; errors come back as short English text. */
import type { YMD } from '@/lib/types';
import { type MyPass, type OpenPass, type PassForm, parseMyPasses, parseOpenPasses } from '@/lib/passes';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { supabase } from './supabase';

export class PassError extends Error {}

const KNOWN: [RegExp, string][] = [
  [/pro feature/, 'Posting a booking pass is a Pro feature. See "Upgrade to Pro" in More.'],
  [/client consent/, 'Ask the client first and tick the box.'],
  [/max 10 passes/, 'You can pass at most 10 clients a day.'],
  [/own pass/, "You can't take your own pass."],
  [/no longer open/, 'Someone else took it, or it expired.'],
  [/event on that date/, 'You already have an event on that date.'],
  [/date in the past|bad date/, 'Pick a date from today on.'],
  [/fee percent/, 'Fee must be 0–50 %.'],
  [/booking value/, 'Enter the final booking value.'],
  [/not allowed|wrong step|not waiting/, 'Not allowed right now. Refresh and try again.'],
];

function fail(e: unknown): never {
  const m = (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)).toLowerCase();
  const hit = KNOWN.find(([re]) => re.test(m));
  if (hit) throw new PassError(hit[1]);
  throw new PassError(/fetch|network/.test(m) ? 'No internet. Booking pass needs internet.' : 'Could not reach the server. Try again.');
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase()
    .rpc(fn, args)
    .then((r) => r, fail);
  if (error) fail(error);
  return data;
}

export const openPasses = async (sid: string): Promise<OpenPass[]> => parseOpenPasses(await rpc('available_passes', { sid }));
export const myPasses = async (sid: string): Promise<MyPass[]> => parseMyPasses(await rpc('my_passes', { sid }));

export async function createPass(sid: string, f: PassForm): Promise<string> {
  const id = await rpc('create_pass', {
    sid,
    pass_dates: [...new Set(f.dates)].sort() as YMD[],
    pass_city: f.city.trim(),
    pass_events: f.events.trim(),
    budget_from: Math.round(Number(f.budgetMin || 0)),
    budget_to: Math.round(Number(f.budgetMax || 0)),
    fee_kind: f.feeType,
    fee: Number(f.feeValue),
    client_name: f.clientName.trim(),
    client_phone: normalizeIndianMobile(f.clientPhone) ?? '',
    consent: f.consent,
  });
  return String(id);
}

export const acceptPass = (sid: string, id: string) => rpc('accept_pass', { sid, pass_id: id });
export const sharePass = (sid: string, id: string) => rpc('share_pass', { sid, pass_id: id });
export const passBooked = (sid: string, id: string, value: number) => rpc('pass_booked', { sid, pass_id: id, booked_value: Math.round(value) });
export const passFeePaid = (sid: string, id: string) => rpc('pass_fee_paid', { sid, pass_id: id });
export const passFeeReceived = (sid: string, id: string) => rpc('pass_fee_received', { sid, pass_id: id });
export const endPass = (sid: string, id: string, why: 'cancelled' | 'declined') => rpc('end_pass', { sid, pass_id: id, why });
