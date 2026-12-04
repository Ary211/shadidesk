/**
 * Quotations: totals, checks, parsing stored JSON, and "Quote accepted" -> booking records. Pure and tested.
 */
import { packageText } from './builders';
import { addDays, isValidYMD } from './dates';
import { makeMilestones } from './milestones';
import { parsePositiveAmount } from './money';
import {
  BOOKING_EXTRAS,
  type Booking,
  type EventType,
  EVENT_TYPES,
  type IdGen,
  type Lead,
  type Milestone,
  type Package,
  type Quote,
  type QuoteEvent,
  type QuoteItem,
  QUOTE_STATUSES,
  type QuoteStatus,
  type Settings,
  SPLITS,
  type SplitKey,
  type WeddingEvent,
  type YMD,
} from './types';

export const DEFAULT_QUOTE_TERMS = `An advance is needed to block the date. The date is confirmed only after the advance is received.
Travel, stay and food outside the city are paid by the client.
Edited photos and film are delivered 45-60 days after the last event; the album after the client selects photos.
Final files and the album are handed over after full payment.
Prices are valid until the date on this quote.`;

export const QUOTE_VALID_DAYS = 15;
export const MAX_QUOTE_ITEMS = 20;
export const MAX_QUOTE_EVENTS = 12;

/* ---------- maths ---------- */

export const subtotalOf = (items: readonly QuoteItem[]) => items.reduce((a, i) => a + Math.max(0, Math.round(i.amount)), 0);

/** What the client pays: subtotal minus discount, never below 0. */
export const quoteTotal = (q: Pick<Quote, 'items' | 'discount'>) => Math.max(0, subtotalOf(q.items) - Math.max(0, Math.round(q.discount)));

/** "30% advance to book, 40% 7 days before the first event, 30% within 30 days after the last event." */
export function splitTerms(split: SplitKey): string {
  const parts: readonly number[] = SPLITS[split] ?? SPLITS['100'];
  if (parts.length === 1) return '100% advance to confirm the booking.';
  return (
    parts
      .map((p, i) =>
        i === 0
          ? `${p}% advance to book`
          : i === parts.length - 1
            ? `${p}% within 30 days after the last event`
            : `${p}% 7 days before the first event`,
      )
      .join(', ') + '.'
  );
}

/* ---------- building a quote ---------- */

/** Event types from a package's events text ("Haldi, Sangeet, Shaadi" -> Haldi, Sangeet, Wedding). Order kept, no repeats. */
export function eventTypesFromText(text: string): EventType[] {
  const out: EventType[] = [];
  for (const raw of text.split(/[,+/&\n]|\band\b/i)) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    const hit: EventType | undefined =
      t === 'shaadi' || t === 'wedding' || t === 'anand karaj' || t === 'pheras'
        ? 'Wedding'
        : /pre[\s-]?wedding/.test(t)
          ? 'Pre-wedding'
          : EVENT_TYPES.find((x) => t.includes(x.toLowerCase()));
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

export const itemFromPackage = (p: Package): QuoteItem => ({ name: p.name, details: p.deliverables, amount: p.price, packageId: p.id });

/** Events for a quote: the package's default events, all on the lead's date (edit later). */
export function eventsFor(pkgs: readonly Package[], date: YMD): QuoteEvent[] {
  const types: EventType[] = [];
  for (const p of pkgs) for (const t of eventTypesFromText(p.events)) if (!types.includes(t)) types.push(t);
  return (types.length ? types : (['Wedding'] as EventType[])).map((type) => ({ type, date }));
}

/** A fresh quote for a lead (the lead's package if it has one). */
export function newQuote(
  l: Lead,
  s: Pick<Settings, 'split' | 'quoteTerms'>,
  packages: readonly Package[],
  today: YMD,
  newId: IdGen,
): Quote {
  const pkg = packages.find((p) => p.id === l.packageId) ?? null;
  const date = isValidYMD(l.date) && l.date >= today ? l.date : addDays(today, 30);
  return {
    id: newId(),
    leadId: l.id,
    created: today,
    validUntil: addDays(today, QUOTE_VALID_DAYS),
    // No package on the lead: studios with packages pick one in the sheet; others start from the lead's budget.
    items: pkg
      ? [itemFromPackage(pkg)]
      : !packages.length && l.budget > 0
        ? [{ name: l.events.trim() || 'Wedding coverage', details: '', amount: l.budget, packageId: null }]
        : [],
    discount: 0,
    events: pkg
      ? eventsFor([pkg], date)
      : eventTypesFromText(l.events).length
        ? eventTypesFromText(l.events).map((type) => ({ type, date }))
        : [{ type: 'Wedding', date }],
    split: s.split,
    terms: s.quoteTerms.trim() || DEFAULT_QUOTE_TERMS,
    status: 'draft',
    bookingId: null,
  };
}

/* ---------- checks ---------- */

export type QuoteError = { field: 'items' | 'discount' | 'validUntil' | 'events'; message: string };

export function checkQuote(q: Quote, today: YMD): QuoteError | null {
  if (!q.items.length) return { field: 'items', message: 'Add at least one package or item' };
  if (q.items.length > MAX_QUOTE_ITEMS) return { field: 'items', message: `At most ${MAX_QUOTE_ITEMS} items` };
  for (const i of q.items) {
    if (!i.name.trim()) return { field: 'items', message: 'Every item needs a name' };
    if (!Number.isInteger(i.amount) || i.amount <= 0)
      return { field: 'items', message: `Price for "${i.name.trim()}" must be more than 0` };
  }
  if (!Number.isInteger(q.discount) || q.discount < 0) return { field: 'discount', message: 'Discount must be 0 or more' };
  if (q.discount >= subtotalOf(q.items)) return { field: 'discount', message: 'Discount must be less than the total' };
  if (!isValidYMD(q.validUntil) || q.validUntil < today) return { field: 'validUntil', message: 'Valid-until date must be today or later' };
  if (!q.events.length) return { field: 'events', message: 'Add at least one event' };
  if (q.events.length > MAX_QUOTE_EVENTS) return { field: 'events', message: `At most ${MAX_QUOTE_EVENTS} events` };
  if (q.events.some((e) => !isValidYMD(e.date))) return { field: 'events', message: 'Every event needs a valid date' };
  return null;
}

/** Amount typed in a form -> whole rupees (null if not a positive number). */
export const amountIn = (v: string) => parsePositiveAmount(v);

export const isExpired = (q: Pick<Quote, 'validUntil' | 'status'>, today: YMD) => q.status !== 'accepted' && q.validUntil < today;

/** The lead's latest quote (by created date, then position). */
export function latestQuote(quotes: readonly Quote[], leadId: string): Quote | undefined {
  let best: Quote | undefined;
  for (const q of quotes) if (q.leadId === leadId && (!best || q.created >= best.created)) best = q;
  return best;
}

/* ---------- stored JSON (DB + backup) ---------- */

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const int = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(str(v));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
};
const list = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string' || !v) return [];
  try {
    const x: unknown = JSON.parse(v);
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export const parseItems = (v: unknown): QuoteItem[] =>
  list(v)
    .filter(isObj)
    .slice(0, MAX_QUOTE_ITEMS)
    .map((x) => ({
      name: str(x.name).slice(0, 120),
      details: str(x.details).slice(0, 2000),
      amount: int(x.amount),
      packageId: str(x.packageId) || null,
    }));

export const parseEvents = (v: unknown): QuoteEvent[] =>
  list(v)
    .filter(isObj)
    .slice(0, MAX_QUOTE_EVENTS)
    .flatMap((x) => {
      const t = EVENT_TYPES.find((e) => e === x.type);
      return t && isValidYMD(x.date) ? [{ type: t, date: x.date }] : [];
    });

export const parseSplit = (v: unknown): SplitKey => (str(v) in SPLITS ? (str(v) as SplitKey) : '30-40-30');
export const parseStatus = (v: unknown): QuoteStatus =>
  (QUOTE_STATUSES as readonly string[]).includes(str(v)) ? (str(v) as QuoteStatus) : 'draft';

/* ---------- quote accepted -> booking ---------- */

/**
 * "Quote accepted": the booking, its events and payment schedule come straight from the quote, so nothing is
 * typed twice. The lead is marked Confirmed and linked; the quote is marked accepted.
 */
export function quoteToBooking(
  l: Lead,
  q: Quote,
  s: Pick<Settings, 'gstin' | 'gstRate'>,
  today: YMD,
  newId: IdGen,
  packages: readonly Package[],
): { booking: Booking; events: WeddingEvent[]; milestones: Milestone[]; lead: Lead; quote: Quote } {
  const id = newId();
  const total = quoteTotal(q);
  const pkg = q.items.length === 1 && q.items[0]!.packageId ? (packages.find((p) => p.id === q.items[0]!.packageId) ?? null) : null;
  const evs = [...q.events].sort((a, b) => a.date.localeCompare(b.date));
  const first = evs[0]?.date ?? today;
  const last = evs[evs.length - 1]?.date ?? first;
  const booking: Booking = {
    ...BOOKING_EXTRAS,
    gst: !!s.gstin,
    gstRate: s.gstRate,
    id,
    client: l.name,
    phone: l.phone,
    city: '',
    package: pkg ? packageText(pkg) : q.items.map((i) => i.name.trim()).join(' + '),
    inclusions: q.items
      .map((i) => i.details.trim())
      .filter(Boolean)
      .join('\n'),
    packageId: pkg?.id ?? l.packageId,
    total,
    created: today,
    notes: `From lead: ${l.source}${q.discount ? ` · quote discount ₹${q.discount}` : ''}`,
    stage: 0,
    lock: true,
  };
  const events: WeddingEvent[] = evs.map((e) => ({
    id: newId(),
    bookingId: id,
    type: e.type,
    date: e.date,
    time: '18:00',
    venue: '',
    crew: [],
    done: false,
  }));
  const milestones = total > 0 ? makeMilestones(total, q.split, first, last, today, id, newId) : [];
  return {
    booking,
    events,
    milestones,
    lead: { ...l, stage: 2, convertedBookingId: id },
    quote: { ...q, status: 'accepted', bookingId: id },
  };
}
