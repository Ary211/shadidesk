/**
 * Payment calls. The phone never sends an amount for an online link and never sees Razorpay secrets:
 * the Edge Functions read amounts from the database and keep the secrets encrypted server-side.
 */
import { supabase } from './supabase';

export class PaymentError extends Error {}

const SERVER_TEXT = /^(Razorpay: |Not allowed|This payment|Payment not found|Nothing due|Razorpay is not|Only the studio owner|Key ID|Enter the|Log in again|Could not reach Razorpay)/;

async function callFn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().functions.invoke(name, { body });
  if (!error) return data as T;
  // Edge Function errors carry our own short English text; show only that, never raw server output.
  let msg = '';
  try {
    const ctx = (error as { context?: Response }).context;
    const j = ctx && typeof ctx.json === 'function' ? await ctx.json() : null;
    msg = typeof j?.error === 'string' ? j.error : '';
  } catch {
    msg = '';
  }
  if (/failed to fetch|network|fetch/i.test(error.message) && !msg) throw new PaymentError('No internet. Try again when online.');
  throw new PaymentError(SERVER_TEXT.test(msg) ? msg.slice(0, 200) : 'Could not reach the server. Try again.');
}

export interface LinkResult {
  short_url: string;
  amount: number;
  test_mode: boolean;
}

/** Razorpay Payment Link for a milestone's balance (owner/manager; checked on the server). */
export const createPaymentLink = (milestoneId: string) => callFn<LinkResult>('create-payment-link', { milestone_id: milestoneId });

export interface PaymentStatus {
  connected: boolean;
  testMode: boolean;
  keyHint: string;
}

export async function paymentStatus(sid: string): Promise<PaymentStatus> {
  const { data, error } = await supabase().rpc('payment_status', { sid });
  if (error) throw new PaymentError('Could not load payment settings.');
  const r = Array.isArray(data) ? data[0] : null;
  return r ? { connected: true, testMode: !!r.test_mode, keyHint: String(r.key_hint ?? '') } : { connected: false, testMode: false, keyHint: '' };
}

/** Owner only. Secrets go straight to the Edge Function (HTTPS) and are never stored on the phone. */
export const connectRazorpay = (sid: string, keyId: string, keySecret: string, webhookSecret: string) =>
  callFn<{ connected: boolean; test_mode: boolean }>('razorpay-connect', {
    studio_id: sid,
    key_id: keyId.trim(),
    key_secret: keySecret.trim(),
    webhook_secret: webhookSecret.trim(),
  });

export async function disconnectRazorpay(sid: string): Promise<void> {
  const { error } = await supabase().rpc('disconnect_razorpay', { sid });
  if (error) throw new PaymentError(/only the owner/i.test(error.message) ? 'Only the studio owner can disconnect.' : 'Could not disconnect. Try again.');
}

/** Receipt numbers from the server counter (BAY-2026-0001...). */
export async function claimReceiptNos(sid: string, count: number): Promise<string[]> {
  const { data, error } = await supabase().rpc('claim_receipt_nos', { sid, how_many: Math.min(50, Math.max(1, count)) });
  if (error) throw new PaymentError('Could not get receipt numbers.');
  return Array.isArray(data) ? data.map(String) : [];
}

/** The URL the owner pastes in Razorpay → Settings → Webhooks. */
export function webhookUrl(sid: string): string {
  const base = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
  return `${base}/functions/v1/razorpay-webhook?studio=${sid}`;
}
