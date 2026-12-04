/**
 * Supabase connection: login (email OTP code) + the Remote used by db/sync.ts.
 * Keys come from .env (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY), never from code.
 * The anon key is safe in the app ONLY because every table has Row Level Security (supabase/schema.sql).
 */
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import type { Remote } from '@/db/sync';
import { TABLES, type RowData, type TableName } from '@/db/tables';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const cloudConfigured = () => !!URL && !!KEY;

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!cloudConfigured()) throw new Error('Cloud set nahi hai (.env mein Supabase keys daalo)');
  if (!client) {
    client = createClient(URL, KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
    // Refresh the login token only while the app is open (Supabase's recommended RN setup).
    AppState.addEventListener('change', (s) => (s === 'active' ? client?.auth.startAutoRefresh() : client?.auth.stopAutoRefresh()));
    client.auth.startAutoRefresh();
  }
  return client;
}

/** Step 1: email a 6-digit code. shouldCreateUser: first login creates the account. */
export async function sendCode(email: string): Promise<void> {
  const { error } = await supabase().auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
  if (error) throw new Error(friendly(error.message));
}

/** Step 2: verify the code from the email. */
export async function verifyCode(email: string, code: string): Promise<Session> {
  const { data, error } = await supabase().auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
  if (error || !data.session) throw new Error(friendly(error?.message ?? 'Code galat hai'));
  return data.session;
}

export async function currentSession(): Promise<Session | null> {
  if (!cloudConfigured()) return null;
  const { data } = await supabase().auth.getSession();
  return data.session;
}

export async function signOut(): Promise<void> {
  if (cloudConfigured()) await supabase().auth.signOut();
}

function friendly(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('expired') || m.includes('invalid')) return 'Code galat hai ya expire ho gaya. Naya code mangao.';
  if (m.includes('rate') || m.includes('seconds')) return 'Thoda ruko, phir se try karo (bahut jaldi jaldi code maanga).';
  if (m.includes('network') || m.includes('fetch')) return 'Internet nahi mil raha.';
  return msg;
}

/** db/sync.ts Remote backed by Supabase tables of the same names. */
export function supabaseRemote(userId: string): Remote {
  const sb = supabase();
  return {
    async push(table: TableName, rows: RowData[]) {
      if (!rows.length) return;
      const onConflict = ['owner_id', ...TABLES[table].pk].join(',');
      const { error } = await sb.from(table).upsert(
        rows.map((r) => ({ ...r, owner_id: userId })),
        { onConflict },
      );
      if (error) throw new Error(`Upload (${table}): ${error.message}`);
    },
    async pull(table: TableName, since: string | null, limit: number) {
      let q = sb.from(table).select('*').order('server_updated_at', { ascending: true }).limit(limit);
      if (since) q = q.gt('server_updated_at', since);
      const { data, error } = await q;
      if (error) throw new Error(`Download (${table}): ${error.message}`);
      return (data ?? []) as RowData[];
    },
    async hasData() {
      const { count, error } = await sb.from('settings').select('id', { count: 'exact', head: true });
      if (error) throw new Error(error.message);
      return (count ?? 0) > 0;
    },
  };
}

/* ---------- Phase 7: team ---------- */

export interface TeamMember {
  email: string;
  crewId: string;
  role: string;
}

export interface Membership {
  ownerId: string;
  studio: string;
  crewId: string;
  crewName: string;
  role: string;
}

export async function listTeam(): Promise<TeamMember[]> {
  const { data, error } = await supabase().from('team_members').select('email, crew_id, role').order('email');
  if (error) throw new Error(friendly(error.message));
  return (data ?? []).map((r: Record<string, unknown>) => ({ email: String(r.email), crewId: String(r.crew_id), role: String(r.role) }));
}

export async function addTeamMember(ownerId: string, email: string, crewId: string): Promise<void> {
  const { error } = await supabase()
    .from('team_members')
    .upsert(
      { owner_id: ownerId, email: email.trim().toLowerCase(), crew_id: crewId, role: 'photographer' },
      { onConflict: 'owner_id,email' },
    );
  if (error) throw new Error(friendly(error.message));
}

export async function removeTeamMember(email: string): Promise<void> {
  const { error } = await supabase().from('team_members').delete().eq('email', email.toLowerCase());
  if (error) throw new Error(friendly(error.message));
}

/** Studios this login is a photographer for (empty for owners). */
export async function myMemberships(): Promise<Membership[]> {
  const { data, error } = await supabase().rpc('my_memberships');
  if (error) throw new Error(friendly(error.message));
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    ownerId: String(r.owner_id),
    studio: String(r.studio ?? ''),
    crewId: String(r.crew_id),
    crewName: String(r.crew_name ?? ''),
    role: String(r.role),
  }));
}

/** Raw rows; lib/team.ts parseAssignments() shapes them. */
export async function myAssignmentRows(): Promise<unknown> {
  const { data, error } = await supabase().rpc('my_assignments');
  if (error) throw new Error(friendly(error.message));
  return data;
}

/* ---------- Phase 7: contract accept link ---------- */

/** Where docs/accept.html is hosted (GitHub Pages). '' = not set up, contracts go as PDF only. */
export const CONTRACT_PAGE_URL = process.env.EXPO_PUBLIC_CONTRACT_PAGE_URL ?? '';
export const cloudKeys = () => ({ url: URL, key: KEY });
