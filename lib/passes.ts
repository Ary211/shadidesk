/**
 * Booking pass: when my studio is full on a date I pass the client to another Bayana studio for a referral fee.
 * The server enforces every rule (consent, city, date clash, 48 h expiry, 10 a day, own pass, roles);
 * these helpers only shape rows for the screens.
 */
import { isValidYMD } from './dates';
import { rs } from './money';
import type { YMD } from './types';
import { normalizeIndianMobile } from './whatsapp';

export type PassStatus = 'offered' | 'accepted' | 'shared' | 'booked' | 'fee_paid' | 'closed' | 'cancelled' | 'declined' | 'expired';
export type FeeType = 'percent' | 'fixed';

export const PASS_STATUS_LABEL: Record<PassStatus, string> = {
  offered: 'Offered',
  accepted: 'Accepted',
  shared: 'Client shared',
  booked: 'Client booked',
  fee_paid: 'Fee paid',
  closed: 'Closed',
  cancelled: 'Cancelled',
  declined: 'Client ne mana kiya',
  expired: 'Expired',
};

export interface OpenPass {
  id: string;
  studio: string;
  dates: YMD[];
  city: string;
  events: string;
  budgetMin: number;
  budgetMax: number;
  feeType: FeeType;
  feeValue: number;
  expiresAt: string;
}

export interface MyPass extends Omit<OpenPass, 'studio'> {
  direction: 'sent' | 'taken';
  otherStudio: string;
  otherPhone: string;
  /** Passing studio's UPI (for the taker, to pay the fee). */
  otherUpi: string;
  status: PassStatus;
  finalValue: number | null;
  feeDue: number | null;
  clientName: string;
  clientPhone: string;
  createdAt: string;
}

type Raw = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((r): r is Raw => !!r && typeof r === 'object') : []);
const dates = (v: unknown) => (Array.isArray(v) ? v.map(s).filter(isValidYMD) : []);
const STATUSES = Object.keys(PASS_STATUS_LABEL) as PassStatus[];

function base(r: Raw): Omit<OpenPass, 'studio'> {
  return {
    id: s(r.id),
    dates: dates(r.dates),
    city: s(r.city),
    events: s(r.events),
    budgetMin: num(r.budget_min),
    budgetMax: num(r.budget_max),
    feeType: r.fee_type === 'fixed' ? 'fixed' : 'percent',
    feeValue: num(r.fee_value),
    expiresAt: s(r.expires_at),
  };
}

export const parseOpenPasses = (v: unknown): OpenPass[] => rows(v).map((r) => ({ ...base(r), studio: s(r.studio) }));

export const parseMyPasses = (v: unknown): MyPass[] =>
  rows(v).map((r) => ({
    ...base(r),
    direction: r.direction === 'taken' ? 'taken' : 'sent',
    otherStudio: s(r.other_studio),
    otherPhone: s(r.other_phone),
    otherUpi: s(r.other_upi),
    status: STATUSES.includes(s(r.status) as PassStatus) ? (s(r.status) as PassStatus) : 'expired',
    finalValue: r.final_value == null ? null : num(r.final_value),
    feeDue: r.fee_due == null ? null : num(r.fee_due),
    clientName: s(r.client_name),
    clientPhone: s(r.client_phone),
    createdAt: s(r.created_at),
  }));

export const feeText = (p: Pick<OpenPass, 'feeType' | 'feeValue'>) => (p.feeType === 'fixed' ? rs(p.feeValue) : `${p.feeValue}%`);

export function budgetText(p: Pick<OpenPass, 'budgetMin' | 'budgetMax'>): string {
  if (!p.budgetMax) return 'Budget not given';
  return p.budgetMin && p.budgetMin !== p.budgetMax ? `${rs(p.budgetMin)} – ${rs(p.budgetMax)}` : rs(p.budgetMax);
}

/** "Expires in 31 h" for open passes. */
export function expiresIn(expiresAt: string, now: Date): string {
  const h = Math.ceil((Date.parse(expiresAt) - now.getTime()) / 3_600_000);
  if (!Number.isFinite(h) || h <= 0) return 'Expired';
  return h >= 1 ? `Expires in ${h} h` : 'Expires soon';
}

/** What MY studio can do next on a pass (the server checks again). */
export type PassAction = 'share' | 'cancel' | 'declined' | 'booked' | 'fee_paid' | 'fee_received';
export function nextActions(p: Pick<MyPass, 'direction' | 'status'>): PassAction[] {
  if (p.direction === 'sent') {
    if (p.status === 'offered') return ['cancel'];
    if (p.status === 'accepted') return ['share', 'cancel', 'declined'];
    if (p.status === 'shared') return ['declined'];
    if (p.status === 'booked' || p.status === 'fee_paid') return ['fee_received'];
    return [];
  }
  if (p.status === 'shared') return ['booked', 'declined'];
  if (p.status === 'booked') return ['fee_paid'];
  return [];
}

/** "Referral hisaab": fees I earned (received), fees I must pay, fees still pending to me. */
export function referralHisaab(list: readonly MyPass[]): { earned: number; toPay: number; pending: number } {
  let earned = 0;
  let toPay = 0;
  let pending = 0;
  for (const p of list) {
    const fee = p.feeDue ?? 0;
    if (p.direction === 'sent' && p.status === 'closed') earned += fee;
    if (p.direction === 'sent' && (p.status === 'booked' || p.status === 'fee_paid')) pending += fee;
    if (p.direction === 'taken' && p.status === 'booked') toPay += fee;
  }
  return { earned, toPay, pending };
}

export interface PassForm {
  dates: YMD[];
  city: string;
  events: string;
  budgetMin: string;
  budgetMax: string;
  feeType: FeeType;
  feeValue: string;
  clientName: string;
  clientPhone: string;
  consent: boolean;
}

export function checkPassForm(f: PassForm, today: YMD): Partial<Record<keyof PassForm, string>> {
  const e: Partial<Record<keyof PassForm, string>> = {};
  if (!f.dates.length) e.dates = 'Pick the date';
  else if (f.dates.some((d) => !isValidYMD(d) || d < today)) e.dates = 'Dates must be today or later';
  if (f.city.trim().length < 2) e.city = 'Enter the city';
  const lo = Number(f.budgetMin || 0);
  const hi = Number(f.budgetMax || 0);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < lo) e.budgetMax = 'Budget "to" must be ≥ "from"';
  const fee = Number(f.feeValue);
  if (!Number.isFinite(fee) || fee < 0 || (f.feeType === 'percent' && fee > 50)) e.feeValue = f.feeType === 'percent' ? '0–50 %' : 'Enter the fee in ₹';
  if (!f.clientName.trim()) e.clientName = 'Client name';
  if (!normalizeIndianMobile(f.clientPhone)) e.clientPhone = '10 digit mobile';
  if (!f.consent) e.consent = 'Ask the client first';
  return e;
}
