// Deno-only helpers for the Edge Functions.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing secret ${name}`);
  return v;
}

/** Service-role client: only inside Edge Functions, never in the app. */
export const admin = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

/** The logged-in user from the request's JWT, or null. */
export async function caller(req: Request, db: SupabaseClient): Promise<string | null> {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data, error } = await db.auth.getUser(jwt);
  return error || !data.user ? null : data.user.id;
}

/** Map database errors to short English messages (never raw SQL text). */
export function dbMessage(e: { message?: string } | null): string {
  const m = (e?.message ?? '').toLowerCase();
  if (m.includes('not allowed') || m.includes('only the owner')) return 'Not allowed for your role.';
  if (m.includes('already paid')) return 'This payment is already marked paid.';
  if (m.includes('milestone not found')) return 'Payment not found. Sync and try again.';
  return 'Server error. Try again.';
}
