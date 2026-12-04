/**
 * Who is using the app and for which studio.
 *  - 'local'     : no cloud in this build, or the owner chose "use offline on this phone". App works as before.
 *  - 'signedOut' : show Welcome / Login / Sign up.
 *  - 'signedIn'  : session saved in SecureStore; `studio` is the active studio (cached, so offline starts work).
 * Permissions shown here only shape the UI; the server (RLS + functions) enforces them again.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { type Role, type SignUpForm, type StudioRef, isOffice, pickStudio } from '@/lib/auth';
import * as auth from '@/services/auth';
import { cloudConfigured, supabase } from '@/services/supabase';

export type AuthStatus = 'loading' | 'local' | 'signedOut' | 'signedIn';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  /** Studio details typed at sign-up (used to create the studio at first login). */
  meta: { studioName: string; city: string; phone: string; joining: boolean; freelancer: boolean };
}

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  studios: StudioRef[];
  studio: StudioRef | null;
  /** true while the studio list is being fetched after login. */
  loadingStudio: boolean;
  /** Could not reach the server for the studio list (offline); showing the cached one. */
  studioOffline: boolean;
  /** Owner's first login: show the 3-step onboarding. */
  onboarding: boolean;
  /** Set by the password-reset email link: show "Set a new password". */
  recovering: boolean;
  init: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (f: SignUpForm) => Promise<{ needsVerify: boolean }>;
  /** After an email link opened a session. */
  fromLink: (url: string) => Promise<string>;
  signOut: () => Promise<void>;
  /** Fetch memberships, accept invites, create the studio on first login. */
  loadStudio: () => Promise<void>;
  createStudio: (name: string, city: string, phone: string) => Promise<void>;
  switchStudio: (id: string) => Promise<void>;
  finishOnboarding: () => Promise<void>;
  finishRecovery: () => void;
  /** No studio: work as a freelancer instead (opens the freelancer screen). */
  becomeFreelancer: () => Promise<void>;
  useOffline: () => Promise<void>;
  /** From "local" mode back to the login screens. */
  goToLogin: () => Promise<void>;
}

const K_STUDIO = 'bayana_studio';
const K_OFFLINE = 'bayana_offline_mode';
const kOnboard = (uid: string) => `bayana_onboard_${uid}`;

interface Cached {
  userId: string;
  studios: StudioRef[];
  activeId: string | null;
}

async function readCache(userId: string): Promise<Cached | null> {
  try {
    const raw = await AsyncStorage.getItem(K_STUDIO);
    const c = raw ? (JSON.parse(raw) as Cached) : null;
    return c && c.userId === userId ? c : null;
  } catch {
    return null;
  }
}

const writeCache = (c: Cached) => AsyncStorage.setItem(K_STUDIO, JSON.stringify(c)).catch(() => undefined);

function toUser(u: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }): AuthUser {
  const m = u.user_metadata ?? {};
  return {
    id: u.id,
    email: u.email ?? '',
    fullName: String(m.full_name ?? ''),
    meta: {
      studioName: String(m.studio_name ?? ''),
      city: String(m.city ?? ''),
      phone: String(m.phone ?? ''),
      joining: !!m.joining,
      freelancer: m.account_type === 'freelancer',
    },
  };
}

let listening = false;

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  studios: [],
  studio: null,
  loadingStudio: false,
  studioOffline: false,
  onboarding: false,
  recovering: false,

  init: async () => {
    if (!cloudConfigured()) return set({ status: 'local' });
    if (!listening) {
      listening = true;
      supabase().auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') set({ status: 'signedOut', user: null, studio: null, studios: [] });
        if (event === 'PASSWORD_RECOVERY') set({ recovering: true });
        if (event === 'TOKEN_REFRESHED' && session) set({ user: toUser(session.user) });
      });
    }
    try {
      const s = await auth.currentSession();
      if (s) {
        const user = toUser(s.user);
        const cached = await readCache(user.id);
        set({
          status: 'signedIn',
          user,
          studios: cached?.studios ?? [],
          studio: cached ? pickStudio(cached.studios, cached.activeId) : null,
          onboarding: (await AsyncStorage.getItem(kOnboard(user.id))) === 'pending',
        });
        void get().loadStudio();
        return;
      }
    } catch {
      // unreadable session: treat as logged out
    }
    const offline = await AsyncStorage.getItem(K_OFFLINE).catch(() => null);
    set({ status: offline === '1' ? 'local' : 'signedOut' });
  },

  signIn: async (email, password) => {
    const s = await auth.signIn(email, password);
    await AsyncStorage.removeItem(K_OFFLINE).catch(() => undefined);
    set({ status: 'signedIn', user: toUser(s.user), studio: null, studios: [] });
    await get().loadStudio();
  },

  signUp: (f) => auth.signUp(f),

  fromLink: async (url) => {
    const type = await auth.sessionFromLink(url);
    const s = await auth.currentSession();
    if (!s) throw new auth.AuthError('Could not log in from this link. Log in with your password.');
    await AsyncStorage.removeItem(K_OFFLINE).catch(() => undefined);
    set({ status: 'signedIn', user: toUser(s.user), recovering: type === 'recovery' });
    void get().loadStudio();
    return type;
  },

  signOut: async () => {
    await auth.signOut().catch(() => undefined);
    await AsyncStorage.removeItem(K_STUDIO).catch(() => undefined);
    set({ status: 'signedOut', user: null, studio: null, studios: [], onboarding: false, recovering: false });
  },

  loadStudio: async () => {
    const user = get().user;
    if (!user) return;
    set({ loadingStudio: true });
    try {
      await auth.acceptMyInvites();
      let list = await auth.myStudios();
      if (!list.length && !user.meta.joining && !user.meta.freelancer && user.meta.studioName) {
        await auth.createStudio(user.meta.studioName, user.meta.city, user.meta.phone, user.fullName);
        await AsyncStorage.setItem(kOnboard(user.id), 'pending');
        set({ onboarding: true });
        list = await auth.myStudios();
      }
      const prev = (await readCache(user.id))?.activeId ?? get().studio?.id ?? null;
      const studio = pickStudio(list, prev);
      set({ studios: list, studio, studioOffline: false });
      await writeCache({ userId: user.id, studios: list, activeId: studio?.id ?? null });
    } catch {
      set({ studioOffline: true });
    } finally {
      set({ loadingStudio: false });
    }
  },

  createStudio: async (name, city, phone) => {
    const user = get().user;
    if (!user) return;
    await auth.createStudio(name, city, phone, user.fullName);
    await AsyncStorage.setItem(kOnboard(user.id), 'pending');
    set({ onboarding: true });
    await get().loadStudio();
  },

  switchStudio: async (id) => {
    const { user, studios } = get();
    const studio = studios.find((s) => s.id === id);
    if (!user || !studio) return;
    set({ studio });
    await writeCache({ userId: user.id, studios, activeId: id });
  },

  finishOnboarding: async () => {
    const user = get().user;
    if (user) await AsyncStorage.removeItem(kOnboard(user.id)).catch(() => undefined);
    set({ onboarding: false });
  },

  finishRecovery: () => set({ recovering: false }),

  becomeFreelancer: async () => {
    const user = get().user;
    if (!user) return;
    await auth.markFreelancer();
    set({ user: { ...user, meta: { ...user.meta, freelancer: true, joining: false } } });
  },

  useOffline: async () => {
    await AsyncStorage.setItem(K_OFFLINE, '1').catch(() => undefined);
    set({ status: 'local' });
  },

  goToLogin: async () => {
    if (!cloudConfigured()) return;
    await AsyncStorage.removeItem(K_OFFLINE).catch(() => undefined);
    set({ status: 'signedOut' });
  },
}));

/** UI-only role helpers (the server checks again). In 'local' mode the phone's owner is the owner. */
export function useRole(): Role {
  return useAuth((s) => (s.status === 'signedIn' ? (s.studio?.role ?? 'owner') : 'owner'));
}
export const useIsOffice = () => isOffice(useRole());

/** The studio whose cloud this phone uses for numbers and payment links (office roles only), or null. */
export function cloudStudioId(): string | null {
  const a = useAuth.getState();
  return a.status === 'signedIn' && a.studio && isOffice(a.studio.role) ? a.studio.id : null;
}

/** This login is a Crew Network freelancer (chose "Main freelancer hoon"). */
export const useIsFreelancer = () => useAuth((s) => s.status === 'signedIn' && !!s.user?.meta.freelancer);
