/**
 * One place that knows every table's columns and how a domain object becomes a row.
 * Used by normal saves, full restore and cloud sync, so a new column is added in ONE spot.
 * Column names are identical locally (SQLite) and in the cloud (Postgres).
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import type { MuhuratOverride } from '@/lib/muhurat';
import type {
  Booking,
  Contract,
  Crew,
  CrewPayout,
  Expense,
  LabOrder,
  Lead,
  Milestone,
  Payment,
  Package,
  Quote,
  Settings,
  ShotDone,
  ShotTemplate,
  WeddingEvent,
} from '@/lib/types';

export type Val = string | number | null;
export type RowData = Record<string, Val>;

export interface TableDef<T> {
  name: string;
  pk: readonly string[];
  /** False only for settings (single row, never deleted). */
  soft: boolean;
  toRow: (x: T) => RowData;
}

const def = <T>(name: string, pk: readonly string[], toRow: (x: T) => RowData, soft = true): TableDef<T> => ({ name, pk, soft, toRow });
const b = (v: boolean) => (v ? 1 : 0);

export const TABLES = {
  settings: def<Settings>(
    'settings',
    ['id'],
    (x) => ({
      id: 1,
      studio: x.studio,
      owner: x.owner,
      phone: x.phone,
      upi: x.upi,
      split: x.split,
      markup: x.markup,
      reminder_template: x.reminderTemplate,
      quote_template: x.quoteTemplate,
      is_sample: b(x.isSample),
      gstin: x.gstin,
      address: x.address,
      gst_rate: x.gstRate,
      invoice_prefix: x.invoicePrefix,
      invoice_fy: x.invoiceFy,
      invoice_next: x.invoiceNext,
      review_link: x.reviewLink,
      contract_template: x.contractTemplate,
      receipt_year: x.receiptYear,
      receipt_next: x.receiptNext,
      gateway_fee: x.gatewayFee,
      state: x.state,
      sac: x.sac,
      quote_terms: x.quoteTerms,
      autopilot_days: x.autopilotDays,
      hold_refund_policy: x.holdRefundPolicy,
      profit_warn: x.profitWarnPct,
      profit_target: x.profitTargetPct,
    }),
    false,
  ),
  bookings: def<Booking>('bookings', ['id'], (x) => ({
    id: x.id,
    client: x.client,
    phone: x.phone,
    city: x.city,
    package: x.package,
    total: x.total,
    created: x.created,
    notes: x.notes,
    stage: x.stage,
    lock: b(x.lock),
    gst: b(x.gst),
    gst_rate: x.gstRate,
    igst: b(x.igst),
    invoice_no: x.invoiceNo,
    package_id: x.packageId,
    gallery_link: x.galleryLink,
    editor_crew_id: x.editorCrewId,
    client_gstin: x.clientGstin,
    client_state: x.clientState,
    client_address: x.clientAddress,
    inclusions: x.inclusions,
    stage_dues: JSON.stringify(x.stageDues ?? {}),
    delivery_links: x.deliveryLinks,
    autopilot: b(x.autopilot),
  })),
  events: def<WeddingEvent>('events', ['id'], (x) => ({
    id: x.id,
    booking_id: x.bookingId,
    type: x.type,
    date: x.date,
    time: x.time,
    venue: x.venue,
    done: b(x.done),
  })),
  event_crew: def<{ eventId: string; crewId: string; rate?: number | null }>('event_crew', ['event_id', 'crew_id'], (x) => ({
    event_id: x.eventId,
    crew_id: x.crewId,
    rate: x.rate ?? null,
  })),
  milestones: def<Milestone>('milestones', ['id'], (x) => ({
    id: x.id,
    booking_id: x.bookingId,
    label: x.label,
    amount: x.amount,
    due: x.due,
    paid: b(x.paid),
    paid_on: x.paidOn,
    mode: x.mode,
    receipt_no: x.receiptNo,
  })),
  payments: def<Payment>('payments', ['id'], (x) => ({
    id: x.id,
    booking_id: x.bookingId,
    milestone_id: x.milestoneId,
    amount: x.amount,
    mode: x.mode,
    paid_on: x.paidOn,
    receipt_no: x.receiptNo,
    source: x.source,
    ref: x.ref,
  })),
  crew: def<Crew>('crew', ['id'], (x) => ({ id: x.id, name: x.name, role: x.role, rate_per_event: x.rate, phone: x.phone })),
  crew_payouts: def<CrewPayout>('crew_payouts', ['id'], (x) => ({
    id: x.id,
    crew_id: x.crewId,
    booking_id: x.bookingId,
    amount: x.amount,
    date: x.date,
    event_id: x.eventId,
    mode: x.mode,
  })),
  leads: def<Lead>('leads', ['id'], (x) => ({
    id: x.id,
    name: x.name,
    phone: x.phone,
    date: x.date,
    events_text: x.events,
    budget: x.budget,
    source: x.source,
    stage: x.stage,
    converted_booking_id: x.convertedBookingId,
    package_id: x.packageId,
  })),
  packages: def<Package>('packages', ['id'], (x) => ({
    id: x.id,
    name: x.name,
    events_text: x.events,
    deliverables: x.deliverables,
    price: x.price,
    crew_count: x.crewCount,
    album_cost: x.albumCost,
    other_cost: x.otherCost,
  })),
  expenses: def<Expense>('expenses', ['id'], (x) => ({
    id: x.id,
    booking_id: x.bookingId,
    category: x.category,
    amount: x.amount,
    date: x.date,
    note: x.note,
  })),
  lab_orders: def<LabOrder>('lab_orders', ['id'], (x) => ({
    id: x.id,
    booking_id: x.bookingId,
    lab: x.lab,
    item: x.item,
    sent: x.sent,
    expected: x.expected,
    received: x.received,
    note: x.note,
  })),
  contracts: def<Contract>('contracts', ['id'], (x) => ({
    id: x.id,
    booking_id: x.bookingId,
    terms: x.terms,
    created: x.created,
    accepted_at: x.acceptedAt,
    accepted_name: x.acceptedName,
    quote_id: x.quoteId,
    accepted_ip: x.acceptedIp,
    accepted_device: x.acceptedDevice,
  })),
  quotes: def<Quote>('quotes', ['id'], (x) => ({
    id: x.id,
    lead_id: x.leadId,
    created: x.created,
    valid_until: x.validUntil,
    items: JSON.stringify(x.items),
    discount: x.discount,
    events_json: JSON.stringify(x.events),
    split: x.split,
    terms: x.terms,
    status: x.status,
    booking_id: x.bookingId,
  })),
  shot_templates: def<ShotTemplate>('shot_templates', ['event_type'], (x) => ({ event_type: x.eventType, items: x.items })),
  shot_done: def<ShotDone>('shot_done', ['event_id', 'item'], (x) => ({ event_id: x.eventId, item: x.item })),
  muhurat_dates: def<{ date: string }>('muhurat_dates', ['date'], (x) => ({ date: x.date })),
  muhurat_overrides: def<MuhuratOverride>('muhurat_overrides', ['date'], (x) => ({ date: x.date, action: x.action })),
} as const;

export type TableName = keyof typeof TABLES;

/** Tables whose rows are soft-deleted and synced, in parent -> child order (for inserts). */
export const DATA_TABLES = [
  'bookings',
  'crew',
  'packages',
  'events',
  'event_crew',
  'milestones',
  'payments',
  'crew_payouts',
  'expenses',
  'leads',
  'quotes',
  'muhurat_dates',
  'lab_orders',
  'contracts',
  'shot_templates',
  'shot_done',
  'muhurat_overrides',
] as const satisfies readonly TableName[];

/**
 * Insert or update one row. updated_at is always set; deleted_at defaults to NULL (revives a deleted row).
 * With `onlyIfNewer`, an existing row is overwritten only when the incoming updated_at is later
 * (last-write-wins, used by cloud sync).
 */
export async function upsertRow(
  db: SQLiteDatabase,
  table: TableName,
  row: RowData,
  updatedAt: string,
  opts: { deletedAt?: string | null; onlyIfNewer?: boolean } = {},
): Promise<void> {
  const d = TABLES[table];
  const full: RowData = { ...row, updated_at: updatedAt };
  if (d.soft) full.deleted_at = opts.deletedAt ?? null;
  const cols = Object.keys(full);
  const updates = cols.filter((c) => !d.pk.includes(c)).map((c) => `${c}=excluded.${c}`);
  const where = opts.onlyIfNewer ? ` WHERE excluded.updated_at > ${d.name}.updated_at` : '';
  await db.runAsync(
    `INSERT INTO ${d.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT(${d.pk.join(', ')}) DO UPDATE SET ${updates.join(', ')}${where}`,
    ...cols.map((c) => full[c] ?? null),
  );
}

export function save<K extends TableName>(
  db: SQLiteDatabase,
  table: K,
  x: Parameters<(typeof TABLES)[K]['toRow']>[0],
  t: string,
): Promise<void> {
  return upsertRow(db, table, (TABLES[table].toRow as (v: unknown) => RowData)(x), t);
}
