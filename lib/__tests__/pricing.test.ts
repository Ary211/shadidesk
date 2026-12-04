import { clashes, lockedAlbums, season, wasooli } from '../calc';
import { makeMilestones } from '../milestones';
import { markupFor, parseMuhuratInput, peak, suggestedPrice } from '../peak';
import { buildSampleData, DEFAULT_MUHURAT } from '../sample';
import { SPLIT_KEYS } from '../types';
import { crew, data, ev, idGen, TODAY } from './helpers';

describe('makeMilestones', () => {
  test('30-40-30 dates and labels', () => {
    const m = makeMilestones(320000, '30-40-30', '2027-01-20', '2027-01-22', TODAY, 'b1', idGen());
    expect(m.map((x) => [x.label, x.amount, x.due])).toEqual([
      ['Advance (30%)', 96000, TODAY],
      ['Before wedding (40%)', 128000, '2027-01-13'],
      ['On delivery (30%)', 96000, '2027-02-21'],
    ]);
    expect(m.every((x) => !x.paid && x.bookingId === 'b1')).toBe(true);
  });

  test('last milestone absorbs rounding so the sum is exact', () => {
    for (const split of SPLIT_KEYS) {
      for (const total of [1, 2, 99, 100001, 123457, 999999]) {
        const m = makeMilestones(total, split, '2027-01-20', '2027-01-20', TODAY, 'b', idGen());
        expect(m.reduce((a, x) => a + x.amount, 0)).toBe(total);
        expect(m.every((x) => Number.isInteger(x.amount))).toBe(true);
      }
    }
    const m = makeMilestones(100001, '30-40-30', '2027-01-20', '2027-01-20', TODAY, 'b', idGen());
    expect(m.map((x) => x.amount)).toEqual([30000, 40000, 30001]);
  });

  test('100 split = one "Full payment" due today', () => {
    const m = makeMilestones(50000, '100', '2027-01-20', '2027-01-20', TODAY, 'b', idGen());
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ label: 'Full payment', amount: 50000, due: TODAY });
  });

  test('50-50: advance today, last 30 days after last event', () => {
    const m = makeMilestones(45000, '50-50', '2026-12-06', '2026-12-06', TODAY, 'b', idGen());
    expect(m.map((x) => [x.label, x.amount, x.due])).toEqual([
      ['Advance (50%)', 22500, TODAY],
      ['On delivery (50%)', 22500, '2027-01-05'],
    ]);
  });

  test('ids are unique', () => {
    const m = makeMilestones(1000, '25-50-25', '2027-01-20', '2027-01-20', TODAY, 'b', idGen());
    expect(new Set(m.map((x) => x.id)).size).toBe(3);
  });
});

describe('markup', () => {
  test('rules', () => {
    expect(markupFor(true, 0, 20)).toBe(20);
    expect(markupFor(true, 1, 20)).toBe(30);
    expect(markupFor(true, 3, 20)).toBe(30);
    expect(markupFor(false, 0, 20)).toBe(0);
    expect(markupFor(false, 1, 20)).toBe(0);
    expect(markupFor(false, 2, 20)).toBe(0); // not a peak date: no markup
    expect(markupFor(true, 0, 0)).toBe(0);
    expect(markupFor(true, 0, NaN)).toBe(0);
  });

  test('suggestedPrice rounds to nearest 500', () => {
    expect(suggestedPrice(150000, 20)).toBe(180000);
    expect(suggestedPrice(123456, 20)).toBe(148000); // 148147.2 -> 148000
    expect(suggestedPrice(100000, 0)).toBe(100000);
    expect(suggestedPrice(1250, 0)).toBe(1500); // .5 rounds up
    expect(suggestedPrice(0, 20)).toBe(0);
    expect(suggestedPrice(NaN, 20)).toBe(0);
  });
});

describe('peak', () => {
  const D = '2027-01-15';
  const base = () =>
    data({
      crew: [crew({ id: 'c1' }), crew({ id: 'c2' }), crew({ id: 'c3' })],
      muhurat: [D],
    });

  test('muhurat date, no events', () => {
    expect(peak(base(), D)).toEqual({ muh: true, demand: false, cityDemand: false, isPeak: true, ev: 0, free: 3, totalCrew: 3, leads: 0, markup: 15 }); // new studios: 15%
  });

  test('muhurat date with an event: +10, busy crew counted once', () => {
    const d = { ...base(), events: [ev({ date: D, crew: ['c1', 'c2'] }), ev({ id: 'e2', date: D, crew: ['c1'] })] };
    expect(peak(d, D)).toMatchObject({ ev: 2, free: 1, markup: 25 });
  });

  test('demand day: 2 different bookings that day make it a peak date (+10 for the extra event)', () => {
    const d = { ...base(), events: [ev({ date: '2027-01-16' }), ev({ id: 'e2', bookingId: 'b2', date: '2027-01-16' })] };
    expect(peak(d, '2027-01-16')).toMatchObject({ muh: false, demand: true, isPeak: true, ev: 2, markup: 25 });
  });

  test('one booking with 2 events that day is not a demand day', () => {
    const d = { ...base(), events: [ev({ date: '2027-01-16' }), ev({ id: 'e2', date: '2027-01-16' })] };
    expect(peak(d, '2027-01-16')).toMatchObject({ demand: false, isPeak: false, markup: 0 });
  });

  test('city demand from the server makes a peak date', () => {
    expect(peak(base(), '2027-01-17', new Set(['2027-01-17']))).toMatchObject({ cityDemand: true, isPeak: true, markup: 15 });
    expect(peak(base(), '2027-01-17')).toMatchObject({ isPeak: false, markup: 0 });
  });

  test('crew ids of deleted crew do not reduce free count', () => {
    const d = { ...base(), events: [ev({ date: D, crew: ['ghost'] })] };
    expect(peak(d, D).free).toBe(3);
  });

  test('counts only live leads for that date', () => {
    const l = { phone: '', events: '', budget: 0, source: '', convertedBookingId: null, packageId: null };
    const d = {
      ...base(),
      leads: [
        { ...l, id: '1', name: 'a', date: D, stage: 0 },
        { ...l, id: '2', name: 'b', date: D, stage: 3 },
        { ...l, id: '3', name: 'c', date: D, stage: 2, convertedBookingId: 'x' },
        { ...l, id: '4', name: 'd', date: '2027-01-16', stage: 0 },
      ],
    };
    expect(peak(d, D).leads).toBe(1);
  });

  test('empty data', () => {
    expect(peak(data({ muhurat: [] }), D)).toEqual({ muh: false, demand: false, cityDemand: false, isPeak: false, ev: 0, free: 0, totalCrew: 0, leads: 0, markup: 0 });
  });
});

describe('parseMuhuratInput', () => {
  test('comma, newline and spaces; dedupes and sorts; reports bad ones', () => {
    expect(parseMuhuratInput('2027-01-20, 2027-01-15\n2027-01-15  2027-02-30,hello,')).toEqual({
      dates: ['2027-01-15', '2027-01-20'],
      invalid: ['2027-02-30', 'hello'],
    });
  });
  test('empty', () => {
    expect(parseMuhuratInput('')).toEqual({ dates: [], invalid: [] });
  });
  test('default list is all valid and sorted', () => {
    const r = parseMuhuratInput(DEFAULT_MUHURAT.join(', '));
    expect(r.invalid).toEqual([]);
    expect(r.dates).toEqual(DEFAULT_MUHURAT);
  });
});

describe('sample data (today = 3 Dec 2026)', () => {
  const s = buildSampleData(TODAY, idGen('s'));

  test('shape', () => {
    expect(s.bookings).toHaveLength(6);
    expect(s.events).toHaveLength(12);
    expect(s.milestones).toHaveLength(17);
    expect(s.crew).toHaveLength(5);
    expect(s.leads).toHaveLength(5);
    expect(s.payouts.reduce((a, p) => a + p.amount, 0)).toBe(18000);
    expect(s.settings.isSample).toBe(true);
  });

  test('every booking milestones add up to its total', () => {
    for (const b of s.bookings) {
      const sum = s.milestones.filter((m) => m.bookingId === b.id).reduce((a, m) => a + m.amount, 0);
      expect(sum).toBe(b.total);
    }
  });

  test('shows the demo situations: a clash, overdue money, a locked album', () => {
    const cl = clashes(s, TODAY);
    expect(cl).toHaveLength(1); // Rohit at Mehra + Sandhu shaadi on day +8
    expect(cl[0]!.crewId).toBe(s.crew[0]!.id);
    expect(season(s, TODAY).overdue).toBe(55500 + 56000);
    // Bansal is at Album print but fully paid -> no lock warning
    expect(lockedAlbums(s)).toHaveLength(0);
    expect(wasooli(s, TODAY).length).toBeGreaterThan(0);
  });

  test('lead dates snap to the next muhurat date', () => {
    expect(s.leads[0]!.date).toBe('2027-01-15'); // today+40 = 12 Jan -> 15 Jan
  });

  test('all ids unique', () => {
    const ids = [s.bookings, s.events, s.milestones, s.crew, s.leads, s.payouts].flat().map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
