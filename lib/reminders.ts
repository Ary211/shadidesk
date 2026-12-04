/**
 * Phone reminders (local notifications): what to remind, when. Pure and tested; services/notifications.ts
 * schedules the result. Times are the phone's local time (India).
 *
 *  - Payment due: 9:30 am on the due date. Already overdue: once, at the next 9:30 am.
 *  - Event tomorrow (crew/editor phones, from their own assignments): 7 pm the evening before.
 *  - Delivery stage late: 10 am the day after the stage's due date. Already late: once, at the next 10 am.
 * Each carries a WhatsApp link (one tap opens the chat with the message ready) or a screen to open.
 */
import { addDays, fmtShort, isValidYMD, toYMD } from './dates';
import { reminderText } from './builders';
import { stageDue } from './delivery';
import { rs } from './money';
import { dueOf } from './payments';
import type { Assignment, Delivery } from './team';
import { type Data, STAGE_DELIVERED, STAGES, type YMD } from './types';
import { firstName, waLink } from './whatsapp';

export const MAX_REMINDERS = 40;
/** Overdue payments older than this are not pushed again (the Home screen still lists them). */
const OVERDUE_DAYS = 60;
const AHEAD_DAYS = 30;

export interface Planned {
  /** Stable key, so rescheduling never doubles a reminder. */
  key: string;
  at: Date;
  title: string;
  body: string;
  /** wa.me link opened when the notification is tapped. */
  url?: string;
  /** Or an app screen. */
  route?: string;
}

export const at = (d: YMD, h: number, m = 0): Date => {
  const [y, mo, da] = d.split('-').map(Number) as [number, number, number];
  return new Date(y, mo - 1, da, h, m, 0, 0);
};

/** Today at h:m if still ahead, else tomorrow at h:m. */
export const nextSlot = (now: Date, h: number, m = 0): Date => {
  const t = at(toYMD(now), h, m);
  return t > now ? t : at(addDays(toYMD(now), 1), h, m);
};

export interface ReminderInput {
  now: Date;
  /** Owner/manager phone (or a phone without login): the studio's data. */
  office?: Data | null;
  /** Crew/editor phone: their own events and deliveries (from the server; no money). */
  assignments?: readonly Assignment[];
  deliveries?: readonly Delivery[];
  studio?: string;
  /** Wasooli Autopilot is on for this studio (Pro, cloud): bookings with autopilot get server reminders, not local ones. */
  autopilot?: boolean;
}

export function planReminders(i: ReminderInput): Planned[] {
  const out: Planned[] = [];
  const today = toYMD(i.now);
  const d = i.office;
  if (d) {
    const byId = new Map(d.bookings.map((b) => [b.id, b]));
    for (const m of d.milestones) {
      const b = byId.get(m.bookingId);
      const left = dueOf(m);
      if (!b || m.paid || left <= 0 || !isValidYMD(m.due)) continue;
      if (i.autopilot && b.autopilot) continue;
      if (m.due > addDays(today, AHEAD_DAYS) || m.due < addDays(today, -OVERDUE_DAYS)) continue;
      const slot = at(m.due, 9, 30);
      const overdue = slot <= i.now;
      out.push({
        key: `pay:${m.id}`,
        at: overdue ? nextSlot(i.now, 9, 30) : slot,
        title: overdue ? `Payment overdue: ${firstName(b.client)}` : `Payment due today: ${firstName(b.client)}`,
        body: `${rs(left)} (${m.label}). Tap to send the reminder on WhatsApp.`,
        url: waLink(b.phone, reminderText(d.settings, b, m)),
      });
    }
    const last = new Map<string, YMD>();
    for (const e of d.events) if (!last.has(e.bookingId) || e.date > last.get(e.bookingId)!) last.set(e.bookingId, e.date);
    for (const b of d.bookings) {
      const le = last.get(b.id);
      if (!le || b.stage >= STAGE_DELIVERED) continue;
      out.push(...lateDelivery(i.now, b.id, b.client, b.stage, le, stageDue(b, le, b.stage + 1), `/booking/${b.id}`));
    }
  }
  for (const a of i.assignments ?? []) {
    if (a.date <= today || a.done) continue;
    const slot = at(addDays(a.date, -1), 19, 0);
    if (slot <= i.now) continue;
    out.push({
      key: `ev:${a.eventId}`,
      at: slot,
      title: `Kal shoot: ${a.type}${a.time ? ' · ' + a.time : ''}`,
      body: `${a.client}${a.venue ? ' · ' + a.venue : ''}${a.city ? ', ' + a.city : ''}. Tap to message the client.`,
      url: a.phone
        ? waLink(a.phone, `Namaste ${firstName(a.client)} ji, main ${a.studio || i.studio || 'studio'} se. Kal ${a.type} ke liye time aur venue confirm kar dijiye 🙏`)
        : undefined,
      route: a.phone ? undefined : '/my-work',
    });
  }
  for (const x of i.deliveries ?? []) {
    if (!x.lastEvent || x.stage >= STAGE_DELIVERED) continue;
    out.push(...lateDelivery(i.now, x.bookingId, x.client, x.stage, x.lastEvent, stageDue(x, x.lastEvent, x.stage + 1), '/my-work'));
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.key.localeCompare(b.key)).slice(0, MAX_REMINDERS);
}

function lateDelivery(now: Date, id: string, client: string, stage: number, lastEvent: YMD, due: YMD, route: string): Planned[] {
  const today = toYMD(now);
  if (lastEvent >= today && due >= today) return []; // shoot not over yet
  if (due > addDays(today, AHEAD_DAYS) || due < addDays(today, -OVERDUE_DAYS)) return [];
  const slot = at(addDays(due, 1), 10, 0);
  return [
    {
      key: `dl:${id}`,
      at: slot > now ? slot : nextSlot(now, 10, 0),
      title: `Delivery late: ${firstName(client)}`,
      body: `"${STAGES[stage + 1]}" was due ${fmtShort(due)}. Tap to update the stage.`,
      route,
    },
  ];
}
