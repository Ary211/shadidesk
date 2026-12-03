/**
 * Single-record writes. Each sets updated_at; deletes are soft (deleted_at) so they can sync later.
 * Multi-row changes run in one transaction: all or nothing.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Booking, Crew, CrewPayout, Lead, Milestone, WeddingEvent } from '@/lib/types';
import { now } from './repo';

export async function upsertBooking(db: SQLiteDatabase, x: Booking): Promise<void> {
  await db.runAsync(
    `INSERT INTO bookings (id, client, phone, city, package, total, created, notes, stage, lock, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET client=excluded.client, phone=excluded.phone, city=excluded.city,
       package=excluded.package, total=excluded.total, created=excluded.created, notes=excluded.notes,
       stage=excluded.stage, lock=excluded.lock, updated_at=excluded.updated_at, deleted_at=NULL`,
    x.id,
    x.client,
    x.phone,
    x.city,
    x.package,
    x.total,
    x.created,
    x.notes,
    x.stage,
    x.lock ? 1 : 0,
    now(),
  );
}

/** Partial update of booking columns (notes, stage, lock...). */
export async function patchBooking(
  db: SQLiteDatabase,
  id: string,
  p: Partial<Pick<Booking, 'notes' | 'stage' | 'lock' | 'total'>>,
): Promise<void> {
  const cols: string[] = [];
  const vals: (string | number)[] = [];
  if (p.notes !== undefined) (cols.push('notes = ?'), vals.push(p.notes));
  if (p.stage !== undefined) (cols.push('stage = ?'), vals.push(p.stage));
  if (p.lock !== undefined) (cols.push('lock = ?'), vals.push(p.lock ? 1 : 0));
  if (p.total !== undefined) (cols.push('total = ?'), vals.push(p.total));
  if (!cols.length) return;
  await db.runAsync(`UPDATE bookings SET ${cols.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, now(), id);
}

export async function upsertEventRow(db: SQLiteDatabase, x: WeddingEvent): Promise<void> {
  await db.runAsync(
    `INSERT INTO events (id, booking_id, type, date, time, venue, updated_at) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET booking_id=excluded.booking_id, type=excluded.type, date=excluded.date,
       time=excluded.time, venue=excluded.venue, updated_at=excluded.updated_at, deleted_at=NULL`,
    x.id,
    x.bookingId,
    x.type,
    x.date,
    x.time,
    x.venue,
    now(),
  );
}

export async function assignCrew(db: SQLiteDatabase, eventId: string, crewId: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO event_crew (event_id, crew_id, updated_at) VALUES (?,?,?)
     ON CONFLICT(event_id, crew_id) DO UPDATE SET deleted_at=NULL, updated_at=excluded.updated_at`,
    eventId,
    crewId,
    now(),
  );
}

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

export async function upsertMilestone(db: SQLiteDatabase, x: Milestone): Promise<void> {
  await db.runAsync(
    `INSERT INTO milestones (id, booking_id, label, amount, due, paid, paid_on, mode, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET booking_id=excluded.booking_id, label=excluded.label, amount=excluded.amount,
       due=excluded.due, paid=excluded.paid, paid_on=excluded.paid_on, mode=excluded.mode,
       updated_at=excluded.updated_at, deleted_at=NULL`,
    x.id,
    x.bookingId,
    x.label,
    x.amount,
    x.due,
    x.paid ? 1 : 0,
    x.paidOn,
    x.mode,
    now(),
  );
}

export async function upsertCrew(db: SQLiteDatabase, x: Crew): Promise<void> {
  await db.runAsync(
    `INSERT INTO crew (id, name, role, rate_per_event, phone, updated_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, role=excluded.role, rate_per_event=excluded.rate_per_event,
       phone=excluded.phone, updated_at=excluded.updated_at, deleted_at=NULL`,
    x.id,
    x.name,
    x.role,
    x.rate,
    x.phone,
    now(),
  );
}

export async function insertPayout(db: SQLiteDatabase, x: CrewPayout): Promise<void> {
  await db.runAsync(
    `INSERT INTO crew_payouts (id, crew_id, booking_id, amount, date, updated_at) VALUES (?,?,?,?,?,?)`,
    x.id,
    x.crewId,
    x.bookingId,
    x.amount,
    x.date,
    now(),
  );
}

export async function upsertLead(db: SQLiteDatabase, x: Lead): Promise<void> {
  await db.runAsync(
    `INSERT INTO leads (id, name, phone, date, events_text, budget, source, stage, converted_booking_id, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, date=excluded.date,
       events_text=excluded.events_text, budget=excluded.budget, source=excluded.source, stage=excluded.stage,
       converted_booking_id=excluded.converted_booking_id, updated_at=excluded.updated_at, deleted_at=NULL`,
    x.id,
    x.name,
    x.phone,
    x.date,
    x.events,
    x.budget,
    x.source,
    x.stage,
    x.convertedBookingId,
    now(),
  );
}

type SoftTable = 'bookings' | 'events' | 'milestones' | 'crew' | 'crew_payouts' | 'leads';

export async function softDelete(db: SQLiteDatabase, table: SoftTable, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`, t, t, id);
}

/** Delete an event and its crew assignments. */
export async function deleteEvent(db: SQLiteDatabase, eventId: string): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE event_crew SET deleted_at = ?, updated_at = ? WHERE event_id = ? AND deleted_at IS NULL', t, t, eventId);
    await db.runAsync('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', t, t, eventId);
  });
}

/** Delete a booking with its events, crew assignments and milestones. */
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
    await db.runAsync('UPDATE events SET deleted_at = ?, updated_at = ? WHERE booking_id = ? AND deleted_at IS NULL', t, t, bookingId);
    await db.runAsync('UPDATE milestones SET deleted_at = ?, updated_at = ? WHERE booking_id = ? AND deleted_at IS NULL', t, t, bookingId);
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

/** New booking with its first event + milestones, atomically. */
export async function createBooking(db: SQLiteDatabase, b: Booking, events: WeddingEvent[], ms: Milestone[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    await upsertBooking(db, b);
    for (const e of events) {
      await upsertEventRow(db, e);
      for (const c of new Set(e.crew)) await assignCrew(db, e.id, c);
    }
    for (const m of ms) await upsertMilestone(db, m);
  });
}
