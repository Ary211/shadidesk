import { parseBackup, makeBackup } from '../backup';
import { acceptanceProof, deviceLabel, quoteTermsText } from '../contract';
import { checkLinks, lateDeliveries, parseStageDues, stageDue, stageDueList } from '../delivery';
import { checkPayout, crewLedger, earningTotals, parseEarnings, payoutsDue } from '../payouts';
import { at, nextSlot, planReminders } from '../reminders';
import { monthly } from '../reports';
import { buildSampleData } from '../sample';
import type { CrewPayout, Expense } from '../types';
import { booking, crew, data, ev, idGen, ms, TODAY } from './helpers';

const pay = (p: Partial<CrewPayout>): CrewPayout => ({
  id: 'p',
  crewId: 'c1',
  bookingId: null,
  amount: 1000,
  date: TODAY,
  eventId: null,
  mode: '',
  ...p,
});

describe('delivery', () => {
  test('stage dues: stored dates win, others are days after the last event', () => {
    expect(parseStageDues('{"3":"2027-01-10","9":"2027-01-01","2":"junk","0":"2027-01-01"}')).toEqual({ '3': '2027-01-10' });
    expect(parseStageDues('not json')).toEqual({});
    const b = booking({ stageDues: { '3': '2027-01-10' } });
    expect(stageDue(b, '2026-12-01', 1)).toBe('2026-12-03');
    expect(stageDue(b, '2026-12-01', 3)).toBe('2027-01-10');
    expect(stageDueList(b, '2026-12-01')).toEqual(['2026-12-01', '2026-12-03', '2026-12-11', '2027-01-10', '2027-01-10', '2027-01-20', '2027-01-30']);
  });

  test('late = next stage past due, shoot over, not delivered', () => {
    const d = data({
      bookings: [
        booking({ id: 'late', stage: 0, client: 'A' }), // data backup due 2 days after 2026-11-20
        booking({ id: 'ok', stage: 3, client: 'B' }), // album design due 40 days after -> 2026-12-30
        booking({ id: 'done', stage: 6, client: 'C' }),
        booking({ id: 'future', stage: 0, client: 'D' }),
      ],
      events: [
        ev({ id: 'e1', bookingId: 'late', date: '2026-11-20' }),
        ev({ id: 'e2', bookingId: 'ok', date: '2026-11-20' }),
        ev({ id: 'e3', bookingId: 'done', date: '2026-10-01' }),
        ev({ id: 'e4', bookingId: 'future', date: '2026-12-20' }),
      ],
    });
    const l = lateDeliveries(d, TODAY);
    expect(l.map((x) => [x.booking.id, x.next, x.due, x.daysLate])).toEqual([['late', 1, '2026-11-22', 11]]);
  });

  test('links: one per line, https only, at most 10', () => {
    expect(checkLinks(' https://drive.google.com/a \n\nhttps://we.tl/x ')).toEqual({
      links: ['https://drive.google.com/a', 'https://we.tl/x'],
      error: null,
    });
    expect(checkLinks('drive.google.com/a').error).toMatch(/https/);
    expect(checkLinks('javascript:alert(1)').error).toMatch(/https/);
    expect(checkLinks(Array.from({ length: 11 }, (_, i) => `https://x.in/${i}`).join('\n')).error).toMatch(/10/);
  });
});

describe('crew payouts per event', () => {
  const c = crew({ rate: 5000 });
  const events = [
    ev({ id: 'e1', bookingId: 'b1', date: '2026-11-20', crew: ['c1'], rates: { c1: 8000 } }), // agreed rate
    ev({ id: 'e2', bookingId: 'b1', date: '2026-11-21', crew: ['c1'] }),
    ev({ id: 'e3', bookingId: 'b2', date: '2026-12-20', crew: ['c1'] }), // upcoming: not earned yet
    ev({ id: 'e4', bookingId: 'b2', date: '2026-11-21', crew: ['c2'] }), // someone else
  ];

  test('agreed rate, paid per event, general payouts, balance', () => {
    const l = crewLedger(c, data({ events, bookings: [booking()], payouts: [pay({ eventId: 'e1', amount: 8000 }), pay({ id: 'q', amount: 1000 })] }), TODAY);
    expect(l.earned).toBe(13000);
    expect(l.upcoming).toBe(5000);
    expect(l.paid).toBe(9000);
    expect(l.general).toBe(1000);
    expect(l.balance).toBe(4000);
    const e1 = l.rows.find((r) => r.event.id === 'e1')!;
    expect([e1.rate, e1.paid, e1.balance]).toEqual([8000, 8000, 0]);
    const e2 = l.rows.find((r) => r.event.id === 'e2')!;
    expect([e2.rate, e2.paid, e2.balance, e2.due]).toEqual([5000, 0, 5000, true]);
    expect(l.rows.find((r) => r.event.id === 'e3')!.due).toBe(false);
  });

  test('kisko kitna dena hai: only people with a balance, biggest first', () => {
    const d = data({ crew: [c, crew({ id: 'c2', name: 'Aman', rate: 3000 }), crew({ id: 'c3', name: 'Zero' })], events, payouts: [] });
    expect(payoutsDue(d, TODAY).map((x) => [x.crew.id, x.balance])).toEqual([
      ['c1', 13000],
      ['c2', 3000],
    ]);
  });

  test('payout amount checks', () => {
    expect(checkPayout(null)).toBeTruthy();
    expect(checkPayout(0)).toBeTruthy();
    expect(checkPayout(10.5)).toBeTruthy();
    expect(checkPayout(20_000_000)).toBeTruthy();
    expect(checkPayout(5000)).toBeNull();
  });

  test("crew's own earnings from the server: totals, junk dropped", () => {
    const rows = parseEarnings([
      { studio_id: 's', studio: 'S', event_id: 'e1', type: 'Wedding', date: '2026-11-20', client: 'A', rate: '8000', paid: 3000 },
      { studio_id: 's', studio: 'S', event_id: 'e2', type: 'Haldi', date: '2026-12-20', client: 'A', rate: 5000, paid: 0 },
      { studio_id: 's', studio: 'S', event_id: null, type: 'Other payouts', date: '2026-11-25', client: '', rate: 0, paid: 1000 },
      null,
      'x',
    ]);
    expect(rows).toHaveLength(3);
    expect(earningTotals(rows, TODAY)).toEqual({ earned: 8000, paid: 4000, balance: 4000, upcoming: 5000 });
    expect(JSON.stringify(rows)).not.toMatch(/total|amount/);
  });
});

describe('reports: pending and general expenses', () => {
  test('pending = unpaid part of payments due that month; general expenses counted in the month', () => {
    const exp = (p: Partial<Expense>): Expense => ({ id: 'x', bookingId: 'b1', category: 'Travel', amount: 1000, date: TODAY, note: '', ...p });
    const d = data({
      bookings: [booking()],
      milestones: [
        ms({ id: 'a', amount: 30000, due: '2026-12-10' }),
        ms({ id: 'b', amount: 20000, due: '2026-12-15', received: 5000 }),
        ms({ id: 'c', amount: 10000, due: '2026-12-01', paid: true, paidOn: '2026-12-01' }),
        ms({ id: 'd', amount: 10000, due: '2027-01-01' }),
      ],
      expenses: [exp({}), exp({ id: 'g', bookingId: null, category: 'Equipment rent', amount: 4000 })],
    });
    const [r] = monthly(d, ['2026-12']);
    expect(r).toMatchObject({ pending: 45000, expenses: 5000, general: 4000 });
  });
});

describe('terms acceptance proof', () => {
  test('device label from the browser', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe(
      'Android phone · Chrome',
    );
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1')).toBe(
      'iPhone/iPad · Safari',
    );
    expect(deviceLabel('')).toBe('');
  });
  test('proof line: name, IST time, IP, device', () => {
    const p = acceptanceProof({
      acceptedAt: '2026-12-04T12:40:00.000Z',
      acceptedName: 'Ananya Mehra',
      acceptedIp: '49.36.1.2',
      acceptedDevice: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36',
    });
    expect(p).toMatch(/^Accepted by Ananya Mehra on 4 Dec 2026, 6:10\s?pm IST · IP 49\.36\.1\.2 · Android phone · Chrome$/i);
    expect(acceptanceProof({ acceptedAt: '', acceptedName: '', acceptedIp: '', acceptedDevice: '' })).toBe('');
  });
  test('quote terms text carries total, payment and terms', () => {
    const t = quoteTermsText('Lens', 'Ananya', '₹2,40,000', '50% advance', 'No refunds.', '19 Dec 2026');
    expect(t).toContain('₹2,40,000');
    expect(t).toContain('valid until 19 Dec 2026');
    expect(t).toContain('No refunds.');
  });
});

describe('reminders', () => {
  const now = new Date(2026, 11, 3, 12, 0); // 3 Dec, noon (phone time)
  test('slots', () => {
    expect(nextSlot(now, 9, 30)).toEqual(at('2026-12-04', 9, 30));
    expect(nextSlot(new Date(2026, 11, 3, 8, 0), 9, 30)).toEqual(at('2026-12-03', 9, 30));
  });

  test('office: due later, overdue once next morning, paid/far ones skipped; delivery late', () => {
    const d = data({
      bookings: [booking({ id: 'b1', client: 'Ananya Mehra' })],
      events: [ev({ bookingId: 'b1', date: '2026-11-20' })],
      milestones: [
        ms({ id: 'soon', due: '2026-12-05', amount: 30000 }),
        ms({ id: 'late', due: '2026-11-30', amount: 10000 }),
        ms({ id: 'paid', due: '2026-12-05', paid: true }),
        ms({ id: 'far', due: '2027-03-01' }),
        ms({ id: 'old', due: '2026-08-01' }),
      ],
    });
    const p = planReminders({ now, office: d });
    const keys = p.map((x) => [x.key, x.at.getTime()]);
    expect(keys).toEqual([
      ['pay:late', at('2026-12-04', 9, 30).getTime()],
      ['dl:b1', at('2026-12-04', 10, 0).getTime()],
      ['pay:soon', at('2026-12-05', 9, 30).getTime()],
    ]);
    const soon = p.find((x) => x.key === 'pay:soon')!;
    expect(soon.title).toBe('Payment due today: Ananya');
    expect(soon.url).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(p.find((x) => x.key === 'dl:b1')!.route).toBe('/booking/b1');
  });

  test('crew: 7 pm the evening before, not for past or done events', () => {
    const a = (id: string, date: string, done = false) => ({
      studioId: 's',
      studio: 'Lens',
      eventId: id,
      type: 'Wedding' as const,
      date,
      time: '18:00',
      venue: 'Taj',
      client: 'Ananya Mehra',
      city: 'Delhi',
      phone: '9876543210',
      done,
      crew: [],
      shots: [],
    });
    const p = planReminders({ now, assignments: [a('x', '2026-12-05'), a('y', '2026-12-03'), a('z', '2026-12-06', true), a('w', '2026-12-04')] });
    expect(p.map((x) => [x.key, x.at.getTime()])).toEqual([
      ['ev:w', at('2026-12-03', 19).getTime()],
      ['ev:x', at('2026-12-04', 19).getTime()],
    ]);
    expect(p[0]!.title).toBe('Kal shoot: Wedding · 18:00');
  });
});

describe('backup', () => {
  test('version 1 files: old 6 delivery stages are remapped; general expenses and quote terms kept', () => {
    const s = buildSampleData(TODAY, idGen('s'));
    const b0 = s.bookings[0]!;
    const file = makeBackup(
      {
        ...s,
        bookings: s.bookings.map((b, i) => ({ ...b, stage: i % 6 })),
        expenses: [...s.expenses, { id: 'gen', bookingId: null, category: 'Other', amount: 999, date: TODAY, note: 'Rent' }],
      },
      'x',
    );
    const v1 = JSON.parse(JSON.stringify({ ...file, version: 1 }));
    const r = parseBackup(JSON.stringify(v1), TODAY, idGen('n'));
    if (!r.ok) throw new Error(r.error);
    expect(r.data.bookings.map((b) => b.stage)).toEqual(s.bookings.map((_, i) => [0, 3, 2, 4, 5, 6][i % 6]));
    expect(r.data.expenses.find((x) => x.id === 'gen')).toMatchObject({ bookingId: null, amount: 999 });
    // A version 2 file keeps stages as they are.
    const r2 = parseBackup(JSON.stringify(makeBackup({ ...s, bookings: [{ ...b0, stage: 6 }] }, 'x')), TODAY, idGen('n'));
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.data.bookings[0]!.stage).toBe(6);
  });
});
