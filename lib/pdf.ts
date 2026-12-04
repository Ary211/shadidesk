/**
 * HTML for the PDFs (expo-print turns HTML into a PDF). Pure: same input -> same HTML, so it's testable.
 * Every value from the user goes through esc(): a client named "<b>" must not break the page.
 */
import { baakiAmount, eventsOf, msOf, paidAmount } from './calc';
import { receiptLines } from './payments';
import { BRAND } from '@/src/config/brand';
import { fmtDoc } from './dates';
import { gstBreakup, INVOICE_TITLE, invoiceKind, isInterState, placeOfSupply, rupeesInWords, stateLabel } from './gst';
import { quoteTotal, splitTerms, subtotalOf } from './quotes';
import { rs } from './money';
import { qrSvg } from './qr';
import type { ReceiptView } from './receipt';
import type { Booking, Data, Lead, Quote, Settings, YMD } from './types';

export const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const nl = (v: string) => esc(v).replace(/\n/g, '<br/>');

/** SAC code for event photography & videography services. */
export const SAC_PHOTOGRAPHY = '998383';

export interface PayInfo {
  url: string;
  label: string;
}

const CSS = `
  @page { margin: 18mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif; color: #2a1a10; font-size: 12px; margin: 0; }
  h1 { font-family: Georgia, 'Times New Roman', serif; color: #6b0f2e; font-size: 26px; margin: 0; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: #6b0f2e; margin: 18px 0 6px; }
  .band { height: 6px; background: linear-gradient(90deg, #6b0f2e 0 70%, #f2a900 70% 100%); margin-bottom: 14px; border-radius: 3px; }
  .row { display: flex; justify-content: space-between; gap: 16px; }
  .muted { color: #7a6a5f; }
  .tag { display: inline-block; background: #f2a900; color: #2a1a10; font-weight: 700; padding: 3px 10px; border-radius: 12px; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th { text-align: left; background: #f7efe6; color: #6b0f2e; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; }
  th, td { padding: 7px 8px; border-bottom: 1px solid #eadfd3; vertical-align: top; }
  td.r, th.r { text-align: right; white-space: nowrap; }
  tr.total td { font-weight: 700; font-size: 14px; border-top: 2px solid #6b0f2e; border-bottom: none; }
  .box { border: 1px solid #eadfd3; border-radius: 10px; padding: 10px 12px; }
  .pay { display: flex; gap: 14px; align-items: center; margin-top: 16px; }
  .pay svg { width: 130px; height: 130px; }
  .big { font-family: Georgia, serif; font-size: 30px; color: #6b0f2e; }
  .foot { margin-top: 26px; font-size: 10px; color: #7a6a5f; border-top: 1px solid #eadfd3; padding-top: 8px; }
`;

const page = (title: string, body: string) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;

function studioBlock(s: Settings, showGstin: boolean) {
  const lines = [
    s.address ? nl(s.address) : '',
    [s.phone ? 'Ph ' + esc(s.phone) : '', s.owner ? esc(s.owner) : ''].filter(Boolean).join(' · '),
  ];
  if (showGstin && s.gstin) lines.push('GSTIN: <b>' + esc(s.gstin) + '</b>');
  return `<h1>${esc(s.studio)}</h1><div class="muted">${lines.filter(Boolean).join('<br/>')}</div>`;
}

function payBlock(pay: PayInfo | null | undefined, amount: number, caption: string) {
  if (!pay || amount <= 0) return '';
  return `<div class="pay box">${qrSvg(pay.url, 130)}<div><div class="muted">${esc(caption)}</div><div class="big">${rs(amount)}</div><div>Scan with any UPI app (GPay, PhonePe, Paytm)</div><div class="muted">${esc(pay.label)}</div></div></div>`;
}

/* ---------- invoice ---------- */

export interface InvoiceInput {
  data: Data;
  booking: Booking;
  invoiceNo: string;
  date: YMD;
  /** Payment link for the balance (null = no QR). */
  pay?: PayInfo | null;
}

/** "Punjab (03)" or '' */
const stateText = (code: string) => esc(stateLabel(code));

/**
 * Tax Invoice (GSTIN + GST on), Bill of Supply (GSTIN, GST off) or plain Bill (no GSTIN).
 * Has what a GST invoice needs: number (per financial year), date, supplier + recipient (GSTIN if any),
 * place of supply, SAC, taxable value, CGST+SGST or IGST, total in words.
 */
export function invoiceHtml({ data, booking: b, invoiceNo, date, pay }: InvoiceInput): string {
  const s = data.settings;
  const ms = msOf(data, b.id);
  const evs = eventsOf(data, b.id);
  const paid = ms
    .flatMap((m) => receiptLines(m, data.payments ?? []))
    .map((l) => ({ ...l, paidOn: l.date }))
    .sort((x, y) => x.paidOn.localeCompare(y.paidOn));
  const received = Math.min(b.total, paidAmount(ms));
  const baaki = baakiAmount(b.total, ms);
  const kind = invoiceKind(s.gstin, b.gst);
  const inter = isInterState(s.state, b);
  const g = kind === 'tax' ? gstBreakup(b.total, b.gstRate, inter) : null;
  const title = INVOICE_TITLE[kind];
  const sac = s.sac || SAC_PHOTOGRAPHY;
  const incl = b.inclusions
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const desc =
    esc(b.package || 'Wedding photography & videography') +
    (incl.length ? `<br/><span class="muted">• ${incl.map(esc).join('<br/>• ')}</span>` : '') +
    (evs.length ? `<br/><span class="muted">${esc(evs.map((e) => `${e.type} (${fmtDoc(e.date)})`).join(', '))}</span>` : '');
  const pos = placeOfSupply(s.state, b.clientState);

  const taxRows = g
    ? g.igst
      ? `<tr><td colspan="2" class="r">IGST @ ${g.rate}%</td><td class="r">${rs(g.igst)}</td></tr>`
      : `<tr><td colspan="2" class="r">CGST @ ${g.rate / 2}%</td><td class="r">${rs(g.cgst)}</td></tr><tr><td colspan="2" class="r">SGST @ ${g.rate / 2}%</td><td class="r">${rs(g.sgst)}</td></tr>`
    : '';
  const billTo = [
    `<b>${esc(b.client)}</b>`,
    b.clientAddress ? nl(b.clientAddress) : '',
    [b.phone, b.city].filter(Boolean).map(esc).join(' · '),
    b.clientGstin ? `GSTIN: <b>${esc(b.clientGstin)}</b>` : '',
    b.clientState ? `State: ${stateText(b.clientState)}` : '',
  ].filter(Boolean);
  const meta = [
    `<b>${esc(invoiceNo)}</b>`,
    `<span class="muted">Date: ${esc(fmtDoc(date))}</span>`,
    kind === 'tax' && pos ? `<span class="muted">Place of supply: ${stateText(pos)}</span>` : '',
    kind === 'tax' ? '<span class="muted">Reverse charge: No</span>' : '',
  ].filter(Boolean);
  const foot =
    kind === 'tax'
      ? 'Amounts are inclusive of GST. '
      : kind === 'supply'
        ? 'Bill of Supply: no GST is charged on this supply. '
        : 'The supplier is not registered under GST; no GST is charged. ';

  const body = `
    <div class="band"></div>
    <div class="row">
      <div>${studioBlock(s, kind !== 'bill')}${s.state && kind !== 'bill' ? `<div class="muted">State: ${stateText(s.state)}</div>` : ''}</div>
      <div style="text-align:right"><span class="tag">${title}</span><br/><br/>${meta.join('<br/>')}</div>
    </div>
    <h2>Bill to</h2>
    <div class="box">${billTo.join('<br/>')}</div>
    <h2>Details</h2>
    <table>
      <tr><th>Description</th><th>SAC</th><th class="r">Amount</th></tr>
      <tr><td>${desc}</td><td>${esc(sac)}</td><td class="r">${rs(g ? g.taxable : b.total)}</td></tr>
      ${g ? `<tr><td colspan="2" class="r">Taxable value</td><td class="r">${rs(g.taxable)}</td></tr>` : ''}
      ${taxRows}
      <tr class="total"><td colspan="2" class="r">Total</td><td class="r">${rs(b.total)}</td></tr>
    </table>
    <div class="muted" style="margin-top:6px">${esc(rupeesInWords(b.total))}</div>
    <h2>Payments received</h2>
    <table>
      <tr><th>Date</th><th>Details</th><th class="r">Amount</th></tr>
      ${paid.map((m) => `<tr><td>${esc(fmtDoc(m.paidOn))}</td><td>${esc(m.label)}${m.mode ? ' · ' + esc(m.mode) : ''}</td><td class="r">${rs(m.amount)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No payments received yet</td></tr>'}
      <tr><td colspan="2" class="r">Paid</td><td class="r">${rs(received)}</td></tr>
      <tr class="total"><td colspan="2" class="r">Balance due</td><td class="r">${rs(baaki)}</td></tr>
    </table>
    ${payBlock(pay, baaki, 'Balance payment')}
    <div class="foot">${foot}This is a computer-generated document. Thank you for choosing ${esc(s.studio)}!</div>`;
  return page(`${title} ${invoiceNo}`, body);
}

/* ---------- quotation ---------- */

/** Round monogram from the studio's initials (no logo upload in v1). */
function monogram(name: string) {
  const ini =
    name
      .split(/\s+/)
      .filter((w) => /^[A-Za-z0-9]/.test(w) && !/^(&|and|the|studio|studios|photography|films?)$/i.test(w))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || (name.trim()[0] ?? 'S').toUpperCase();
  return `<div style="width:56px;height:56px;border-radius:28px;background:#6b0f2e;border:3px solid #f2a900;color:#f2a900;font-family:Georgia,serif;font-size:24px;font-weight:700;display:flex;align-items:center;justify-content:center;flex:none">${esc(ini)}</div>`;
}

export interface QuoteInput {
  settings: Settings;
  lead: Pick<Lead, 'name' | 'phone'>;
  quote: Quote;
}

export function quoteHtml({ settings: s, lead: l, quote: q }: QuoteInput): string {
  const sub = subtotalOf(q.items);
  const total = quoteTotal(q);
  const rows = q.items
    .map((i) => {
      const lines = i.details
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean);
      return `<tr><td><b>${esc(i.name)}</b>${lines.length ? `<br/><span class="muted">• ${lines.map(esc).join('<br/>• ')}</span>` : ''}</td><td class="r">${rs(i.amount)}</td></tr>`;
    })
    .join('');
  const evs = [...q.events].sort((a, b) => a.date.localeCompare(b.date));
  const terms = q.terms
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const body = `
    <div class="band"></div>
    <div class="row">
      <div style="display:flex;gap:12px;align-items:center">${monogram(s.studio)}<div>${studioBlock(s, !!s.gstin)}</div></div>
      <div style="text-align:right"><span class="tag">Quotation</span><br/><br/><span class="muted">Date: ${esc(fmtDoc(q.created))}</span><br/><b>Valid till: ${esc(fmtDoc(q.validUntil))}</b></div>
    </div>
    <h2>Prepared for</h2>
    <div class="box"><b>${esc(l.name)}</b>${l.phone ? ' · ' + esc(l.phone) : ''}</div>
    ${evs.length ? `<h2>Events</h2><table><tr><th>Event</th><th class="r">Date</th></tr>${evs.map((e) => `<tr><td>${esc(e.type)}</td><td class="r">${esc(fmtDoc(e.date))}</td></tr>`).join('')}</table>` : ''}
    <h2>What's included</h2>
    <table>
      <tr><th>Package / item</th><th class="r">Price</th></tr>
      ${rows}
      ${q.discount > 0 ? `<tr><td class="r">Subtotal</td><td class="r">${rs(sub)}</td></tr><tr><td class="r">Discount</td><td class="r">− ${rs(q.discount)}</td></tr>` : ''}
      <tr class="total"><td class="r">Total</td><td class="r">${rs(total)}</td></tr>
    </table>
    <div class="muted" style="margin-top:6px">${esc(rupeesInWords(total))}${s.gstin ? ' · inclusive of GST' : ''}</div>
    <h2>Payment terms</h2>
    <div>${esc(splitTerms(q.split))}</div>
    ${terms.length ? `<h2>Terms</h2><div class="muted">• ${terms.map(esc).join('<br/>• ')}</div>` : ''}
    <div class="foot">${esc(s.studio)}${s.phone ? ' · ' + esc(s.phone) : ''}${s.address ? ' · ' + esc(s.address.replace(/\n/g, ', ')) : ''}</div>`;
  return page('Quotation ' + l.name, body);
}

/* ---------- payment request (QR sheet) ---------- */

export function paymentRequestHtml(s: Settings, p: { client: string; label: string; amount: number; due: YMD | '' }, pay: PayInfo): string {
  const body = `
    <div class="band"></div>
    ${studioBlock(s, false)}
    <h2>Payment request</h2>
    <div class="box"><b>${esc(p.client)}</b><br/>${esc(p.label)}${p.due ? ' · due ' + esc(fmtDoc(p.due)) : ''}</div>
    ${payBlock(pay, p.amount, p.label)}
    <div class="foot">After paying, please send the screenshot on WhatsApp. Thank you!</div>`;
  return page('Payment ' + p.client, body);
}

/* ---------- booking receipt ---------- */

const brandFoot = `<div class="foot" style="margin-top:8px">${esc(BRAND.name)} · ${esc(BRAND.tagline)}</div>`;

/** Booking receipt (English). `v` comes from lib/receipt.ts receiptView(). */
export function receiptHtml(s: Settings, v: ReceiptView, pay?: PayInfo | null): string {
  const events = v.events.length
    ? v.events.map((e) => `${esc(e.type)} · ${esc(fmtDoc(e.date))}${e.venue ? ` · ${esc(e.venue)}` : ''}`).join('<br/>')
    : '—';
  const rows =
    v.payments
      .map(
        (p) =>
          `<tr><td>${esc(fmtDoc(p.date))}</td><td>${esc(p.label)}${p.mode ? ' · ' + esc(p.mode) : ''}</td><td>${esc(p.receiptNo)}</td><td class="r">${rs(p.amount)}</td></tr>`,
      )
      .join('') || '<tr><td colspan="4" class="muted">No payments received yet</td></tr>';
  const body = `
    <div class="band"></div>
    <div class="row">
      <div>${studioBlock(s, false)}</div>
      <div style="text-align:right"><span class="tag">Receipt</span><br/><br/>${v.no ? `<b>${esc(v.no)}</b><br/>` : ''}<span class="muted">Date: ${esc(fmtDoc(v.date))}</span></div>
    </div>
    <h2>Client</h2>
    <div class="box"><b>${esc(v.client)}</b>${v.clientPhone ? '<br/>' + esc(v.clientPhone) : ''}</div>
    ${v.package ? `<h2>Package</h2><div class="box">${esc(v.package)}</div>` : ''}
    <h2>Events</h2>
    <div class="box">${events}</div>
    <h2>Payments received</h2>
    <table>
      <tr><th>Date</th><th>Details</th><th>Receipt no.</th><th class="r">Amount</th></tr>
      ${rows}
      <tr><td colspan="3" class="r">Total</td><td class="r">${rs(v.total)}</td></tr>
      <tr><td colspan="3" class="r">Paid</td><td class="r">${rs(v.paid)}</td></tr>
      <tr class="total"><td colspan="3" class="r">Balance due</td><td class="r">${rs(v.balance)}</td></tr>
    </table>
    ${payBlock(pay, v.balance, 'Balance payment')}
    <div class="foot">This is a computer-generated receipt. Thank you for choosing ${esc(s.studio)}!</div>
    ${brandFoot}`;
  return page(v.no ? `Receipt ${v.no}` : 'Receipt', body);
}
