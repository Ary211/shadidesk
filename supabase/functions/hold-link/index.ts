// POST { hold_id } with the user's JWT -> { short_url, amount, expires_at, test_mode }
// Razorpay payment link for a date hold token. Amount and expiry come from the hold row; the phone sends neither.
import { admin, caller, cors, dbMessage, env, json } from '../_shared/http.ts';
import { decryptSecret, type HoldLinkContext, holdLinkRequest, isUuid } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  try {
    const db = admin();
    const uid = await caller(req, db);
    if (!uid) return json(401, { error: 'Log in again.' });
    const body = await req.json().catch(() => ({}));
    const hid = body?.hold_id;
    if (!isUuid(hid)) return json(400, { error: 'Bad request.' });

    // Owner/manager of the hold's studio, hold still active and not ending within 16 minutes.
    const { data: rows, error } = await db.rpc('hold_link_context', { hid, uid });
    if (error) return json(403, { error: dbMessage(error) });
    const ctx = (rows as HoldLinkContext[])[0];
    if (!ctx) return json(404, { error: 'Hold not found.' });
    ctx.amount = Number(ctx.amount);

    const { data: acc } = await db.rpc('payment_account', { sid: ctx.studio_id });
    const a = (acc as { key_id: string; key_secret_enc: string }[] | null)?.[0];
    if (!a) return json(409, { error: 'Razorpay is not connected. Send the UPI link instead.' });
    const testMode = a.key_id.startsWith('rzp_test_');
    if (ctx.link_url) return json(200, { short_url: ctx.link_url, amount: ctx.amount, expires_at: ctx.expires_at, test_mode: testMode, reused: true });

    const secret = await decryptSecret(a.key_secret_enc, env('PAYMENT_SECRETS_KEY'));
    const r = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${a.key_id}:${secret}`) },
      body: JSON.stringify(holdLinkRequest(ctx, hid)),
    });
    const link = await r.json().catch(() => ({}));
    if (!r.ok || !link?.short_url) return json(502, { error: 'Razorpay: ' + String(link?.error?.description ?? 'could not create the link') });
    const { error: saveErr } = await db.rpc('record_hold_link', { hid, uid, lid: link.id, url: link.short_url });
    if (saveErr) console.error('record_hold_link failed'); // the link still works; the webhook matches by notes.hold_id
    return json(200, { short_url: link.short_url, amount: ctx.amount, expires_at: ctx.expires_at, test_mode: testMode });
  } catch {
    return json(500, { error: 'Server error. Try again.' });
  }
});
