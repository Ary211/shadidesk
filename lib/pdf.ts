/**
 * HTML for the PDFs (expo-print turns HTML into a PDF). Pure: same input -> same HTML, so it's testable.
 * Every value from the user goes through esc(): a client named "<b>" must not break the page.
 */
import { baakiAmount, eventsOf, msOf } from './calc';
import { fmtLong, fmtShort } from './dates';
import { gstBreakup, rupeesInWords } from './gst';
import { rs } from './money';
import { qrSvg } from './qr';
import type { Booking, Data, Lead, Package, Settings, YMD } from './types';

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
  return `<div class="pay box">${qrSvg(pay.url, 130)}<div><div class="muted">${esc(caption)}</div><div class="big">${rs(amount)}</div><div>Kisi bhi UPI app se scan karo (GPay, PhonePe, Paytm)</div><div class="muted">${esc(pay.label)}</div></div></div>`;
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

export function invoiceHtml({ data, booking: b, invoiceNo, date, pay }: InvoiceInput): string {
  const s = data.settings;
  const ms = msOf(data, b.id);
  const evs = eventsOf(data, b.id);
  const paid = ms.filter((m) => m.paid).sort((x, y) => x.paidOn.localeCompare(y.paidOn));
  const received = Math.min(
    b.total,
    paid.reduce((a, m) => a + m.amount, 0),
  );
  const baaki = baakiAmount(b.total, ms);
  const g = b.gst ? gstBreakup(b.total, b.gstRate, b.igst) : null;
  const title = g ? 'Tax Invoice' : 'Invoice';
  const desc =
    esc(b.package || 'Wedding photography & videography') +
    (evs.length ? `<br/><span class="muted">${esc(evs.map((e) => `${e.type} (${fmtShort(e.date)})`).join(', '))}</span>` : '');

  const taxRows = g
    ? g.igst
      ? `<tr><td colspan="2" class="r">IGST @ ${g.rate}%</td><td class="r">${rs(g.igst)}</td></tr>`
      : `<tr><td colspan="2" class="r">CGST @ ${g.rate / 2}%</td><td class="r">${rs(g.cgst)}</td></tr><tr><td colspan="2" class="r">SGST @ ${g.rate / 2}%</td><td class="r">${rs(g.sgst)}</td></tr>`
    : '';

  const body = `
    <div class="band"></div>
    <div class="row">
      <div>${studioBlock(s, !!g)}</div>
      <div style="text-align:right"><span class="tag">${title}</span><br/><br/><b>${esc(invoiceNo)}</b><br/><span class="muted">Date: ${esc(fmtLong(date))}</span></div>
    </div>
    <h2>Bill to</h2>
    <div class="box"><b>${esc(b.client)}</b><br/>${[b.phone, b.city].filter(Boolean).map(esc).join(' · ')}</div>
    <h2>Details</h2>
    <table>
      <tr><th>Description</th><th>SAC</th><th class="r">Amount</th></tr>
      <tr><td>${desc}</td><td>${SAC_PHOTOGRAPHY}</td><td class="r">${rs(g ? g.taxable : b.total)}</td></tr>
      ${g ? `<tr><td colspan="2" class="r">Taxable value</td><td class="r">${rs(g.taxable)}</td></tr>` : ''}
      ${taxRows}
      <tr class="total"><td colspan="2" class="r">Total</td><td class="r">${rs(b.total)}</td></tr>
    </table>
    <div class="muted" style="margin-top:6px">${esc(rupeesInWords(b.total))}</div>
    <h2>Payments</h2>
    <table>
      <tr><th>Date</th><th>Details</th><th class="r">Amount</th></tr>
      ${paid.map((m) => `<tr><td>${esc(fmtShort(m.paidOn))}</td><td>${esc(m.label)}${m.mode ? ' · ' + esc(m.mode) : ''}</td><td class="r">${rs(m.amount)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Abhi koi payment nahi mili</td></tr>'}
      <tr><td colspan="2" class="r">Received</td><td class="r">${rs(received)}</td></tr>
      <tr class="total"><td colspan="2" class="r">Balance due</td><td class="r">${rs(baaki)}</td></tr>
    </table>
    ${payBlock(pay, baaki, 'Baaki payment')}
    <div class="foot">${g ? 'Amounts are inclusive of GST. ' : ''}Yeh computer se bana invoice hai. ${esc(s.studio)} ko chunne ke liye shukriya!</div>`;
  return page(`${title} ${invoiceNo}`, body);
}

/* ---------- quotation ---------- */

export interface QuoteInput {
  settings: Settings;
  lead: Pick<Lead, 'name' | 'phone' | 'date' | 'events' | 'budget'>;
  /** The package to quote. If null, every package is listed. */
  pkg: Package | null;
  packages: Package[];
  today: YMD;
  /** Extra % on peak/muhurat dates (0 = none). */
  markup?: number;
  validDays?: number;
}

export function quoteHtml({ settings: s, lead: l, pkg, packages, today, markup = 0, validDays = 15 }: QuoteInput): string {
  const list = pkg ? [pkg] : packages;
  const price = (p: number) => (markup > 0 ? Math.round((p * (1 + markup / 100)) / 500) * 500 : p);
  const rows = list.length
    ? list
        .map(
          (p) => `<tr><td><b>${esc(p.name)}</b>${p.events ? `<br/><span class="muted">${esc(p.events)}</span>` : ''}</td>
            <td>${p.deliverables ? '• ' + p.deliverables.split('\n').filter(Boolean).map(esc).join('<br/>• ') : ''}</td>
            <td class="r">${rs(price(p.price))}</td></tr>`,
        )
        .join('')
    : `<tr><td colspan="2">${esc(l.events || 'Wedding coverage')}</td><td class="r">${rs(l.budget)}</td></tr>`;
  const body = `
    <div class="band"></div>
    <div class="row">
      <div>${studioBlock(s, false)}</div>
      <div style="text-align:right"><span class="tag">Quotation</span><br/><br/><span class="muted">Date: ${esc(fmtLong(today))}</span></div>
    </div>
    <h2>For</h2>
    <div class="box"><b>${esc(l.name)}</b>${l.phone ? ' · ' + esc(l.phone) : ''}<br/>${esc(l.events)}${l.date ? ' · ' + esc(fmtLong(l.date)) : ''}</div>
    <h2>${list.length > 1 ? 'Packages' : 'Package'}</h2>
    <table>
      <tr><th>Package</th><th>Kya milega</th><th class="r">Price</th></tr>
      ${rows}
    </table>
    ${markup > 0 ? `<div class="muted" style="margin-top:6px">Aapki date shubh muhurat / peak date hai, isliye price mein ${markup}% peak rate shamil hai.</div>` : ''}
    <h2>Terms</h2>
    <div class="muted">• Booking pakki karne ke liye advance zaroori hai.<br/>• Travel & stay (shehar ke bahar) client ki taraf se.<br/>• Yeh quote ${validDays} din tak valid hai.</div>
    <div class="foot">${esc(s.studio)}${s.phone ? ' · ' + esc(s.phone) : ''}</div>`;
  return page('Quotation ' + l.name, body);
}

/* ---------- payment request (QR sheet) ---------- */

export function paymentRequestHtml(s: Settings, p: { client: string; label: string; amount: number; due: YMD | '' }, pay: PayInfo): string {
  const body = `
    <div class="band"></div>
    ${studioBlock(s, false)}
    <h2>Payment request</h2>
    <div class="box"><b>${esc(p.client)}</b><br/>${esc(p.label)}${p.due ? ' · due ' + esc(fmtLong(p.due)) : ''}</div>
    ${payBlock(pay, p.amount, p.label)}
    <div class="foot">Payment karke screenshot WhatsApp pe bhej dijiye. Dhanyavaad!</div>`;
  return page('Payment ' + p.client, body);
}
