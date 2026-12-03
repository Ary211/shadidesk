/**
 * Reads and writes between SQLite rows and the domain types in lib/types.ts.
 * Rule: every change is written to SQLite first; the UI state is reloaded from SQLite after.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Data, EventType, Lead, Milestone, PaymentMode, Settings, SplitKey } from '@/lib/types';
import { SPLITS } from '@/lib/types';

/** Timestamp for updated_at/deleted_at. (A timestamp, not a calendar date, so ISO/UTC is right here.) */
export const now = () => new Date().toISOString();

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
const b = (v: unknown) => n(v) === 1;

export async function loadAll(db: SQLiteDatabase): Promise<Data | null> {
  const st = await db.getFirstAsync<Row>('SELECT * FROM settings WHERE id = 1');
  if (!st) return null;

  const [bookings, events, links, milestones, crew, payouts, leads, muhurat] = await Promise.all([
    db.getAllAsync<Row>('SELECT * FROM bookings WHERE deleted_at IS NULL'),
    db.getAllAsync<Row>('SELECT * FROM events WHERE deleted_at IS NULL'),
    db.getAllAsync<Row>(
      `SELECT ec.event_id, ec.crew_id FROM event_crew ec
       JOIN crew c ON c.id = ec.crew_id AND c.deleted_at IS NULL
       WHERE ec.deleted_at IS NULL ORDER BY ec.updated_at`,
    ),
    db.getAllAsync<Row>('SELECT * FROM milestones WHERE deleted_at IS NULL ORDER BY due, updated_at'),
    db.getAllAsync<Row>('SELECT * FROM crew WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE'),
    db.getAllAsync<Row>('SELECT * FROM crew_payouts WHERE deleted_at IS NULL ORDER BY date'),
    db.getAllAsync<Row>('SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY date'),
    db.getAllAsync<Row>('SELECT date FROM muhurat_dates WHERE deleted_at IS NULL ORDER BY date'),
  ]);

  const crewByEvent = new Map<string, string[]>();
  for (const l of links) {
    const k = s(l.event_id);
    crewByEvent.set(k, [...(crewByEvent.get(k) ?? []), s(l.crew_id)]);
  }
  const split = s(st.split);

  const settings: Settings = {
    studio: s(st.studio),
    owner: s(st.owner),
    phone: s(st.phone),
    upi: s(st.upi),
    split: (split in SPLITS ? split : '30-40-30') as SplitKey,
    markup: n(st.markup),
    reminderTemplate: s(st.reminder_template),
    quoteTemplate: s(st.quote_template),
    isSample: b(st.is_sample),
  };

  return {
    settings,
    bookings: bookings.map((r) => ({
      id: s(r.id),
      client: s(r.client),
      phone: s(r.phone),
      city: s(r.city),
      package: s(r.package),
      total: n(r.total),
      created: s(r.created),
      notes: s(r.notes),
      stage: n(r.stage),
      lock: b(r.lock),
    })),
    events: events.map((r) => ({
      id: s(r.id),
      bookingId: s(r.booking_id),
      type: s(r.type) as EventType,
      date: s(r.date),
      time: s(r.time),
      venue: s(r.venue),
      crew: crewByEvent.get(s(r.id)) ?? [],
    })),
    milestones: milestones.map(
      (r): Milestone => ({
        id: s(r.id),
        bookingId: s(r.booking_id),
        label: s(r.label),
        amount: n(r.amount),
        due: s(r.due),
        paid: b(r.paid),
        paidOn: s(r.paid_on),
        mode: s(r.mode) as PaymentMode | '',
      }),
    ),
    crew: crew.map((r) => ({ id: s(r.id), name: s(r.name), role: s(r.role), rate: n(r.rate_per_event), phone: s(r.phone) })),
    payouts: payouts.map((r) => ({
      id: s(r.id),
      crewId: s(r.crew_id),
      bookingId: r.booking_id == null ? null : s(r.booking_id),
      amount: n(r.amount),
      date: s(r.date),
    })),
    leads: leads.map(
      (r): Lead => ({
        id: s(r.id),
        name: s(r.name),
        phone: s(r.phone),
        date: s(r.date),
        events: s(r.events_text),
        budget: n(r.budget),
        source: s(r.source),
        stage: n(r.stage),
        convertedBookingId: r.converted_booking_id == null ? null : s(r.converted_booking_id),
      }),
    ),
    muhurat: muhurat.map((r) => s(r.date)),
  };
}

export async function saveSettings(db: SQLiteDatabase, st: Settings): Promise<void> {
  await db.runAsync(
    `INSERT INTO settings (id, studio, owner, phone, upi, split, markup, reminder_template, quote_template, is_sample, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET studio=excluded.studio, owner=excluded.owner, phone=excluded.phone, upi=excluded.upi,
       split=excluded.split, markup=excluded.markup, reminder_template=excluded.reminder_template,
       quote_template=excluded.quote_template, is_sample=excluded.is_sample, updated_at=excluded.updated_at`,
    st.studio,
    st.owner,
    st.phone,
    st.upi,
    st.split,
    st.markup,
    st.reminderTemplate,
    st.quoteTemplate,
    st.isSample ? 1 : 0,
    now(),
  );
}

async function writeMuhurat(db: SQLiteDatabase, dates: string[], t: string): Promise<void> {
  await db.runAsync('UPDATE muhurat_dates SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL', t, t);
  for (const d of new Set(dates)) {
    await db.runAsync(
      `INSERT INTO muhurat_dates (date, updated_at, deleted_at) VALUES (?, ?, NULL)
       ON CONFLICT(date) DO UPDATE SET deleted_at = NULL, updated_at = excluded.updated_at`,
      d,
      t,
    );
  }
}

export async function setMuhurat(db: SQLiteDatabase, dates: string[]): Promise<void> {
  await db.withTransactionAsync(() => writeMuhurat(db, dates, now()));
}

const SYNC_TABLES = ['crew_payouts', 'event_crew', 'milestones', 'events', 'leads', 'bookings', 'crew'] as const;

/**
 * Replace everything with `data` (first launch, "Sample data wapas lao", "Sab khaali karo", restore backup).
 * Old rows are soft-deleted, not erased, so Phase 6 sync can tell the cloud they're gone.
 * Writes are upserts: restoring a backup of this same phone reuses the same ids and simply revives them.
 * One transaction: either the whole swap happens, or nothing changes.
 */
export async function replaceAll(db: SQLiteDatabase, data: Data, opts: { keepMuhurat?: boolean } = {}): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    for (const table of SYNC_TABLES) {
      await db.runAsync(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL`, t, t);
    }
    await saveSettings(db, data.settings);

    for (const x of data.bookings) {
      await db.runAsync(
        `INSERT INTO bookings (id, client, phone, city, package, total, created, notes, stage, lock, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET client=excluded.client, phone=excluded.phone, city=excluded.city, package=excluded.package, total=excluded.total, created=excluded.created, notes=excluded.notes, stage=excluded.stage, lock=excluded.lock, updated_at=excluded.updated_at, deleted_at=NULL`,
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
        t,
      );
    }
    for (const x of data.crew) {
      await db.runAsync(
        `INSERT INTO crew (id, name, role, rate_per_event, phone, updated_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, role=excluded.role, rate_per_event=excluded.rate_per_event, phone=excluded.phone, updated_at=excluded.updated_at, deleted_at=NULL`,
        x.id,
        x.name,
        x.role,
        x.rate,
        x.phone,
        t,
      );
    }
    for (const x of data.events) {
      await db.runAsync(
        `INSERT INTO events (id, booking_id, type, date, time, venue, updated_at) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET booking_id=excluded.booking_id, type=excluded.type, date=excluded.date, time=excluded.time, venue=excluded.venue, updated_at=excluded.updated_at, deleted_at=NULL`,
        x.id,
        x.bookingId,
        x.type,
        x.date,
        x.time,
        x.venue,
        t,
      );
      for (const c of new Set(x.crew)) {
        await db.runAsync(
          `INSERT INTO event_crew (event_id, crew_id, updated_at) VALUES (?,?,?)
         ON CONFLICT(event_id, crew_id) DO UPDATE SET updated_at=excluded.updated_at, deleted_at=NULL`,
          x.id,
          c,
          t,
        );
      }
    }
    for (const x of data.milestones) {
      await db.runAsync(
        `INSERT INTO milestones (id, booking_id, label, amount, due, paid, paid_on, mode, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET booking_id=excluded.booking_id, label=excluded.label, amount=excluded.amount, due=excluded.due, paid=excluded.paid, paid_on=excluded.paid_on, mode=excluded.mode, updated_at=excluded.updated_at, deleted_at=NULL`,
        x.id,
        x.bookingId,
        x.label,
        x.amount,
        x.due,
        x.paid ? 1 : 0,
        x.paidOn,
        x.mode,
        t,
      );
    }
    for (const x of data.payouts) {
      await db.runAsync(
        `INSERT INTO crew_payouts (id, crew_id, booking_id, amount, date, updated_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET crew_id=excluded.crew_id, booking_id=excluded.booking_id, amount=excluded.amount, date=excluded.date, updated_at=excluded.updated_at, deleted_at=NULL`,
        x.id,
        x.crewId,
        x.bookingId,
        x.amount,
        x.date,
        t,
      );
    }
    for (const x of data.leads) {
      await db.runAsync(
        `INSERT INTO leads (id, name, phone, date, events_text, budget, source, stage, converted_booking_id, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, date=excluded.date, events_text=excluded.events_text, budget=excluded.budget, source=excluded.source, stage=excluded.stage, converted_booking_id=excluded.converted_booking_id, updated_at=excluded.updated_at, deleted_at=NULL`,
        x.id,
        x.name,
        x.phone,
        x.date,
        x.events,
        x.budget,
        x.source,
        x.stage,
        x.convertedBookingId,
        t,
      );
    }
    await db.runAsync(
      `INSERT INTO app_meta (key, value) VALUES ('data_loaded_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      t,
    );
    if (!opts.keepMuhurat) await writeMuhurat(db, data.muhurat, t);
  });
}

export async function getMeta(db: SQLiteDatabase, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_meta WHERE key = ?', key);
  return r?.value ?? null;
}
