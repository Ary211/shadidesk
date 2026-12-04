/**
 * Crew / freelancer payouts per event: agreed rate (default = their rate per event), paid, balance. Pure and tested.
 * Earned = agreed rates of their events that have happened (date <= today). Balance = earned - everything paid.
 */
import { type Booking, type Crew, type CrewPayout, type Data, PAYMENT_MODES, type PaymentMode, type WeddingEvent, type YMD } from './types';

export const parseManualMode = (v: unknown): PaymentMode | '' =>
  (PAYMENT_MODES as readonly string[]).includes(String(v ?? '')) ? (String(v) as PaymentMode) : '';

/** Agreed rate for this crew member on this event. */
export const rateFor = (e: Pick<WeddingEvent, 'rates'>, c: Pick<Crew, 'id' | 'rate'>) => e.rates?.[c.id] ?? c.rate;

export interface LedgerRow {
  event: WeddingEvent;
  booking: Booking | undefined;
  rate: number;
  /** Paid against this event. */
  paid: number;
  balance: number;
  /** Event date has come (counts as earned). */
  due: boolean;
}

export interface CrewLedger {
  rows: LedgerRow[];
  earned: number;
  upcoming: number;
  paid: number;
  /** Paid but not tied to one of their events. */
  general: number;
  balance: number;
}

export function crewLedger(c: Crew, data: Pick<Data, 'events' | 'payouts' | 'bookings'>, today: YMD): CrewLedger {
  const mine = data.events.filter((e) => e.crew.includes(c.id)).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const ids = new Set(mine.map((e) => e.id));
  const pays = data.payouts.filter((p) => p.crewId === c.id);
  const paidFor = new Map<string, number>();
  let general = 0;
  for (const p of pays) {
    if (p.eventId && ids.has(p.eventId)) paidFor.set(p.eventId, (paidFor.get(p.eventId) ?? 0) + p.amount);
    else general += p.amount;
  }
  const byId = new Map(data.bookings.map((b) => [b.id, b]));
  let earned = 0;
  let upcoming = 0;
  const rows = mine.map((e) => {
    const rate = rateFor(e, c);
    const due = e.date <= today;
    if (due) earned += rate;
    else upcoming += rate;
    const paid = paidFor.get(e.id) ?? 0;
    return { event: e, booking: byId.get(e.bookingId), rate, paid, balance: Math.max(0, rate - paid), due };
  });
  const paid = pays.reduce((a, p) => a + p.amount, 0);
  return { rows, earned, upcoming, paid, general, balance: Math.max(0, earned - paid) };
}

/** "Kisko kitna dena hai": everyone with a balance, biggest first. */
export function payoutsDue(data: Pick<Data, 'crew' | 'events' | 'payouts' | 'bookings'>, today: YMD): { crew: Crew; balance: number }[] {
  return data.crew
    .map((c) => ({ crew: c, balance: crewLedger(c, data, today).balance }))
    .filter((x) => x.balance > 0)
    .sort((a, b) => b.balance - a.balance || a.crew.name.localeCompare(b.crew.name));
}

/** Payout check: whole rupees, > 0, at most ₹1 crore. */
export function checkPayout(amount: number | null): string | null {
  if (amount === null || !Number.isInteger(amount) || amount <= 0) return 'Amount must be more than 0';
  if (amount > 10_000_000) return 'Amount is too large';
  return null;
}

/** Payout lines for one crew member, newest first (for the history list). */
export const payoutsOf = (crewId: string, payouts: readonly CrewPayout[]) =>
  payouts.filter((p) => p.crewId === crewId).sort((a, b) => b.date.localeCompare(a.date));

/* ---------- crew member's own view (from the server's my_earnings(); no client money) ---------- */

export interface EarningRow {
  studioId: string;
  studio: string;
  eventId: string | null;
  type: string;
  date: YMD;
  client: string;
  rate: number;
  paid: number;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
export function parseEarnings(rows: unknown): EarningRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => {
    if (typeof r !== 'object' || r === null) return [];
    const o = r as Record<string, unknown>;
    return [
      {
        studioId: String(o.studio_id ?? ''),
        studio: String(o.studio ?? ''),
        eventId: o.event_id == null ? null : String(o.event_id),
        type: String(o.type ?? ''),
        date: String(o.date ?? ''),
        client: String(o.client ?? ''),
        rate: num(o.rate),
        paid: num(o.paid),
      },
    ];
  });
}

/** Totals for "Meri kamaai": earned (events done), paid, balance. */
export function earningTotals(rows: readonly EarningRow[], today: YMD): { earned: number; paid: number; balance: number; upcoming: number } {
  let earned = 0;
  let upcoming = 0;
  let paid = 0;
  for (const r of rows) {
    paid += r.paid;
    if (!r.eventId) continue;
    if (r.date <= today) earned += r.rate;
    else upcoming += r.rate;
  }
  return { earned, paid, balance: Math.max(0, earned - paid), upcoming };
}
