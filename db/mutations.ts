/**
 * Single-record writes. Each sets updated_at; deletes are soft (deleted_at) so they sync to other devices.
 * Multi-row changes run in one transaction: all or nothing.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { nextInvoice } from '@/lib/gst';
import { planReceiptNos } from '@/lib/receipt';
import type {
  Booking,
  Contract,
  Crew,
  CrewPayout,
  EventType,
  Expense,
  LabOrder,
  Lead,
  Milestone,
  Package,
  WeddingEvent,
  YMD,
} from '@/lib/types';
import { now } from './repo';
import { save } from './tables';

export const upsertBooking = (db: SQLiteDatabase, x: Booking) => save(db, 'bookings', x, now());
export const upsertEventRow = (db: SQLiteDatabase, x: WeddingEvent) => save(db, 'events', x, now());
export const upsertMilestone = (db: SQLiteDatabase, x: Milestone) => save(db, 'milestones', x, now());
export const upsertCrew = (db: SQLiteDatabase, x: Crew) => save(db, 'crew', x, now());
export const insertPayout = (db: SQLiteDatabase, x: CrewPayout) => save(db, 'crew_payouts', x, now());
export const upsertLead = (db: SQLiteDatabase, x: Lead) => save(db, 'leads', x, now());
export const upsertPackage = (db: SQLiteDatabase, x: Package) => save(db, 'packages', x, now());
export const upsertExpense = (db: SQLiteDatabase, x: Expense) => save(db, 'expenses', x, now());
export const upsertLabOrder = (db: SQLiteDatabase, x: LabOrder) => save(db, 'lab_orders', x, now());
export const upsertContract = (db: SQLiteDatabase, x: Contract) => save(db, 'contracts', x, now());

/** Save the studio's shot list for an event type. Empty text = go back to the built-in default. */
export async function setShotTemplate(db: SQLiteDatabase, eventType: EventType, items: string): Promise<void> {
  const t = now();
  if (items.trim()) await save(db, 'shot_templates', { eventType, items: items.trim() }, t);
  else
    await db.runAsync(
      'UPDATE shot_templates SET deleted_at = ?, updated_at = ? WHERE event_type = ? AND deleted_at IS NULL',
      t,
      t,
      eventType,
    );
}

export async function setShotDone(db: SQLiteDatabase, eventId: string, item: string, done: boolean): Promise<void> {
  const t = now();
  if (done) await save(db, 'shot_done', { eventId, item }, t);
  else
    await db.runAsync(
      'UPDATE shot_done SET deleted_at = ?, updated_at = ? WHERE event_id = ? AND item = ? AND deleted_at IS NULL',
      t,
      t,
      eventId,
      item,
    );
}

type Patchable = Pick<Booking, 'notes' | 'stage' | 'lock' | 'total' | 'gst' | 'gstRate' | 'igst' | 'galleryLink' | 'editorCrewId'>;
const PATCH_COLS: Record<keyof Patchable, string> = {
  notes: 'notes',
  stage: 'stage',
  lock: 'lock',
  total: 'total',
  gst: 'gst',
  gstRate: 'gst_rate',
  igst: 'igst',
  galleryLink: 'gallery_link',
  editorCrewId: 'editor_crew_id',
};

/** Partial update of booking columns (notes, stage, lock, GST...). */
export async function patchBooking(db: SQLiteDatabase, id: string, p: Partial<Patchable>): Promise<void> {
  const cols: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, col] of Object.entries(PATCH_COLS) as [keyof Patchable, string][]) {
    const v = p[k];
    if (v === undefined) continue;
    cols.push(`${col} = ?`);
    vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
  }
  if (!cols.length) return;
  await db.runAsync(`UPDATE bookings SET ${cols.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, now(), id);
}

export async function setEventDone(db: SQLiteDatabase, eventId: string, done: boolean): Promise<void> {
  await db.runAsync('UPDATE events SET done = ?, updated_at = ? WHERE id = ?', done ? 1 : 0, now(), eventId);
}

export const assignCrew = (db: SQLiteDatabase, eventId: string, crewId: string) => save(db, 'event_crew', { eventId, crewId }, now());

export async function unassignCrew(db: SQLiteDatabase, eventId: string, crewId: string): Promise<void> {
  const t = now();
  await db.runAsync(
    'UPDATE event_crew SET deleted_at = ?, updated_at = ? WHERE event_id = ? AND crew_id = ? AND deleted_at IS NULL',
    t,
    t,
    eventId,
    crewId,
  );
}

type SoftTable =
  | 'bookings'
  | 'events'
  | 'milestones'
  | 'crew'
  | 'crew_payouts'
  | 'leads'
  | 'packages'
  | 'expenses'
  | 'lab_orders'
  | 'contracts';

export async function softDelete(db: SQLiteDatabase, table: SoftTable, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`, t, t, id);
}

/** Delete an event and its crew assignments. */
export async function deleteEvent(db: SQLiteDatabase, eventId: string): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE event_crew SET deleted_at = ?, updated_at = ? WHERE event_id = ? AND deleted_at IS NULL', t, t, eventId);
    await db.runAsync('UPDATE shot_done SET deleted_at = ?, updated_at = ? WHERE event_id = ? AND deleted_at IS NULL', t, t, eventId);
    await db.runAsync('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', t, t, eventId);
  });
}

/** Delete a booking with its events, crew assignments, milestones and expenses. Linked payouts are kept (unlinked). */
export async function deleteBooking(db: SQLiteDatabase, bookingId: string): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE event_crew SET deleted_at = ?, updated_at = ?
       WHERE deleted_at IS NULL AND event_id IN (SELECT id FROM events WHERE booking_id = ?)`,
      t,
      t,
      bookingId,
    );
    await db.runAsync(
      `UPDATE shot_done SET deleted_at = ?, updated_at = ?
       WHERE deleted_at IS NULL AND event_id IN (SELECT id FROM events WHERE booking_id = ?)`,
      t,
      t,
      bookingId,
    );
    for (const table of ['events', 'milestones', 'expenses', 'lab_orders', 'contracts']) {
      await db.runAsync(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE booking_id = ? AND deleted_at IS NULL`, t, t, bookingId);
    }
    // The crew was still paid: keep the payout, just drop the link.
    await db.runAsync(
      'UPDATE crew_payouts SET booking_id = NULL, updated_at = ? WHERE booking_id = ? AND deleted_at IS NULL',
      t,
      bookingId,
    );
    await db.runAsync('UPDATE bookings SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', t, t, bookingId);
  });
}

/** Delete a crew member and remove them from every event (payout history is kept). */
export async function deleteCrew(db: SQLiteDatabase, crewId: string): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE event_crew SET deleted_at = ?, updated_at = ? WHERE crew_id = ? AND deleted_at IS NULL', t, t, crewId);
    await db.runAsync('UPDATE crew SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', t, t, crewId);
  });
}

/** Delete a package. Bookings/leads that used it keep their text; only the link is cleared. */
export async function deletePackage(db: SQLiteDatabase, id: string): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE bookings SET package_id = NULL, updated_at = ? WHERE package_id = ?', t, id);
    await db.runAsync('UPDATE leads SET package_id = NULL, updated_at = ? WHERE package_id = ?', t, id);
    await softDelete(db, 'packages', id);
  });
}

/** New booking with its first event + milestones, atomically. */
export async function createBooking(db: SQLiteDatabase, b: Booking, events: WeddingEvent[], ms: Milestone[]): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await save(db, 'bookings', b, t);
    for (const e of events) {
      await save(db, 'events', e, t);
      for (const c of new Set(e.crew)) await save(db, 'event_crew', { eventId: e.id, crewId: c }, t);
    }
    for (const m of ms) await save(db, 'milestones', m, t);
  });
}

/**
 * Give a booking its invoice number (once; later calls return the same number).
 * Reads the counter and writes both rows in ONE transaction, so two quick taps can't produce duplicates.
 */
export async function assignInvoiceNo(db: SQLiteDatabase, bookingId: string, today: YMD): Promise<string> {
  let result = '';
  await db.withTransactionAsync(async () => {
    const b = await db.getFirstAsync<{ invoice_no: string }>('SELECT invoice_no FROM bookings WHERE id = ?', bookingId);
    if (!b) throw new Error('Booking nahi mili');
    if (b.invoice_no) {
      result = b.invoice_no;
      return;
    }
    const s = await db.getFirstAsync<{ invoice_prefix: string; invoice_fy: string; invoice_next: number }>(
      'SELECT invoice_prefix, invoice_fy, invoice_next FROM settings WHERE id = 1',
    );
    if (!s) throw new Error('Settings nahi mili');
    const n = nextInvoice({ invoicePrefix: s.invoice_prefix, invoiceFy: s.invoice_fy, invoiceNext: s.invoice_next }, today);
    const t = now();
    await db.runAsync('UPDATE settings SET invoice_fy = ?, invoice_next = ?, updated_at = ? WHERE id = 1', n.invoiceFy, n.invoiceNext, t);
    await db.runAsync('UPDATE bookings SET invoice_no = ?, updated_at = ? WHERE id = ?', n.invoiceNo, t, bookingId);
    result = n.invoiceNo;
  });
  return result;
}

/**
 * Give receipt numbers (BAY-2026-0001) to the booking's paid milestones that have none, oldest payment first.
 * Counter read + writes in ONE transaction, so two quick taps can't hand out the same number.
 */
export async function assignReceiptNos(db: SQLiteDatabase, bookingId: string, today: YMD): Promise<void> {
  await db.withTransactionAsync(async () => {
    const rows = await db.getAllAsync<{ id: string }>(
      "SELECT id FROM milestones WHERE booking_id = ? AND paid = 1 AND receipt_no = '' AND deleted_at IS NULL ORDER BY paid_on, id",
      bookingId,
    );
    if (!rows.length) return;
    const s = await db.getFirstAsync<{ receipt_year: string; receipt_next: number }>(
      'SELECT receipt_year, receipt_next FROM settings WHERE id = 1',
    );
    if (!s) throw new Error('Settings not found');
    const plan = planReceiptNos(
      rows.map((r) => r.id),
      { receiptYear: s.receipt_year, receiptNext: s.receipt_next },
      today,
    );
    const t = now();
    await db.runAsync(
      'UPDATE settings SET receipt_year = ?, receipt_next = ?, updated_at = ? WHERE id = 1',
      plan.receiptYear,
      plan.receiptNext,
      t,
    );
    for (const a of plan.assign)
      await db.runAsync('UPDATE milestones SET receipt_no = ?, updated_at = ? WHERE id = ?', a.receiptNo, t, a.id);
  });
}

/** My studio's own muhurat mark for one date ('add' / 'hide'), or null to go back to the central list. */
export async function setMuhuratOverride(db: SQLiteDatabase, date: YMD, action: 'add' | 'hide' | null): Promise<void> {
  const t = now();
  if (action) await save(db, 'muhurat_overrides', { date, action }, t);
  else await db.runAsync('UPDATE muhurat_overrides SET deleted_at = ?, updated_at = ? WHERE date = ? AND deleted_at IS NULL', t, t, date);
}
