import { addDays, diffDays, fmtShort, isValidYMD, monthGrid, parseYMD, toYMD } from '../dates';
import { parseAmount, parsePositiveAmount, pct, rs } from '../money';
import { fillTemplate, firstName, isValidPhone, normalizeIndianMobile, waLink, waNumber } from '../whatsapp';

describe('dates', () => {
  test('toYMD uses local calendar, not UTC', () => {
    // 1:00 am local on 3 Dec. toISOString() would say 2 Dec in IST.
    expect(toYMD(new Date(2026, 11, 3, 1, 0))).toBe('2026-12-03');
    expect(toYMD(new Date(2026, 11, 3, 23, 59))).toBe('2026-12-03');
  });

  test('isValidYMD rejects fake and malformed dates', () => {
    expect(isValidYMD('2027-02-28')).toBe(true);
    expect(isValidYMD('2028-02-29')).toBe(true); // leap year
    expect(isValidYMD('2027-02-29')).toBe(false);
    expect(isValidYMD('2027-02-30')).toBe(false);
    expect(isValidYMD('2027-13-01')).toBe(false);
    expect(isValidYMD('2027-1-5')).toBe(false);
    expect(isValidYMD('')).toBe(false);
    expect(isValidYMD(null)).toBe(false);
    expect(isValidYMD('05/01/2027')).toBe(false);
  });

  test('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2026-12-03', 0)).toBe('2026-12-03');
  });

  test('diffDays', () => {
    expect(diffDays('2026-12-10', '2026-12-03')).toBe(7);
    expect(diffDays('2026-12-03', '2026-12-10')).toBe(-7);
    expect(diffDays('2027-01-01', '2026-12-31')).toBe(1);
  });

  test('fmtShort', () => {
    expect(fmtShort('2026-12-03')).toBe('3 Dec');
    expect(fmtShort('')).toBe('');
    expect(fmtShort('garbage')).toBe('');
  });

  test('monthGrid is Monday-first with 42 cells', () => {
    // 1 Dec 2026 is a Tuesday -> grid starts Mon 30 Nov
    const g = monthGrid(2026, 11);
    expect(g).toHaveLength(42);
    expect(g[0]).toEqual({ date: '2026-11-30', day: 30, inMonth: false });
    expect(g[1]).toEqual({ date: '2026-12-01', day: 1, inMonth: true });
    expect(parseYMD(g[0]!.date).getDay()).toBe(1); // Monday
  });

  test('monthGrid when the 1st is a Sunday', () => {
    // 1 Aug 2027 is a Sunday -> 6 days of July before it
    const g = monthGrid(2027, 7);
    expect(g[6]).toEqual({ date: '2027-08-01', day: 1, inMonth: true });
  });
});

describe('money', () => {
  test('rs uses Indian grouping', () => {
    expect(rs(125000)).toBe('₹1,25,000');
    expect(rs(320000)).toBe('₹3,20,000');
    expect(rs(10000000)).toBe('₹1,00,00,000');
    expect(rs(0)).toBe('₹0');
    expect(rs(999)).toBe('₹999');
    expect(rs(NaN)).toBe('₹0');
    expect(rs(1234.6)).toBe('₹1,235');
  });

  test('parseAmount', () => {
    expect(parseAmount('1,25,000')).toBe(125000);
    expect(parseAmount('₹ 50000')).toBe(50000);
    expect(parseAmount('45000.6')).toBe(45001);
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('-500')).toBeNull();
    expect(parseAmount('12a3')).toBeNull();
  });

  test('parsePositiveAmount rejects zero', () => {
    expect(parsePositiveAmount('0')).toBeNull();
    expect(parsePositiveAmount('1')).toBe(1);
  });

  test('pct never divides by zero', () => {
    expect(pct(5, 0)).toBe(0);
    expect(pct(1, 3)).toBe(33.3);
  });
});

describe('phone + whatsapp', () => {
  test('normalizeIndianMobile', () => {
    expect(normalizeIndianMobile('98765 43210')).toBe('9876543210');
    expect(normalizeIndianMobile('+91 98765-43210')).toBe('9876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('9876543210');
    expect(normalizeIndianMobile('919876543210')).toBe('9876543210');
    expect(normalizeIndianMobile('12345')).toBeNull();
    expect(normalizeIndianMobile('1234567890')).toBeNull(); // Indian mobiles start 6-9
    expect(normalizeIndianMobile('')).toBeNull();
    expect(isValidPhone('9810011223')).toBe(true);
  });

  test('waNumber adds 91 to 10-digit numbers', () => {
    expect(waNumber('9810011223')).toBe('919810011223');
    expect(waNumber('+91 98100 11223')).toBe('919810011223');
  });

  test('waLink encodes text', () => {
    expect(waLink('9810011223', 'Namaste ji & ₹500')).toBe('https://wa.me/919810011223?text=' + encodeURIComponent('Namaste ji & ₹500'));
    expect(waLink('9810011223')).toBe('https://wa.me/919810011223');
  });

  test('fillTemplate keeps unknown placeholders', () => {
    expect(fillTemplate('Hi {client}, {amount} due. {oops}', { client: 'Ananya', amount: '₹500' })).toBe('Hi Ananya, ₹500 due. {oops}');
    expect(fillTemplate('{a}{a}', { a: 1 })).toBe('11');
    expect(fillTemplate('', { a: 1 })).toBe('');
  });

  test('firstName', () => {
    expect(firstName('Ananya Mehra & Kabir Kapoor')).toBe('Ananya');
    expect(firstName('  Riya ')).toBe('Riya');
    expect(firstName('')).toBe('');
  });
});

describe('split options', () => {
  test('shown in a sensible order and match SPLITS', () => {
    const { SPLIT_KEYS, SPLITS } = require('../types');
    expect(SPLIT_KEYS).toEqual(['30-40-30', '50-50', '25-50-25', '100']);
    expect([...SPLIT_KEYS].sort()).toEqual(Object.keys(SPLITS).sort());
    for (const k of SPLIT_KEYS) expect(SPLITS[k].reduce((a: number, b: number) => a + b, 0)).toBe(100);
  });
});
