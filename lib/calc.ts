/**
 * Pure business calculations. Nothing here reads the clock: `today` is always passed in,
 * so tests can say "pretend today is 3 Dec" and get the same answer every time.
 */
import { dueOf, receivedOf } from './payments';
import { diffDays } from './dates';
import {
  type Booking,
  type Crew,
  type CrewPayout,
  type Data,
  type Lead,
  type Milestone,
  type WeddingEvent,
  type YMD,
  LEAD_LOST,
  STAGE_ALBUM_PRINT,
  STAGE_DELIVERED,
} from './types';

/* ---------- per booking ---------- */

export function msOf(data: Pick<Data, 'milestones'>, bookingId: string): Milestone[] {
  return data.milestones.filter((m) => m.bookingId === bookingId);
}

export function eventsOf(data: Pick<Data, 'events'>, bookingId: string): WeddingEvent[] {
  return data.events.filter((e) => e.bookingId === bookingId).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

/** Money received ("Aa gaya"): paid milestones + part-payments of the others. */
export function paidAmount(ms: Milestone[]): number {
  return ms.reduce((a, m) => a + receivedOf(m), 0);
}

/** Remaining amount ("Baaki"), never negative even if the client overpaid. */
export function baakiAmount(total: number, ms: Milestone[]): number {
  return Math.max(0, total - paidAmount(ms));
}

/** Milestones total minus booking total. 0 = fine; >0 = milestones zyada; <0 = kam. */
export function milestoneMismatch(total: number, ms: Milestone[]): number {
  return ms.reduce((a, m) => a + m.amount, 0) - total;
}

export type MsStatus = 'paid' | 'overdue' | 'soon' | 'later';

/**
 * paid: done. overdue: due date has passed (due *today* is NOT overdue).
 * soon: due within the next 7 days (including today). later: further away.
 */
export function milestoneStatus(m: Milestone, today: YMD): MsStatus {
  if (m.paid) return 'paid';
  if (m.due < today) return 'overdue';
  return diffDays(m.due, today) <= 7 ? 'soon' : 'later';
}

/** Earliest event date, or the booking's created date if it has no events. */
export function firstEventDate(events: WeddingEvent[], fallback: YMD): YMD {
  return events.reduce<YMD | null>((a, e) => (a === null || e.date < a ? e.date : a), null) ?? fallback;
}

export function lastEventDate(events: WeddingEvent[], fallback: YMD): YMD {
  return events.reduce<YMD | null>((a, e) => (a === null || e.date > a ? e.date : a), null) ?? fallback;
}

export type BookingStatus =
  | { kind: 'paid' } // Poora paid
  | { kind: 'overdue' }
  | { kind: 'stage'; stage: number } // all events done: show delivery stage
  | { kind: 'upcoming' };

/** Status chip for the bookings list (same priority as the prototype). */
export function bookingStatus(b: Booking, ms: Milestone[], events: WeddingEvent[], today: YMD): BookingStatus {
  if (baakiAmount(b.total, ms) === 0) return { kind: 'paid' };
  if (ms.some((m) => milestoneStatus(m, today) === 'overdue')) return { kind: 'overdue' };
  if (lastEventDate(events, b.created) < today) return { kind: 'stage', stage: b.stage };
  return { kind: 'upcoming' };
}

/* ---------- delivery lock ---------- */

/** "Delivered" is blocked while lock is on and money is still due. */
export function isDeliveryBlocked(b: Booking, baaki: number, targetStage: number): boolean {
  return targetStage === STAGE_DELIVERED && b.lock && baaki > 0;
}

/** After undoing a payment, a locked+delivered booking with money due drops back to "Album print". */
export function stageAfterUnpay(b: Booking, baakiAfter: number): number {
  return b.stage === STAGE_DELIVERED && b.lock && baakiAfter > 0 ? STAGE_ALBUM_PRINT : b.stage;
}

/** Bookings stuck at "Album print" with lock on and money due (Aaj warning). */
export function lockedAlbums(data: Data): { booking: Booking; baaki: number }[] {
  return data.bookings
    .filter((b) => b.lock && b.stage === STAGE_ALBUM_PRINT)
    .map((b) => ({ booking: b, baaki: baakiAmount(b.total, msOf(data, b.id)) }))
    .filter((x) => x.baaki > 0);
}

/* ---------- season dashboard ---------- */

export interface Season {
  total: number;
  collected: number;
  baaki: number;
  overdue: number;
  upcoming: number;
  pctCollected: number;
  pctUpcoming: number;
  pctOverdue: number;
}

/**
 * Season money bar. baaki is summed per booking (an overpaid booking can't hide another's dues).
 * overdue is capped at baaki so the three parts never add up past 100%.
 */
export function season(data: Data, today: YMD): Season {
  let total = 0;
  let collected = 0;
  let baaki = 0;
  let overdue = 0;
  for (const b of data.bookings) {
    const ms = msOf(data, b.id);
    const bk = baakiAmount(b.total, ms);
    const od = ms.filter((m) => milestoneStatus(m, today) === 'overdue').reduce((a, m) => a + dueOf(m), 0);
    total += b.total;
    collected += Math.min(paidAmount(ms), b.total);
    baaki += bk;
    overdue += Math.min(od, bk);
  }
  const upcoming = Math.max(0, baaki - overdue);
  const p = (v: number) => (total > 0 ? Math.round((v / total) * 1000) / 10 : 0);
  return {
    total,
    collected,
    baaki,
    overdue,
    upcoming,
    pctCollected: p(collected),
    pctUpcoming: p(upcoming),
    pctOverdue: p(overdue),
  };
}

export interface DueItem {
  booking: Booking;
  milestone: Milestone;
  status: MsStatus;
}

/** "Paisa wasooli": unpaid milestones that are overdue or due within `days`, oldest first. */
export function wasooli(data: Data, today: YMD, days = 14): DueItem[] {
  const byId = new Map(data.bookings.map((b) => [b.id, b]));
  return data.milestones
    .filter((m) => !m.paid && diffDays(m.due, today) <= days)
    .flatMap((m) => {
      const booking = byId.get(m.bookingId);
      return booking ? [{ booking, milestone: m, status: milestoneStatus(m, today) }] : [];
    })
    .sort((a, b) => a.milestone.due.localeCompare(b.milestone.due) || b.milestone.amount - a.milestone.amount);
}

export interface EventItem {
  booking: Booking;
  event: WeddingEvent;
}

/** Events from today up to `days` ahead, in date+time order. */
export function upcomingEvents(data: Data, today: YMD, days = 14): EventItem[] {
  const byId = new Map(data.bookings.map((b) => [b.id, b]));
  return data.events
    .filter((e) => e.date >= today && diffDays(e.date, today) <= days)
    .flatMap((e) => {
      const booking = byId.get(e.bookingId);
      return booking ? [{ booking, event: e }] : [];
    })
    .sort((a, b) => (a.event.date + a.event.time).localeCompare(b.event.date + b.event.time));
}

/** Leads still being worked on (Naya + Quote bheja), not converted. */
export function newLeadsCount(leads: Lead[]): number {
  return leads.filter((l) => l.stage < 2 && !l.convertedBookingId).length;
}

/** Leads shown in the pipeline (converted ones are hidden). */
export function openLeads(leads: Lead[]): Lead[] {
  return leads.filter((l) => !l.convertedBookingId);
}

/* ---------- crew ---------- */

export interface Clash {
  date: YMD;
  crewId: string;
  items: EventItem[];
}

/** Same crew member on 2+ events on the same date, for today or later. */
export function clashes(data: Data, today: YMD): Clash[] {
  const byId = new Map(data.bookings.map((b) => [b.id, b]));
  const map = new Map<string, Clash>();
  for (const e of data.events) {
    if (e.date < today) continue;
    const booking = byId.get(e.bookingId);
    if (!booking) continue;
    for (const crewId of new Set(e.crew)) {
      const key = e.date + '|' + crewId;
      const c = map.get(key) ?? { date: e.date, crewId, items: [] };
      c.items.push({ booking, event: e });
      map.set(key, c);
    }
  }
  return [...map.values()]
    .filter((c) => c.items.length > 1)
    .sort((a, b) => a.date.localeCompare(b.date) || a.crewId.localeCompare(b.crewId));
}

/** Set of event ids involved in any clash (for red chips). */
export function clashEventIds(cl: Clash[]): Set<string> {
  return new Set(cl.flatMap((c) => c.items.map((i) => i.event.id)));
}

export interface CrewStats {
  done: number;
  upcoming: number;
  earned: number;
  paid: number;
  due: number;
}

/** Events on or before today count as done (matches the prototype). Earned = sum of agreed rates of done events. */
export function crewStats(crew: Crew, events: WeddingEvent[], payouts: CrewPayout[], today: YMD): CrewStats {
  let done = 0;
  let upcoming = 0;
  let earned = 0;
  for (const e of events) {
    if (!e.crew.includes(crew.id)) continue;
    if (e.date <= today) {
      done++;
      earned += e.rates?.[crew.id] ?? crew.rate; // agreed rate for that event (phase 9b)
    } else upcoming++;
  }
  const paid = payouts.filter((p) => p.crewId === crew.id).reduce((a, p) => a + p.amount, 0);
  return { done, upcoming, earned, paid, due: Math.max(0, earned - paid) };
}

/** Lead is still "open" for peak counting: not lost and not already converted. */
export function isLiveLead(l: Lead): boolean {
  return l.stage < LEAD_LOST && !l.convertedBookingId;
}
