// POST { studio_id, key_id, key_secret, webhook_secret } with the OWNER's JWT.
// Checks the keys with Razorpay, encrypts both secrets and stores them; returns only { connected, test_mode }.
import { admin, caller, cors, dbMessage, env, json } from '../_shared/http.ts';
import { encryptSecret, isKeyId, isSecret, isUuid } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  try {
    const db = admin();
    const uid = await caller(req, db);
    if (!uid) return json(401, { error: 'Log in again.' });
    const b = await req.json().catch(() => ({}));
    if (!isUuid(b?.studio_id)) return json(400, { error: 'Bad request.' });
    if (!isKeyId(b?.key_id)) return json(400, { error: 'Key ID looks like rzp_live_… or rzp_test_…' });
    if (!isSecret(b?.key_secret)) return json(400, { error: 'Enter the Key Secret.' });
    if (!isSecret(b?.webhook_secret)) return json(400, { error: 'Enter the webhook secret (8+ characters).' });

    // Owner check first (before talking to Razorpay with these keys).
    const { data: m } = await db
      .from('studio_members')
      .select('role')
      .eq('studio_id', b.studio_id)
      .eq('user_id', uid)
      .maybeSingle();
    if (m?.role !== 'owner') return json(403, { error: 'Only the studio owner can connect payments.' });

    const test = await fetch('https://api.razorpay.com/v1/payment_links?count=1', {
      headers: { Authorization: 'Basic ' + btoa(`${b.key_id}:${b.key_secret}`) },
    });
    if (test.status === 401) return json(400, { error: 'Razorpay did not accept these keys. Check Key ID and Secret.' });
    if (!test.ok) return json(502, { error: 'Could not reach Razorpay. Try again.' });

    const key = env('PAYMENT_SECRETS_KEY');
    const { error } = await db.rpc('save_payment_account', {
      sid: b.studio_id,
      uid,
      kid: b.key_id,
      secret_enc: await encryptSecret(b.key_secret, key),
      hook_enc: await encryptSecret(b.webhook_secret, key),
    });
    if (error) return json(403, { error: dbMessage(error) });
    return json(200, { connected: true, test_mode: b.key_id.startsWith('rzp_test_') });
  } catch {
    return json(500, { error: 'Server error. Try again.' });
  }
});
