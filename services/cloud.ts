/** Cloud bits shared by several screens. Login is in services/auth.ts, sync in services/syncRemote.ts. */
import { cloudConfigured, cloudKeys, supabase } from './supabase';

export { cloudConfigured, cloudKeys, supabase };

/** Where docs/accept.html is hosted (GitHub Pages). '' = not set up, contracts go as PDF only. */
export const CONTRACT_PAGE_URL = process.env.EXPO_PUBLIC_CONTRACT_PAGE_URL ?? '';
