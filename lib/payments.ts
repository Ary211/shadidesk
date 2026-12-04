/**
 * Part-payments. A milestone (e.g. "Advance ₹30,000") can be paid in parts: each part is a Payment row.
 * The milestone counts as paid when its parts cover it, or when it was marked paid in full (old way, still works).
 */
import type { Milestone, Payment, PaymentMode, YMD } from './types';

/** Money received against a milestone (never more than its amount). */
export const receivedOf = (m: Pick<Milestone, 'paid' | 'amount' | 'received'>) =>
  m.paid ? m.amount : Math.min(m.amount, Math.max(0, m.received ?? 0));

/** Still due on a milestone. */
export const dueOf = (m: Pick<Milestone, 'paid' | 'amount' | 'received'>) => Math.max(0, m.amount - receivedOf(m));

export const isPartial = (m: Pick<Milestone, 'paid' | 'amount' | 'received'>) => !m.paid && (m.received ?? 0) > 0;

export type PayCheck = { ok: true; amount: number; settles: boolean } | { ok: false; error: string };

/** Validate an amount typed in "Mark paid": 1 … due. settles = this payment clears the milestone. */
export function checkPayment(m: Pick<Milestone, 'paid' | 'amount' | 'received'>, typed: string): PayCheck {
  const due = dueOf(m);
  if (due <= 0) return { ok: false, error: 'Already paid in full' };
  const v = Number(String(typed).replace(/[,\s₹]/g, ''));
  if (!Number.isFinite(v) || v <= 0 || Math.round(v) !== v) return { ok: false, error: 'Enter the amount in whole rupees' };
  if (v > due) return { ok: false, error: `More than due (₹${due.toLocaleString('en-IN')})` };
  return { ok: true, amount: v, settles: v === due };
}

/** Razorpay-style fee estimate: pct% of the amount + 18% GST on the fee, rounded up. */
export function gatewayFee(amount: number, pct: number): { fee: number; youGet: number } {
  const fee = Math.ceil((amount * Math.max(0, pct)) / 100 * 1.18);
  return { fee, youGet: Math.max(0, amount - fee) };
}

/** English payment-link message (spec): "Hi <client>, please pay ₹<amt> for <milestone> here: <link>. Thank you, <studio>" */
export function paymentLinkText(p: { client: string; amount: number; label: string; link: string; studio: string }): string {
  return `Hi ${p.client.trim()}, please pay ₹${p.amount.toLocaleString('en-IN')} for ${p.label.trim()} here: ${p.link}. Thank you, ${p.studio.trim()}`;
}

/** Lines on a receipt for one milestone: each part-payment, then the rest if it was marked paid in full. */
export interface ReceiptLine {
  date: YMD;
  label: string;
  amount: number;
  mode: PaymentMode | '';
  receiptNo: string;
}

export function receiptLines(m: Milestone, payments: readonly Payment[]): ReceiptLine[] {
  const parts = payments
    .filter((p) => p.milestoneId === m.id)
    .map((p) => ({ date: p.paidOn, label: m.label, amount: p.amount, mode: p.mode, receiptNo: p.receiptNo }));
  const partSum = parts.reduce((a, p) => a + p.amount, 0);
  const rest = m.paid ? m.amount - partSum : 0;
  const lines = rest > 0 ? [...parts, { date: m.paidOn, label: m.label, amount: rest, mode: m.mode, receiptNo: m.receiptNo }] : parts;
  // Several parts of one milestone: "Advance (part)".
  return lines.length > 1 ? lines.map((l) => ({ ...l, label: `${l.label} (part)` })) : lines;
}
