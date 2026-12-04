/**
 * Muhurat dates without typing: Bayana's admins fill central dates per region once a year; a studio only
 * long-presses a calendar date to add or hide one for itself. Plus "demand days" from the studio's own
 * leads/bookings (works for any wedding custom, weekends too).
 */
import { isLiveLead } from './calc';
import { isValidYMD } from './dates';
import type { Data, YMD } from './types';

export const REGIONS = ['north', 'south', 'east', 'west'] as const;
export type Region = (typeof REGIONS)[number];
export const REGION_LABEL: Record<Region, string> = { north: 'North India', south: 'South India', east: 'East India', west: 'West India' };
export const isRegion = (r: unknown): r is Region => (REGIONS as readonly unknown[]).includes(r);

// Same lists as private.region_for_city() on the server.
const NORTH =
  /(chandigarh|mohali|panchkula|zirakpur|delhi|noida|gurgaon|gurugram|faridabad|ghaziabad|punjab|ludhiana|amritsar|jalandhar|patiala|bathinda|haryana|ambala|karnal|panipat|rohtak|hisar|himachal|shimla|kasauli|solan|manali|dharamshala|uttar pradesh|lucknow|kanpur|agra|varanasi|meerut|prayagraj|allahabad|rajasthan|jaipur|udaipur|jodhpur|ajmer|kota|bikaner|dehradun|jammu)/;
const SOUTH =
  /(hyderabad|secunderabad|telangana|warangal|andhra|vijayawada|visakhapatnam|vizag|tirupati|guntur|karnataka|bengaluru|bangalore|mysuru|mysore|mangaluru|mangalore|tamil nadu|chennai|coimbatore|madurai|trichy|kerala|kochi|cochin|thiruvananthapuram|trivandrum|kozhikode|calicut|thrissur)/;

/** 'north' / 'south' from the city, '' when we can't tell (then the studio picks in Settings). */
export function regionForCity(city: string): Region | '' {
  const c = city.toLowerCase();
  if (NORTH.test(c)) return 'north';
  if (SOUTH.test(c)) return 'south';
  return '';
}

export interface MuhuratOverride {
  date: YMD;
  action: 'add' | 'hide';
}

/** (base ∪ added) − hidden, sorted. */
export function effectiveMuhurat(base: readonly YMD[], overrides: readonly MuhuratOverride[]): YMD[] {
  const set = new Set(base);
  for (const o of overrides) {
    if (o.action === 'add') set.add(o.date);
    else set.delete(o.date);
  }
  return [...set].sort();
}

/**
 * Long-press on a date: what the toggle should do.
 *  - date has an override  -> remove the override (back to the central list)
 *  - date is muhurat       -> hide it for my studio
 *  - date is not muhurat   -> add it for my studio
 */
export function toggleOverride(date: YMD, base: readonly YMD[], overrides: readonly MuhuratOverride[]): MuhuratOverride | 'remove' {
  if (overrides.some((o) => o.date === date)) return 'remove';
  return base.includes(date) ? { date, action: 'hide' } : { date, action: 'add' };
}

/** How many of my own leads/bookings want this date (a booking counts once even with 2 events that day). */
export function demandCount(data: Pick<Data, 'events' | 'leads'>, date: YMD): number {
  const bookings = new Set(data.events.filter((e) => e.date === date).map((e) => e.bookingId));
  const leads = data.leads.filter((l) => l.date === date && isLiveLead(l)).length;
  return bookings.size + leads;
}

export const DEMAND_MIN = 2;
export const isDemandDay = (data: Pick<Data, 'events' | 'leads'>, date: YMD) => demandCount(data, date) >= DEMAND_MIN;

/* ---------- admin bulk paste: "2027-01-22,north[,source]" per line ---------- */

export interface AdminRow {
  date: YMD;
  region: Region;
  source: string;
}

export function parseAdminLines(text: string): { rows: AdminRow[]; errors: { line: number; text: string; reason: string }[] } {
  const rows: AdminRow[] = [];
  const errors: { line: number; text: string; reason: string }[] = [];
  const seen = new Set<string>();
  String(text ?? '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const [d = '', r = '', ...rest] = line.split(/\s*[,;\t]\s*/);
      const region = r.toLowerCase().trim();
      if (!isValidYMD(d.trim())) return errors.push({ line: i + 1, text: line, reason: 'Date must be YYYY-MM-DD' });
      if (!isRegion(region)) return errors.push({ line: i + 1, text: line, reason: 'Region must be north, south, east or west' });
      const key = d.trim() + '|' + region;
      if (seen.has(key)) return errors.push({ line: i + 1, text: line, reason: 'Repeated line' });
      seen.add(key);
      rows.push({ date: d.trim(), region, source: rest.join(', ').trim().slice(0, 120) });
    });
  rows.sort((a, b) => (a.date + a.region).localeCompare(b.date + b.region));
  return { rows, errors };
}
