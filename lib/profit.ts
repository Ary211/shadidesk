/**
 * Profit per booking (spec 12.5). Owner/manager only: crew/editor phones never have this data (RLS keeps
 * expenses, payouts, packages and milestones office-only) and the screens are office-only.
 *
 * Revenue = booking total. Costs = crew payouts + expenses (travel, album/lab, freelancer, rent, other).
 * "Expected" also counts what is still coming: crew assigned to the events at their rate (if more than paid
 * so far) and the package's album / other costs not yet entered as expenses.
 */
import { paidAmount } from './calc';
import type { Booking, Crew, Data, Package, WeddingEvent } from './types';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Crew cost planned for a booking: every assigned crew member on every event, at the event's rate or their usual rate. */
export function crewPlanned(events: readonly WeddingEvent[], crew: readonly Crew[], bookingId: string): number {
  const rate = new Map(crew.map((c) => [c.id, c.rate]));
  return sum(
    events
      .filter((e) => e.bookingId === bookingId)
      .flatMap((e) => e.crew.map((id) => e.rates?.[id] ?? rate.get(id) ?? 0)),
  );
}

export interface ProfitCard {
  revenue: number;
  received: number;
  /** Entered so far: expenses + crew payouts. */
  costsSoFar: number;
  /** Costs so far + what is still expected (assigned crew not paid yet, package album/other costs not entered). */
  expectedCost: number;
  expectedProfit: number;
  expectedPct: number;
  /** Profit % is below the studio's warning level. */
  low: boolean;
}

export function profitCard(data: Pick<Data, 'expenses' | 'payouts' | 'events' | 'crew' | 'packages' | 'milestones' | 'settings'>, b: Booking): ProfitCard {
  const exps = data.expenses.filter((x) => x.bookingId === b.id);
  const expenses = sum(exps.map((x) => x.amount));
  const payouts = sum(data.payouts.filter((x) => x.bookingId === b.id).map((x) => x.amount));
  const pkg = b.packageId ? (data.packages.find((p) => p.id === b.packageId) ?? null) : null;
  const album = sum(exps.filter((x) => x.category === 'Album/Lab').map((x) => x.amount));
  const other = sum(exps.filter((x) => x.category === 'Travel' || x.category === 'Other').map((x) => x.amount));
  const crewStill = Math.max(0, crewPlanned(data.events, data.crew, b.id) - payouts);
  const pkgStill = pkg ? Math.max(0, pkg.albumCost - album) + Math.max(0, pkg.otherCost - other) : 0;
  const costsSoFar = expenses + payouts;
  const expectedCost = costsSoFar + crewStill + pkgStill;
  const expectedProfit = b.total - expectedCost;
  const expectedPct = pctOf(expectedProfit, b.total);
  return {
    revenue: b.total,
    received: paidAmount(data.milestones.filter((m) => m.bookingId === b.id)),
    costsSoFar,
    expectedCost,
    expectedProfit,
    expectedPct,
    low: b.total > 0 && expectedPct < data.settings.profitWarnPct,
  };
}

/** Average usual crew rate (crew with a rate only); 0 if nobody has one. */
export function avgCrewRate(crew: readonly Crew[]): number {
  const rates = crew.map((c) => c.rate).filter((r) => r > 0);
  return rates.length ? Math.round(sum(rates) / rates.length) : 0;
}

export interface Estimate {
  cost: number;
  profit: number;
  pct: number;
  /** Lowest price for the target margin, rounded up to the next ₹1,000. */
  minPrice: number;
  /** Price is below minPrice. */
  belowTarget: boolean;
}

/** Before saving a quote/booking: events × crew per event × average rate + album + other. */
export function estimateProfit(p: {
  price: number;
  events: number;
  crewPerEvent: number;
  crewRate: number;
  albumCost: number;
  otherCost: number;
  targetPct: number;
}): Estimate {
  const cost = Math.max(0, p.events) * Math.max(0, p.crewPerEvent) * Math.max(0, p.crewRate) + Math.max(0, p.albumCost) + Math.max(0, p.otherCost);
  const profit = p.price - cost;
  const t = Math.min(90, Math.max(1, p.targetPct)) / 100;
  const minPrice = cost > 0 ? Math.ceil(cost / (1 - t) / 1000) * 1000 : 0;
  return { cost, profit, pct: pctOf(profit, p.price), minPrice, belowTarget: p.price < minPrice };
}

/** Estimate inputs from a package (or studio defaults when none) and the studio's crew. */
export function estimateFor(price: number, events: number, pkg: Package | null, crew: readonly Crew[], targetPct: number): Estimate {
  return estimateProfit({
    price,
    events,
    crewPerEvent: pkg?.crewCount ?? 2,
    crewRate: avgCrewRate(crew),
    albumCost: pkg?.albumCost ?? 0,
    otherCost: pkg?.otherCost ?? 0,
    targetPct,
  });
}

export interface ProfitRow {
  key: string;
  bookings: number;
  revenue: number;
  cost: number;
  profit: number;
  pct: number;
}

export type ProfitBy = 'month' | 'package' | 'source';

/** Expected profit grouped by month (of the first event, else booking date), package or lead source. Best first for package/source; months newest first. */
export function profitBy(data: Data, by: ProfitBy): ProfitRow[] {
  const firstEvent = new Map<string, string>();
  for (const e of data.events) if (!firstEvent.has(e.bookingId) || e.date < firstEvent.get(e.bookingId)!) firstEvent.set(e.bookingId, e.date);
  const leadOf = new Map(data.leads.filter((l) => l.convertedBookingId).map((l) => [l.convertedBookingId!, l]));
  const pkgName = new Map(data.packages.map((p) => [p.id, p.name]));
  const keyOf = (b: Booking): string => {
    if (by === 'month') return (firstEvent.get(b.id) ?? b.created).slice(0, 7);
    if (by === 'package') return (b.packageId && pkgName.get(b.packageId)) || 'No package';
    const src = leadOf.get(b.id)?.source ?? '';
    return src.replace(/\(.*$/, '').trim() || 'Direct (no lead)';
  };
  const rows = new Map<string, ProfitRow>();
  for (const b of data.bookings) {
    const p = profitCard(data, b);
    const k = keyOf(b);
    const r = rows.get(k) ?? { key: k, bookings: 0, revenue: 0, cost: 0, profit: 0, pct: 0 };
    r.bookings += 1;
    r.revenue += p.revenue;
    r.cost += p.expectedCost;
    r.profit += p.expectedProfit;
    rows.set(k, r);
  }
  const out = [...rows.values()].map((r) => ({ ...r, pct: pctOf(r.profit, r.revenue) }));
  return by === 'month' ? out.sort((a, b) => b.key.localeCompare(a.key)) : out.sort((a, b) => b.profit - a.profit);
}
