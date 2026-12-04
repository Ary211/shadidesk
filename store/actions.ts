/**
 * Everything the screens can change. Each action writes to SQLite (via store.run) and the
 * store reloads from SQLite, so what you see is always what is saved.
 */
import { newId } from '@/db';
import * as M from '@/db/mutations';
import { replaceAll, saveSettings as saveSettingsRow, setMuhurat as setMuhuratRows } from '@/db/repo';
import { leadToBooking, newBookingRecords, type BookingInput } from '@/lib/builders';
import { toggleOverride } from '@/lib/muhurat';
import { baakiAmount, msOf, stageAfterUnpay } from '@/lib/calc';
import { todayYMD } from '@/lib/dates';
import type {
  Booking,
  Contract,
  Crew,
  Data,
  EventType,
  Expense,
  LabOrder,
  Lead,
  Milestone,
  Package,
  PaymentMode,
  Quote,
  Settings,
  YMD,
} from '@/lib/types';
import { quoteToBooking } from '@/lib/quotes';
import { claimInvoiceNo } from '@/services/invoices';
import { claimReceiptNos } from '@/services/payments';
import { cloudStudioId } from './useAuth';
import { useSync } from './useSync';
import { useStore } from './useStore';

const run = (fn: Parameters<ReturnType<typeof useStore.getState>['run']>[0]) => useStore.getState().run(fn);
const data = () => useStore.getState().data;
/** Push this phone's changes before asking the server for something about them (errors: carry on). */
const syncNow = () =>
  useSync
    .getState()
    .syncNow()
    .catch(() => {});

/* bookings */

/** A GST-registered studio charges GST on new bookings by default (can be switched off per booking). */
const withGstDefaults = (b: Booking): Booking => {
  const s = data().settings;
  return { ...b, gst: !!s.gstin, gstRate: s.gstRate };
};

export async function createBooking(input: BookingInput): Promise<string | null> {
  const r = newBookingRecords(input, todayYMD(), newId);
  r.booking = withGstDefaults(r.booking);
  const ok = await run((db) => M.createBooking(db, r.booking, r.events, r.milestones));
  return ok ? r.booking.id : null;
}

export const saveBooking = (b: Booking) => run((db) => M.upsertBooking(db, b));
export const deleteBooking = (id: string) => run((db) => M.deleteBooking(db, id));
export const setNotes = (id: string, notes: string) => run((db) => M.patchBooking(db, id, { notes }));
export const setLock = (id: string, lock: boolean) => run((db) => M.patchBooking(db, id, { lock }));
export const setStage = (id: string, stage: number) => run((db) => M.patchBooking(db, id, { stage }));
/** Delivery due dates / links (phase 9b). */
export const patchBookingFields = (id: string, p: Partial<Pick<Booking, 'stageDues' | 'deliveryLinks' | 'autopilot'>>) =>
  run((db) => M.patchBooking(db, id, p));

/* events */

export const addEvent = (bookingId: string, e: { type: EventType; date: YMD; time: string; venue: string }) =>
  run((db) => M.upsertEventRow(db, { id: newId(), bookingId, ...e, venue: e.venue.trim(), crew: [], done: false }));
export const deleteEvent = (eventId: string) => run((db) => M.deleteEvent(db, eventId));
export const assignCrew = (eventId: string, crewId: string) => run((db) => M.assignCrew(db, eventId, crewId));
export const unassignCrew = (eventId: string, crewId: string) => run((db) => M.unassignCrew(db, eventId, crewId));

/* milestones */

export const addMilestone = (bookingId: string, m: { label: string; amount: number; due: YMD }) =>
  run((db) =>
    M.upsertMilestone(db, {
      id: newId(),
      bookingId,
      label: m.label.trim(),
      amount: m.amount,
      due: m.due,
      paid: false,
      paidOn: '',
      mode: '',
      receiptNo: '',
    }),
  );

export const deleteMilestone = (id: string) => run((db) => M.softDelete(db, 'milestones', id));

export const markPaid = (m: Milestone, mode: PaymentMode, date: YMD) =>
  run((db) => M.upsertMilestone(db, { ...m, paid: true, paidOn: date, mode }));

/** Money received against a milestone: the full due or a part of it. */
export const recordPayment = (m: Milestone, amount: number, mode: PaymentMode, date: YMD) =>
  run((db) => M.recordPayment(db, m, { id: newId(), amount, mode, date }));

/** Remove a hand-recorded part-payment. */
export const deletePayment = (id: string) => run((db) => M.deletePayment(db, id));

/** Undo a payment. If the booking was Delivered + locked, it drops back to Album print. */
export async function markUnpaid(m: Milestone): Promise<boolean> {
  const d = data();
  const b = d.bookings.find((x) => x.id === m.bookingId);
  return run(async (db) => {
    await db.withTransactionAsync(async () => {
      await M.unpayMilestone(db, m);
      if (b) {
        const online = d.payments.filter((p) => p.milestoneId === m.id && p.source === 'razorpay').reduce((a, p) => a + p.amount, 0);
        const after = msOf(d, b.id).map((x) => (x.id === m.id ? { ...x, paid: false, received: online } : x));
        const stage = stageAfterUnpay(b, baakiAmount(b.total, after));
        if (stage !== b.stage) await M.patchBooking(db, b.id, { stage });
      }
    });
  });
}

/* crew */

export const saveCrew = (c: Omit<Crew, 'id'> & { id?: string }) => run((db) => M.upsertCrew(db, { ...c, id: c.id ?? newId() }));
export const deleteCrew = (id: string) => run((db) => M.deleteCrew(db, id));
export const recordPayout = (
  crewId: string,
  amount: number,
  date: YMD,
  bookingId: string | null = null,
  opts: { eventId?: string | null; mode?: PaymentMode | '' } = {},
) => {
  // A payout for an event also counts as a cost of that event's booking.
  const ev = opts.eventId ? data().events.find((e) => e.id === opts.eventId) : undefined;
  return run((db) =>
    M.insertPayout(db, {
      id: newId(),
      crewId,
      bookingId: bookingId ?? ev?.bookingId ?? null,
      amount,
      date,
      eventId: ev?.id ?? null,
      mode: opts.mode ?? '',
    }),
  );
};
/** Agreed rate for one crew member on one event (null = back to their normal rate). */
export const setCrewRate = (eventId: string, crewId: string, rate: number | null) =>
  run((db) => M.setCrewRate(db, eventId, crewId, rate));

/* leads */

export const saveLead = (l: Omit<Lead, 'id'> & { id?: string }) => run((db) => M.upsertLead(db, { ...l, id: l.id ?? newId() }));
export const deleteLead = (id: string) => run((db) => M.softDelete(db, 'leads', id));
export const moveLead = (l: Lead, dir: 1 | -1) => run((db) => M.upsertLead(db, { ...l, stage: Math.min(3, Math.max(0, l.stage + dir)) }));

/** "Booking banao": create a booking from the lead and mark the lead converted. Returns the new booking id. */
export async function convertLead(l: Lead): Promise<string | null> {
  const pkg = data().packages.find((p) => p.id === l.packageId) ?? null;
  const r = leadToBooking(l, data().settings.split, todayYMD(), newId, pkg);
  r.booking = withGstDefaults(r.booking);
  const ok = await run(async (db) => {
    await db.withTransactionAsync(async () => {
      await M.upsertBooking(db, r.booking);
      for (const e of r.events) await M.upsertEventRow(db, e);
      for (const m of r.milestones) await M.upsertMilestone(db, m);
      await M.upsertLead(db, r.lead);
    });
  });
  return ok ? r.booking.id : null;
}

/* GST + invoice */

export type TaxPatch = Partial<Pick<Booking, 'gst' | 'gstRate' | 'igst' | 'clientGstin' | 'clientState' | 'clientAddress' | 'inclusions'>>;
export const setGst = (id: string, p: TaxPatch) => run((db) => M.patchBooking(db, id, p));

/**
 * Returns the booking's invoice number (giving it the next one in the series the first time).
 * Logged-in studio: the server gives the number (sync first so the booking is there). Phone-only: local counter.
 * Throws InvoiceError with a message for the user when the server can't be reached.
 */
export async function ensureInvoiceNo(bookingId: string): Promise<string | null> {
  const have = data().bookings.find((b) => b.id === bookingId)?.invoiceNo;
  if (have) return have;
  const sid = cloudStudioId();
  if (sid) {
    await syncNow();
    const no = await claimInvoiceNo(sid, bookingId);
    const ok = await run((db) => M.patchBooking(db, bookingId, { invoiceNo: no }));
    return ok ? no : null;
  }
  let no = '';
  const ok = await run(async (db) => {
    no = await M.assignInvoiceNo(db, bookingId, todayYMD());
  });
  return ok ? no : null;
}

/* quotations */

export const saveQuote = (q: Quote) => run((db) => M.upsertQuote(db, q));
export const deleteQuote = (id: string) => run((db) => M.softDelete(db, 'quotes', id));

/** Quote shared with the client: quote marked sent, lead moves to "Quote sent" (if it was New). */
export const markQuoteSent = (q: Quote, l: Lead) =>
  run(async (db) => {
    await db.withTransactionAsync(async () => {
      await M.upsertQuote(db, { ...q, status: q.status === 'accepted' ? 'accepted' : 'sent' });
      if (l.stage === 0) await M.upsertLead(db, { ...l, stage: 1 });
    });
  });

/** "Quote accepted": booking + events + payment schedule straight from the quote. Returns the booking id. */
export async function acceptQuote(l: Lead, q: Quote): Promise<string | null> {
  const d = data();
  const r = quoteToBooking(l, q, d.settings, todayYMD(), newId, d.packages);
  const ok = await run(async (db) => {
    await db.withTransactionAsync(async () => {
      await M.upsertBooking(db, r.booking);
      for (const e of r.events) await M.upsertEventRow(db, e);
      for (const m of r.milestones) await M.upsertMilestone(db, m);
      await M.upsertLead(db, r.lead);
      await M.upsertQuote(db, r.quote);
      // Terms the client accepted on the quote now belong to the booking too.
      for (const k of d.contracts.filter((x) => x.quoteId === q.id && !x.bookingId))
        await M.upsertContract(db, { ...k, bookingId: r.booking.id });
    });
  });
  return ok ? r.booking.id : null;
}

/** Number any new payments of this booking before its receipt is shown or sent. */
export const ensureReceiptNos = (bookingId: string) => {
  // Logged-in studio: numbers come from the server (offline: the receipt simply has no number yet).
  const sid = cloudStudioId();
  const claim = sid ? (n: number) => claimReceiptNos(sid, n) : undefined;
  return run(async (db) => {
    try {
      await M.assignReceiptNos(db, bookingId, todayYMD(), claim);
    } catch (e) {
      if (!claim) throw e; // offline: receipt goes out without a number, numbered next time
    }
  });
};

/* packages */

export const savePackage = (p: Omit<Package, 'id'> & { id?: string }) => run((db) => M.upsertPackage(db, { ...p, id: p.id ?? newId() }));
export const deletePackage = (id: string) => run((db) => M.deletePackage(db, id));

/* expenses */

export const saveExpense = (x: Omit<Expense, 'id'> & { id?: string }) => run((db) => M.upsertExpense(db, { ...x, id: x.id ?? newId() }));
export const deleteExpense = (id: string) => run((db) => M.softDelete(db, 'expenses', id));
export const deletePayout = (id: string) => run((db) => M.softDelete(db, 'crew_payouts', id));

/* Phase 7: gallery, lab orders, contracts, shot lists */

export const setEditor = (id: string, editorCrewId: string | null) => run((db) => M.patchBooking(db, id, { editorCrewId }));
export const setEventDone = (eventId: string, done: boolean) => run((db) => M.setEventDone(db, eventId, done));
export const setGallery = (id: string, galleryLink: string) => run((db) => M.patchBooking(db, id, { galleryLink: galleryLink.trim() }));
export const saveLabOrder = (x: Omit<LabOrder, 'id'> & { id?: string }) => run((db) => M.upsertLabOrder(db, { ...x, id: x.id ?? newId() }));
export const deleteLabOrder = (id: string) => run((db) => M.softDelete(db, 'lab_orders', id));
export const saveContract = (c: Contract) => run((db) => M.upsertContract(db, c));
export const deleteContract = (id: string) => run((db) => M.softDelete(db, 'contracts', id));
export const setShotTemplate = (type: EventType, items: string) => run((db) => M.setShotTemplate(db, type, items));
export const setShotDone = (eventId: string, item: string, done: boolean) => run((db) => M.setShotDone(db, eventId, item, done));

/* studio */

export const saveSettings = (s: Settings) => run((db) => saveSettingsRow(db, s));
export const saveMuhurat = (dates: YMD[]) => run((db) => setMuhuratRows(db, dates));
export const restoreData = (d: Data) => run((db) => replaceAll(db, d));

/* muhurat: long-press a calendar date */

/** Toggle my studio's muhurat mark for a date. Returns what the date is now. */
export async function toggleMuhurat(date: YMD): Promise<'muhurat' | 'normal' | null> {
  const d = data();
  // With no mark on the date, "in effect" == "in the central list", which is all the toggle needs.
  const t = toggleOverride(date, d.muhurat, d.muhuratOverrides);
  const ok = await run((db) => M.setMuhuratOverride(db, date, t === 'remove' ? null : t.action));
  if (!ok) return null;
  return useStore.getState().data.muhurat.includes(date) ? 'muhurat' : 'normal';
}
