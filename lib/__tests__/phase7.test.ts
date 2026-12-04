import {
  acceptLink,
  contractHtml,
  contractStatus,
  contractTerms,
  DEFAULT_CONTRACT_TEMPLATE,
  isValidUrl,
  latestContract,
} from '../contract';
import { labStatus, lateLabOrders, validateLabOrder } from '../lab';
import { buildSampleData } from '../sample';
import { DEFAULT_SHOTS, isCustomTemplate, shotList, shotProgress } from '../shots';
import { byDate, isEmail, parseAssignments, permissions } from '../team';
import type { Contract, LabOrder } from '../types';
import { booking, data, ev, idGen, ms, TODAY } from './helpers';

const lab = (p: Partial<LabOrder> = {}): LabOrder => ({
  id: 'o1',
  bookingId: 'b1',
  lab: 'L',
  item: 'Album',
  sent: '2026-11-20',
  expected: '',
  received: '',
  note: '',
  ...p,
});

describe('lab orders', () => {
  test('status', () => {
    expect(labStatus(lab({ received: '2026-12-01', expected: '2026-11-25' }), TODAY)).toBe('received');
    expect(labStatus(lab({ expected: '2026-12-02' }), TODAY)).toBe('late');
    expect(labStatus(lab({ expected: TODAY }), TODAY)).toBe('soon');
    expect(labStatus(lab({ expected: '2026-12-06' }), TODAY)).toBe('soon');
    expect(labStatus(lab({ expected: '2026-12-07' }), TODAY)).toBe('waiting');
    expect(labStatus(lab(), TODAY)).toBe('waiting');
  });

  test('late list skips received, deleted bookings; most late first', () => {
    const d = data({
      bookings: [booking()],
      labOrders: [
        lab({ id: 'a', expected: '2026-12-01' }),
        lab({ id: 'b', expected: '2026-11-25' }),
        lab({ id: 'c', expected: '2026-11-25', received: TODAY }),
        lab({ id: 'd', expected: '2026-11-25', bookingId: 'gone' }),
      ],
    });
    expect(lateLabOrders(d, TODAY).map((x) => [x.order.id, x.days])).toEqual([
      ['b', 8],
      ['a', 2],
    ]);
  });

  test('validation', () => {
    expect(validateLabOrder({ lab: '', item: '', sent: 'x', expected: '', received: '' })).toEqual({
      lab: expect.any(String),
      item: expect.any(String),
      sent: expect.any(String),
    });
    expect(validateLabOrder({ lab: 'L', item: 'A', sent: TODAY, expected: '2026-12-01', received: '' })).toHaveProperty('expected');
    expect(validateLabOrder({ lab: 'L', item: 'A', sent: TODAY, expected: '2026-12-10', received: '' })).toEqual({});
  });

  test('sample has one late canvas', () => {
    const s = buildSampleData(TODAY, idGen('s'));
    expect(lateLabOrders(s, TODAY).map((x) => x.order.item)).toEqual(['Canvas 24x36 (gift)']);
  });
});

describe('contracts', () => {
  const d = data({
    bookings: [booking({ client: 'Ananya & Kabir', package: 'Gold', total: 300000 })],
    events: [ev({ type: 'Haldi', date: '2026-12-09', venue: 'Home' })],
    milestones: [ms({ label: 'Advance', amount: 90000, due: '2026-11-01' })],
  });

  test('default terms are filled', () => {
    const t = contractTerms(d, d.bookings[0]!);
    expect(t).toContain('Ananya & Kabir');
    expect(t).toContain('Haldi 9 Dec 2026 (Home)');
    expect(t).toContain('₹3,00,000');
    expect(t).toContain('Advance: ₹90,000 (1 Nov 2026)');
    expect(t).not.toMatch(/\{\w+\}/);
  });

  test('custom template wins; blank falls back', () => {
    const custom = { ...d, settings: { ...d.settings, contractTemplate: 'Hi {client}, total {total}' } };
    expect(contractTerms(custom, d.bookings[0]!)).toBe('Hi Ananya & Kabir, total ₹3,00,000');
    const blank = { ...d, settings: { ...d.settings, contractTemplate: '   ' } };
    expect(contractTerms(blank, d.bookings[0]!)).toBe(contractTerms(d, d.bookings[0]!));
  });

  const c = (p: Partial<Contract>): Contract => ({
    id: 'c',
    bookingId: 'b1',
    terms: 'T',
    created: '2026-11-01T00:00:00.000Z',
    acceptedAt: '',
    acceptedName: '',
    ...p,
  });

  test('status + latest', () => {
    expect(contractStatus(undefined)).toBe('none');
    expect(contractStatus(c({}))).toBe('sent');
    expect(contractStatus(c({ acceptedAt: '2026-11-02T00:00:00.000Z' }))).toBe('accepted');
    const list = [
      c({ id: 'old' }),
      c({ id: 'new', created: '2026-11-05T00:00:00.000Z' }),
      c({ id: 'other', bookingId: 'b2', created: '2027' }),
    ];
    expect(latestContract(list, 'b1')!.id).toBe('new');
    expect(latestContract(list, 'zz')).toBeUndefined();
  });

  test('accept link keeps everything after #', () => {
    const l = acceptLink('https://ary211.github.io/shadidesk/accept.html#old', 'https://x.supabase.co', 'key.abc', 'tok-1');
    expect(l).toBe('https://ary211.github.io/shadidesk/accept.html#t=tok-1&u=https%3A%2F%2Fx.supabase.co&k=key.abc');
  });

  test('pdf escapes and shows acceptance', () => {
    const h = contractHtml(
      d.settings,
      d.bookings[0]!,
      c({ terms: '<b>x</b>', acceptedAt: '2026-11-02T10:00:00.000Z', acceptedName: 'Ananya' }),
    );
    expect(h).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(h).toContain('Accepted');
    expect(h).toContain('Ananya');
    expect(contractHtml(d.settings, d.bookings[0]!, c({}))).toContain('signature');
  });

  test('url check', () => {
    expect(isValidUrl('https://samaro.app/g/x')).toBe(true);
    expect(isValidUrl('drive.google.com/x')).toBe(false);
    expect(isValidUrl('https://a b.com')).toBe(false);
  });
});

describe('shot lists', () => {
  test('defaults, custom override, progress ignores stale items', () => {
    const e = ev({ id: 'e1', type: 'Haldi' });
    const d0 = data({ events: [e] });
    expect(shotList(d0, 'Haldi')).toEqual(DEFAULT_SHOTS.Haldi);
    expect(isCustomTemplate(d0, 'Haldi')).toBe(false);
    const d1 = data({
      events: [e],
      shotTemplates: [{ eventType: 'Haldi', items: ' A \n\nB\nA\n' }],
      shotDone: [
        { eventId: 'e1', item: 'A' },
        { eventId: 'e1', item: 'Old item' },
        { eventId: 'e2', item: 'B' },
      ],
    });
    expect(shotList(d1, 'Haldi')).toEqual(['A', 'B']);
    expect(isCustomTemplate(d1, 'Haldi')).toBe(true);
    expect(shotProgress(d1, e)).toMatchObject({ done: 1, total: 2 });
    expect(shotList(data({ shotTemplates: [{ eventType: 'Haldi', items: '  ' }] }), 'Haldi')).toEqual(DEFAULT_SHOTS.Haldi);
  });
});

describe('team', () => {
  test('permissions', () => {
    expect(permissions('owner')).toEqual({ money: true, allBookings: true, edit: true });
    expect(permissions('photographer')).toEqual({ money: false, allBookings: false, edit: false });
  });

  test('parse + group assignments (junk-safe)', () => {
    const rows = [
      {
        event_id: 'e2',
        type: 'Shaadi',
        date: '2026-12-11',
        time: '18:00',
        venue: 'V',
        client: 'C',
        city: 'X',
        phone: '9',
        crew: ['A', null],
        shots: ['s1'],
      },
      { event_id: 'e1', type: 'Haldi', date: '2026-12-09', time: '10:00', client: 'C' },
      { event_id: 'e3', type: 'Mehendi', date: '2026-12-09', time: '16:00', client: 'D' },
      { nothing: true },
      null,
    ];
    const a = parseAssignments(rows);
    expect(a.map((x) => x.eventId)).toEqual(['e1', 'e3', 'e2']);
    expect(a[2]!.crew).toEqual(['A']);
    expect(a[2]!.type).toBe('Wedding'); // old 'Shaadi' from the cloud is normalized
    expect(a[0]!.shots).toEqual([]);
    expect(byDate(a).map(([d, l]) => [d, l.length])).toEqual([
      ['2026-12-09', 2],
      ['2026-12-11', 1],
    ]);
    expect(parseAssignments('nope')).toEqual([]);
  });

  test('email', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
  });
});
