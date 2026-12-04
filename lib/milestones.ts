import { addDays } from './dates';
import { type IdGen, type Milestone, type SplitKey, type YMD, SPLITS } from './types';

/**
 * Auto payment schedule for a new booking.
 *  - first part (advance): due today
 *  - middle parts: 7 days before the first event
 *  - last part: 30 days after the last event
 *  - every part is rounded to whole rupees; the LAST part absorbs the rounding so the sum is exactly `total`.
 * With the '100' split there is one part, "Poori payment", due today.
 */
export function makeMilestones(
  total: number,
  split: SplitKey,
  firstEvent: YMD,
  lastEvent: YMD,
  today: YMD,
  bookingId: string,
  newId: IdGen,
): Milestone[] {
  const parts: readonly number[] = SPLITS[split] ?? SPLITS['100'];
  const n = parts.length;
  let used = 0;
  return parts.map((p, i) => {
    const isLast = i === n - 1;
    const amount = isLast ? total - used : Math.round((total * p) / 100);
    used += amount;
    const label = n === 1 ? 'Full payment' : i === 0 ? `Advance (${p}%)` : isLast ? `On delivery (${p}%)` : `Before wedding (${p}%)`;
    const due = i === 0 ? today : isLast ? addDays(lastEvent, 30) : addDays(firstEvent, -7);
    return { id: newId(), bookingId, label, amount, due, paid: false, paidOn: '', mode: '', receiptNo: '' };
  });
}
