/**
 * Delivery tracking: 7 stages, a due date per stage, overdue checks and delivery links. Pure and tested.
 * A stage's due date is the one set on the booking, else STAGE_DEFAULT_DAYS after the last event.
 * "Overdue" = the NEXT stage (the work in progress) is past its due date and the booking isn't delivered.
 */
import { addDays, diffDays, isValidYMD } from './dates';
import { type Booking, type Data, STAGE_DEFAULT_DAYS, STAGE_DELIVERED, STAGES, type YMD } from './types';

export const MAX_LINKS = 10;

/** Stored JSON -> {stage index: date}. Unknown keys and bad dates are dropped. */
export function parseStageDues(v: unknown): Record<string, YMD> {
  let o: unknown = v;
  if (typeof v === 'string') {
    try {
      o = JSON.parse(v || '{}');
    } catch {
      return {};
    }
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return {};
  const out: Record<string, YMD> = {};
  for (const [k, d] of Object.entries(o as Record<string, unknown>)) {
    const i = Number(k);
    if (Number.isInteger(i) && i >= 1 && i <= STAGE_DELIVERED && isValidYMD(d)) out[String(i)] = d;
  }
  return out;
}

/** Due date of stage `i` for a booking whose last event is `lastEvent`. */
export function stageDue(b: Pick<Booking, 'stageDues'>, lastEvent: YMD, i: number): YMD {
  return b.stageDues?.[String(i)] ?? addDays(lastEvent, STAGE_DEFAULT_DAYS[i] ?? 60);
}

/** All 7 due dates (index = stage). */
export const stageDueList = (b: Pick<Booking, 'stageDues'>, lastEvent: YMD): YMD[] => STAGES.map((_, i) => stageDue(b, lastEvent, i));

export interface LateDelivery {
  booking: Booking;
  /** The stage being worked on (current + 1). */
  next: number;
  due: YMD;
  daysLate: number;
}

/** Bookings whose next delivery stage is past due (shoot over, not delivered). Most late first. */
export function lateDeliveries(data: Pick<Data, 'bookings' | 'events'>, today: YMD): LateDelivery[] {
  const last = new Map<string, YMD>();
  for (const e of data.events) if (!last.has(e.bookingId) || e.date > last.get(e.bookingId)!) last.set(e.bookingId, e.date);
  const out: LateDelivery[] = [];
  for (const b of data.bookings) {
    const le = last.get(b.id);
    if (!le || le >= today || b.stage >= STAGE_DELIVERED) continue;
    const next = b.stage + 1;
    const due = stageDue(b, le, next);
    if (due < today) out.push({ booking: b, next, due, daysLate: diffDays(today, due) });
  }
  return out.sort((a, b) => b.daysLate - a.daysLate || a.booking.client.localeCompare(b.booking.client));
}

/** Typed links -> clean list. Error text if a line isn't an http(s) link or there are too many. */
export function checkLinks(text: string): { links: string[]; error: string | null } {
  const links = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (links.length > MAX_LINKS) return { links, error: `At most ${MAX_LINKS} links` };
  const bad = links.find((l) => !/^https?:\/\/\S+$/i.test(l));
  if (bad) return { links, error: 'Each line must be a link starting with https://' };
  if (links.join('\n').length > 2000) return { links, error: 'Links are too long' };
  return { links, error: null };
}

/** WhatsApp text sharing the delivery links with the client (Hinglish, like the other messages). */
export function deliveryText(client: string, studio: string, links: readonly string[]): string {
  return `Namaste ${client} ji! ${studio} ki taraf se aapki photos/film ready hain 🎉\n${links.join('\n')}\nDownload kar lijiye, link kuch dino baad expire ho sakta hai. Shukriya 🙏`;
}
