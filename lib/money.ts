/** Money is always whole rupees. */

/** 125000 -> '₹1,25,000'. Non-numbers show as ₹0. */
export function rs(n: number): string {
  const v = Number.isFinite(n) ? Math.round(n) : 0;
  return '₹' + v.toLocaleString('en-IN');
}

/**
 * User text -> whole rupees, or null if it is not a usable amount.
 * Accepts '1,25,000', '₹ 50000', '45000.6' (rounds). Rejects '', 'abc', negatives.
 */
export function parseAmount(text: string): number | null {
  const cleaned = String(text ?? '').replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const v = Math.round(Number(cleaned));
  return Number.isSafeInteger(v) ? v : null;
}

/** Amount that must be > 0 (totals, milestones, payouts). */
export function parsePositiveAmount(text: string): number | null {
  const v = parseAmount(text);
  return v !== null && v > 0 ? v : null;
}

/** Percentage helper that never divides by zero. One decimal like the prototype. */
export function pct(part: number, whole: number): number {
  if (!whole || whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}
