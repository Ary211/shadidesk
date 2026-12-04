/** Album lab orders: status + overdue alerts. Pure and tested. */
import { diffDays, isValidYMD } from './dates';
import type { Booking, Data, LabOrder, YMD } from './types';

export type LabStatus = 'received' | 'late' | 'soon' | 'waiting';

export function labStatus(o: LabOrder, today: YMD): LabStatus {
  if (o.received) return 'received';
  if (!o.expected) return 'waiting';
  const d = diffDays(o.expected, today);
  if (d < 0) return 'late';
  return d <= 3 ? 'soon' : 'waiting';
}

/** Orders past their expected date and not received yet, most late first. */
export function lateLabOrders(
  data: Pick<Data, 'labOrders' | 'bookings'>,
  today: YMD,
): { order: LabOrder; booking: Booking; days: number }[] {
  return data.labOrders
    .filter((o) => labStatus(o, today) === 'late')
    .flatMap((o) => {
      const booking = data.bookings.find((b) => b.id === o.bookingId);
      return booking ? [{ order: o, booking, days: diffDays(today, o.expected as YMD) }] : [];
    })
    .sort((a, b) => b.days - a.days);
}

export function validateLabOrder(i: { lab: string; item: string; sent: string; expected: string; received: string }) {
  const e: Partial<Record<'lab' | 'item' | 'sent' | 'expected' | 'received', string>> = {};
  if (!i.lab.trim()) e.lab = 'Lab ka naam daalo';
  if (!i.item.trim()) e.item = 'Kya bheja?';
  if (!isValidYMD(i.sent)) e.sent = 'Sahi date chuno';
  if (i.expected && !isValidYMD(i.expected)) e.expected = 'Sahi date chuno';
  else if (i.expected && i.expected < i.sent) e.expected = 'Bhejne se pehle nahi ho sakti';
  if (i.received && !isValidYMD(i.received)) e.received = 'Sahi date chuno';
  else if (i.received && i.received < i.sent) e.received = 'Bhejne se pehle nahi ho sakti';
  return e;
}
