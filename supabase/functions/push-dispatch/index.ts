// Cron -> POST /functions/v1/push-dispatch  (header x-cron-secret: <CRON_SECRET>)
// Sends queued in-app notifications (public.notifications) to phones as push, via Expo's push service.
// No user login: the shared cron secret is the check. Runs every minute (see supabase/README.md).
import { admin, env } from '../_shared/http.ts';
import { deadTokens, type PushRow, pushMessages, sameSecret } from '../_shared/push.ts';

const reply = (status: number, text: string) => new Response(text, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, 'POST only');
  if (!sameSecret(req.headers.get('x-cron-secret') ?? '', env('CRON_SECRET'))) return reply(401, 'no');
  try {
    const db = admin();
    const { data, error } = await db.rpc('push_batch');
    if (error) return reply(500, 'db');
    const chunks = pushMessages((data ?? []) as PushRow[]);
    const dead: string[] = [];
    let sent = 0;
    for (const chunk of chunks) {
      const r = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(chunk),
      });
      if (!r.ok) continue; // these stay marked sent; the in-app list still shows them
      dead.push(...deadTokens(chunk, await r.json().catch(() => null)));
      sent += chunk.length;
    }
    if (dead.length) await db.rpc('drop_push_tokens', { dead });
    return reply(200, `sent ${sent}`);
  } catch {
    return reply(500, 'error');
  }
});
