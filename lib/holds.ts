/**
 * Date Hold Token (spec 12.3), app side: the hold list from the server, "hours left", the client messages and the
 * "date is on hold" check used by the calendar and the lead form. The server owns every rule (Pro, one hold per
 * date, expiry, paid -> booking); see supabase/migrations/..._date_hold.sql.
 */
import { fmtLong, fmtShort } from './dates';
import { rs } from './money';
import type { YMD } from './types';
import { firstName } from './whatsapp';

export const HOLD_DEFAULT_AMOUNT = 5000;
export const HOLD_DEFAULT_HOURS = 48;
export const HOLD_MAX_HOURS = 168;

export type HoldStatus = 'active' | 'paid' | 'released' | 'cancelled' | 'late_paid';

export interface Hold {
  id: string;
  leadId: string;
  client: string;
  phone: string;
  day: YMD;
  amount: number;
  expiresAt: string;
  status: HoldStatus;
  linkUrl: string;
  bookingId: string | null;
  paidAmount: number;
  paidMode: string;
  receipts: string;
}

const STATUSES: readonly HoldStatus[] = ['active', 'paid', 'released', 'cancelled', 'late_paid'];

export const parseHolds = (data: unknown): Hold[] =>
  (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map((r) => ({
    id: String(r.id ?? ''),
    leadId: String(r.lead_id ?? ''),
    client: String(r.client ?? ''),
    phone: String(r.phone ?? ''),
    day: String(r.day ?? '') as YMD,
    amount: Number(r.amount ?? 0) || 0,
    expiresAt: String(r.expires_at ?? ''),
    status: (STATUSES as readonly string[]).includes(String(r.status)) ? (r.status as HoldStatus) : 'released',
    linkUrl: String(r.link_url ?? ''),
    bookingId: r.booking_id ? String(r.booking_id) : null,
    paidAmount: Number(r.paid_amount ?? 0) || 0,
    paidMode: String(r.paid_mode ?? ''),
    receipts: String(r.receipts ?? ''),
  }));

/** Active and not run out yet (the server releases it within a few minutes of expiry). */
export const isLive = (h: Hold, now: Date) => h.status === 'active' && Date.parse(h.expiresAt) > now.getTime();

/** Whole hours left, at least 1 while live; 0 once over. */
export function hoursLeft(h: Hold, now: Date): number {
  const ms = Date.parse(h.expiresAt) - now.getTime();
  return ms > 0 ? Math.max(1, Math.ceil(ms / 3_600_000)) : 0;
}

/** The live hold on that date, if any (optionally not this lead's own). */
export function holdOn(holds: readonly Hold[], day: string, now: Date, exceptLead?: string): Hold | null {
  return holds.find((h) => h.day === day && isLive(h, now) && h.leadId !== exceptLead) ?? null;
}

/** "Date hold pe hai — 31 ghante baaki" */
export const heldText = (h: Hold, now: Date) => `Date hold pe hai — ${hoursLeft(h, now)} ghante baaki`;

/** Live holds by date, for the calendar. */
export function holdsByDay(holds: readonly Hold[], now: Date): Map<string, Hold> {
  const m = new Map<string, Hold>();
  for (const h of holds) if (isLive(h, now)) m.set(h.day, h);
  return m;
}

const timeText = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as YMD;
  return `${fmtShort(ymd)}, ${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
};

/** Token request to the client (English, like the other client messages). */
export function holdMessage(p: { client: string; studio: string; day: YMD; amount: number; expiresAt: string; link: string; policy: string }): string {
  const lines = [
    `Hi ${firstName(p.client)}, ${p.studio} will keep ${fmtLong(p.day)} reserved for you.`,
    `Please pay a token of ${rs(p.amount)} by ${timeText(p.expiresAt)} to hold the date. It is adjusted in your advance.`,
  ];
  if (p.link) lines.push(`Pay here: ${p.link}`);
  lines.push(`If the token is not paid by then, the date is released.`);
  if (p.policy.trim()) lines.push(`Refund policy: ${p.policy.trim()}`);
  lines.push('Thank you!');
  return lines.join('\n');
}

/** After the token: date confirmed + receipt number (English). */
export function holdConfirmText(p: { client: string; studio: string; day: YMD; amount: number; mode: string; receipts: string }): string {
  return [
    `Hi ${firstName(p.client)}, thank you! We received your token of ${rs(p.amount)}${p.mode ? ` (${p.mode})` : ''}.`,
    `Your date ${fmtLong(p.day)} is confirmed with ${p.studio}.`,
    p.receipts ? `Receipt no: ${p.receipts}` : '',
    'We will share the booking details and payment schedule soon.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Hold sheet input check. */
export function checkHold(amount: number | null, hours: number | null): string {
  if (amount === null || amount < 1 || amount > 1_000_000) return 'Token must be ₹1 to ₹10,00,000';
  if (hours === null || !Number.isInteger(hours) || hours < 1 || hours > HOLD_MAX_HOURS) return `Hold time: 1 to ${HOLD_MAX_HOURS} hours`;
  return '';
}
