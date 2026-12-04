/**
 * Pure helpers for the Autopilot + WhatsApp Edge Functions (no Deno / npm imports, so Jest tests them too).
 */

export interface ClaimRow {
  task_id: string;
  studio_id: string;
  studio: string;
  upi: string;
  booking_id: string;
  milestone_id: string;
  client: string;
  phone: string;
  label: string;
  balance: number;
  due: string;
  step: number;
  mode: 'A' | 'B';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 90000 -> "₹90,000" (Indian grouping). */
export function rupees(n: number): string {
  const s = String(Math.round(Math.max(0, n)));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return '₹' + (rest ? rest + ',' + last3 : last3);
}

/** '2027-03-10' -> '10 Mar 2027' */
export function shortDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ymd;
}

export const firstName = (name: string) => String(name ?? '').trim().split(/\s+/)[0] || 'there';

/** The spec's message (English, polite). Without a link the "Pay here" part is left out. */
export function reminderText(r: { client: string; studio: string; amount: number; label: string; due: string; link: string }): string {
  return (
    `Hi ${firstName(r.client)}, a gentle reminder from ${r.studio}: ${rupees(r.amount)} for ${r.label || 'your payment'} ` +
    `is due on ${shortDate(r.due)}.` +
    (r.link ? ` Pay here: ${r.link}.` : '') +
    ' Thank you!'
  );
}

const VPA = /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,63}$/;

/** UPI deep link (when Razorpay is not connected). '' if the studio has no valid UPI id. */
export function upiPayLink(vpa: string, payee: string, amount: number, note: string): string {
  if (!VPA.test(String(vpa ?? '').trim())) return '';
  const q = new URLSearchParams({ pa: vpa.trim(), pn: payee.slice(0, 50), am: String(Math.round(amount)), cu: 'INR', tn: note.slice(0, 50) });
  return 'upi://pay?' + q.toString().replace(/\+/g, '%20');
}

/** 10-digit Indian mobile -> '91XXXXXXXXXX', or '' if not one. */
export function waNumber(phone: string): string {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? '91' + d : '';
}

/**
 * WhatsApp Cloud API template message. The approved template "payment_reminder" has 6 body variables:
 * {{1}} client first name, {{2}} studio, {{3}} amount, {{4}} milestone, {{5}} due date, {{6}} payment link.
 */
export function templatePayload(
  to: string,
  template: string,
  lang: string,
  r: { client: string; studio: string; amount: number; label: string; due: string; link: string },
) {
  const text = (t: string) => ({ type: 'text', text: t.slice(0, 200) || '-' });
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: template,
      language: { code: lang },
      components: [
        {
          type: 'body',
          parameters: [
            text(firstName(r.client)),
            text(r.studio),
            text(rupees(r.amount)),
            text(r.label || 'payment'),
            text(shortDate(r.due)),
            text(r.link || 'Please contact the studio'),
          ],
        },
      ],
    },
  };
}

/** Incoming WhatsApp messages (webhook body) -> [{ phoneNumberId, from, text }]. */
export function incomingTexts(body: unknown): { phoneNumberId: string; from: string; text: string }[] {
  const out: { phoneNumberId: string; from: string; text: string }[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    for (const ch of ((e as { changes?: unknown[] })?.changes ?? []) as { value?: Record<string, unknown> }[]) {
      const v = ch?.value ?? {};
      const pnid = String((v.metadata as { phone_number_id?: unknown })?.phone_number_id ?? '');
      for (const m of (Array.isArray(v.messages) ? v.messages : []) as Record<string, unknown>[]) {
        const t =
          m.type === 'text'
            ? String((m.text as { body?: unknown })?.body ?? '')
            : m.type === 'button'
              ? String((m.button as { text?: unknown })?.text ?? '')
              : '';
        if (m.from && t) out.push({ phoneNumberId: pnid, from: String(m.from), text: t });
      }
    }
  }
  return out;
}

/** "STOP" (any case, with or without spaces/punctuation), also "unsubscribe" and "band karo". */
export const isStop = (t: string) => /^\s*(stop|unsubscribe|band karo|bandh karo)[\s.!]*$/i.test(t);

/** Graph API error -> a short reason for the log (no tokens in it). */
export function graphError(body: unknown): string {
  const e = (body as { error?: { message?: unknown; code?: unknown } })?.error;
  return e ? `${String(e.code ?? '')} ${String(e.message ?? '')}`.trim().slice(0, 200) : 'unknown error';
}
