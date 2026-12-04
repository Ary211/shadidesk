/**
 * Turning form input into records, plus message/receipt text. Pure and tested.
 */
import { baakiAmount, eventsOf, msOf, paidAmount } from './calc';
import { fmtShort, isValidYMD } from './dates';
import { makeMilestones } from './milestones';
import { parseAmount, parsePositiveAmount, rs } from './money';
import {
  BOOKING_EXTRAS,
  type Booking,
  type Data,
  type EventType,
  type IdGen,
  type Lead,
  type Milestone,
  type Package,
  type Settings,
  type SplitKey,
  type WeddingEvent,
  type YMD,
  EVENT_TYPES,
} from './types';
import { fillTemplate, firstName, normalizeIndianMobile } from './whatsapp';

export type Errors<K extends string> = Partial<Record<K, string>>;

/* ---------- booking form ---------- */

export interface BookingInput {
  client: string;
  phone: string;
  city: string;
  pkg: string;
  total: string;
  // first event (new booking only)
  type?: EventType;
  date?: string;
  venue?: string;
  split?: SplitKey;
  /** Picked from Studio > Packages (optional). */
  packageId?: string | null;
}

export type BookingField = 'client' | 'phone' | 'total' | 'date';

export function validateBooking(i: BookingInput, isNew: boolean): Errors<BookingField> {
  const e: Errors<BookingField> = {};
  if (!i.client.trim()) e.client = 'Client ka naam daalo';
  if (!normalizeIndianMobile(i.phone)) e.phone = '10 digit mobile number daalo';
  if (parsePositiveAmount(i.total) === null) e.total = 'Amount 0 se zyada hona chahiye';
  if (isNew && !isValidYMD(i.date)) e.date = 'Sahi date chuno';
  return e;
}

/** Records for a new booking: booking + first event + auto milestones. Call validateBooking first. */
export function newBookingRecords(
  i: BookingInput,
  today: YMD,
  newId: IdGen,
): { booking: Booking; events: WeddingEvent[]; milestones: Milestone[] } {
  const id = newId();
  const total = parsePositiveAmount(i.total) ?? 0;
  const date = i.date && isValidYMD(i.date) ? i.date : today;
  const booking: Booking = {
    ...BOOKING_EXTRAS,
    packageId: i.packageId ?? null,
    id,
    client: i.client.trim(),
    phone: normalizeIndianMobile(i.phone) ?? i.phone.trim(),
    city: i.city.trim(),
    package: i.pkg.trim(),
    total,
    created: today,
    notes: '',
    stage: 0,
    lock: true,
  };
  const event: WeddingEvent = {
    id: newId(),
    bookingId: id,
    type: i.type ?? 'Shaadi',
    date,
    time: '18:00',
    venue: (i.venue ?? '').trim(),
    crew: [],
  };
  const milestones = makeMilestones(total, i.split ?? '30-40-30', date, date, today, id, newId);
  return { booking, events: [event], milestones };
}

/** Apply edit-form input to an existing booking (events/milestones untouched). */
export function editedBooking(b: Booking, i: BookingInput): Booking {
  return {
    ...b,
    client: i.client.trim(),
    phone: normalizeIndianMobile(i.phone) ?? i.phone.trim(),
    city: i.city.trim(),
    package: i.pkg.trim(),
    total: parsePositiveAmount(i.total) ?? b.total,
    packageId: i.packageId === undefined ? b.packageId : i.packageId,
  };
}

/** "Gold: Haldi, Sangeet, Shaadi" - the package text saved on a booking. */
export const packageText = (p: Pick<Package, 'name' | 'events'>) => (p.events ? `${p.name}: ${p.events}` : p.name);

/* ---------- lead -> booking ---------- */

/** Guess the event type from the lead's free text ("Haldi, Shaadi" -> Haldi). Defaults to Shaadi. */
export function guessEventType(text: string): EventType {
  const t = text.toLowerCase();
  return EVENT_TYPES.find((x) => t.includes(x.toLowerCase())) ?? 'Shaadi';
}

export function leadToBooking(
  l: Lead,
  split: SplitKey,
  today: YMD,
  newId: IdGen,
  pkg: Package | null = null,
): { booking: Booking; events: WeddingEvent[]; milestones: Milestone[]; lead: Lead } {
  const id = newId();
  const total = Math.max(0, Math.round(l.budget || pkg?.price || 0));
  const date = isValidYMD(l.date) ? l.date : today;
  const booking: Booking = {
    ...BOOKING_EXTRAS,
    packageId: pkg?.id ?? l.packageId,
    id,
    client: l.name,
    phone: l.phone,
    city: '',
    package: pkg ? packageText(pkg) : l.events,
    total,
    created: today,
    notes: 'Lead se aaya: ' + l.source,
    stage: 0,
    lock: true,
  };
  const events: WeddingEvent[] = [{ id: newId(), bookingId: id, type: guessEventType(l.events), date, time: '18:00', venue: '', crew: [] }];
  const milestones = total > 0 ? makeMilestones(total, split, date, date, today, id, newId) : [];
  return { booking, events, milestones, lead: { ...l, stage: 2, convertedBookingId: id } };
}

/* ---------- small forms ---------- */

export function validateEvent(i: { date: string; time: string }): Errors<'date' | 'time'> {
  const e: Errors<'date' | 'time'> = {};
  if (!isValidYMD(i.date)) e.date = 'Sahi date chuno';
  if (i.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time)) e.time = 'Time HH:MM mein';
  return e;
}

export function validateMilestone(i: { label: string; amount: string; due: string }): Errors<'label' | 'amount' | 'due'> {
  const e: Errors<'label' | 'amount' | 'due'> = {};
  if (!i.label.trim()) e.label = 'Label daalo';
  if (parsePositiveAmount(i.amount) === null) e.amount = 'Amount 0 se zyada';
  if (!isValidYMD(i.due)) e.due = 'Sahi date chuno';
  return e;
}

export function validateCrew(i: { name: string; role: string; rate: string; phone: string }): Errors<'name' | 'role' | 'rate' | 'phone'> {
  const e: Errors<'name' | 'role' | 'rate' | 'phone'> = {};
  if (!i.name.trim()) e.name = 'Naam daalo';
  if (!i.role.trim()) e.role = 'Kaam daalo';
  if (parseAmount(i.rate) === null) e.rate = 'Rate number mein';
  if (i.phone.trim() && !normalizeIndianMobile(i.phone)) e.phone = '10 digit mobile ya khaali chhodo';
  return e;
}

export function validateLead(i: {
  name: string;
  phone: string;
  date: string;
  budget: string;
}): Errors<'name' | 'phone' | 'date' | 'budget'> {
  const e: Errors<'name' | 'phone' | 'date' | 'budget'> = {};
  if (!i.name.trim()) e.name = 'Naam daalo';
  if (!normalizeIndianMobile(i.phone)) e.phone = '10 digit mobile number daalo';
  if (!isValidYMD(i.date)) e.date = 'Sahi date chuno';
  if (i.budget.trim() && parseAmount(i.budget) === null) e.budget = 'Budget number mein';
  return e;
}

/* ---------- messages ---------- */

export function reminderText(s: Settings, b: Booking, m: Milestone): string {
  return fillTemplate(s.reminderTemplate, {
    client: firstName(b.client),
    studio: s.studio,
    label: m.label,
    amount: rs(m.amount),
    due: fmtShort(m.due),
    upi: s.upi,
  });
}

export function quoteText(s: Settings, l: Lead): string {
  return fillTemplate(s.quoteTemplate, {
    name: firstName(l.name),
    studio: s.studio,
    events: l.events,
    date: fmtShort(l.date),
    budget: rs(l.budget),
  });
}

export function receiptText(data: Data, b: Booking, today: YMD): string {
  const s = data.settings;
  const ms = msOf(data, b.id);
  const evs = eventsOf(data, b.id);
  const paidLines = ms
    .filter((m) => m.paid)
    .sort((x, y) => x.paidOn.localeCompare(y.paidOn))
    .map((m) => `  ${fmtShort(m.paidOn)}  ${m.label}  ${rs(m.amount)}${m.mode ? ` (${m.mode})` : ''}`);
  const contact = [s.owner, s.phone, s.upi ? 'UPI ' + s.upi : ''].filter(Boolean).join(' · ');
  return [
    s.studio,
    'Receipt · ' + fmtShort(today),
    '',
    'Client: ' + b.client,
    ...(b.package ? ['Package: ' + b.package] : []),
    'Events: ' + (evs.map((e) => `${e.type} ${fmtShort(e.date)}`).join(', ') || '—'),
    '',
    'Payments mili:',
    ...(paidLines.length ? paidLines : ['  Abhi koi nahi']),
    '',
    'Total: ' + rs(b.total),
    'Mila: ' + rs(paidAmount(ms)),
    'Baaki: ' + rs(baakiAmount(b.total, ms)),
    ...(contact ? ['', contact] : []),
  ].join('\n');
}
