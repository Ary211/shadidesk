/**
 * Backup file format + restore parsing.
 *
 * Restore accepts two formats:
 *  1. Our own file: { app: 'shaadidesk', version: 2, exportedAt, data }  ('shaadidesk' is the file id, kept after the rename to Bayana so old backups still restore)
 *  2. The old web prototype's "Backup copy karo" JSON (bookings with nested events/ms, crew.paid, ...)
 *
 * Everything coming in is treated as untrusted: each field is coerced to the right type, records
 * with unusable dates or missing ids are dropped, and links to missing records are cleaned up,
 * so a damaged file can never put the app into a crashing state.
 */
import { parseAutopilotDays } from './autopilot';
import { isValidYMD } from './dates';
import { parseStageDues } from './delivery';
import { parseManualMode } from './payouts';
import { isStateCode, isValidGstin, isValidSac } from './gst';
import { parseEvents, parseItems, parseSplit, parseStatus } from './quotes';
import type { MuhuratOverride } from './muhurat';
import { defaultSettings, DEFAULT_MUHURAT } from './sample';
import {
  type Booking,
  type Crew,
  EXPENSE_CATEGORIES,
  type Contract,
  type Expense,
  type LabOrder,
  type ShotDone,
  type ShotTemplate,
  type ExpenseCategory,
  type Package,
  type CrewPayout,
  type Data,
  EVENT_TYPES,
  normalizeEventType,
  type EventType,
  type IdGen,
  type Lead,
  type Milestone,
  ALL_PAYMENT_MODES,
  type Payment,
  type Quote,
  type PaymentMode,
  type Settings,
  SPLITS,
  type SplitKey,
  type WeddingEvent,
  type YMD,
  PACKAGE_EXTRAS,
} from './types';
import { BRAND } from '@/src/config/brand';

/** 2 = phase 9b: 7 delivery stages (version 1 files have the old 6 and are remapped). */
export const BACKUP_VERSION = 2;
/** Old delivery stage (6 stages) -> new (7 stages); same as the DB migration. */
const OLD_STAGE_TO_NEW = [0, 3, 2, 4, 5, 6] as const;

export interface BackupFile {
  app: 'shaadidesk';
  version: number;
  exportedAt: string;
  data: Data;
}

export function makeBackup(data: Data, exportedAt: string): BackupFile {
  return { app: 'shaadidesk', version: BACKUP_VERSION, exportedAt, data };
}

export function backupFileName(studio: string, today: YMD): string {
  const slug =
    studio
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'studio';
  return `${BRAND.name.toLowerCase()}-${slug}-${today}.json`;
}

export type ParseResult =
  | { ok: true; data: Data; format: 'shaadidesk' | 'prototype'; counts: Record<string, number> }
  | { ok: false; error: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : d);
const int = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
};
const bool = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true';
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const evType = (v: unknown): EventType => normalizeEventType(str(v)) ?? 'Wedding';
const mode = (v: unknown): PaymentMode | '' => ((ALL_PAYMENT_MODES as readonly string[]).includes(str(v)) ? (str(v) as PaymentMode) : '');
const time = (v: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(str(v)) ? str(v) : '');

function settingsFrom(o: unknown, legacy: boolean): Settings {
  const s = isObj(o) ? o : {};
  const d = defaultSettings();
  const split = str(s.split);
  return {
    studio: str(s.studio).trim() || d.studio,
    owner: str(s.owner),
    phone: str(s.phone),
    upi: str(s.upi),
    split: (split in SPLITS ? split : d.split) as SplitKey,
    markup: s.markup == null ? d.markup : clamp(int(s.markup), 0, 200),
    reminderTemplate: str(legacy ? s.tmpl : s.reminderTemplate) || d.reminderTemplate,
    quoteTemplate: str(legacy ? s.qtmpl : s.quoteTemplate) || d.quoteTemplate,
    isSample: false,
    gstin: str(s.gstin).trim().toUpperCase(),
    address: str(s.address),
    gstRate: s.gstRate == null ? d.gstRate : clamp(int(s.gstRate), 0, 28),
    invoicePrefix: str(s.invoicePrefix).trim() || d.invoicePrefix,
    invoiceFy: /^\d{4}-\d{2}$/.test(str(s.invoiceFy)) ? str(s.invoiceFy) : '',
    invoiceNext: Math.max(1, int(s.invoiceNext)),
    reviewLink: str(s.reviewLink).trim(),
    contractTemplate: str(s.contractTemplate),
    receiptYear: /^\d{4}$/.test(str(s.receiptYear)) ? str(s.receiptYear) : '',
    receiptNext: Math.max(1, int(s.receiptNext)),
    gatewayFee: s.gatewayFee == null ? d.gatewayFee : clamp(Number(s.gatewayFee) || 0, 0, 10),
    state: isStateCode(str(s.state)) ? str(s.state) : '',
    sac: isValidSac(str(s.sac)) ? str(s.sac).trim() : d.sac,
    quoteTerms: str(s.quoteTerms),
    autopilotDays: formatDaysPlain(parseAutopilotDays(s.autopilotDays ?? d.autopilotDays)),
    holdRefundPolicy: str(s.holdRefundPolicy).slice(0, 500),
    profitWarnPct: s.profitWarnPct == null ? d.profitWarnPct : clamp(int(s.profitWarnPct), 0, 90),
    profitTargetPct: s.profitTargetPct == null ? d.profitTargetPct : clamp(int(s.profitTargetPct), 1, 90),
  };
}

/** Drop broken records and dangling links. */
function clean(d: Data): Data {
  const bookingIds = new Set(d.bookings.map((b) => b.id));
  const crewIds = new Set(d.crew.map((c) => c.id));
  const pkgIds = new Set(d.packages.map((p) => p.id).filter(Boolean));
  const eventIds = new Set(d.events.filter((e) => bookingIds.has(e.bookingId) && isValidYMD(e.date)).map((e) => e.id));
  const pkg = (id: string | null) => (id && pkgIds.has(id) ? id : null);
  const leadIds = new Set(d.leads.filter((l) => isValidYMD(l.date)).map((l) => l.id));
  const quoteIds = new Set((d.quotes ?? []).filter((q) => leadIds.has(q.leadId)).map((q) => q.id));
  const seen = new Set<string>();
  const uniq = <T extends { id: string }>(x: T) => (x.id && !seen.has(x.id) ? (seen.add(x.id), true) : false);
  return {
    ...d,
    packages: d.packages.filter(uniq),
    bookings: d.bookings.filter(uniq).map((b) => ({ ...b, packageId: pkg(b.packageId) })),
    crew: d.crew.filter(uniq),
    events: d.events
      .filter((e) => bookingIds.has(e.bookingId) && isValidYMD(e.date) && uniq(e))
      .map((e) => {
        const crew = [...new Set(e.crew.filter((c) => crewIds.has(c)))];
        const rates = Object.fromEntries(Object.entries(e.rates ?? {}).filter(([c]) => crew.includes(c)));
        const { rates: _old, ...rest } = e;
        return Object.keys(rates).length ? { ...rest, crew, rates } : { ...rest, crew };
      }),
    milestones: d.milestones.filter((m) => bookingIds.has(m.bookingId) && isValidYMD(m.due) && uniq(m)),
    payouts: d.payouts
      .filter((p) => crewIds.has(p.crewId) && isValidYMD(p.date) && p.amount > 0 && uniq(p))
      .map((p) => ({
        ...p,
        bookingId: p.bookingId && bookingIds.has(p.bookingId) ? p.bookingId : null,
        eventId: p.eventId && eventIds.has(p.eventId) ? p.eventId : null,
      })),
    leads: d.leads
      .filter((l) => isValidYMD(l.date) && uniq(l))
      .map((l) => ({
        ...l,
        convertedBookingId: l.convertedBookingId && bookingIds.has(l.convertedBookingId) ? l.convertedBookingId : null,
        packageId: pkg(l.packageId),
      })),
    labOrders: d.labOrders
      .filter((x) => bookingIds.has(x.bookingId) && isValidYMD(x.sent) && uniq(x))
      .map((x) => ({ ...x, expected: isValidYMD(x.expected) ? x.expected : '', received: isValidYMD(x.received) ? x.received : '' })),
    contracts: d.contracts
      .filter(
        (x) => ((x.bookingId && bookingIds.has(x.bookingId)) || (x.quoteId && quoteIds.has(x.quoteId))) && x.terms.trim() !== '' && uniq(x),
      )
      .map((x) => ({ ...x, bookingId: x.bookingId && bookingIds.has(x.bookingId) ? x.bookingId : null })),
    quotes: (d.quotes ?? [])
      .filter((q) => leadIds.has(q.leadId) && isValidYMD(q.created) && isValidYMD(q.validUntil) && uniq(q))
      .map((q) => ({ ...q, bookingId: q.bookingId && bookingIds.has(q.bookingId) ? q.bookingId : null })),
    shotTemplates: [
      ...new Map(
        d.shotTemplates.filter((x) => (EVENT_TYPES as readonly string[]).includes(x.eventType)).map((x) => [x.eventType, x]),
      ).values(),
    ],
    shotDone: [
      ...new Map(
        d.shotDone.filter((x) => eventIds.has(x.eventId) && x.item.trim()).map((x) => [x.eventId + '\u0000' + x.item, x]),
      ).values(),
    ],
    // A booking expense whose booking is gone is dropped; general expenses (no booking) are kept.
    expenses: d.expenses.filter((x) => (x.bookingId === null || bookingIds.has(x.bookingId)) && isValidYMD(x.date) && x.amount > 0 && uniq(x)),
    muhurat: [...new Set(d.muhurat.filter(isValidYMD))].sort(),
    muhuratOverrides: [...new Map(d.muhuratOverrides.filter((o) => isValidYMD(o.date)).map((o) => [o.date, o])).values()],
  };
}

function bookingFrom(o: Obj, today: YMD, legacy: boolean, oldStages: boolean): Booking {
  return {
    id: str(o.id),
    client: str(o.client).trim() || 'No name',
    phone: str(o.phone),
    city: str(o.city),
    package: str(legacy ? o.pkg : o.package),
    total: int(o.total),
    created: isValidYMD(o.created) ? o.created : today,
    notes: str(o.notes),
    stage: oldStages ? OLD_STAGE_TO_NEW[clamp(int(o.stage), 0, 5)]! : clamp(int(o.stage), 0, 6),
    lock: o.lock == null ? true : bool(o.lock),
    gst: bool(o.gst),
    gstRate: o.gstRate == null ? 18 : clamp(int(o.gstRate), 0, 28),
    igst: bool(o.igst),
    invoiceNo: str(o.invoiceNo),
    packageId: o.packageId == null || o.packageId === '' ? null : str(o.packageId),
    galleryLink: str(o.galleryLink).trim(),
    editorCrewId: o.editorCrewId == null || o.editorCrewId === '' ? null : str(o.editorCrewId),
    clientGstin: isValidGstin(str(o.clientGstin)) ? str(o.clientGstin).trim().toUpperCase() : '',
    clientState: isStateCode(str(o.clientState)) ? str(o.clientState) : '',
    clientAddress: str(o.clientAddress),
    inclusions: str(o.inclusions),
    stageDues: parseStageDues(o.stageDues),
    deliveryLinks: str(o.deliveryLinks).slice(0, 2000),
    autopilot: o.autopilot == null ? true : bool(o.autopilot),
  };
}

function fromOwn(o: Obj, today: YMD): Data {
  const oldStages = int(o.version) < 2;
  const d = isObj(o.data) ? o.data : {};
  return {
    settings: settingsFrom(d.settings, false),
    bookings: arr(d.bookings)
      .filter(isObj)
      .map((b) => bookingFrom(b, today, false, oldStages)),
    events: arr(d.events)
      .filter(isObj)
      .map(
        (e): WeddingEvent => ({
          id: str(e.id),
          bookingId: str(e.bookingId),
          type: evType(e.type),
          date: str(e.date),
          time: time(e.time),
          venue: str(e.venue),
          crew: arr(e.crew).map((x) => str(x)),
          done: bool(e.done),
          ...(isObj(e.rates) ? { rates: Object.fromEntries(Object.entries(e.rates).map(([k, v]) => [k, int(v)])) } : {}),
        }),
      ),
    milestones: arr(d.milestones)
      .filter(isObj)
      .map(
        (m): Milestone => ({
          id: str(m.id),
          bookingId: str(m.bookingId),
          label: str(m.label) || 'Payment',
          amount: int(m.amount),
          due: str(m.due),
          paid: bool(m.paid),
          paidOn: bool(m.paid) && isValidYMD(m.paidOn) ? m.paidOn : '',
          mode: bool(m.paid) ? mode(m.mode) : '',
          receiptNo: str(m.receiptNo),
        }),
      ),
    payments: arr(d.payments)
      .filter(isObj)
      .map(
        (p): Payment => ({
          id: str(p.id),
          bookingId: str(p.bookingId),
          milestoneId: str(p.milestoneId),
          amount: int(p.amount),
          mode: mode(p.mode),
          paidOn: isValidYMD(p.paidOn) ? p.paidOn : '',
          receiptNo: str(p.receiptNo),
          source: p.source === 'razorpay' ? 'razorpay' : 'manual',
          ref: str(p.ref),
        }),
      )
      .filter((p) => p.id && p.milestoneId && p.amount > 0),
    crew: arr(d.crew)
      .filter(isObj)
      .map((c): Crew => ({ id: str(c.id), name: str(c.name) || 'Crew', role: str(c.role), rate: int(c.rate), phone: str(c.phone) })),
    payouts: arr(d.payouts)
      .filter(isObj)
      .map(
        (p): CrewPayout => ({
          id: str(p.id),
          crewId: str(p.crewId),
          bookingId: p.bookingId == null ? null : str(p.bookingId),
          amount: int(p.amount),
          date: str(p.date),
          eventId: p.eventId == null || p.eventId === '' ? null : str(p.eventId),
          mode: parseManualMode(p.mode),
        }),
      ),
    leads: arr(d.leads)
      .filter(isObj)
      .map(
        (l): Lead => ({
          id: str(l.id),
          name: str(l.name) || 'Lead',
          phone: str(l.phone),
          date: str(l.date),
          events: str(l.events),
          budget: int(l.budget),
          source: str(l.source),
          stage: clamp(int(l.stage), 0, 3),
          convertedBookingId: l.convertedBookingId == null ? null : str(l.convertedBookingId),
          packageId: l.packageId == null || l.packageId === '' ? null : str(l.packageId),
        }),
      ),
    muhurat: arr(d.muhurat).map((x) => str(x)),
    muhuratOverrides: arr(d.muhuratOverrides)
      .filter(isObj)
      .map((o): MuhuratOverride => ({ date: str(o.date), action: o.action === 'hide' ? 'hide' : 'add' })),
    packages: arr(d.packages)
      .filter(isObj)
      .map(
        (p): Package => ({
          id: str(p.id),
          name: str(p.name).trim() || 'Package',
          events: str(p.events),
          deliverables: str(p.deliverables),
          price: int(p.price),
          crewCount: p.crewCount == null ? PACKAGE_EXTRAS.crewCount : clamp(int(p.crewCount), 0, 20),
          albumCost: Math.max(0, int(p.albumCost)),
          otherCost: Math.max(0, int(p.otherCost)),
        }),
      ),
    expenses: arr(d.expenses)
      .filter(isObj)
      .map(
        (x): Expense => ({
          id: str(x.id),
          bookingId: x.bookingId == null || x.bookingId === '' ? null : str(x.bookingId),
          category: ((EXPENSE_CATEGORIES as readonly string[]).includes(str(x.category)) ? str(x.category) : 'Other') as ExpenseCategory,
          amount: int(x.amount),
          date: str(x.date),
          note: str(x.note),
        }),
      ),
    labOrders: arr(d.labOrders)
      .filter(isObj)
      .map(
        (x): LabOrder => ({
          id: str(x.id),
          bookingId: str(x.bookingId),
          lab: str(x.lab).trim() || 'Lab',
          item: str(x.item),
          sent: str(x.sent),
          expected: str(x.expected),
          received: str(x.received),
          note: str(x.note),
        }),
      ),
    contracts: arr(d.contracts)
      .filter(isObj)
      .map(
        (x): Contract => ({
          id: str(x.id),
          bookingId: x.bookingId == null || x.bookingId === '' ? null : str(x.bookingId),
          quoteId: x.quoteId == null || x.quoteId === '' ? null : str(x.quoteId),
          terms: str(x.terms),
          created: str(x.created),
          acceptedAt: str(x.acceptedAt),
          acceptedName: str(x.acceptedName),
          acceptedIp: str(x.acceptedIp).slice(0, 100),
          acceptedDevice: str(x.acceptedDevice).slice(0, 300),
        }),
      ),
    shotTemplates: arr(d.shotTemplates)
      .filter(isObj)
      .map((x): ShotTemplate => ({ eventType: normalizeEventType(str(x.eventType)) ?? ('?' as EventType), items: str(x.items) })),
    shotDone: arr(d.shotDone)
      .filter(isObj)
      .map((x): ShotDone => ({ eventId: str(x.eventId), item: str(x.item) })),
    quotes: arr(d.quotes)
      .filter(isObj)
      .map(
        (x): Quote => ({
          id: str(x.id),
          leadId: str(x.leadId),
          created: str(x.created),
          validUntil: str(x.validUntil),
          items: parseItems(x.items),
          discount: int(x.discount),
          events: parseEvents(x.events),
          split: parseSplit(x.split),
          terms: str(x.terms),
          status: parseStatus(x.status),
          bookingId: x.bookingId == null || x.bookingId === '' ? null : str(x.bookingId),
        }),
      ),
  };
}

function fromPrototype(o: Obj, today: YMD, newId: IdGen): Data {
  const bookings: Booking[] = [];
  const events: WeddingEvent[] = [];
  const milestones: Milestone[] = [];
  for (const b of arr(o.bookings).filter(isObj)) {
    const bk = bookingFrom(b, today, true, true);
    if (!bk.id) bk.id = newId();
    bookings.push(bk);
    for (const e of arr(b.events).filter(isObj)) {
      events.push({
        id: str(e.id) || newId(),
        bookingId: bk.id,
        type: evType(e.type),
        date: str(e.date),
        time: time(e.time),
        venue: str(e.venue),
        crew: arr(e.crew).map((x) => str(x)),
        done: bool(e.done),
      });
    }
    for (const m of arr(b.ms).filter(isObj)) {
      const paid = bool(m.paid);
      milestones.push({
        id: str(m.id) || newId(),
        bookingId: bk.id,
        label: str(m.label) || 'Payment',
        amount: int(m.amt),
        due: str(m.due),
        paid,
        paidOn: paid ? (isValidYMD(m.paidOn) ? m.paidOn : today) : '',
        mode: paid ? mode(m.mode) : '',
        receiptNo: '',
      });
    }
  }
  const crew: Crew[] = [];
  const payouts: CrewPayout[] = [];
  for (const c of arr(o.crew).filter(isObj)) {
    const id = str(c.id) || newId();
    crew.push({ id, name: str(c.name) || 'Crew', role: str(c.role), rate: int(c.rate), phone: str(c.phone) });
    // The prototype only stored a running total of what was paid; keep it as one payout dated today.
    if (int(c.paid) > 0) payouts.push({ id: newId(), crewId: id, bookingId: null, amount: int(c.paid), date: today, eventId: null, mode: '' });
  }
  const leads: Lead[] = arr(o.leads)
    .filter(isObj)
    .map((l) => ({
      id: str(l.id) || newId(),
      name: str(l.name) || 'Lead',
      phone: str(l.phone),
      date: str(l.date),
      events: str(l.events),
      budget: int(l.budget),
      source: str(l.src),
      stage: clamp(int(l.stage), 0, 3),
      convertedBookingId: null,
      packageId: null,
    }));
  return {
    settings: settingsFrom(o.settings, true),
    bookings,
    events,
    milestones,
    payments: [],
    crew,
    payouts,
    leads,
    muhurat: Array.isArray(o.muhurat) ? o.muhurat.map((x) => str(x)) : DEFAULT_MUHURAT.slice(),
    muhuratOverrides: [],
    packages: [],
    expenses: [],
    labOrders: [],
    contracts: [],
    shotTemplates: [],
    shotDone: [],
    quotes: [],
  };
}

export function parseBackup(text: string, today: YMD, newId: IdGen): ParseResult {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return { ok: false, error: `This file is not JSON. Pick a ${BRAND.name} backup file.` };
  }
  if (!isObj(o)) return { ok: false, error: `This does not look like a ${BRAND.name} backup.` };

  let data: Data;
  let format: 'shaadidesk' | 'prototype';
  if (o.app === 'shaadidesk' && isObj(o.data)) {
    if (int(o.version) > BACKUP_VERSION)
      return { ok: false, error: 'This backup is from a newer version of the app. Please update the app first.' };
    data = fromOwn(o, today);
    format = 'shaadidesk';
  } else if (Array.isArray(o.bookings) && isObj(o.settings)) {
    data = fromPrototype(o, today, newId);
    format = 'prototype';
  } else {
    return { ok: false, error: `This does not look like a ${BRAND.name} backup.` };
  }
  const c = clean(data);
  return {
    ok: true,
    data: c,
    format,
    counts: {
      bookings: c.bookings.length,
      events: c.events.length,
      payments: c.milestones.length,
      crew: c.crew.length,
      leads: c.leads.length,
    },
  };
}

const formatDaysPlain = (days: readonly number[]) => days.join(',');
