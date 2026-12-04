// Meta -> /functions/v1/whatsapp-webhook?studio=<studio uuid>
// GET: Meta's one-time check (hub.verify_token must be the studio's token shown in Settings).
// POST: incoming messages, signed with the app secret (X-Hub-Signature-256). "STOP" turns autopilot off for that client.
import { admin, env } from '../_shared/http.ts';
import { incomingTexts, isStop } from '../_shared/autopilot.ts';
import { decryptSecret, hmacHex, isUuid, safeEqual } from '../_shared/razorpay.ts';

const reply = (status: number, text: string) => new Response(text, { status });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const sid = url.searchParams.get('studio');
  if (!isUuid(sid)) return reply(400, 'bad studio');
  try {
    const db = admin();
    const { data } = await db.rpc('whatsapp_account', { sid });
    const acc = (data as { phone_number_id: string; app_secret_enc: string; verify_token: string }[] | null)?.[0];
    if (!acc) return reply(404, 'not connected');

    if (req.method === 'GET') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && safeEqual(url.searchParams.get('hub.verify_token') ?? '', acc.verify_token);
      return ok ? reply(200, url.searchParams.get('hub.challenge') ?? '') : reply(403, 'no');
    }
    if (req.method !== 'POST') return reply(405, 'no');
    const raw = await req.text();
    if (raw.length > 200_000) return reply(413, 'too large');
    const secret = await decryptSecret(acc.app_secret_enc, env('PAYMENT_SECRETS_KEY'));
    const sig = (req.headers.get('x-hub-signature-256') ?? '').replace(/^sha256=/, '');
    if (!sig || !safeEqual(sig, await hmacHex(secret, raw))) return reply(401, 'bad signature');

    for (const m of incomingTexts(JSON.parse(raw))) {
      if (m.phoneNumberId === acc.phone_number_id && isStop(m.text)) await db.rpc('autopilot_stop', { sid, from_phone: m.from });
    }
    return reply(200, 'ok');
  } catch {
    return reply(200, 'ok'); // never make Meta retry forever on our own errors
  }
});
