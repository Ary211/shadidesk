/** Cloud bits shared by several screens. Login is in services/auth.ts, sync in services/syncRemote.ts. */
import { cloudConfigured, cloudKeys, supabase } from './supabase';

export { cloudConfigured, cloudKeys, supabase };

/** Where docs/accept.html is hosted (GitHub Pages). '' = not set up, contracts go as PDF only. */
export const CONTRACT_PAGE_URL = process.env.EXPO_PUBLIC_CONTRACT_PAGE_URL ?? '';

/**
 * Where docs/status.html is hosted (client status link, phase 10d). Same GitHub Pages site as the agreement page:
 * EXPO_PUBLIC_STATUS_PAGE_URL, else accept.html's folder + status.html. '' = not set up.
 */
export const STATUS_PAGE_URL =
  process.env.EXPO_PUBLIC_STATUS_PAGE_URL || (CONTRACT_PAGE_URL ? CONTRACT_PAGE_URL.replace(/#.*$/, '').replace(/[^/]*$/, 'status.html') : '');
