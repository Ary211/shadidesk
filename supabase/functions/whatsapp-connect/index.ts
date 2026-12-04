// POST { studio_id, phone_number_id, access_token, app_secret, template_name?, template_lang? } with the OWNER's JWT.
// Checks the number + token with Meta, encrypts token and app secret, stores them. Returns { connected, display_phone }.
// The token and secret never come back to any phone.
import { admin, caller, cors, dbMessage, env, json } from '../_shared/http.ts';
import { encryptSecret, isUuid } from '../_shared/razorpay.ts';

const GRAPH = 'https://graph.facebook.com/v21.0';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  try {
    const db = admin();
    const uid = await caller(req, db);
    if (!uid) return json(401, { error: 'Log in again.' });
    const b = await req.json().catch(() => ({}));
    if (!isUuid(b?.studio_id)) return json(400, { error: 'Bad request.' });
    const pnid = String(b?.phone_number_id ?? '').trim();
    const token = String(b?.access_token ?? '').trim();
    const appSecret = String(b?.app_secret ?? '').trim();
    const tname = String(b?.template_name ?? 'payment_reminder').trim() || 'payment_reminder';
    const tlang = String(b?.template_lang ?? 'en').trim() || 'en';
    if (!/^\d{5,30}$/.test(pnid)) return json(400, { error: 'Phone number ID is the long number from Meta (digits only).' });
    if (!/^[A-Za-z0-9]{50,1000}$/.test(token)) return json(400, { error: 'Paste the permanent access token from Meta.' });
    if (!/^[a-f0-9]{32}$/.test(appSecret)) return json(400, { error: 'App secret is 32 letters/numbers (Meta app → Settings → Basic).' });
    if (!/^[a-z0-9_]{1,250}$/.test(tname) || !/^[a-z]{2}(_[A-Z]{2})?$/.test(tlang)) return json(400, { error: 'Check the template name and language.' });

    const { data: m } = await db.from('studio_members').select('role').eq('studio_id', b.studio_id).eq('user_id', uid).maybeSingle();
    if (m?.role !== 'owner') return json(403, { error: 'Only the studio owner can connect WhatsApp.' });

    const test = await fetch(`${GRAPH}/${pnid}?fields=display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${token}` } });
    const info = await test.json().catch(() => ({}));
    if (!test.ok) return json(400, { error: 'Meta did not accept this phone number ID / token. Check both.' });

    const key = env('PAYMENT_SECRETS_KEY');
    const { error } = await db.rpc('save_whatsapp_account', {
      sid: b.studio_id,
      uid,
      pnid,
      display: String(info?.display_phone_number ?? '').slice(0, 30),
      token_enc: await encryptSecret(token, key),
      secret_enc: await encryptSecret(appSecret, key),
      tname,
      tlang,
    });
    if (error) return json(403, { error: dbMessage(error) });
    return json(200, { connected: true, display_phone: String(info?.display_phone_number ?? '') });
  } catch {
    return json(500, { error: 'Server error. Try again.' });
  }
});
