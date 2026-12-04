import {
  baakiAmount,
  bookingStatus,
  clashEventIds,
  clashes,
  crewStats,
  firstEventDate,
  isDeliveryBlocked,
  lastEventDate,
  lockedAlbums,
  milestoneMismatch,
  milestoneStatus,
  newLeadsCount,
  paidAmount,
  season,
  stageAfterUnpay,
  upcomingEvents,
  wasooli,
} from '../calc';
import { booking, crew, data, ev, ms, TODAY } from './helpers';

describe('paid / baaki', () => {
  test('empty milestones', () => {
    expect(paidAmount([])).toBe(0);
    expect(baakiAmount(100000, [])).toBe(100000);
    expect(baakiAmount(0, [])).toBe(0);
  });

  test('counts only paid milestones', () => {
    const list = [ms({ amount: 30000, paid: true }), ms({ id: 'm2', amount: 70000 })];
    expect(paidAmount(list)).toBe(30000);
    expect(baakiAmount(100000, list)).toBe(70000);
  });

  test('overpaid never goes negative', () => {
    expect(baakiAmount(50000, [ms({ amount: 60000, paid: true })])).toBe(0);
  });

  test('milestoneMismatch', () => {
    expect(milestoneMismatch(100000, [ms({ amount: 30000 }), ms({ amount: 70000 })])).toBe(0);
    expect(milestoneMismatch(100000, [ms({ amount: 30000 })])).toBe(-70000);
    expect(milestoneMismatch(100000, [ms({ amount: 130000 })])).toBe(30000);
    expect(milestoneMismatch(0, [])).toBe(0);
  });
});

describe('milestoneStatus', () => {
  test('due today is NOT overdue', () => {
    expect(milestoneStatus(ms({ due: TODAY }), TODAY)).toBe('soon');
  });
  test('due yesterday is overdue', () => {
    expect(milestoneStatus(ms({ due: '2026-12-02' }), TODAY)).toBe('overdue');
  });
  test('7 days ahead is soon, 8 is later', () => {
    expect(milestoneStatus(ms({ due: '2026-12-10' }), TODAY)).toBe('soon');
    expect(milestoneStatus(ms({ due: '2026-12-11' }), TODAY)).toBe('later');
  });
  test('paid wins even if date passed', () => {
    expect(milestoneStatus(ms({ due: '2026-01-01', paid: true }), TODAY)).toBe('paid');
  });
  test('works across year boundary', () => {
    expect(milestoneStatus(ms({ due: '2027-01-02' }), '2026-12-30')).toBe('soon');
  });
});

describe('event dates', () => {
  test('first/last with fallback for no events', () => {
    expect(firstEventDate([], '2026-11-01')).toBe('2026-11-01');
    expect(lastEventDate([], '2026-11-01')).toBe('2026-11-01');
    const list = [ev({ date: '2026-12-10' }), ev({ date: '2026-12-05' }), ev({ date: '2026-12-20' })];
    expect(firstEventDate(list, 'x')).toBe('2026-12-05');
    expect(lastEventDate(list, 'x')).toBe('2026-12-20');
  });
});

describe('bookingStatus', () => {
  const b = booking({ total: 100000 });
  test('fully paid', () => {
    expect(bookingStatus(b, [ms({ amount: 100000, paid: true })], [], TODAY)).toEqual({ kind: 'paid' });
  });
  test('zero-total booking counts as paid', () => {
    expect(bookingStatus(booking({ total: 0 }), [], [], TODAY)).toEqual({ kind: 'paid' });
  });
  test('overdue beats stage', () => {
    expect(bookingStatus(b, [ms({ due: '2026-11-01' })], [ev({ date: '2026-11-01' })], TODAY)).toEqual({ kind: 'overdue' });
  });
  test('after last event shows delivery stage', () => {
    expect(bookingStatus(booking({ stage: 2 }), [ms({ due: '2026-12-20' })], [ev({ date: '2026-11-20' })], TODAY)).toEqual({
      kind: 'stage',
      stage: 2,
    });
  });
  test('event today is still upcoming', () => {
    expect(bookingStatus(b, [ms({ due: '2026-12-20' })], [ev({ date: TODAY })], TODAY)).toEqual({ kind: 'upcoming' });
  });
});

describe('delivery lock', () => {
  test('blocks Delivered only when locked and money due', () => {
    expect(isDeliveryBlocked(booking({ lock: true }), 100, 6)).toBe(true);
    expect(isDeliveryBlocked(booking({ lock: true }), 0, 6)).toBe(false);
    expect(isDeliveryBlocked(booking({ lock: false }), 100, 6)).toBe(false);
    expect(isDeliveryBlocked(booking({ lock: true }), 100, 5)).toBe(false);
  });
  test('undoing a payment on a locked delivered booking drops it to Album print', () => {
    expect(stageAfterUnpay(booking({ stage: 6, lock: true }), 500)).toBe(5);
    expect(stageAfterUnpay(booking({ stage: 6, lock: false }), 500)).toBe(6);
    expect(stageAfterUnpay(booking({ stage: 6, lock: true }), 0)).toBe(6);
    expect(stageAfterUnpay(booking({ stage: 2, lock: true }), 500)).toBe(2);
  });
  test('lockedAlbums', () => {
    const d = data({
      bookings: [
        booking({ id: 'a', stage: 5, lock: true }),
        booking({ id: 'b', stage: 5, lock: false }),
        booking({ id: 'c', stage: 5, lock: true, total: 1000 }),
        booking({ id: 'd', stage: 4, lock: true }),
      ],
      milestones: [ms({ bookingId: 'c', amount: 1000, paid: true })],
    });
    expect(lockedAlbums(d).map((x) => x.booking.id)).toEqual(['a']);
  });
});

describe('season', () => {
  test('empty data -> zeros, no NaN', () => {
    expect(season(data(), TODAY)).toEqual({
      total: 0,
      collected: 0,
      baaki: 0,
      overdue: 0,
      upcoming: 0,
      pctCollected: 0,
      pctUpcoming: 0,
      pctOverdue: 0,
    });
  });

  test('splits collected / upcoming / overdue', () => {
    const d = data({
      bookings: [booking({ id: 'b1', total: 100000 })],
      milestones: [
        ms({ id: 'm1', amount: 30000, paid: true, due: '2026-11-01' }),
        ms({ id: 'm2', amount: 40000, due: '2026-12-01' }), // overdue
        ms({ id: 'm3', amount: 30000, due: TODAY }), // due today: upcoming
      ],
    });
    const s = season(d, TODAY);
    expect(s).toMatchObject({ total: 100000, collected: 30000, baaki: 70000, overdue: 40000, upcoming: 30000 });
    expect(s.pctCollected + s.pctUpcoming + s.pctOverdue).toBe(100);
  });

  test('overpaid booking does not hide another booking dues', () => {
    const d = data({
      bookings: [booking({ id: 'x', total: 10000 }), booking({ id: 'y', total: 10000 })],
      milestones: [
        ms({ id: 'm1', bookingId: 'x', amount: 15000, paid: true }),
        ms({ id: 'm2', bookingId: 'y', amount: 10000, due: '2027-01-01' }),
      ],
    });
    expect(season(d, TODAY)).toMatchObject({ collected: 10000, baaki: 10000, upcoming: 10000 });
  });

  test('overdue capped at baaki when milestones exceed total', () => {
    const d = data({
      bookings: [booking({ id: 'b1', total: 10000 })],
      milestones: [ms({ amount: 50000, due: '2026-11-01' })],
    });
    expect(season(d, TODAY)).toMatchObject({ baaki: 10000, overdue: 10000, upcoming: 0, pctOverdue: 100 });
  });
});

describe('wasooli', () => {
  test('overdue + next 14 days, unpaid only, oldest first', () => {
    const d = data({
      bookings: [booking()],
      milestones: [
        ms({ id: 'late', due: '2026-11-20' }),
        ms({ id: 'today', due: TODAY }),
        ms({ id: 'd14', due: '2026-12-17' }),
        ms({ id: 'd15', due: '2026-12-18' }),
        ms({ id: 'paid', due: '2026-11-01', paid: true }),
      ],
    });
    expect(wasooli(d, TODAY).map((x) => x.milestone.id)).toEqual(['late', 'today', 'd14']);
  });
  test('orphan milestones (booking deleted) are skipped', () => {
    expect(wasooli(data({ milestones: [ms({ bookingId: 'gone' })] }), TODAY)).toEqual([]);
  });
});

describe('upcomingEvents', () => {
  test('today..+14 sorted by date and time', () => {
    const d = data({
      bookings: [booking()],
      events: [
        ev({ id: 'past', date: '2026-12-02' }),
        ev({ id: 'late', date: TODAY, time: '19:00' }),
        ev({ id: 'early', date: TODAY, time: '07:00' }),
        ev({ id: 'd14', date: '2026-12-17' }),
        ev({ id: 'd15', date: '2026-12-18' }),
      ],
    });
    expect(upcomingEvents(d, TODAY).map((x) => x.event.id)).toEqual(['early', 'late', 'd14']);
  });
});

describe('clashes', () => {
  test('same crew, same date, two events -> clash', () => {
    const d = data({
      bookings: [booking({ id: 'b1' }), booking({ id: 'b2' })],
      events: [
        ev({ id: 'e1', bookingId: 'b1', date: '2026-12-11', crew: ['c1', 'c2'] }),
        ev({ id: 'e2', bookingId: 'b2', date: '2026-12-11', crew: ['c1'] }),
        ev({ id: 'e3', bookingId: 'b2', date: '2026-12-12', crew: ['c2'] }),
      ],
    });
    const cl = clashes(d, TODAY);
    expect(cl).toHaveLength(1);
    expect(cl[0]).toMatchObject({ date: '2026-12-11', crewId: 'c1' });
    expect([...clashEventIds(cl)].sort()).toEqual(['e1', 'e2']);
  });
  test('past clashes are ignored, today counts', () => {
    const mk = (date: string) =>
      data({
        bookings: [booking()],
        events: [ev({ id: 'a', date, crew: ['c1'] }), ev({ id: 'b', date, crew: ['c1'] })],
      });
    expect(clashes(mk('2026-12-02'), TODAY)).toHaveLength(0);
    expect(clashes(mk(TODAY), TODAY)).toHaveLength(1);
  });
  test('duplicate crew id inside one event is not a clash', () => {
    const d = data({ bookings: [booking()], events: [ev({ crew: ['c1', 'c1'] })] });
    expect(clashes(d, TODAY)).toHaveLength(0);
  });
  test('empty data', () => {
    expect(clashes(data(), TODAY)).toEqual([]);
  });
});

describe('crewStats', () => {
  const c = crew({ id: 'c1', rate: 5000 });
  test('event today counts as done; earned = done × rate; due never negative', () => {
    const events = [
      ev({ id: '1', date: '2026-11-01', crew: ['c1'] }),
      ev({ id: '2', date: TODAY, crew: ['c1'] }),
      ev({ id: '3', date: '2026-12-20', crew: ['c1'] }),
      ev({ id: '4', date: '2026-11-01', crew: ['c2'] }),
    ];
    const payouts = [{ id: 'p', crewId: 'c1', bookingId: null, amount: 4000, date: TODAY, eventId: null, mode: '' as const }];
    expect(crewStats(c, events, payouts, TODAY)).toEqual({ done: 2, upcoming: 1, earned: 10000, paid: 4000, due: 6000 });
    const over = [{ id: 'p', crewId: 'c1', bookingId: null, amount: 99999, date: TODAY, eventId: null, mode: '' as const }];
    expect(crewStats(c, events, over, TODAY).due).toBe(0);
  });
  test('no events', () => {
    expect(crewStats(c, [], [], TODAY)).toEqual({ done: 0, upcoming: 0, earned: 0, paid: 0, due: 0 });
  });
});

describe('leads', () => {
  test('newLeadsCount ignores pakka, lost and converted', () => {
    const base = { phone: '', date: TODAY, events: '', budget: 0, source: '', convertedBookingId: null, packageId: null };
    expect(
      newLeadsCount([
        { ...base, id: '1', name: 'a', stage: 0 },
        { ...base, id: '2', name: 'b', stage: 1 },
        { ...base, id: '3', name: 'c', stage: 2 },
        { ...base, id: '4', name: 'd', stage: 3 },
        { ...base, id: '5', name: 'e', stage: 0, convertedBookingId: 'b9' },
      ]),
    ).toBe(2);
  });
});
