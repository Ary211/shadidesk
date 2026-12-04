/**
 * Team screens' data shapes. The SERVER enforces every rule (supabase/migrations: RLS + functions);
 * these helpers only turn function results into screen rows. Crew and editor rows never contain money,
 * because the server functions don't return any.
 */
import type { Role } from './auth';
import { parseStageDues } from './delivery';
import { type EventType, normalizeEventType, STAGE_DELIVERED, type YMD } from './types';

type Raw = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((r): r is Raw => typeof r === 'object' && r !== null) : []);
const role = (v: unknown): Role => (['owner', 'manager', 'crew', 'editor'].includes(s(v)) ? (s(v) as Role) : 'crew');

/* ---------- crew home: crew_assignments() ---------- */

export interface Assignment {
  studioId: string;
  studio: string;
  eventId: string;
  type: EventType;
  date: YMD;
  time: string;
  venue: string;
  client: string;
  city: string;
  /** Client phone, so the crew can coordinate on the day. */
  phone: string;
  done: boolean;
  /** Other crew on the same event. */
  crew: string[];
  shots: string[];
}

export function parseAssignments(v: unknown): Assignment[] {
  return rows(v)
    .map((r) => ({
      studioId: s(r.studio_id),
      studio: s(r.studio),
      eventId: s(r.event_id),
      type: (normalizeEventType(s(r.type)) ?? 'Wedding') as EventType,
      date: s(r.date),
      time: s(r.time),
      venue: s(r.venue),
      client: s(r.client),
      city: s(r.city),
      phone: s(r.client_phone ?? r.phone),
      done: r.done === true || r.done === 1,
      crew: Array.isArray(r.crew) ? r.crew.map(s).filter(Boolean) : [],
      shots: Array.isArray(r.shots) ? r.shots.map(s).filter(Boolean) : [],
    }))
    .filter((a) => a.eventId && a.date)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

/** Group by date for the list: [['2026-12-09', [...]], ...] */
export function byDate<T extends { date: YMD }>(list: T[]): [YMD, T[]][] {
  const m = new Map<YMD, T[]>();
  for (const a of list) m.set(a.date, [...(m.get(a.date) ?? []), a]);
  return [...m.entries()];
}

/* ---------- editor home: editor_deliveries() ---------- */

export interface Delivery {
  studioId: string;
  studio: string;
  bookingId: string;
  client: string;
  phone: string;
  city: string;
  stage: number;
  galleryLink: string;
  /** "Haldi 2026-12-09, Wedding 2026-12-10" */
  events: string;
  lastEvent: YMD;
  /** Phase 9b: due date per stage + delivery links. */
  stageDues: Record<string, YMD>;
  deliveryLinks: string;
}

export function parseDeliveries(v: unknown): Delivery[] {
  return rows(v)
    .map((r) => ({
      studioId: s(r.studio_id),
      studio: s(r.studio),
      bookingId: s(r.booking_id),
      client: s(r.client),
      phone: s(r.client_phone),
      city: s(r.city),
      stage: Math.max(0, Math.min(STAGE_DELIVERED, Number(r.stage) || 0)),
      galleryLink: s(r.gallery_link),
      events: s(r.events),
      lastEvent: s(r.last_event),
      stageDues: parseStageDues(r.stage_dues),
      deliveryLinks: s(r.delivery_links),
    }))
    .filter((d) => d.bookingId)
    .sort((a, b) => a.stage - b.stage || a.lastEvent.localeCompare(b.lastEvent));
}

/* ---------- team screen: studio_team(), invites ---------- */

export interface TeamMember {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  crewId: string | null;
  joinedAt: string;
}

export function parseTeam(v: unknown): TeamMember[] {
  return rows(v).map((r) => ({
    memberId: s(r.member_id),
    userId: s(r.user_id),
    name: s(r.full_name),
    email: s(r.email),
    role: role(r.role),
    crewId: r.crew_id ? s(r.crew_id) : null,
    joinedAt: s(r.joined_at),
  }));
}

export interface Invite {
  id: string;
  email: string;
  role: Role;
  crewId: string | null;
  expiresAt: string;
}

export function parseInvites(v: unknown): Invite[] {
  return rows(v).map((r) => ({
    id: s(r.id),
    email: s(r.email),
    role: role(r.role),
    crewId: r.crew_id ? s(r.crew_id) : null,
    expiresAt: s(r.expires_at),
  }));
}

/** "Expires in 6 days" / "Expired" (invites last 7 days; Resend gives 7 more). */
export function inviteState(expiresAt: string, now: Date): { expired: boolean; label: string } {
  const ms = Date.parse(expiresAt) - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return { expired: true, label: 'Expired: resend it' };
  const days = Math.ceil(ms / 86_400_000 - 0.01); // a fresh invite says 7 days, not 6
  const hours = Math.ceil(ms / 3_600_000);
  return { expired: false, label: ms >= 86_400_000 ? `Expires in ${days} day${days > 1 ? 's' : ''}` : `Expires in ${hours} hour${hours > 1 ? 's' : ''}` };
}

/** Roles an owner can give. Crew and editors must be linked to a crew row (what they see is "their" work). */
export const INVITE_ROLES: readonly Role[] = ['manager', 'crew', 'editor'];
export const needsCrew = (r: Role) => r === 'crew' || r === 'editor';

export const ROLE_HELP: Record<Role, string> = {
  owner: 'Everything, including team and payment settings.',
  manager: 'Everything except team, payment settings and deleting the studio.',
  crew: 'Only their own events: date, time, venue, client name and phone. No money.',
  editor: 'Only bookings they deliver: can update the delivery stage. No money.',
};

/* ---------- activity log ---------- */

export interface Activity {
  id: string;
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  at: string;
}

export function parseActivity(v: unknown): Activity[] {
  return rows(v).map((r) => ({
    id: s(r.id),
    userId: s(r.user_id),
    action: s(r.action),
    entity: s(r.entity),
    entityId: s(r.entity_id),
    summary: s(r.summary),
    at: s(r.created_at),
  }));
}

const ACTIONS: Record<string, string> = {
  booking_edited: 'edited a booking',
  booking_deleted: 'deleted a booking',
  marked_paid: 'marked paid',
  marked_unpaid: 'marked unpaid',
  payment_link_sent: 'sent a payment link',
  payment_received: 'payment received',
  event_done: 'marked an event done',
  event_not_done: 'marked an event not done',
  member_invited: 'invited',
  member_joined: 'joined the team',
  member_removed: 'removed a member',
  role_changed: 'changed a role',
};

export const activityText = (action: string) => ACTIONS[action] ?? action.replace(/_/g, ' ');
