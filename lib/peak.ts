/**
 * Muhurat (peak date) pricing.
 *
 * Peak date = muhurat date, or a "demand day" (2+ of my own leads/bookings want it), or a date the city is
 * busy on (3+ studios, from the server). On a peak date you can charge more:
 *   peak date                      -> settings.markup % (default 15)
 *   peak date + 2 events that day  -> markup + 10 %   (this booking would be the 2nd)
 *   normal date                    -> 0 %
 * Shown to owner/manager only (crew and editors never see prices).
 */
import { isLiveLead } from './calc';
import { isDemandDay } from './muhurat';
import { isValidYMD } from './dates';
import type { Data, YMD } from './types';

export interface Peak {
  /** Is it in the muhurat list? */
  muh: boolean;
  /** My events already on that date. */
  ev: number;
  /** Crew not assigned to any event that date. */
  free: number;
  totalCrew: number;
  /** Open leads (not lost, not converted) asking for that date. */
  leads: number;
  /** 2+ of my own leads/bookings on that date. */
  demand: boolean;
  /** 3+ studios in my city busy that day (server count; never who). */
  cityDemand: boolean;
  /** Any of the above or muhurat. */
  isPeak: boolean;
  /** Suggested markup in %. */
  markup: number;
}

export function markupFor(isPeak: boolean, eventsThatDay: number, baseMarkup: number): number {
  if (!isPeak) return 0;
  const base = Math.max(0, Math.round(baseMarkup || 0));
  return base + (eventsThatDay > 0 ? 10 : 0);
}

export function peak(
  data: Pick<Data, 'events' | 'crew' | 'leads' | 'muhurat' | 'settings'>,
  date: YMD,
  cityBusy: ReadonlySet<YMD> = new Set(),
): Peak {
  const busy = new Set<string>();
  let ev = 0;
  for (const e of data.events) {
    if (e.date !== date) continue;
    ev++;
    e.crew.forEach((c) => busy.add(c));
  }
  const crewIds = new Set(data.crew.map((c) => c.id));
  const busyKnown = [...busy].filter((c) => crewIds.has(c)).length;
  const muh = data.muhurat.includes(date);
  const demand = isDemandDay(data, date);
  const cityDemand = cityBusy.has(date);
  const isPeak = muh || demand || cityDemand;
  return {
    muh,
    demand,
    cityDemand,
    isPeak,
    ev,
    free: Math.max(0, data.crew.length - busyKnown),
    totalCrew: data.crew.length,
    leads: data.leads.filter((l) => l.date === date && isLiveLead(l)).length,
    markup: markupFor(isPeak, ev, data.settings.markup),
  };
}

/** total × (1 + markup%), rounded to the nearest ₹500. */
export function suggestedPrice(total: number, markup: number): number {
  if (!(total > 0)) return 0;
  return Math.round((total * (1 + markup / 100)) / 500) * 500;
}

/** @deprecated studios no longer type muhurat dates (kept for old backups/tests). Parse a free-text list: comma / space / newline separated. Returns sorted unique valid dates + rejected bits. */
export function parseMuhuratInput(text: string): { dates: YMD[]; invalid: string[] } {
  const bits = String(text ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ok = new Set<YMD>();
  const invalid: string[] = [];
  for (const b of bits) {
    if (isValidYMD(b)) ok.add(b);
    else invalid.push(b);
  }
  return { dates: [...ok].sort(), invalid };
}
