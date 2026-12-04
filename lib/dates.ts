/**
 * Local-date helpers. Every date in the app is a local 'YYYY-MM-DD' string.
 * We never use toISOString() for dates: in India (UTC+5:30) it gives *yesterday's*
 * date for anything before 5:30 am, which would silently shift due dates.
 */
import { addDays as dfAddDays, differenceInCalendarDays, format } from 'date-fns';
import type { YMD } from './types';

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Date -> 'YYYY-MM-DD' using the phone's local calendar. */
export function toYMD(d: Date): YMD {
  return format(d, 'yyyy-MM-dd');
}

/** 'YYYY-MM-DD' -> local Date at midnight. Assumes a valid string; use isValidYMD first for user input. */
export function parseYMD(s: YMD): Date {
  const m = YMD_RE.exec(s);
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** True only for real calendar dates: '2027-02-30' is false. */
export function isValidYMD(s: unknown): s is YMD {
  if (typeof s !== 'string' || !YMD_RE.test(s)) return false;
  const d = parseYMD(s);
  return !Number.isNaN(d.getTime()) && toYMD(d) === s;
}

export function todayYMD(now: Date = new Date()): YMD {
  return toYMD(now);
}

export function addDays(s: YMD, n: number): YMD {
  return toYMD(dfAddDays(parseYMD(s), n));
}

/** a - b in whole calendar days (DST-safe). diffDays('2026-12-10','2026-12-03') = 7 */
export function diffDays(a: YMD, b: YMD): number {
  return differenceInCalendarDays(parseYMD(a), parseYMD(b));
}

/** '2026-12-03' -> '3 Dec' */
export function fmtShort(s: YMD | ''): string {
  if (!s || !isValidYMD(s)) return '';
  return format(parseYMD(s), 'd MMM');
}

/** '2026-12-03' -> '3 Dec 2026' (receipts, invoices and other documents) */
export function fmtDoc(s: YMD | ''): string {
  if (!s || !isValidYMD(s)) return '';
  return format(parseYMD(s), 'd MMM yyyy');
}

/** '2026-12-03' -> 'Thu' */
export function fmtWeekday(s: YMD): string {
  if (!isValidYMD(s)) return '';
  return format(parseYMD(s), 'EEE');
}

/** '2026-12-03' -> 'Thursday, 3 December 2026' */
export function fmtLong(s: YMD): string {
  if (!isValidYMD(s)) return '';
  return format(parseYMD(s), 'EEEE, d MMMM yyyy');
}

/** (2026, 11) -> 'December 2026'. month is 0-based. */
export function fmtMonth(year: number, month: number): string {
  return format(new Date(year, month, 1), 'MMMM yyyy');
}

export const WEEKDAYS_HI = ['Som', 'Mangal', 'Budh', 'Guru', 'Shukra', 'Shani', 'Ravi'] as const;

/**
 * 42 cells (6 weeks) for a Monday-first month grid. month is 0-based.
 * Each cell: date string, day number, and whether it belongs to the shown month.
 */
export function monthGrid(year: number, month: number): { date: YMD; day: number; inMonth: boolean }[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const start = dfAddDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = dfAddDays(start, i);
    return { date: toYMD(d), day: d.getDate(), inMonth: d.getMonth() === month };
  });
}
