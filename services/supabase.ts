/**
 * The one Supabase client. Keys come from .env (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY).
 * The anon key is public by design: Row Level Security in supabase/migrations protects every row.
 * The service_role key and payment secrets never come near the app.
 */
import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { sessionStorage } from './secureStorage';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const cloudConfigured = () => !!URL && !!KEY;
export const cloudKeys = () => ({ url: URL, key: KEY });

/** Where links in auth emails send people: back into the installed app. */
export const AUTH_REDIRECT = 'shaadidesk://auth/callback';

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!cloudConfigured()) throw new Error('Cloud is not set up (add Supabase keys to .env)');
  if (!client) {
    client = createClient(URL, KEY, {
      auth: {
        storage: sessionStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'implicit',
      },
    });
    // Refresh the login token only while the app is open (Supabase's recommended React Native setup).
    AppState.addEventListener('change', (s) => (s === 'active' ? client?.auth.startAutoRefresh() : client?.auth.stopAutoRefresh()));
    client.auth.startAutoRefresh();
  }
  return client;
}
