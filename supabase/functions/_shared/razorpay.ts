/**
 * Pure helpers shared by the payment Edge Functions (no Deno or npm imports, so the app's Jest tests run them too).
 * Uses WebCrypto (Deno and Node 20+).
 */

const enc = new TextEncoder();

const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Constant-time string compare (same length check first). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
}

/** Razorpay webhook: X-Razorpay-Signature = hex HMAC-SHA256 of the RAW body with the webhook secret. */
export async function verifyWebhook(rawBody: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  return safeEqual(await hmacHex(secret, rawBody), signature.trim().toLowerCase());
}

/* ---------- secrets at rest: AES-256-GCM, key = base64 32 bytes in the function's secrets ---------- */

async function aesKey(b64Key: string): Promise<CryptoKey> {
  const raw = fromB64(b64Key);
  if (raw.length !== 32) throw new Error('PAYMENT_SECRETS_KEY must be 32 bytes (base64)');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(plain: string, b64Key: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(b64Key), enc.encode(plain));
  return 'v1:' + toB64(iv) + ':' + toB64(new Uint8Array(ct));
}

export async function decryptSecret(stored: string, b64Key: string): Promise<string> {
  const [v, iv, ct] = stored.split(':');
  if (v !== 'v1' || !iv || !ct) throw new Error('bad secret format');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await aesKey(b64Key), fromB64(ct));
  return new TextDecoder().decode(pt);
}

/* ---------- inputs ---------- */

export const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const isKeyId = (v: unknown): v is string => typeof v === 'string' && /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.test(v);
export const isSecret = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_\-!@#$%^&*.]{8,100}$/.test(v);

/* ---------- payment link request ---------- */

export interface LinkContext {
  studio_id: string;
  booking_id: string;
  studio: string;
  label: string;
  client: string;
  phone: string;
  /** Balance due in rupees, read from the database. */
  due: number;
}

/** Razorpay allows 40 chars: milestone uuid without dashes (32) + "-" + attempt. */
export const referenceId = (milestoneId: string, attempt: number) => `${milestoneId.replace(/-/g, '')}-${attempt}`;

export function linkRequest(ctx: LinkContext, milestoneId: string, attempt: number, nowSec: number) {
  const phone = String(ctx.phone ?? '').replace(/\D/g, '').slice(-10);
  return {
    amount: Math.round(ctx.due * 100),
    currency: 'INR',
    accept_partial: false,
    reference_id: referenceId(milestoneId, attempt),
    description: `Bayana · ${ctx.studio} · ${ctx.label}`.slice(0, 2048),
    customer: { name: ctx.client.slice(0, 100), ...(phone.length === 10 ? { contact: '+91' + phone } : {}) },
    notify: { sms: false, email: false },
    reminder_enable: false,
    expire_by: nowSec + 30 * 86400,
    notes: { studio_id: ctx.studio_id, milestone_id: milestoneId },
  };
}

/* ---------- webhook payload ---------- */

export interface WebhookPayment {
  paymentId: string;
  amountPaise: number;
  method: string;
  paidAt: number;
  milestoneId: string;
  linkId: string;
}

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' ? (v as J) : {});

/** The payment in a payment_link.paid / payment.captured event, or null for anything else. */
export function parseWebhook(body: unknown): WebhookPayment | null {
  const b = obj(body);
  const event = String(b.event ?? '');
  if (event !== 'payment_link.paid' && event !== 'payment.captured') return null;
  const p = obj(b.payload);
  const pay = obj(obj(p.payment).entity);
  const link = obj(obj(p.payment_link).entity);
  const notes = { ...obj(pay.notes), ...obj(link.notes) };
  const paymentId = String(pay.id ?? '');
  const milestoneId = String(notes.milestone_id ?? '');
  const amountPaise = Number(pay.amount);
  if (!/^pay_/.test(paymentId) || !isUuid(milestoneId) || !(amountPaise > 0)) return null;
  if (pay.status && !['captured', 'authorized'].includes(String(pay.status)) && event === 'payment.captured') return null;
  return {
    paymentId,
    amountPaise: Math.round(amountPaise),
    method: String(pay.method ?? ''),
    paidAt: Number(pay.created_at) || 0,
    milestoneId,
    linkId: String(link.id ?? ''),
  };
}
