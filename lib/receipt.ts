/**
 * Booking receipts: the number (BAY-2026-0001), what the receipt shows, and the WhatsApp text.
 * Receipt details are always in English; the WhatsApp greeting around them stays Hinglish.
 *
 * Numbering: each payment (paid milestone) gets a number the first time a receipt showing it is made.
 * A receipt carries the number of its latest payment, so sending the same receipt twice gives the same number.
 * The counter restarts at 0001 every calendar year. Numbers are never reused (un-marking a payment keeps it).
 */
import { BRAND } from '@/src/config/brand';
import { baakiAmount, eventsOf, msOf, paidAmount } from './calc';
import { fmtDoc } from './dates';
import { rs } from './money';
import { receiptLines } from './payments';
import { firstName } from './whatsapp';
import type { Booking, Data, PaymentMode, Settings, YMD } from './types';

export function formatReceiptNo(year: string, n: number, prefix: string = BRAND.receiptPrefix): string {
  return `${prefix}-${year}-${String(n).padStart(4, '0')}`;
}

export interface ReceiptPlan {
  assign: { id: string; receiptNo: string }[];
  receiptYear: string;
  receiptNext: number;
}

/** Give numbers to `ids` (in order) from the studio counter. Pure: the caller writes the result. */
export function planReceiptNos(ids: string[], counter: Pick<Settings, 'receiptYear' | 'receiptNext'>, today: YMD): ReceiptPlan {
  const thisYear = today.slice(0, 4);
  // If the phone clock went back a year, keep counting in the stored year rather than restarting (no duplicates).
  const year = counter.receiptYear > thisYear ? counter.receiptYear : thisYear;
  let next = counter.receiptYear === year ? Math.max(1, counter.receiptNext) : 1;
  const assign = ids.map((id) => ({ id, receiptNo: formatReceiptNo(year, next++) }));
  return { assign, receiptYear: year, receiptNext: next };
}

export interface ReceiptPayment {
  date: YMD;
  label: string;
  amount: number;
  mode: PaymentMode | '';
  receiptNo: string;
}

export interface ReceiptView {
  /** '' when nothing is paid yet (or numbers not assigned yet). */
  no: string;
  date: YMD;
  studio: Pick<Settings, 'studio' | 'owner' | 'phone' | 'upi' | 'address' | 'gstin'>;
  client: string;
  clientPhone: string;
  package: string;
  events: { type: string; date: YMD; venue: string }[];
  payments: ReceiptPayment[];
  total: number;
  paid: number;
  balance: number;
}

export function receiptView(data: Data, b: Booking, today: YMD): ReceiptView {
  const ms = msOf(data, b.id);
  const payments = ms
    .flatMap((m) => receiptLines(m, data.payments ?? []))
    .sort((x, y) => x.date.localeCompare(y.date) || x.receiptNo.localeCompare(y.receiptNo));
  const s = data.settings;
  return {
    // The latest numbered payment's number ('' while numbers are not given yet, e.g. offline).
    no: [...payments].reverse().find((p) => p.receiptNo)?.receiptNo ?? '',
    date: today,
    studio: { studio: s.studio, owner: s.owner, phone: s.phone, upi: s.upi, address: s.address, gstin: s.gstin },
    client: b.client,
    clientPhone: b.phone,
    package: b.package,
    events: eventsOf(data, b.id).map((e) => ({ type: e.type, date: e.date, venue: e.venue })),
    payments,
    total: b.total,
    paid: paidAmount(ms),
    balance: baakiAmount(b.total, ms),
  };
}

/** WhatsApp receipt: Hinglish greeting, English details. */
export function receiptText(data: Data, b: Booking, today: YMD): string {
  const v = receiptView(data, b, today);
  const s = v.studio;
  const contact = [s.studio, s.phone, s.upi ? 'UPI ' + s.upi : ''].filter(Boolean).join(' · ');
  return [
    `Namaste ${firstName(v.client)} ji 🙏 ${s.studio} ki taraf se aapki booking ki receipt:`,
    '',
    v.no ? `*Receipt ${v.no}*` : '*Receipt*',
    'Date: ' + fmtDoc(v.date),
    'Client: ' + v.client,
    ...(v.package ? ['Package: ' + v.package] : []),
    'Events: ' + (v.events.map((e) => `${e.type} ${fmtDoc(e.date)}`).join(', ') || '—'),
    '',
    'Payments received:',
    ...(v.payments.length
      ? v.payments.map((p) => `• ${fmtDoc(p.date)} · ${p.label} · ${rs(p.amount)}${p.mode ? ` (${p.mode})` : ''}`)
      : ['• None yet']),
    '',
    'Total: ' + rs(v.total),
    'Paid: ' + rs(v.paid),
    'Balance due: ' + rs(v.balance),
    '',
    contact,
    `Dhanyavaad! · Sent via ${BRAND.name}`,
  ].join('\n');
}
