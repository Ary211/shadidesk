/**
 * Pure helpers for accounts (no Supabase import, so they are unit-tested):
 * form checks, friendly error text, reading email links, choosing the active studio.
 */

export type Role = 'owner' | 'manager' | 'crew' | 'editor';

export interface StudioRef {
  id: string;
  name: string;
  city: string;
  region: string;
  role: Role;
  crewId: string | null;
}

export interface SignUpForm {
  fullName: string;
  email: string;
  password: string;
  confirm: string;
  /** true = "I was invited to a studio": studio fields are not needed. */
  joining: boolean;
  /** "Main freelancer hoon": a Crew Network profile instead of a studio (city + phone, no studio name). */
  freelancer?: boolean;
  studioName: string;
  city: string;
  phone: string;
}

export type FormErrors<T> = Partial<Record<keyof T, string>>;

export const MIN_PASSWORD = 8;
export const RESEND_COOLDOWN_S = 60;

export const normEmail = (e: string) => e.trim().toLowerCase();
export const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normEmail(e));

/** Indian mobile → 10 digits, or '' if it isn't one. Accepts spaces, dashes, +91 / 91 / 0 in front. */
export function tenDigitPhone(p: string): string {
  let d = p.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : '';
}

export function checkSignUp(f: SignUpForm): FormErrors<SignUpForm> {
  const e: FormErrors<SignUpForm> = {};
  if (f.fullName.trim().length < 2) e.fullName = 'Enter your name';
  if (!isEmail(f.email)) e.email = 'Enter a valid email';
  if (f.password.length < MIN_PASSWORD) e.password = `At least ${MIN_PASSWORD} characters`;
  if (f.confirm !== f.password) e.confirm = "Passwords don't match";
  if (!f.joining) {
    if (!f.freelancer && f.studioName.trim().length < 2) e.studioName = 'Enter the studio name';
    if (f.city.trim().length < 2) e.city = 'Enter the city';
    if (!tenDigitPhone(f.phone)) e.phone = '10-digit mobile number';
  }
  return e;
}

export function checkLogin(email: string, password: string): FormErrors<{ email: string; password: string }> {
  const e: FormErrors<{ email: string; password: string }> = {};
  if (!isEmail(email)) e.email = 'Enter a valid email';
  if (!password) e.password = 'Enter your password';
  return e;
}

export const hasErrors = (e: object) => Object.values(e).some(Boolean);

/** Supabase / network error → one short sentence a studio owner understands. Never echoes personal data. */
export function friendlyAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const m = raw.toLowerCase();
  if (/network|fetch|failed to fetch|timed? ?out|offline/.test(m)) return 'No internet connection. Try again when you are online.';
  if (m.includes('invalid login credentials') || m.includes('invalid credentials')) return 'Wrong email or password.';
  if (m.includes('email not confirmed')) return 'Email not verified yet. Open the link we sent to your email first.';
  if (m.includes('already registered') || m.includes('already been registered') || m.includes('user already exists'))
    return 'This email is already registered. Log in instead.';
  if (m.includes('password') && (m.includes('short') || m.includes('at least') || m.includes('weak')))
    return `Password is too weak. Use at least ${MIN_PASSWORD} characters.`;
  if (m.includes('same') && m.includes('password')) return 'New password must be different from the old one.';
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes') || m.includes('seconds'))
    return 'Too many tries. Please wait a minute and try again.';
  if (m.includes('expired') || (m.includes('invalid') && m.includes('link'))) return 'This link has expired. Ask for a new one.';
  if (m.includes('signup') && m.includes('disabled')) return 'New sign-ups are turned off for this app.';
  return 'Something went wrong. Please try again.';
}

export interface AuthLink {
  /** 'signup' | 'recovery' | 'magiclink' | 'invite' | 'email_change' | '' */
  type: string;
  accessToken: string;
  refreshToken: string;
  /** PKCE code (when the project uses the code flow). */
  code: string;
  /** Error text Supabase put in the link (e.g. expired). */
  error: string;
}

/** Reads tokens from an email link: shaadidesk://auth/callback#access_token=..&refresh_token=..&type=recovery (or ?code=..). */
export function parseAuthLink(url: string | null | undefined): AuthLink | null {
  if (!url) return null;
  const params = new Map<string, string>();
  const take = (part: string) => {
    for (const kv of part.split('&')) {
      if (!kv) continue;
      const i = kv.indexOf('=');
      const k = decodeURIComponent((i < 0 ? kv : kv.slice(0, i)).replace(/\+/g, ' '));
      const v = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
      params.set(k, v);
    }
  };
  const hash = url.indexOf('#');
  const q = url.indexOf('?');
  if (q >= 0) take(url.slice(q + 1, hash > q ? hash : undefined));
  if (hash >= 0) take(url.slice(hash + 1));
  const link: AuthLink = {
    type: params.get('type') ?? '',
    accessToken: params.get('access_token') ?? '',
    refreshToken: params.get('refresh_token') ?? '',
    code: params.get('code') ?? '',
    error: params.get('error_description') ?? params.get('error') ?? '',
  };
  if (!link.accessToken && !link.code && !link.error) return null;
  return link;
}

const ROLES: readonly Role[] = ['owner', 'manager', 'crew', 'editor'];
export const asRole = (r: unknown): Role => (ROLES.includes(r as Role) ? (r as Role) : 'crew');

export function toStudioRefs(rows: unknown): StudioRef[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r: Record<string, unknown>) => ({
    id: String(r.studio_id ?? ''),
    name: String(r.name ?? ''),
    city: String(r.city ?? ''),
    region: String(r.region ?? ''),
    role: asRole(r.role),
    crewId: r.crew_id ? String(r.crew_id) : null,
  }));
}

/** Which studio the app opens: the one picked before, else the first one the person owns, else the first membership. */
export function pickStudio(list: StudioRef[], preferredId: string | null): StudioRef | null {
  return list.find((s) => s.id === preferredId) ?? list.find((s) => s.role === 'owner') ?? list[0] ?? null;
}

/** Owner and manager run the office: they see money and every screen. */
export const isOffice = (r: Role | null | undefined) => r === 'owner' || r === 'manager';

export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', manager: 'Manager', crew: 'Photographer / Crew', editor: 'Editor' };
