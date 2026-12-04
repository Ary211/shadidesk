// Cron (every 15 min) -> POST /functions/v1/autopilot-run  (header x-cron-secret: <CRON_SECRET>)
// Wasooli Autopilot: claims the reminders due now (the database applies Pro, quiet hours, stop-on-paid and
// one-per-client-per-day), adds a payment link, then Mode A (task + push to owner/manager) or Mode B (WhatsApp template).
import { admin, env } from '../_shared/http.ts';
import { type ClaimRow, graphError, reminderText, templatePayload, upiPayLink, waNumber } from '../_shared/autopilot.ts';
import { sameSecret } from '../_shared/push.ts';
import { decryptSecret, type LinkContext, linkRequest } from '../_shared/razorpay.ts';

const reply = (status: number, text: string) => new Response(text, { status });
const GRAPH = 'https://graph.facebook.com/v21.0';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, 'POST only');
  if (!sameSecret(req.headers.get('x-cron-secret') ?? '', env('CRON_SECRET'))) return reply(401, 'no');
  const db = admin();
  const { data, error } = await db.rpc('autopilot_claim');
  if (error) return reply(500, 'db');
  const rows = (data ?? []) as ClaimRow[];
  const key = env('PAYMENT_SECRETS_KEY');
  const rzp = new Map<string, { key_id: string; secret: string } | null>();
  const wa = new Map<string, { pnid: string; token: string; template: string; lang: string } | null>();
  let a = 0, b = 0, failed = 0;

  for (const r of rows) {
    try {
      const link = await payLink(r);
      const text = reminderText({ client: r.client, studio: r.studio, amount: r.balance, label: r.label, due: r.due, link });
      if (r.mode === 'A') {
        await db.rpc('autopilot_ready', { task: r.task_id, msg: text });
        a++;
        continue;
      }
      const acc = await waAccount(r.studio_id);
      const to = waNumber(r.phone);
      if (!acc || !to) {
        await db.rpc('autopilot_result', { task: r.task_id, ok: false, msg: text, why: !acc ? 'WhatsApp not connected' : 'no valid client mobile' });
        failed++;
        continue;
      }
      const res = await fetch(`${GRAPH}/${acc.pnid}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acc.token}` },
        body: JSON.stringify(templatePayload(to, acc.template, acc.lang, { client: r.client, studio: r.studio, amount: r.balance, label: r.label, due: r.due, link })),
      });
      const body = await res.json().catch(() => null);
      await db.rpc('autopilot_result', { task: r.task_id, ok: res.ok, msg: text, why: res.ok ? '' : graphError(body) });
      if (res.ok) b++;
      else failed++;
    } catch {
      await db.rpc('autopilot_result', { task: r.task_id, ok: false, msg: '', why: 'server error' }).catch(() => undefined);
      failed++;
    }
  }
  return reply(200, `claimed ${rows.length} · tap ${a} · whatsapp ${b} · failed ${failed}`);

  /** Razorpay link (reuse one from the last 7 days with the same amount, or make one) if connected, else UPI. */
  async function payLink(r: ClaimRow): Promise<string> {
    if (!rzp.has(r.studio_id)) {
      const { data: acc } = await db.rpc('payment_account', { sid: r.studio_id });
      const x = (acc as { key_id: string; key_secret_enc: string }[] | null)?.[0];
      rzp.set(r.studio_id, x ? { key_id: x.key_id, secret: await decryptSecret(x.key_secret_enc, key) } : null);
    }
    const acc = rzp.get(r.studio_id);
    if (acc) {
      const { data: old } = await db.from('payment_links').select('short_url, amount, created_at').eq('studio_id', r.studio_id)
        .eq('milestone_id', r.milestone_id).eq('status', 'created').order('created_at', { ascending: false }).limit(1);
      const prev = old?.[0];
      if (prev && Number(prev.amount) === Number(r.balance) && Date.now() - Date.parse(prev.created_at) < 7 * 86400_000) return prev.short_url;
      const { count } = await db.from('payment_links').select('id', { count: 'exact', head: true }).eq('studio_id', r.studio_id)
        .eq('milestone_id', r.milestone_id);
      const ctx: LinkContext = { studio_id: r.studio_id, booking_id: r.booking_id, studio: r.studio, label: r.label, client: r.client, phone: r.phone, due: Number(r.balance) };
      const reqBody = linkRequest(ctx, r.milestone_id, (count ?? 0) + 1, Math.floor(Date.now() / 1000));
      const res = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${acc.key_id}:${acc.secret}`) },
        body: JSON.stringify(reqBody),
      });
      const l = await res.json().catch(() => ({}));
      if (res.ok && l?.short_url) {
        await db.rpc('record_payment_link', { sid: r.studio_id, uid: null, mid: r.milestone_id, link_id: l.id, ref: reqBody.reference_id, url: l.short_url, amt: Number(r.balance) });
        return l.short_url;
      }
    }
    return upiPayLink(r.upi, r.studio, Number(r.balance), r.label);
  }

  async function waAccount(sid: string) {
    if (!wa.has(sid)) {
      const { data: w } = await db.rpc('whatsapp_account', { sid });
      const x = (w as { phone_number_id: string; token_enc: string; template_name: string; template_lang: string }[] | null)?.[0];
      wa.set(sid, x ? { pnid: x.phone_number_id, token: await decryptSecret(x.token_enc, key), template: x.template_name, lang: x.template_lang } : null);
    }
    return wa.get(sid) ?? null;
  }
});
