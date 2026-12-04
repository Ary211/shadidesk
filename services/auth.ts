/**
 * Accounts: sign up (email + password), email verification, login, password reset, logout,
 * and the studio calls made right after login. Errors come back as short English sentences
 * (lib/auth.ts friendlyAuthError); nothing personal is ever logged.
 */
import type { Session } from '@supabase/supabase-js';
import { friendlyAuthError, normEmail, type SignUpForm, type StudioRef, tenDigitPhone, toStudioRefs, parseAuthLink } from '@/lib/auth';
import { AUTH_REDIRECT, cloudConfigured, supabase } from './supabase';

export class AuthError extends Error {}

const fail = (e: unknown): never => {
  throw new AuthError(friendlyAuthError(e));
};

/** Creates the account. Studio details ride along in the user's metadata; the studio is made at first login. */
export async function signUp(f: SignUpForm): Promise<{ needsVerify: boolean }> {
  const { data, error } = await supabase()
    .auth.signUp({
      email: normEmail(f.email),
      password: f.password,
      options: {
        emailRedirectTo: AUTH_REDIRECT,
        data: {
          full_name: f.fullName.trim(),
          ...(f.joining
            ? { joining: true }
            : f.freelancer
              ? { account_type: 'freelancer', city: f.city.trim(), phone: tenDigitPhone(f.phone) }
              : { studio_name: f.studioName.trim(), city: f.city.trim(), phone: tenDigitPhone(f.phone) }),
        },
      },
    })
    .catch(fail);
  if (error) fail(error);
  // With "Confirm email" on, Supabase returns a user with no identities when the email already exists.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) fail('already registered');
  return { needsVerify: !data.session };
}

export async function resendVerification(email: string): Promise<void> {
  const { error } = await supabase()
    .auth.resend({ type: 'signup', email: normEmail(email), options: { emailRedirectTo: AUTH_REDIRECT } })
    .catch(fail);
  if (error) fail(error);
}

export async function signIn(email: string, password: string): Promise<Session> {
  const { data, error } = await supabase().auth.signInWithPassword({ email: normEmail(email), password }).catch(fail);
  if (error || !data.session) fail(error ?? 'invalid login credentials');
  return data.session!;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await supabase().auth.resetPasswordForEmail(normEmail(email), { redirectTo: AUTH_REDIRECT }).catch(fail);
  if (error) fail(error);
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase().auth.updateUser({ password }).catch(fail);
  if (error) fail(error);
}

/** Opens a session from an email link. Returns the link type ('signup', 'recovery', ...). */
export async function sessionFromLink(url: string): Promise<string> {
  const link = parseAuthLink(url);
  if (!link) throw new AuthError('This link is not valid. Ask for a new one.');
  if (link.error) fail(link.error.toLowerCase().includes('expired') ? 'expired' : link.error);
  const sb = supabase();
  if (link.code) {
    const { error } = await sb.auth.exchangeCodeForSession(link.code).catch(fail);
    if (error) fail(error);
  } else {
    const { error } = await sb.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken }).catch(fail);
    if (error) fail(error);
  }
  return link.type;
}

/** Works offline: returns the saved session (even if its token needs a refresh later). */
export async function currentSession(): Promise<Session | null> {
  if (!cloudConfigured()) return null;
  const { data } = await supabase().auth.getSession();
  return data.session;
}

export async function signOut(): Promise<void> {
  if (!cloudConfigured()) return;
  // Local sign-out works offline; the server session simply expires.
  await supabase().auth.signOut({ scope: 'local' });
}

/* ---------- studio calls (RLS + SECURITY DEFINER functions on the server do the checks) ---------- */

export async function acceptMyInvites(): Promise<number> {
  const { data, error } = await supabase().rpc('accept_my_invites');
  if (error) fail(error);
  return Number(data ?? 0);
}

export async function myStudios(): Promise<StudioRef[]> {
  const { data, error } = await supabase().rpc('my_studios');
  if (error) fail(error);
  return toStudioRefs(data);
}

export async function createStudio(name: string, city: string, phone: string, fullName: string): Promise<string> {
  const { data, error } = await supabase().rpc('create_studio', {
    studio_name: name.trim(),
    city: city.trim(),
    phone: tenDigitPhone(phone),
    full_name: fullName.trim(),
  });
  if (error) fail(error);
  return String(data);
}

export async function updateStudio(id: string, patch: { name?: string; city?: string; phone?: string; region?: string }): Promise<void> {
  const { error } = await supabase().from('studios').update(patch).eq('id', id);
  if (error) fail(error);
}

/** A logged-in person without a studio who wants to work as a freelancer (Crew Network). */
export async function markFreelancer(): Promise<void> {
  const { error } = await supabase().auth.updateUser({ data: { account_type: 'freelancer' } }).catch(fail);
  if (error) fail(error);
}
