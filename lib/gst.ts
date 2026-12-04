/**
 * GST invoice maths. Pure and tested.
 *
 * Decision: a booking's total is what the client pays, GST INCLUDED. Turning "GST lagao" on doesn't
 * change the amount the client owes; the invoice just splits it into taxable value + tax.
 * (₹1,18,000 at 18% = ₹1,00,000 taxable + ₹18,000 GST.)
 */
import type { Settings, YMD } from './types';

/** Indian financial year (April-March) for a date: '2026-12-03' -> '2026-27', '2027-02-10' -> '2026-27'. */
export function financialYear(d: YMD): string {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function formatInvoiceNo(prefix: string, fy: string, n: number): string {
  const p = prefix.trim().replace(/\/+$/, '') || 'INV';
  return `${p}/${fy}/${String(n).padStart(3, '0')}`;
}

/**
 * Next number in the series. The series restarts at 001 every April (new FY), as GST rules expect.
 * Returns the invoice number plus the settings fields to save with it.
 */
export function nextInvoice(s: Pick<Settings, 'invoicePrefix' | 'invoiceFy' | 'invoiceNext'>, today: YMD) {
  const fy = financialYear(today);
  const n = s.invoiceFy === fy ? Math.max(1, s.invoiceNext) : 1;
  return { invoiceNo: formatInvoiceNo(s.invoicePrefix, fy, n), invoiceFy: fy, invoiceNext: n + 1 };
}

export interface GstBreakup {
  rate: number;
  /** Amount the client pays (inclusive). */
  total: number;
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
}

/** Split a GST-inclusive amount. Whole rupees; rounding goes into the taxable value so the parts always add up. */
export function gstBreakup(totalInclusive: number, rate: number, interState: boolean): GstBreakup {
  const total = Math.max(0, Math.round(totalInclusive));
  const r = Math.max(0, rate);
  const taxable = Math.round((total * 100) / (100 + r));
  const tax = total - taxable;
  if (interState) return { rate: r, total, taxable, tax, cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.floor(tax / 2);
  return { rate: r, total, taxable, tax, cgst, sgst: tax - cgst, igst: 0 };
}

/** GSTIN format: 2-digit state code, PAN (5 letters, 4 digits, 1 letter), entity no., 'Z', check char. */
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function isValidGstin(v: string): boolean {
  return GSTIN_RE.test(v.trim().toUpperCase());
}

/* ---------- amount in words (Indian system: lakh, crore) ---------- */

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  if (n < 20) return ONES[n]!;
  return [TENS[Math.floor(n / 10)]!, ONES[n % 10]!].filter(Boolean).join(' ');
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? ONES[h] + ' Hundred' : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}

/** 118000 -> 'Rupees One Lakh Eighteen Thousand Only' */
export function rupeesInWords(amount: number): string {
  let n = Math.max(0, Math.round(amount));
  if (n === 0) return 'Rupees Zero Only';
  const crore = Math.floor(n / 1e7);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  n %= 1e5;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const parts = [
    crore ? (crore >= 1000 ? rupeesInWords(crore).replace(/^Rupees | Only$/g, '') : below1000(crore)) + ' Crore' : '',
    lakh ? below100(lakh) + ' Lakh' : '',
    thousand ? below100(thousand) + ' Thousand' : '',
    n ? below1000(n) : '',
  ];
  return 'Rupees ' + parts.filter(Boolean).join(' ') + ' Only';
}

/* ---------- states, place of supply, document type (Phase 9a) ---------- */

/** GST state codes (first two digits of a GSTIN). */
export const STATES: readonly { code: string; name: string }[] = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

const STATE_NAME = new Map(STATES.map((s) => [s.code, s.name]));

export const isStateCode = (v: string) => STATE_NAME.has(v);
export const stateName = (code: string) => STATE_NAME.get(code) ?? '';
/** "Punjab (03)" */
export const stateLabel = (code: string) => (STATE_NAME.has(code) ? `${STATE_NAME.get(code)} (${code})` : '');

/** The state a GSTIN belongs to ('' if the GSTIN is invalid or the code unknown). */
export function stateFromGstin(gstin: string): string {
  const g = gstin.trim().toUpperCase();
  return isValidGstin(g) && STATE_NAME.has(g.slice(0, 2)) ? g.slice(0, 2) : '';
}

/** SAC codes for services are 6 digits starting with 99. */
export const isValidSac = (v: string) => /^99\d{4}$/.test(v.trim());

/** Invoice numbers may be at most 16 characters (GST rule 46): PREFIX/2026-27/001 leaves 4 for the prefix. */
export const isValidInvoicePrefix = (v: string) => /^[A-Za-z0-9]{1,4}$/.test(v.trim());

/**
 * IGST or CGST+SGST? Different states = IGST. When the client's state isn't filled in, the older manual
 * switch on the booking decides (old bookings keep working); with nothing set it's the same state.
 */
export function isInterState(studioState: string, b: { clientState: string; igst: boolean }): boolean {
  if (studioState && b.clientState) return studioState !== b.clientState;
  return b.igst;
}

/** Place of supply = the client's state, else the studio's. */
export const placeOfSupply = (studioState: string, clientState: string) => clientState || studioState;

/**
 * Which document the studio may issue:
 *  - 'tax'    GSTIN + GST on this booking: Tax Invoice with CGST/SGST or IGST.
 *  - 'supply' GSTIN but no GST on this booking (composition scheme / exempt): Bill of Supply, no tax shown.
 *  - 'bill'   no GSTIN: a plain bill, "not registered under GST", no tax.
 */
export type InvoiceKind = 'tax' | 'supply' | 'bill';
export function invoiceKind(gstin: string, gstOn: boolean): InvoiceKind {
  if (!gstin.trim()) return 'bill';
  return gstOn ? 'tax' : 'supply';
}
export const INVOICE_TITLE: Record<InvoiceKind, string> = { tax: 'Tax Invoice', supply: 'Bill of Supply', bill: 'Bill' };
