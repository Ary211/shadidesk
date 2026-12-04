import { demandCount, effectiveMuhurat, isDemandDay, parseAdminLines, regionForCity, toggleOverride } from '../muhurat';
import { data, ev } from './helpers';

test('region from city (same list as the server)', () => {
  expect(regionForCity('Mohali')).toBe('north');
  expect(regionForCity('New Delhi')).toBe('north');
  expect(regionForCity('Bengaluru')).toBe('south');
  expect(regionForCity('Kolkata')).toBe('');
});

test('effective dates = base + added - hidden', () => {
  expect(effectiveMuhurat(['2027-01-22', '2027-02-03'], [
    { date: '2027-02-03', action: 'hide' },
    { date: '2027-01-01', action: 'add' },
  ])).toEqual(['2027-01-01', '2027-01-22']);
});

test('long-press toggle', () => {
  const base = ['2027-01-22'];
  expect(toggleOverride('2027-01-22', base, [])).toEqual({ date: '2027-01-22', action: 'hide' });
  expect(toggleOverride('2027-01-23', base, [])).toEqual({ date: '2027-01-23', action: 'add' });
  expect(toggleOverride('2027-01-22', base, [{ date: '2027-01-22', action: 'hide' }])).toBe('remove');
});

test('demand: bookings counted once, live leads only', () => {
  const d = data({
    events: [ev({ date: 'X' }), ev({ id: 'e2', date: 'X' })],
    leads: [
      { id: 'l1', name: '', phone: '', date: 'X', events: '', budget: 0, source: '', stage: 0, convertedBookingId: null, packageId: null },
      { id: 'l2', name: '', phone: '', date: 'X', events: '', budget: 0, source: '', stage: 3, convertedBookingId: null, packageId: null },
    ],
  });
  expect(demandCount(d, 'X')).toBe(2);
  expect(isDemandDay(d, 'X')).toBe(true);
  expect(isDemandDay(d, 'Y')).toBe(false);
});

test('admin bulk paste: validate, dedupe, keep source', () => {
  const r = parseAdminLines(`# 2027 north
2027-01-22,north
2027-01-22, North , Drik Panchang
2027-02-30,north
2027-03-01,central
2027-03-02;south

`);
  expect(r.rows).toEqual([
    { date: '2027-01-22', region: 'north', source: '' },
    { date: '2027-03-02', region: 'south', source: '' },
  ]);
  expect(r.errors.map((e) => [e.line, e.reason])).toEqual([
    [3, 'Repeated line'],
    [4, 'Date must be YYYY-MM-DD'],
    [5, 'Region must be north, south, east or west'],
  ]);
});
