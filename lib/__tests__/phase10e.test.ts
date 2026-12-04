import { makeBackup, parseBackup } from '../backup';
import { avgCrewRate, crewPlanned, estimateFor, estimateProfit, profitBy, profitCard } from '../profit';
import { buildSampleData } from '../sample';
import { PACKAGE_EXTRAS, SETTINGS_EXTRAS, type Data, type Package } from '../types';
import { booking, crew, data, ev, idGen, ms, TODAY } from './helpers';

const gold: Package = { id: 'p1', name: 'Gold', events: 'Wedding', deliverables: '', price: 300000, crewCount: 3, albumCost: 25000, otherCost: 10000 };

/** Hand-worked example (see the numbers in the test names). */
function example(): Data {
  const d = data({
    packages: [gold],
    crew: [crew({ id: 'ravi', rate: 8000 }), crew({ id: 'aman', rate: 10000 })],
    bookings: [booking({ id: 'b1', total: 300000, packageId: 'p1' }), booking({ id: 'b2', total: 100000, packageId: null })],
    events: [
      ev({ id: 'e1', bookingId: 'b1', date: '2027-03-10', crew: ['ravi', 'aman'], rates: { aman: 12000 } }),
      ev({ id: 'e2', bookingId: 'b1', date: '2027-03-11', crew: ['ravi'] }),
      ev({ id: 'e3', bookingId: 'b2', date: '2027-04-02', crew: ['aman'] }),
    ],
    milestones: [ms({ id: 'm1', bookingId: 'b1', amount: 90000, paid: true }), ms({ id: 'm2', bookingId: 'b1', amount: 210000 })],
    expenses: [
      { id: 'x1', bookingId: 'b1', category: 'Travel', amount: 6000, date: '2027-03-10', note: '' },
      { id: 'x2', bookingId: 'b1', category: 'Album/Lab', amount: 15000, date: '2027-04-01', note: '' },
      { id: 'x3', bookingId: null, category: 'Other', amount: 99999, date: '2027-04-01', note: 'Rent (not a booking cost)' },
      { id: 'x4', bookingId: 'b2', category: 'Freelancer', amount: 85000, date: '2027-04-02', note: '' },
    ],
    payouts: [{ id: 'po1', crewId: 'ravi', bookingId: 'b1', amount: 8000, date: '2027-03-12', eventId: 'e1', mode: 'UPI' }],
    leads: [
      { id: 'l1', name: 'A', phone: '', date: '2027-03-10', events: '', budget: 0, source: 'Instagram', stage: 2, convertedBookingId: 'b1', packageId: 'p1' },
    ],
  });
  return { ...d, settings: { ...d.settings, ...SETTINGS_EXTRAS } };
}

describe('profit per booking', () => {
  test('crew planned: 8,000 + 12,000 (event rate) + 8,000 = 28,000', () => {
    expect(crewPlanned(example().events, example().crew, 'b1')).toBe(28000);
  });
  test('booking card matches the hand calculation', () => {
    const p = profitCard(example(), example().bookings[0]!);
    // received 90,000 · so far: expenses 21,000 + payouts 8,000 = 29,000
    // still: crew 28,000 − 8,000 = 20,000 · album 25,000 − 15,000 = 10,000 · other 10,000 − 6,000 = 4,000
    // expected cost 29,000 + 20,000 + 14,000 = 63,000 → profit 2,37,000 = 79%
    expect(p).toEqual({ revenue: 300000, received: 90000, costsSoFar: 29000, expectedCost: 63000, expectedProfit: 237000, expectedPct: 79, low: false });
  });
  test('low profit warning below the studio limit', () => {
    const d = example();
    // b2: 1,00,000 − freelancer 85,000 − Aman 10,000 = 5,000 = 5% < 20%
    expect(profitCard(d, d.bookings[1]!)).toMatchObject({ expectedCost: 95000, expectedProfit: 5000, expectedPct: 5, low: true });
    expect(profitCard({ ...d, settings: { ...d.settings, profitWarnPct: 5 } }, d.bookings[1]!).low).toBe(false);
  });
  test('estimate before saving: 3 events × 2 crew × 9,000 + 25,000 + 10,000', () => {
    expect(avgCrewRate(example().crew)).toBe(9000);
    expect(avgCrewRate([crew({ rate: 0 })])).toBe(0);
    const e = estimateFor(200000, 3, { ...gold, crewCount: 2 }, example().crew, 35);
    expect(e).toEqual({ cost: 89000, profit: 111000, pct: 56, minPrice: 137000, belowTarget: false }); // 89,000 / 0.65 = 1,36,923 → 1,37,000
    expect(estimateFor(120000, 3, { ...gold, crewCount: 2 }, example().crew, 35)).toMatchObject({ pct: 26, belowTarget: true });
    expect(estimateProfit({ price: 50000, events: 1, crewPerEvent: 0, crewRate: 0, albumCost: 0, otherCost: 0, targetPct: 35 })).toEqual({
      cost: 0,
      profit: 50000,
      pct: 100,
      minPrice: 0,
      belowTarget: false,
    });
  });
  test('reports by month, package and lead source', () => {
    const d = example();
    expect(profitBy(d, 'month').map((r) => [r.key, r.profit])).toEqual([
      ['2027-04', 5000],
      ['2027-03', 237000],
    ]);
    expect(profitBy(d, 'package').map((r) => [r.key, r.bookings, r.revenue, r.cost, r.pct])).toEqual([
      ['Gold', 1, 300000, 63000, 79],
      ['No package', 1, 100000, 95000, 5],
    ]);
    expect(profitBy(d, 'source').map((r) => r.key)).toEqual(['Instagram', 'Direct (no lead)']);
  });
  test('backup keeps package costs and settings; old files get defaults', () => {
    const s = buildSampleData(TODAY, idGen('s'));
    const file = makeBackup({ ...s, packages: [gold], settings: { ...s.settings, profitWarnPct: 15, profitTargetPct: 40 } }, 'x');
    const r = parseBackup(JSON.stringify(file), TODAY, idGen('n'));
    if (!r.ok) throw new Error(r.error);
    expect(r.data.packages[0]).toMatchObject({ crewCount: 3, albumCost: 25000, otherCost: 10000 });
    expect(r.data.settings).toMatchObject({ profitWarnPct: 15, profitTargetPct: 40 });
    const old = JSON.parse(JSON.stringify(file));
    for (const k of ['crewCount', 'albumCost', 'otherCost']) delete old.data.packages[0][k];
    delete old.data.settings.profitWarnPct;
    delete old.data.settings.profitTargetPct;
    const r2 = parseBackup(JSON.stringify(old), TODAY, idGen('n'));
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.data.packages[0]).toMatchObject(PACKAGE_EXTRAS);
    expect(r2.data.settings).toMatchObject({ profitWarnPct: 20, profitTargetPct: 35 });
  });
});
