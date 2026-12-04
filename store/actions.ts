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
  Settings,
  YMD,
} from '@/lib/types';
import { claimReceiptNos } from '@/services/payments';
import { cloudStudioId } from './useAuth';
import { useStore } from './useStore';

const run = (fn: Parameters<ReturnType<typeof useStore.getState>['run']>[0]) => useStore.getState().run(fn);
const data = () => useStore.getState().data;

/* bookings */

export async function createBooking(input: BookingInput): Promise<string | null> {
  const r = newBookingRecords(input, todayYMD(), newId);
  const ok = await run((db) => M.createBooking(db, r.booking, r.events, r.milestones));
  return ok ? r.booking.id : null;
}

export const saveBooking = (b: Booking) => run((db) => M.upsertBooking(db, b));
export const deleteBooking = (id: string) => run((db) => M.deleteBooking(db, id));
export const setNotes = (id: string, notes: string) => run((db) => M.patchBooking(db, id, { notes }));
export const setLock = (id: string, lock: boolean) => run((db) => M.patchBooking(db, id, { lock }));
export const setStage = (id: string, stage: number) => run((db) => M.patchBooking(db, id, { stage }));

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
export const recordPayout = (crewId: string, amount: number, date: YMD, bookingId: string | null = null) =>
  run((db) => M.insertPayout(db, { id: newId(), crewId, bookingId, amount, date }));

/* leads */

export const saveLead = (l: Omit<Lead, 'id'> & { id?: string }) => run((db) => M.upsertLead(db, { ...l, id: l.id ?? newId() }));
export const deleteLead = (id: string) => run((db) => M.softDelete(db, 'leads', id));
export const moveLead = (l: Lead, dir: 1 | -1) => run((db) => M.upsertLead(db, { ...l, stage: Math.min(3, Math.max(0, l.stage + dir)) }));

/** "Booking banao": create a booking from the lead and mark the lead converted. Returns the new booking id. */
export async function convertLead(l: Lead): Promise<string | null> {
  const pkg = data().packages.find((p) => p.id === l.packageId) ?? null;
  const r = leadToBooking(l, data().settings.split, todayYMD(), newId, pkg);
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

export const setGst = (id: string, p: Partial<Pick<Booking, 'gst' | 'gstRate' | 'igst'>>) => run((db) => M.patchBooking(db, id, p));

/** Returns the booking's invoice number (assigning the next one in the series the first time). */
export async function ensureInvoiceNo(bookingId: string): Promise<string | null> {
  let no = '';
  const ok = await run(async (db) => {
    no = await M.assignInvoiceNo(db, bookingId, todayYMD());
  });
  return ok ? no : null;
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
