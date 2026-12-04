/**
 * Reads and writes between SQLite rows and the domain types in lib/types.ts.
 * Rule: every change is written to SQLite first; the UI state is reloaded from SQLite after.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  type Data,
  EXPENSE_CATEGORIES,
  normalizeEventType,
  type ExpenseCategory,
  type Lead,
  type Milestone,
  type Payment,
  type PaymentMode,
  type Quote,
  type Settings,
  SETTINGS_EXTRAS,
  type SplitKey,
  SPLITS,
  PACKAGE_EXTRAS,
} from '@/lib/types';
import { effectiveMuhurat, type MuhuratOverride } from '@/lib/muhurat';
import { parseEvents, parseItems, parseSplit, parseStatus } from '@/lib/quotes';
import { parseStageDues } from '@/lib/delivery';
import { parseManualMode } from '@/lib/payouts';
import { DATA_TABLES, save, upsertRow } from './tables';

/** Timestamp for updated_at/deleted_at. (A timestamp, not a calendar date, so ISO/UTC is right here.) */
export const now = () => new Date().toISOString();

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
const b = (v: unknown) => n(v) === 1;
const ns = (v: unknown) => (v == null || v === '' ? null : String(v));

const live = (table: string, order = '') => `SELECT * FROM ${table} WHERE deleted_at IS NULL${order ? ' ORDER BY ' + order : ''}`;

export async function loadAll(db: SQLiteDatabase): Promise<Data | null> {
  const st = await db.getFirstAsync<Row>('SELECT * FROM settings WHERE id = 1');
  if (!st) return null;

  const region = (await getMeta(db, 'muhurat_region')) ?? '';
  const [
    bookings,
    events,
    links,
    milestones,
    crew,
    payouts,
    leads,
    muhurat,
    packages,
    expenses,
    labs,
    contracts,
    shotT,
    shotD,
    ovr,
    central,
    pays,
    quotes,
  ] = await Promise.all([
    db.getAllAsync<Row>(live('bookings')),
    db.getAllAsync<Row>(live('events')),
    db.getAllAsync<Row>(
      `SELECT ec.event_id, ec.crew_id, ec.rate FROM event_crew ec
       JOIN crew c ON c.id = ec.crew_id AND c.deleted_at IS NULL
       WHERE ec.deleted_at IS NULL ORDER BY ec.updated_at`,
    ),
    db.getAllAsync<Row>(live('milestones', 'due, updated_at')),
    db.getAllAsync<Row>(live('crew', 'name COLLATE NOCASE')),
    db.getAllAsync<Row>(live('crew_payouts', 'date')),
    db.getAllAsync<Row>(live('leads', 'date')),
    db.getAllAsync<Row>(live('muhurat_dates', 'date')),
    db.getAllAsync<Row>(live('packages', 'price')),
    db.getAllAsync<Row>(live('expenses', 'date')),
    db.getAllAsync<Row>(live('lab_orders', 'sent')),
    db.getAllAsync<Row>(live('contracts', 'created')),
    db.getAllAsync<Row>(live('shot_templates', 'event_type')),
    db.getAllAsync<Row>(
      `SELECT sd.event_id, sd.item FROM shot_done sd JOIN events e ON e.id = sd.event_id AND e.deleted_at IS NULL WHERE sd.deleted_at IS NULL`,
    ),
    db.getAllAsync<Row>(live('muhurat_overrides', 'date')),
    db.getAllAsync<Row>('SELECT date FROM muhurat_central WHERE region = ? ORDER BY date', region),
    db.getAllAsync<Row>(live('payments', 'paid_on, updated_at')),
    db.getAllAsync<Row>(live('quotes', 'created, updated_at')),
  ]);
  const payments: Payment[] = pays.map((r) => ({
    id: s(r.id),
    bookingId: s(r.booking_id),
    milestoneId: s(r.milestone_id),
    amount: n(r.amount),
    mode: s(r.mode) as PaymentMode | '',
    paidOn: s(r.paid_on),
    receiptNo: s(r.receipt_no),
    source: s(r.source) === 'razorpay' ? 'razorpay' : 'manual',
    ref: s(r.ref),
  }));
  const receivedBy = new Map<string, number>();
  for (const p of payments) receivedBy.set(p.milestoneId, (receivedBy.get(p.milestoneId) ?? 0) + p.amount);

  const crewByEvent = new Map<string, string[]>();
  const ratesByEvent = new Map<string, Record<string, number>>();
  for (const l of links) {
    const k = s(l.event_id);
    crewByEvent.set(k, [...(crewByEvent.get(k) ?? []), s(l.crew_id)]);
    if (l.rate != null && l.rate !== '') ratesByEvent.set(k, { ...ratesByEvent.get(k), [s(l.crew_id)]: n(l.rate) });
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
    gstin: s(st.gstin),
    address: s(st.address),
    gstRate: st.gst_rate == null ? SETTINGS_EXTRAS.gstRate : n(st.gst_rate),
    invoicePrefix: s(st.invoice_prefix) || SETTINGS_EXTRAS.invoicePrefix,
    invoiceFy: s(st.invoice_fy),
    invoiceNext: Math.max(1, n(st.invoice_next)),
    reviewLink: s(st.review_link),
    contractTemplate: s(st.contract_template),
    receiptYear: s(st.receipt_year),
    receiptNext: Math.max(1, n(st.receipt_next)),
    gatewayFee: st.gateway_fee == null ? SETTINGS_EXTRAS.gatewayFee : Number(st.gateway_fee),
    state: s(st.state),
    sac: s(st.sac) || SETTINGS_EXTRAS.sac,
    quoteTerms: s(st.quote_terms),
    autopilotDays: s(st.autopilot_days) || SETTINGS_EXTRAS.autopilotDays,
    holdRefundPolicy: s(st.hold_refund_policy),
    profitWarnPct: st.profit_warn == null ? SETTINGS_EXTRAS.profitWarnPct : n(st.profit_warn),
    profitTargetPct: st.profit_target == null ? SETTINGS_EXTRAS.profitTargetPct : n(st.profit_target),
  };

  const overrides: MuhuratOverride[] = ovr.map((r) => ({ date: s(r.date), action: s(r.action) === 'hide' ? 'hide' : 'add' }));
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
      gst: b(r.gst),
      gstRate: r.gst_rate == null ? 18 : n(r.gst_rate),
      igst: b(r.igst),
      invoiceNo: s(r.invoice_no),
      packageId: ns(r.package_id),
      galleryLink: s(r.gallery_link),
      editorCrewId: r.editor_crew_id == null || r.editor_crew_id === '' ? null : s(r.editor_crew_id),
      clientGstin: s(r.client_gstin),
      clientState: s(r.client_state),
      clientAddress: s(r.client_address),
      inclusions: s(r.inclusions),
      stageDues: parseStageDues(r.stage_dues),
      deliveryLinks: s(r.delivery_links),
      autopilot: r.autopilot == null ? true : b(r.autopilot),
    })),
    events: events.map((r) => ({
      id: s(r.id),
      bookingId: s(r.booking_id),
      type: normalizeEventType(s(r.type)) ?? 'Wedding',
      date: s(r.date),
      time: s(r.time),
      venue: s(r.venue),
      crew: crewByEvent.get(s(r.id)) ?? [],
      done: n(r.done) === 1,
      ...(ratesByEvent.has(s(r.id)) ? { rates: ratesByEvent.get(s(r.id)) } : {}),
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
        receiptNo: s(r.receipt_no),
        received: receivedBy.get(s(r.id)),
      }),
    ),
    payments,
    crew: crew.map((r) => ({ id: s(r.id), name: s(r.name), role: s(r.role), rate: n(r.rate_per_event), phone: s(r.phone) })),
    payouts: payouts.map((r) => ({
      id: s(r.id),
      crewId: s(r.crew_id),
      bookingId: ns(r.booking_id),
      amount: n(r.amount),
      date: s(r.date),
      eventId: ns(r.event_id),
      mode: parseManualMode(r.mode),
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
        convertedBookingId: ns(r.converted_booking_id),
        packageId: ns(r.package_id),
      }),
    ),
    // Central dates for the studio's region once downloaded; until then this phone's own (old) list.
    muhurat: effectiveMuhurat(central.length ? central.map((r) => s(r.date)) : muhurat.map((r) => s(r.date)), overrides),
    muhuratOverrides: overrides,
    packages: packages.map((r) => ({
      id: s(r.id),
      name: s(r.name),
      events: s(r.events_text),
      deliverables: s(r.deliverables),
      price: n(r.price),
      crewCount: r.crew_count == null ? PACKAGE_EXTRAS.crewCount : n(r.crew_count),
      albumCost: n(r.album_cost),
      otherCost: n(r.other_cost),
    })),
    expenses: expenses.map((r) => ({
      id: s(r.id),
      bookingId: ns(r.booking_id),
      category: ((EXPENSE_CATEGORIES as readonly string[]).includes(s(r.category)) ? s(r.category) : 'Other') as ExpenseCategory,
      amount: n(r.amount),
      date: s(r.date),
      note: s(r.note),
    })),
    labOrders: labs.map((r) => ({
      id: s(r.id),
      bookingId: s(r.booking_id),
      lab: s(r.lab),
      item: s(r.item),
      sent: s(r.sent),
      expected: s(r.expected),
      received: s(r.received),
      note: s(r.note),
    })),
    contracts: contracts.map((r) => ({
      id: s(r.id),
      terms: s(r.terms),
      created: s(r.created),
      acceptedAt: s(r.accepted_at),
      acceptedName: s(r.accepted_name),
      bookingId: ns(r.booking_id),
      quoteId: ns(r.quote_id),
      acceptedIp: s(r.accepted_ip),
      acceptedDevice: s(r.accepted_device),
    })),
    shotTemplates: shotT.flatMap((r) => {
      const t = normalizeEventType(s(r.event_type));
      return t ? [{ eventType: t, items: s(r.items) }] : [];
    }),
    shotDone: shotD.map((r) => ({ eventId: s(r.event_id), item: s(r.item) })),
    quotes: quotes.map(
      (r): Quote => ({
        id: s(r.id),
        leadId: s(r.lead_id),
        created: s(r.created),
        validUntil: s(r.valid_until),
        items: parseItems(r.items),
        discount: n(r.discount),
        events: parseEvents(r.events_json),
        split: parseSplit(r.split),
        terms: s(r.terms),
        status: parseStatus(r.status),
        bookingId: ns(r.booking_id),
      }),
    ),
  };
}

export function saveSettings(db: SQLiteDatabase, st: Settings): Promise<void> {
  return save(db, 'settings', st, now());
}

async function writeMuhurat(db: SQLiteDatabase, dates: string[], t: string): Promise<void> {
  await db.runAsync('UPDATE muhurat_dates SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL', t, t);
  for (const d of new Set(dates)) await upsertRow(db, 'muhurat_dates', { date: d }, t);
}

export async function setMuhurat(db: SQLiteDatabase, dates: string[]): Promise<void> {
  await db.withTransactionAsync(() => writeMuhurat(db, dates, now()));
}

/**
 * Replace everything with `data` (first launch, "Sample data wapas lao", "Sab khaali karo", restore backup).
 * Old rows are soft-deleted, not erased, so cloud sync can tell other devices they're gone.
 * Writes are upserts: restoring a backup of this same phone reuses the same ids and simply revives them.
 * One transaction: either the whole swap happens, or nothing changes.
 */
export async function replaceAll(db: SQLiteDatabase, data: Data, opts: { keepMuhurat?: boolean } = {}): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    for (const table of DATA_TABLES) {
      if ((table === 'muhurat_dates' || table === 'muhurat_overrides') && opts.keepMuhurat) continue;
      await db.runAsync(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL`, t, t);
    }
    await save(db, 'settings', data.settings, t);
    for (const x of data.bookings) await save(db, 'bookings', x, t);
    for (const x of data.crew) await save(db, 'crew', x, t);
    for (const x of data.packages) await save(db, 'packages', x, t);
    for (const x of data.events) {
      await save(db, 'events', x, t);
      for (const c of new Set(x.crew)) await save(db, 'event_crew', { eventId: x.id, crewId: c, rate: x.rates?.[c] ?? null }, t);
    }
    for (const x of data.milestones) await save(db, 'milestones', x, t);
    for (const x of data.payments ?? []) await save(db, 'payments', x, t);
    for (const x of data.payouts) await save(db, 'crew_payouts', x, t);
    for (const x of data.expenses) await save(db, 'expenses', x, t);
    for (const x of data.leads) await save(db, 'leads', x, t);
    for (const x of data.labOrders) await save(db, 'lab_orders', x, t);
    for (const x of data.contracts) await save(db, 'contracts', x, t);
    for (const x of data.quotes ?? []) await save(db, 'quotes', x, t);
    for (const x of data.shotTemplates) await save(db, 'shot_templates', x, t);
    for (const x of data.shotDone) await save(db, 'shot_done', x, t);
    if (!opts.keepMuhurat) {
      // The phone's own list = the dates in effect minus the studio's own adds (those live as overrides).
      const added = new Set(data.muhuratOverrides.filter((o) => o.action === 'add').map((o) => o.date));
      for (const d of new Set(data.muhurat)) if (!added.has(d)) await upsertRow(db, 'muhurat_dates', { date: d }, t);
      for (const o of data.muhuratOverrides) await save(db, 'muhurat_overrides', o, t);
    }
    await setMeta(db, 'data_loaded_at', t);
  });
}

export async function getMeta(db: SQLiteDatabase, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_meta WHERE key = ?', key);
  return r?.value ?? null;
}

export async function setMeta(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}
