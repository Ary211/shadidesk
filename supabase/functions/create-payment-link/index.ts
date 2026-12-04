// POST { milestone_id } with the user's JWT -> { short_url, amount, test_mode }
// The amount is the milestone's balance read from the database; the phone never sends an amount.
import { admin, caller, cors, dbMessage, env, json } from '../_shared/http.ts';
import { decryptSecret, isUuid, type LinkContext, linkRequest } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  try {
    const db = admin();
    const uid = await caller(req, db);
    if (!uid) return json(401, { error: 'Log in again.' });
    const body = await req.json().catch(() => ({}));
    const mid = body?.milestone_id;
    if (!isUuid(mid)) return json(400, { error: 'Bad request.' });

    // Checks the caller is owner/manager of this milestone's studio and reads the balance.
    const { data: rows, error } = await db.rpc('payment_link_context', { mid, uid });
    if (error) return json(403, { error: dbMessage(error) });
    const ctx = (rows as LinkContext[])[0];
    if (!ctx || !(Number(ctx.due) > 0)) return json(400, { error: 'Nothing due on this payment.' });
    ctx.due = Number(ctx.due);

    const { data: acc } = await db.rpc('payment_account', { sid: ctx.studio_id });
    const a = (acc as { key_id: string; key_secret_enc: string }[] | null)?.[0];
    if (!a) return json(409, { error: 'Razorpay is not connected. Owner: Settings → Payments.' });
    const testMode = a.key_id.startsWith('rzp_test_');

    // Same balance and a link made in the last 7 days: send that one again instead of a new link.
    const { data: old } = await db
      .from('payment_links')
      .select('short_url, amount, created_at')
      .eq('studio_id', ctx.studio_id)
      .eq('milestone_id', mid)
      .eq('status', 'created')
      .order('created_at', { ascending: false })
      .limit(1);
    const prev = old?.[0];
    if (prev && Number(prev.amount) === ctx.due && Date.now() - Date.parse(prev.created_at) < 7 * 86400_000) {
      return json(200, { short_url: prev.short_url, amount: ctx.due, test_mode: testMode, reused: true });
    }
    const { count } = await db
      .from('payment_links')
      .select('id', { count: 'exact', head: true })
      .eq('studio_id', ctx.studio_id)
      .eq('milestone_id', mid);

    const secret = await decryptSecret(a.key_secret_enc, env('PAYMENT_SECRETS_KEY'));
    const reqBody = linkRequest(ctx, mid, (count ?? 0) + 1, Math.floor(Date.now() / 1000));
    const r = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${a.key_id}:${secret}`) },
      body: JSON.stringify(reqBody),
    });
    const link = await r.json().catch(() => ({}));
    if (!r.ok || !link?.short_url) {
      // Razorpay's own error text has no secrets; keep only its description.
      return json(502, { error: 'Razorpay: ' + String(link?.error?.description ?? 'could not create the link') });
    }
    const { error: saveErr } = await db.rpc('record_payment_link', {
      sid: ctx.studio_id, uid, mid, link_id: link.id, ref: reqBody.reference_id, url: link.short_url, amt: ctx.due,
    });
    if (saveErr) console.error('record_payment_link failed'); // link still works; webhook matches by notes
    return json(200, { short_url: link.short_url, amount: ctx.due, test_mode: testMode });
  } catch {
    return json(500, { error: 'Server error. Try again.' });
  }
});
