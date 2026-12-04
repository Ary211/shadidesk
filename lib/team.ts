/**
 * Team roles. The SERVER enforces them (supabase/schema.sql: a photographer can only call
 * my_assignments(), which returns their events without any money). This file only shapes what
 * that function returns for the screen.
 */
import { type EventType, normalizeEventType, type Role, type YMD } from './types';

export interface Permissions {
  money: boolean;
  allBookings: boolean;
  edit: boolean;
}

export function permissions(role: Role): Permissions {
  return role === 'owner' ? { money: true, allBookings: true, edit: true } : { money: false, allBookings: false, edit: false };
}

/** One row from my_assignments(): an event the photographer is on. */
export interface Assignment {
  eventId: string;
  type: EventType;
  date: YMD;
  time: string;
  venue: string;
  client: string;
  city: string;
  /** Client phone, so the photographer can coordinate on the day. */
  phone: string;
  /** Other crew on the same event. */
  crew: string[];
  shots: string[];
}

type Raw = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));

export function parseAssignments(rows: unknown): Assignment[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is Raw => typeof r === 'object' && r !== null)
    .map((r) => ({
      eventId: s(r.event_id),
      type: (normalizeEventType(s(r.type)) ?? 'Wedding') as EventType,
      date: s(r.date),
      time: s(r.time),
      venue: s(r.venue),
      client: s(r.client),
      city: s(r.city),
      phone: s(r.phone),
      crew: Array.isArray(r.crew) ? r.crew.map(s).filter(Boolean) : [],
      shots: Array.isArray(r.shots) ? r.shots.map(s).filter(Boolean) : [],
    }))
    .filter((a) => a.eventId && a.date)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

/** Group by date for the list: [['2026-12-09', [...]], ...] */
export function byDate(list: Assignment[]): [YMD, Assignment[]][] {
  const m = new Map<YMD, Assignment[]>();
  for (const a of list) m.set(a.date, [...(m.get(a.date) ?? []), a]);
  return [...m.entries()];
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
