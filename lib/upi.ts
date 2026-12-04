/**
 * Payment links. Today: plain UPI (free, no gateway, no KYC).
 * Later: add a Razorpay/Cashfree provider that implements PaymentLinkProvider and calls their API
 * (from a server, never with a secret key inside the app). Screens only talk to the interface.
 */

export interface PaymentRequest {
  /** Whole rupees. */
  amount: number;
  /** Shows in the payer's UPI app, e.g. "Advance - Mehra wedding". */
  note: string;
  /** Our own reference (milestone id), handy for gateways that report back. */
  ref?: string;
}

export interface PaymentLink {
  /** What to encode in the QR / open on tap. */
  url: string;
  /** Short line for messages ("UPI: studio@okhdfc"). */
  label: string;
  provider: string;
}

export interface PaymentLinkProvider {
  id: string;
  /** null when the provider isn't set up (e.g. no UPI ID in Studio). */
  create(req: PaymentRequest): Promise<PaymentLink | null>;
}

/** name@bank, the shape every UPI app accepts. */
export const VPA_RE = /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,63}$/;
export const isValidVpa = (v: string) => VPA_RE.test(v.trim());

/** NPCI deep link: upi://pay?pa=&pn=&am=&cu=INR&tn= */
export function upiLink(p: { vpa: string; payee: string; amount?: number; note?: string }): string {
  const q: [string, string][] = [
    ['pa', p.vpa.trim()],
    ['pn', p.payee.trim()],
  ];
  if (p.amount && p.amount > 0) q.push(['am', String(Math.round(p.amount))]);
  q.push(['cu', 'INR']);
  // UPI apps cut the note at ~50 chars; keep it short.
  if (p.note) q.push(['tn', p.note.trim().slice(0, 50)]);
  // '@' stays literal: some UPI apps don't decode %40 in the payee address.
  return 'upi://pay?' + q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&');
}

export function upiProvider(vpa: string, payee: string): PaymentLinkProvider {
  return {
    id: 'upi',
    create: async (req) =>
      isValidVpa(vpa)
        ? { url: upiLink({ vpa, payee, amount: req.amount, note: req.note }), label: 'UPI: ' + vpa.trim(), provider: 'upi' }
        : null,
  };
}

/** The one place that picks the provider. Swap/extend here when a gateway is added. */
export function paymentProvider(s: { upi: string; studio: string }): PaymentLinkProvider {
  return upiProvider(s.upi, s.studio);
}
