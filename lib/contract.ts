/** Contract terms -> filled text -> PDF, plus the client's accept link. Pure and tested. */
import { eventsOf, msOf } from './calc';
import { fmtLong, fmtShort } from './dates';
import { rs } from './money';
import { esc } from './pdf';
import type { Booking, Contract, Data, Settings } from './types';
import { fillTemplate } from './whatsapp';

export const DEFAULT_CONTRACT_TEMPLATE = `{studio} aur {client} ke beech photography/videography agreement.

1. Events: {events}
2. Package: {package}
3. Total amount: {total}. Payment schedule:
{schedule}
4. Booking advance milne pe hi date pakki hogi. Advance wapas nahi hoga (non-refundable).
5. Date cancel ya badalne pe kam se kam 30 din pehle batana hoga. Nayi date available ho to advance adjust hoga.
6. Shehar ke bahar travel, stay aur khana client ki taraf se.
7. Edited photos aur film aakhri event ke 45-60 din mein. Album, client ke photo select karne ke baad.
8. Final files aur album poori payment ke baad hi diye jayenge.
9. Raw (unedited) files is package mein shamil nahi hain.
10. Studio apne kaam ki kuch photos portfolio/social media pe use kar sakta hai. Mana karna ho to likh ke batayein.`;

export function contractTerms(data: Pick<Data, 'settings' | 'events' | 'milestones'>, b: Booking): string {
  const s = data.settings;
  const evs = eventsOf(data, b.id);
  const ms = msOf(data, b.id);
  return fillTemplate(s.contractTemplate.trim() || DEFAULT_CONTRACT_TEMPLATE, {
    studio: s.studio,
    client: b.client,
    events: evs.map((e) => `${e.type} ${fmtShort(e.date)}${e.venue ? ` (${e.venue})` : ''}`).join(', ') || '—',
    package: b.package || '—',
    total: rs(b.total),
    schedule: ms.map((m) => `   - ${m.label}: ${rs(m.amount)} (${fmtShort(m.due)})`).join('\n') || '   - Jaisa tay hua',
  });
}

export type ContractStatus = 'none' | 'sent' | 'accepted';

export function contractStatus(c: Contract | undefined): ContractStatus {
  if (!c) return 'none';
  return c.acceptedAt ? 'accepted' : 'sent';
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
    ? `<div class="box" style="border-color:#1d7447"><b>✔ Accepted</b> by ${esc(c.acceptedName)} on ${esc(fmtLong(c.acceptedAt.slice(0, 10)))}</div>`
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
  <div class="muted">Agreement · ${esc(b.client)} · ${esc(fmtLong(c.created.slice(0, 10)))}</div>
  <pre>${esc(c.terms)}</pre>
  ${accepted}
  <div class="muted" style="margin-top:14px;font-size:10px">Ref: ${esc(c.id.slice(0, 8))}</div>
  </body></html>`;
}

export const isValidUrl = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v.trim());
