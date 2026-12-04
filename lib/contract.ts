/** Contract terms -> filled text -> PDF, plus the client's accept link. Pure and tested. */
import { eventsOf, msOf } from './calc';
import { fmtDoc } from './dates';
import { rs } from './money';
import { esc } from './pdf';
import type { Booking, Contract, Data, Settings } from './types';
import { fillTemplate } from './whatsapp';

export const DEFAULT_CONTRACT_TEMPLATE = `Photography/videography agreement between {studio} and {client}.

1. Events: {events}
2. Package: {package}
3. Total amount: {total}. Payment schedule:
{schedule}
4. The date is confirmed only after the booking advance is received. The advance is non-refundable.
5. Cancelling or changing the date needs at least 30 days' notice. If the new date is free, the advance is adjusted.
6. Travel, stay and food outside the city are paid by the client.
7. Edited photos and film are delivered 45-60 days after the last event. The album after the client selects photos.
8. Final files and the album are handed over only after full payment.
9. Raw (unedited) files are not included in this package.
10. The studio may use some photos of its work on its portfolio/social media. Tell us in writing if you do not want this.`;

export function contractTerms(data: Pick<Data, 'settings' | 'events' | 'milestones'>, b: Booking): string {
  const s = data.settings;
  const evs = eventsOf(data, b.id);
  const ms = msOf(data, b.id);
  return fillTemplate(s.contractTemplate.trim() || DEFAULT_CONTRACT_TEMPLATE, {
    studio: s.studio,
    client: b.client,
    events: evs.map((e) => `${e.type} ${fmtDoc(e.date)}${e.venue ? ` (${e.venue})` : ''}`).join(', ') || '—',
    package: b.package || '—',
    total: rs(b.total),
    schedule: ms.map((m) => `   - ${m.label}: ${rs(m.amount)} (${fmtDoc(m.due)})`).join('\n') || '   - As agreed',
  });
}

export type ContractStatus = 'none' | 'sent' | 'accepted';

export function contractStatus(c: Contract | undefined): ContractStatus {
  if (!c) return 'none';
  return c.acceptedAt ? 'accepted' : 'sent';
}

/** Latest terms link of a quote. */
export function latestQuoteContract(contracts: Contract[], quoteId: string): Contract | undefined {
  return contracts.filter((c) => c.quoteId === quoteId).sort((a, b) => b.created.localeCompare(a.created))[0];
}

/** "Android phone · Chrome" from a browser's user agent (shown as acceptance proof). */
export function deviceLabel(ua: string): string {
  if (!ua) return '';
  const os = /iPhone|iPad/.test(ua)
    ? 'iPhone/iPad'
    : /Android/.test(ua)
      ? 'Android phone'
      : /Windows/.test(ua)
        ? 'Windows computer'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux computer'
            : 'Device';
  const br = /SamsungBrowser/.test(ua)
    ? 'Samsung Internet'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /FBAN|FBAV|Instagram/.test(ua)
        ? 'in-app browser'
        : /CriOS|Chrome\//.test(ua)
          ? 'Chrome'
          : /Firefox|FxiOS/.test(ua)
            ? 'Firefox'
            : /Safari\//.test(ua)
              ? 'Safari'
              : '';
  return br ? `${os} · ${br}` : os;
}

/** One line of proof: "Accepted by X on 4 Dec 2026, 6:10 pm IST · IP 1.2.3.4 · Android phone · Chrome". */
export function acceptanceProof(c: Pick<Contract, 'acceptedAt' | 'acceptedName' | 'acceptedIp' | 'acceptedDevice'>): string {
  if (!c.acceptedAt) return '';
  const t = new Date(c.acceptedAt);
  const when = Number.isNaN(t.getTime())
    ? c.acceptedAt
    : t.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) +
      ' IST';
  return [`Accepted by ${c.acceptedName} on ${when}`, c.acceptedIp ? `IP ${c.acceptedIp}` : '', deviceLabel(c.acceptedDevice)]
    .filter(Boolean)
    .join(' · ');
}

/** Terms text for a quote's accept link: the total, payment terms and the quote's own terms. */
export function quoteTermsText(studio: string, client: string, total: string, payment: string, terms: string, validUntil: string): string {
  return `Quotation from ${studio} for ${client}.

Total: ${total} (valid until ${validUntil}).
Payment: ${payment}

${terms.trim()}`;
}

/** A new contract record (terms frozen now). */
export function newContract(
  id: string,
  terms: string,
  target: { bookingId: string | null; quoteId: string | null },
  createdIso: string,
): Contract {
  return { id, ...target, terms, created: createdIso, acceptedAt: '', acceptedName: '', acceptedIp: '', acceptedDevice: '' };
}

/** Latest contract of a booking (a booking can be re-sent after terms change). */
export function latestContract(contracts: Contract[], bookingId: string): Contract | undefined {
  return contracts.filter((c) => c.bookingId === bookingId).sort((a, b) => b.created.localeCompare(a.created))[0];
}

/**
 * Link the client opens to read and accept. The page (docs/accept.html) needs the cloud address;
 * the anon key is public by design (Row Level Security + the accept function guard the data).
 * Everything sits after '#', so it is never sent to the page's web server.
 */
export function acceptLink(pageUrl: string, cloudUrl: string, anonKey: string, token: string): string {
  const q = new URLSearchParams({ t: token, u: cloudUrl, k: anonKey });
  return `${pageUrl.replace(/#.*$/, '')}#${q.toString()}`;
}

export function contractHtml(s: Settings, b: Booking, c: Contract): string {
  const accepted = c.acceptedAt
    ? `<div class="box" style="border-color:#1d7447"><b>✔ ${esc(acceptanceProof(c))}</b></div>`
    : `<div class="box">Client signature: ______________________ &nbsp; Date: __________</div>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
    body{font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#2a1a10;font-size:12.5px;margin:0}
    @page{margin:18mm 14mm}
    h1{font-family:Georgia,serif;color:#6b0f2e;font-size:24px;margin:0}
    .band{height:6px;background:linear-gradient(90deg,#6b0f2e 0 70%,#f2a900 70% 100%);margin-bottom:14px;border-radius:3px}
    .muted{color:#7a6a5f}.box{border:1px solid #eadfd3;border-radius:10px;padding:10px 12px;margin-top:16px}
    pre{white-space:pre-wrap;font-family:inherit;line-height:1.55}
  </style></head><body>
  <div class="band"></div><h1>${esc(s.studio)}</h1>
  <div class="muted">Agreement · ${esc(b.client)} · ${esc(fmtDoc(c.created.slice(0, 10)))}</div>
  <pre>${esc(c.terms)}</pre>
  ${accepted}
  <div class="muted" style="margin-top:14px;font-size:10px">Ref: ${esc(c.id.slice(0, 8))}</div>
  </body></html>`;
}

export const isValidUrl = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v.trim());
