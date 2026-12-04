/**
 * Business numbers for the Reports screen and the booking profit card. Pure and tested.
 *
 * Definitions (kept simple on purpose, so the owner can check them by hand):
 *  - Collected in a month = milestones marked paid with paidOn in that month.
 *  - Costs in a month     = expenses dated in that month + ALL crew payouts dated in that month.
 *  - Profit in a month    = collected - costs (cash view: money in minus money out).
 *  - Pending in a month   = what is still unpaid of the payments that fall due in that month.
 *  - General expenses     = expenses with no booking (rent, software...): counted in the month, never in a booking's profit.
 *  - Booking profit       = booking total - its expenses - crew payouts linked to it.
 *  - Conversion %         = leads turned into bookings / all leads.
 */
import { format } from 'date-fns';
import { baakiAmount, msOf, paidAmount } from './calc';
import { dueOf, receiptLines } from './payments';
import { parseYMD } from './dates';
import { firstName, fillTemplate } from './whatsapp';
import type { Booking, Data, Settings, YMD } from './types';

/** 'YYYY-MM' */
export type YM = string;

/** The last `n` months ending with today's month, oldest first. */
export function lastMonths(today: YMD, n: number): YM[] {
  const d = parseYMD(today);
  return Array.from({ length: n }, (_, i) => format(new Date(d.getFullYear(), d.getMonth() - (n - 1 - i), 1), 'yyyy-MM'));
}

export function monthLabel(ym: YM): string {
  return format(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1), 'MMM yy');
}

const ym = (d: string) => d.slice(0, 7);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export interface MonthRow {
  month: YM;
  collected: number;
  expenses: number;
  payouts: number;
  profit: number;
  /** Still unpaid, of the milestones due in this month. */
  pending: number;
  /** Part of `expenses` that is not tied to a booking. */
  general: number;
  /** Bookings created this month (by booking date). */
  newBookings: number;
}

export function monthly(data: Data, months: YM[]): MonthRow[] {
  const live = new Set(data.bookings.map((b) => b.id));
  return months.map((m) => {
    const collected = sum(
      data.milestones
        .filter((x) => live.has(x.bookingId))
        .flatMap((x) => receiptLines(x, data.payments ?? []))
        .filter((l) => ym(l.date) === m)
        .map((l) => l.amount),
    );
    const monthExp = data.expenses.filter((x) => ym(x.date) === m);
    const expenses = sum(monthExp.map((x) => x.amount));
    const general = sum(monthExp.filter((x) => x.bookingId === null).map((x) => x.amount));
    const pending = sum(data.milestones.filter((x) => live.has(x.bookingId) && !x.paid && ym(x.due) === m).map(dueOf));
    const payouts = sum(data.payouts.filter((x) => ym(x.date) === m).map((x) => x.amount));
    return {
      month: m,
      collected,
      expenses,
      payouts,
      profit: collected - expenses - payouts,
      pending,
      general,
      newBookings: data.bookings.filter((b) => ym(b.created) === m).length,
    };
  });
}

export interface BookingProfit {
  total: number;
  expenses: number;
  crew: number;
  cost: number;
  profit: number;
  /** Profit as % of total (0 when total is 0). */
  margin: number;
}

export function bookingProfit(data: Pick<Data, 'expenses' | 'payouts'>, b: Booking): BookingProfit {
  const expenses = sum(data.expenses.filter((x) => x.bookingId === b.id).map((x) => x.amount));
  const crew = sum(data.payouts.filter((x) => x.bookingId === b.id).map((x) => x.amount));
  const cost = expenses + crew;
  const profit = b.total - cost;
  return { total: b.total, expenses, crew, cost, profit, margin: b.total > 0 ? Math.round((profit / b.total) * 100) : 0 };
}

/** "Referral (Mehra family)" -> "Referral"; blank -> "Unknown". */
export function sourceKey(src: string): string {
  const s = src.replace(/\(.*$/, '').trim();
  if (!s) return 'Unknown';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface SourceRow {
  source: string;
  leads: number;
  won: number;
}

export const isWon = (l: { stage: number; convertedBookingId: string | null }) => l.convertedBookingId !== null || l.stage === 2;

export interface Summary {
  totalBooked: number;
  collected: number;
  outstanding: number;
  bookings: number;
  avgBooking: number;
  leads: number;
  won: number;
  lost: number;
  conversion: number;
  sources: SourceRow[];
  expenses: number;
  crew: number;
  profit: number;
}

export function summary(data: Data): Summary {
  let collected = 0;
  let outstanding = 0;
  for (const b of data.bookings) {
    const ms = msOf(data, b.id);
    collected += Math.min(b.total, paidAmount(ms));
    outstanding += baakiAmount(b.total, ms);
  }
  const totalBooked = sum(data.bookings.map((b) => b.total));
  const won = data.leads.filter(isWon).length;
  const lost = data.leads.filter((l) => !isWon(l) && l.stage === 3).length;
  const bySource = new Map<string, SourceRow>();
  for (const l of data.leads) {
    const k = sourceKey(l.source);
    const r = bySource.get(k) ?? { source: k, leads: 0, won: 0 };
    r.leads++;
    if (isWon(l)) r.won++;
    bySource.set(k, r);
  }
  const expenses = sum(data.expenses.map((x) => x.amount));
  const crew = sum(data.payouts.map((x) => x.amount));
  return {
    totalBooked,
    collected,
    outstanding,
    bookings: data.bookings.length,
    avgBooking: data.bookings.length ? Math.round(totalBooked / data.bookings.length) : 0,
    leads: data.leads.length,
    won,
    lost,
    conversion: data.leads.length ? Math.round((won / data.leads.length) * 100) : 0,
    sources: [...bySource.values()].sort((a, b) => b.leads - a.leads || b.won - a.won || a.source.localeCompare(b.source)),
    expenses,
    crew,
    profit: collected - expenses - crew,
  };
}

/* ---------- review request ---------- */

export const DEFAULT_REVIEW_TEMPLATE =
  'Namaste {client} ji! {studio} ko aapki shaadi ka hissa banne dene ke liye dil se shukriya 🙏 Agar aapko hamara kaam pasand aaya, to 1 minute nikaal ke Google pe review de dijiye: {link}';

export function reviewText(s: Pick<Settings, 'studio' | 'reviewLink'>, b: Pick<Booking, 'client'>): string {
  return fillTemplate(DEFAULT_REVIEW_TEMPLATE, { client: firstName(b.client), studio: s.studio, link: s.reviewLink.trim() });
}
