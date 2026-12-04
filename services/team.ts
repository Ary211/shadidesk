/**
 * Team calls. The server checks every one (owner-only functions, RLS); the app only hides buttons.
 * Errors come back as short English text; server messages are mapped, never shown raw.
 */
import { type EarningRow, parseEarnings } from '@/lib/payouts';
import { friendlyAuthError, normEmail, type Role } from '@/lib/auth';
import {
  type Activity,
  type Assignment,
  type Delivery,
  type Invite,
  parseActivity,
  parseAssignments,
  parseDeliveries,
  parseInvites,
  parseTeam,
  type TeamMember,
} from '@/lib/team';
import { supabase } from './supabase';

export class TeamError extends Error {}

const KNOWN: [RegExp, string][] = [
  [/only the owner/, 'Only the studio owner can do this.'],
  [/already a member/, 'This person is already in your team.'],
  [/need a crew member/, 'Pick which crew member this person is.'],
  [/crew member not found/, 'That crew member was deleted. Pick another.'],
  [/invite not found/, 'This invite is no longer open.'],
  [/member not found/, 'This member is no longer in the team.'],
  [/at least one owner/, 'A studio needs at least one owner.'],
  [/not your event/, 'This event is not assigned to you.'],
  [/not your booking/, 'This booking is not assigned to you.'],
  [/payment due/, 'Payment is still due, so delivery is locked. Ask the studio owner.'],
  [/type the studio name/, 'Type the studio name exactly to confirm.'],
  [/invites_email|check constraint/, 'Enter a valid email.'],
];

function fail(e: { message?: string } | null | unknown): never {
  const m = (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)).toLowerCase();
  const hit = KNOWN.find(([re]) => re.test(m));
  throw new TeamError(hit ? hit[1] : friendlyAuthError(m));
}

async function rpc<T>(fn: string, args: Record<string, unknown> | undefined, parse: (v: unknown) => T): Promise<T> {
  const { data, error } = await supabase()
    .rpc(fn, args)
    .then((r) => r, fail);
  if (error) fail(error);
  return parse(data);
}

export const studioTeam = (sid: string): Promise<TeamMember[]> => rpc('studio_team', { sid }, parseTeam);

export async function openInvites(sid: string): Promise<Invite[]> {
  const { data, error } = await supabase()
    .from('invites')
    .select('id, email, role, crew_id, expires_at')
    .eq('studio_id', sid)
    .is('accepted_at', null)
    .is('cancelled_at', null)
    .order('created_at', { ascending: false });
  if (error) fail(error);
  return parseInvites(data);
}

export const inviteMember = (sid: string, email: string, role: Role, crewId: string | null) =>
  rpc('invite_member', { sid, member_email: normEmail(email), member_role: role, member_crew_id: crewId }, String);
export const resendInvite = (id: string) => rpc('resend_invite', { invite_id: id }, () => undefined);
export const cancelInvite = (id: string) => rpc('cancel_invite', { invite_id: id }, () => undefined);
export const changeRole = (memberId: string, role: Role, crewId: string | null) =>
  rpc('change_member_role', { member_id: memberId, new_role: role, new_crew_id: crewId }, () => undefined);
export const removeMember = (memberId: string) => rpc('remove_member', { member_id: memberId }, () => undefined);
export const deleteStudio = (sid: string, confirmName: string) => rpc('delete_studio', { sid, confirm_name: confirmName }, () => undefined);

export async function activityLog(sid: string, limit = 100): Promise<Activity[]> {
  const { data, error } = await supabase()
    .from('activity_log')
    .select('id, user_id, action, entity, entity_id, summary, created_at')
    .eq('studio_id', sid)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return parseActivity(data);
}

/* crew + editor (column-safe functions: no money ever comes back) */
export const crewAssignments = (): Promise<Assignment[]> => rpc('crew_assignments', undefined, parseAssignments);
export const markEventDone = (sid: string, eid: string, done: boolean) => rpc('mark_event_done', { sid, eid, is_done: done }, () => undefined);
export const editorDeliveries = (): Promise<Delivery[]> => rpc('editor_deliveries', undefined, parseDeliveries);
/** Phase 9b: the signed-in crew member's own earnings (no client money, no other crew). */
export const myEarnings = (): Promise<EarningRow[]> => rpc('my_earnings', undefined, parseEarnings);
export const setDeliveryLinks = (sid: string, bid: string, links: string) =>
  rpc('set_delivery_links', { sid, bid, links }, () => undefined);
export const setDeliveryStage = (sid: string, bid: string, stage: number) =>
  rpc('set_delivery_stage', { sid, bid, new_stage: stage }, () => undefined);
