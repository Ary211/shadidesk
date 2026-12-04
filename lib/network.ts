/**
 * Crew Network (spec 12.1): freelancer profiles, availability and booking requests between studios and freelancers.
 * Pure helpers (tested). The server checks every rule again (supabase/migrations/..._plans_crew_network.sql).
 */
import { addDays, isValidYMD } from './dates';
import { tenDigitPhone } from './auth';
import type { YMD } from './types';

export const NET_ROLES = ['Photographer', 'Cinematographer', 'Drone', 'Candid', 'Editor', 'Assistant'] as const;
export type NetRole = (typeof NET_ROLES)[number];
export const isNetRole = (x: unknown): x is NetRole => NET_ROLES.includes(x as NetRole);

export type DayStatus = 'free' | 'busy' | 'tentative';
export const MAX_PORTFOLIO = 5;
export const MAX_RATE = 10_000_000;

export interface FreelancerProfile {
  name: string;
  city: string;
  roles: NetRole[];
  experience: number;
  rateMin: number;
  rateMax: number;
  equipment: string;
  portfolio: string[];
  languages: string[];
  phone: string;
  hidden: boolean;
  verified: boolean;
  suspended: boolean;
}

/** The profile form (text fields as typed). */
export interface ProfileForm {
  name: string;
  city: string;
  roles: NetRole[];
  experience: string;
  rateMin: string;
  rateMax: string;
  equipment: string;
  portfolio: string;
  languages: string;
  phone: string;
  hidden: boolean;
}

const num = (s: string) => (/^\d+$/.test(s.trim().replace(/,/g, '')) ? Number(s.trim().replace(/,/g, '')) : NaN);
const lines = (s: string) =>
  s
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const isLink = (s: string) => /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/\S*)?$/.test(s) && s.length <= 300;

export function profileToForm(p: FreelancerProfile | null, fallback?: { name?: string; city?: string; phone?: string }): ProfileForm {
  return {
    name: p?.name ?? fallback?.name ?? '',
    city: p?.city ?? fallback?.city ?? '',
    roles: p?.roles ?? [],
    experience: p ? String(p.experience) : '',
    rateMin: p ? String(p.rateMin) : '',
    rateMax: p ? String(p.rateMax) : '',
    equipment: p?.equipment ?? '',
    portfolio: (p?.portfolio ?? []).join('\n'),
    languages: (p?.languages ?? []).join(', '),
    phone: p?.phone ?? fallback?.phone ?? '',
    hidden: p?.hidden ?? false,
  };
}

export type ProfileErrors = Partial<Record<keyof ProfileForm, string>>;

export function checkProfile(f: ProfileForm): ProfileErrors {
  const e: ProfileErrors = {};
  if (f.name.trim().length < 2) e.name = 'Enter your name';
  if (f.city.trim().length < 2) e.city = 'Enter your city';
  if (!f.roles.length) e.roles = 'Pick at least one';
  const exp = f.experience.trim() ? num(f.experience) : 0;
  if (!Number.isFinite(exp) || exp > 60) e.experience = 'Years, 0–60';
  const lo = num(f.rateMin);
  const hi = num(f.rateMax);
  if (!Number.isFinite(lo) || lo <= 0) e.rateMin = 'Day rate from (₹)';
  if (!Number.isFinite(hi) || hi > MAX_RATE) e.rateMax = 'Day rate up to (₹)';
  else if (Number.isFinite(lo) && hi < lo) e.rateMax = 'Must be more than "from"';
  const links = lines(f.portfolio);
  if (links.length > MAX_PORTFOLIO) e.portfolio = `At most ${MAX_PORTFOLIO} links`;
  else if (links.some((l) => !isLink(l))) e.portfolio = 'Links must start with https://';
  if (f.equipment.length > 1000) e.equipment = 'Too long';
  if (!tenDigitPhone(f.phone)) e.phone = '10-digit mobile number';
  return e;
}

/** Form -> the save_freelancer arguments. Call after checkProfile() found nothing. */
export function profileArgs(f: ProfileForm) {
  return {
    p_name: f.name.trim(),
    p_city: f.city.trim(),
    p_roles: f.roles,
    p_experience: f.experience.trim() ? num(f.experience) : 0,
    p_rate_min: num(f.rateMin),
    p_rate_max: num(f.rateMax),
    p_equipment: f.equipment.trim(),
    p_portfolio: lines(f.portfolio),
    p_languages: [...new Set(lines(f.languages))].slice(0, 8),
    p_phone: tenDigitPhone(f.phone),
    p_hidden: f.hidden,
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const n = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : 0);
const nOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : n(v));
const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const rows = (data: unknown) => (Array.isArray(data) ? (data as Record<string, unknown>[]) : []);

export function parseProfile(r: Record<string, unknown> | null | undefined): FreelancerProfile | null {
  if (!r || !r.name) return null;
  return {
    name: str(r.name),
    city: str(r.city),
    roles: arr(r.roles).filter(isNetRole),
    experience: n(r.experience),
    rateMin: n(r.rate_min),
    rateMax: n(r.rate_max),
    equipment: str(r.equipment),
    portfolio: arr(r.portfolio),
    languages: arr(r.languages),
    phone: str(r.phone),
    hidden: r.hidden === true,
    verified: r.verified === true,
    suspended: r.suspended === true,
  };
}

/* ---------- search ---------- */

export interface FoundCrew {
  id: string;
  name: string;
  city: string;
  roles: NetRole[];
  experience: number;
  rateMin: number;
  rateMax: number;
  equipment: string;
  portfolio: string[];
  languages: string[];
  verified: boolean;
  rating: number | null;
  ratings: number;
  /** Marked "tentative" on one of the dates. */
  tentative: boolean;
}

export const parseFound = (data: unknown): FoundCrew[] =>
  rows(data).map((r) => ({
    id: str(r.freelancer_id),
    name: str(r.name),
    city: str(r.city),
    roles: arr(r.roles).filter(isNetRole),
    experience: n(r.experience),
    rateMin: n(r.rate_min),
    rateMax: n(r.rate_max),
    equipment: str(r.equipment),
    portfolio: arr(r.portfolio),
    languages: arr(r.languages),
    verified: r.verified === true,
    rating: nOrNull(r.rating),
    ratings: n(r.ratings),
    tentative: r.tentative === true,
  }));

export const ratingText = (avg: number | null, count: number) => (count > 0 && avg !== null ? `★ ${avg.toFixed(1)} (${count})` : 'New');

/* ---------- requests ---------- */

export type ReqStatus = 'open' | 'countered' | 'accepted' | 'declined' | 'cancelled' | 'expired';
const STATUSES: readonly ReqStatus[] = ['open', 'countered', 'accepted', 'declined', 'cancelled', 'expired'];
const status = (v: unknown): ReqStatus => (STATUSES.includes(v as ReqStatus) ? (v as ReqStatus) : 'cancelled');

export const STATUS_LABEL: Record<ReqStatus, string> = {
  open: 'Waiting for reply',
  countered: 'Counter offer',
  accepted: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  expired: 'Expired (24 h)',
};

interface ReqBase {
  id: string;
  date: YMD;
  eventType: string;
  venueArea: string;
  callTime: string;
  role: string;
  offeredRate: number;
  counterRate: number | null;
  agreedRate: number | null;
  status: ReqStatus;
  expiresAt: string;
  /** I already rated the other side. */
  rated: boolean;
}

/** A request as the freelancer sees it. */
export interface InboxRequest extends ReqBase {
  studio: string;
  studioCity: string;
  /** Only once confirmed. */
  studioPhone: string;
  studioRating: number | null;
  studioRatings: number;
  note: string;
}

/** A request as the studio sees it. */
export interface SentRequest extends ReqBase {
  freelancerId: string;
  name: string;
  /** Only once confirmed. */
  phone: string;
  verified: boolean;
  eventId: string;
}

const base = (r: Record<string, unknown>): ReqBase => ({
  id: str(r.id),
  date: str(r.date) as YMD,
  eventType: str(r.event_type),
  venueArea: str(r.venue_area),
  callTime: str(r.call_time),
  role: str(r.role),
  offeredRate: n(r.offered_rate),
  counterRate: nOrNull(r.counter_rate),
  agreedRate: nOrNull(r.agreed_rate),
  status: status(r.status),
  expiresAt: str(r.expires_at),
  rated: r.rated === true,
});

export const parseInbox = (data: unknown): InboxRequest[] =>
  rows(data).map((r) => ({
    ...base(r),
    studio: str(r.studio),
    studioCity: str(r.studio_city),
    studioPhone: str(r.studio_phone),
    studioRating: nOrNull(r.studio_rating),
    studioRatings: n(r.studio_ratings),
    note: str(r.note),
  }));

export const parseSent = (data: unknown): SentRequest[] =>
  rows(data).map((r) => ({
    ...base(r),
    freelancerId: str(r.freelancer_id),
    name: str(r.name),
    phone: str(r.phone),
    verified: r.verified === true,
    eventId: str(r.event_id),
  }));

/** "5 h left" / "40 min left" / '' when expired or not waiting. */
export function timeLeft(expiresAt: string, now: Date = new Date()): string {
  const ms = Date.parse(expiresAt) - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h} h left` : `${Math.max(1, Math.round(ms / 60_000))} min left`;
}

/** The rate that counts right now (agreed > counter > offered). */
export const currentRate = (r: ReqBase) => r.agreedRate ?? r.counterRate ?? r.offeredRate;

/** Requests waiting for my reply first, then upcoming confirmed, then the rest (newest first). */
export function sortInbox<T extends ReqBase>(list: readonly T[], today: YMD, waitingOn: ReqStatus): T[] {
  const rank = (r: T) => (r.status === waitingOn ? 0 : r.status === 'accepted' && r.date >= today ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) < 2 ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
}

/** Rate the other side: confirmed and the event day has come. */
export const canRate = (r: ReqBase, today: YMD) => r.status === 'accepted' && r.date <= today && !r.rated;
/** Cancel: still open / countered, or confirmed and not yet over. */
export const canCancel = (r: ReqBase, today: YMD) =>
  r.status === 'open' || r.status === 'countered' || (r.status === 'accepted' && r.date >= today);

/* ---------- availability ---------- */

export interface Day {
  date: YMD;
  status: Exclude<DayStatus, 'free'>;
  /** Taken by a confirmed booking (can't be changed by hand). */
  booked: boolean;
}

export const parseDays = (data: unknown): Day[] =>
  rows(data)
    .filter((r) => isValidYMD(r.date) && (r.status === 'busy' || r.status === 'tentative'))
    .map((r) => ({ date: r.date as YMD, status: r.status as Day['status'], booked: r.booked === true }));

/** Tap on a day cycles Free -> Busy -> Tentative -> Free. */
export const nextDayStatus = (s: DayStatus): DayStatus => (s === 'free' ? 'busy' : s === 'busy' ? 'tentative' : 'free');

/** Studio search: the event's date, plus up to 9 more days typed by hand. */
export function searchDates(first: YMD | '', extra: readonly YMD[]): YMD[] {
  return [...new Set([first, ...extra].filter((d): d is YMD => !!d && isValidYMD(d)))].sort().slice(0, 10);
}

/** Upcoming events a studio can hire for (today onward, next 18 months), soonest first. */
export function hireableEvents<E extends { date: YMD; id: string }>(events: readonly E[], today: YMD): E[] {
  const end = addDays(today, 548);
  return events.filter((e) => isValidYMD(e.date) && e.date >= today && e.date <= end).sort((a, b) => a.date.localeCompare(b.date));
}

/** WhatsApp text from the studio to a confirmed freelancer (Hinglish). */
export function confirmText(r: SentRequest, studio: string): string {
  return (
    `Namaste ${r.name.split(' ')[0]} ji, ${studio || 'studio'} se. Aapki booking confirm hai 🙏\n` +
    `${r.eventType} · ${r.date}${r.callTime ? ' · ' + r.callTime : ''}${r.venueArea ? '\nVenue: ' + r.venueArea : ''}\n` +
    `Rate: ₹${currentRate(r).toLocaleString('en-IN')}`
  );
}
