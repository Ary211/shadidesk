/**
 * Muhurat (peak date) pricing.
 *
 * On a muhurat date everyone wants to get married and every photographer is busy,
 * so you can charge more:
 *   muhurat date            -> settings.markup %  (+10 more if you already have an event that day)
 *   normal date, 2+ events  -> +10 %
 *   otherwise               -> 0 %
 */
import { isLiveLead } from './calc';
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
  /** Suggested markup in %. */
  markup: number;
}

export function markupFor(isMuhurat: boolean, eventsThatDay: number, baseMarkup: number): number {
  const base = Math.max(0, Math.round(baseMarkup || 0));
  if (isMuhurat) return base + (eventsThatDay > 0 ? 10 : 0);
  return eventsThatDay >= 2 ? 10 : 0;
}

export function peak(data: Pick<Data, 'events' | 'crew' | 'leads' | 'muhurat' | 'settings'>, date: YMD): Peak {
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
  return {
    muh,
    ev,
    free: Math.max(0, data.crew.length - busyKnown),
    totalCrew: data.crew.length,
    leads: data.leads.filter((l) => l.date === date && isLiveLead(l)).length,
    markup: markupFor(muh, ev, data.settings.markup),
  };
}

/** total × (1 + markup%), rounded to the nearest ₹500. */
export function suggestedPrice(total: number, markup: number): number {
  if (!(total > 0)) return 0;
  return Math.round((total * (1 + markup / 100)) / 500) * 500;
}

/** Parse the Studio muhurat textarea: comma / space / newline separated. Returns sorted unique valid dates + rejected bits. */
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
