/** Crew Network calls. Every rule (who, plan, limits, availability, privacy) is checked by the server. */
import {
  type Day,
  type DayStatus,
  type FoundCrew,
  type FreelancerProfile,
  type InboxRequest,
  parseDays,
  parseFound,
  parseInbox,
  parseProfile,
  parseSent,
  type ProfileForm,
  profileArgs,
  type SentRequest,
} from '@/lib/network';
import type { YMD } from '@/lib/types';
import { supabase } from './supabase';

export class NetError extends Error {}

const KNOWN: [RegExp, string][] = [
  [/pro feature/, 'This is a Pro feature. See "Upgrade to Pro" in More.'],
  [/max 20 requests/, 'You can send at most 20 requests a day.'],
  [/max 5 reports/, 'Too many reports today.'],
  [/busy that day/, 'They are busy on that day now.'],
  [/already requested/, 'You already asked them for this event.'],
  [/freelancer not available/, 'This freelancer is not available.'],
  [/request is closed/, 'This request is closed (answered or expired). Refresh.'],
  [/event date is in the past|event is over/, 'That event is over.'],
  [/event not found|event was deleted/, 'That event was deleted. Sync and try again.'],
  [/offer a rate|enter your rate/, 'Enter a rate in ₹.'],
  [/pick a role/, 'Pick a role.'],
  [/portfolio links/, 'Portfolio links must start with https://'],
  [/phone must be/, '10-digit mobile number'],
  [/make your profile first/, 'Save your profile first.'],
  [/rate after the event/, 'You can rate after the event day.'],
  [/pick a city/, 'Enter a city.'],
  [/not allowed|not your request/, 'Not allowed. Refresh and try again.'],
];

function fail(e: unknown): never {
  const m = (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)).toLowerCase();
  const hit = KNOWN.find(([re]) => re.test(m));
  if (hit) throw new NetError(hit[1]);
  throw new NetError(/fetch|network/.test(m) ? 'No internet. Crew Network needs internet.' : 'Could not reach the server. Try again.');
}

async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await supabase()
    .rpc(fn, args)
    .then((r) => r, fail);
  if (error) fail(error);
  return data;
}

/* ---------- freelancer ---------- */

export async function myProfile(userId: string): Promise<FreelancerProfile | null> {
  const { data, error } = await supabase()
    .from('freelancers')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
    .then((r) => r, fail);
  if (error) fail(error);
  return parseProfile(data as Record<string, unknown> | null);
}

export const saveProfile = (f: ProfileForm) => rpc('save_freelancer', profileArgs(f));
export const myDays = async (): Promise<Day[]> => parseDays(await rpc('my_days'));
export const setDays = (dates: YMD[], status: DayStatus) => rpc('set_my_days', { day_list: dates, new_status: status });
export const myRequests = async (): Promise<InboxRequest[]> => parseInbox(await rpc('my_crew_requests'));
export const answer = (id: string, a: 'accept' | 'decline' | 'counter', rate?: number) =>
  rpc('answer_crew_request', { rid: id, answer: a, rate: rate ?? null });
export const freelancerCancel = (id: string) => rpc('freelancer_cancel', { rid: id });
export async function myRating(): Promise<{ rating: number | null; ratings: number }> {
  const d = await rpc('my_freelancer_rating');
  const r = (Array.isArray(d) ? d[0] : d) as Record<string, unknown> | undefined;
  return { rating: r?.rating === null || r?.rating === undefined ? null : Number(r.rating), ratings: Number(r?.ratings ?? 0) };
}

/* ---------- studio ---------- */

export const findCrew = async (sid: string, dates: YMD[], city: string, role: string, maxRate: number): Promise<FoundCrew[]> =>
  parseFound(await rpc('find_crew', { sid, day_list: dates, in_city: city.trim(), want_role: role, max_rate: Math.round(maxRate) || 0 }));

export const sendRequest = (
  sid: string,
  a: { freelancerId: string; eventId: string; role: string; rate: number; area: string; callTime: string; note: string },
) =>
  rpc('send_crew_request', {
    sid,
    fid: a.freelancerId,
    eid: a.eventId,
    want_role: a.role,
    rate: Math.round(a.rate),
    area: a.area.trim(),
    call_at: a.callTime.trim(),
    msg: a.note.trim(),
  });

export const sentRequests = async (sid: string): Promise<SentRequest[]> => parseSent(await rpc('studio_crew_requests', { sid }));
export const studioAnswer = (id: string, a: 'accept' | 'cancel') => rpc('studio_crew_answer', { rid: id, answer: a });

/* ---------- both sides ---------- */

export const rate = (id: string, stars: number, note: string) => rpc('rate_crew_request', { rid: id, star_count: stars, short_note: note.trim() });
export const block = (id: string) => rpc('block_crew', { rid: id });
export const report = (id: string, why: string) => rpc('report_crew', { rid: id, why: why.trim() });

export interface Inbox {
  id: string;
  title: string;
  body: string;
  route: string;
  read: boolean;
  createdAt: string;
}

export async function notifications(): Promise<Inbox[]> {
  const d = await rpc('my_notifications');
  return (Array.isArray(d) ? d : []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    title: String(r.title ?? ''),
    body: String(r.body ?? ''),
    route: String(r.route ?? ''),
    read: r.read === true,
    createdAt: String(r.created_at ?? ''),
  }));
}
export const markRead = () => rpc('read_notifications');
