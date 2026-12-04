// Razorpay -> POST /functions/v1/razorpay-webhook?studio=<studio uuid>
// No user JWT (Razorpay calls it): the X-Razorpay-Signature with the studio's webhook secret is the check.
import { admin, env } from '../_shared/http.ts';
import { decryptSecret, isUuid, parseWebhook, verifyWebhook } from '../_shared/razorpay.ts';

const reply = (status: number, text: string) => new Response(text, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, 'POST only');
  const sid = new URL(req.url).searchParams.get('studio');
  if (!isUuid(sid)) return reply(400, 'bad studio');
  const raw = await req.text();
  if (raw.length > 200_000) return reply(413, 'too large');
  try {
    const db = admin();
    const { data: acc } = await db.rpc('payment_account', { sid });
    const a = (acc as { webhook_secret_enc: string }[] | null)?.[0];
    if (!a) return reply(404, 'not connected');
    const secret = await decryptSecret(a.webhook_secret_enc, env('PAYMENT_SECRETS_KEY'));
    if (!(await verifyWebhook(raw, req.headers.get('x-razorpay-signature'), secret))) return reply(401, 'bad signature');

    const p = parseWebhook(JSON.parse(raw));
    if (!p) return reply(200, 'ignored'); // other events: acknowledge so Razorpay stops retrying
    const { data, error } = await db.rpc('record_razorpay_payment', {
      sid, mid: p.milestoneId, payment_id: p.paymentId, amount_paise: p.amountPaise, method: p.method, paid_at: p.paidAt, link_id: p.linkId,
    });
    if (error) return reply(500, 'retry'); // Razorpay retries; the function is idempotent
    return reply(200, String(data));
  } catch {
    return reply(500, 'retry');
  }
});
