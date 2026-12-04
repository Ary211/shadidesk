import {
  editedBooking,
  guessEventType,
  leadToBooking,
  newBookingRecords,
  quoteText,
  receiptText,
  reminderText,
  validateBooking,
  validateCrew,
  validateEvent,
  validateLead,
  validateMilestone,
} from '../builders';
import { buildSampleData } from '../sample';
import type { Lead } from '../types';
import { booking, data, ev, idGen, ms, TODAY } from './helpers';

const okInput = {
  client: ' Simran & Aditya ',
  phone: '+91 98765 43210',
  city: 'Delhi',
  pkg: 'Gold',
  total: '1,50,000',
  type: 'Wedding' as const,
  date: '2027-01-20',
  venue: ' Taj ',
  split: '30-40-30' as const,
};

describe('booking form', () => {
  test('valid input has no errors', () => {
    expect(validateBooking(okInput, true)).toEqual({});
  });
  test('bad input lists every problem', () => {
    expect(validateBooking({ client: ' ', phone: '123', city: '', pkg: '', total: '0', date: '2027-02-30' }, true)).toEqual({
      client: expect.any(String),
      phone: expect.any(String),
      total: expect.any(String),
      date: expect.any(String),
    });
  });
  test('edit form does not need a date', () => {
    expect(validateBooking({ ...okInput, date: undefined }, false)).toEqual({});
  });
  test('newBookingRecords trims, normalises phone, creates event + milestones summing to total', () => {
    const r = newBookingRecords(okInput, TODAY, idGen());
    expect(r.booking).toMatchObject({
      client: 'Simran & Aditya',
      phone: '9876543210',
      total: 150000,
      created: TODAY,
      stage: 0,
      lock: true,
    });
    expect(r.events).toEqual([
      expect.objectContaining({ type: 'Wedding', date: '2027-01-20', venue: 'Taj', bookingId: r.booking.id, crew: [] }),
    ]);
    expect(r.milestones.map((m) => m.amount)).toEqual([45000, 60000, 45000]);
    expect(r.milestones[1]!.due).toBe('2027-01-13');
  });
  test('editedBooking keeps id, stage, notes', () => {
    const b = booking({ stage: 3, notes: 'x' });
    expect(editedBooking(b, { ...okInput, total: '200000' })).toMatchObject({
      id: 'b1',
      stage: 3,
      notes: 'x',
      total: 200000,
      client: 'Simran & Aditya',
    });
  });
});

describe('lead conversion', () => {
  const lead: Lead = {
    id: 'l1',
    name: 'Tanvi Bhatia',
    phone: '9888011122',
    date: '2027-01-15',
    events: 'Haldi, Shaadi',
    budget: 150000,
    source: 'Instagram',
    stage: 2,
    convertedBookingId: null,
    packageId: null,
  };
  test('guessEventType', () => {
    expect(guessEventType('Haldi, Shaadi')).toBe('Haldi');
    expect(guessEventType('sangeet + reception')).toBe('Sangeet');
    expect(guessEventType('Destination, 3 din')).toBe('Wedding');
    expect(guessEventType('')).toBe('Wedding');
    expect(guessEventType('Pre-wedding shoot')).toBe('Pre-wedding');
    expect(guessEventType('Anand Karaj')).toBe('Wedding');
  });
  test('creates a booking and marks the lead converted (not deleted)', () => {
    const r = leadToBooking(lead, '50-50', TODAY, idGen());
    expect(r.booking).toMatchObject({ client: 'Tanvi Bhatia', total: 150000, notes: 'From lead: Instagram', package: 'Haldi, Shaadi' });
    expect(r.events[0]).toMatchObject({ type: 'Haldi', date: '2027-01-15' });
    expect(r.milestones.reduce((a, m) => a + m.amount, 0)).toBe(150000);
    expect(r.lead).toMatchObject({ id: 'l1', convertedBookingId: r.booking.id });
  });
  test('zero budget -> no milestones (no ₹0 payments)', () => {
    expect(leadToBooking({ ...lead, budget: 0 }, '30-40-30', TODAY, idGen()).milestones).toEqual([]);
  });
});

describe('small validators', () => {
  test('event', () => {
    expect(validateEvent({ date: '2027-01-01', time: '18:30' })).toEqual({});
    expect(validateEvent({ date: '2027-01-01', time: '' })).toEqual({});
    expect(validateEvent({ date: 'x', time: '25:00' })).toEqual({ date: expect.any(String), time: expect.any(String) });
  });
  test('milestone', () => {
    expect(validateMilestone({ label: 'Album pe', amount: '5000', due: TODAY })).toEqual({});
    expect(Object.keys(validateMilestone({ label: '', amount: '0', due: '' }))).toEqual(['label', 'amount', 'due']);
  });
  test('crew phone optional', () => {
    expect(validateCrew({ name: 'A', role: 'B', rate: '5000', phone: '' })).toEqual({});
    expect(validateCrew({ name: 'A', role: 'B', rate: '5000', phone: '12' })).toHaveProperty('phone');
  });
  test('lead budget optional', () => {
    expect(validateLead({ name: 'A', phone: '9876543210', date: TODAY, budget: '' })).toEqual({});
    expect(validateLead({ name: 'A', phone: '9876543210', date: TODAY, budget: 'abc' })).toHaveProperty('budget');
  });
});

describe('messages', () => {
  const s = buildSampleData(TODAY, idGen()).settings;
  test('reminder', () => {
    const t = reminderText(
      s,
      booking({ client: 'Ananya Mehra & Kabir' }),
      ms({ label: 'Advance (30%)', amount: 96000, due: '2026-12-04' }),
    );
    expect(t).toContain('Namaste Ananya ji');
    expect(t).toContain('₹96,000');
    expect(t).toContain('4 Dec');
    expect(t).toContain('lensandlights@upi');
    expect(t).not.toMatch(/\{\w+\}/);
  });
  test('quote', () => {
    const t = quoteText(s, {
      id: 'l',
      name: 'Karan Sethi',
      phone: '',
      date: '2027-01-27',
      events: 'Sangeet, Shaadi',
      budget: 250000,
      source: '',
      stage: 0,
      convertedBookingId: null,
      packageId: null,
    });
    expect(t).toContain('Namaste Karan ji');
    expect(t).toContain('₹2,50,000');
    expect(t).toContain('27 Jan');
  });
  test('receipt', () => {
    const d = data({
      bookings: [booking({ total: 100000 })],
      events: [ev({ date: '2026-12-20' })],
      milestones: [ms({ id: 'a', amount: 30000, paid: true, paidOn: '2026-11-02', mode: 'UPI' }), ms({ id: 'b', amount: 70000 })],
    });
    const t = receiptText(d, d.bookings[0]!, TODAY);
    expect(t).toContain('2 Nov  Advance  ₹30,000 (UPI)');
    expect(t).toContain('Mila: ₹30,000');
    expect(t).toContain('Baaki: ₹70,000');
    expect(t).toContain('Wedding 20 Dec');
  });
  test('receipt with nothing paid and empty settings does not crash', () => {
    const d = data({ bookings: [booking({ package: '' })] });
    d.settings = { ...d.settings, owner: '', phone: '', upi: '' };
    const t = receiptText(d, d.bookings[0]!, TODAY);
    expect(t).toContain('Abhi koi nahi');
    expect(t).toContain('Events: —');
  });

  test('lead with a package: booking gets package text, id and (if no budget) its price', () => {
    const l = {
      id: 'l9',
      name: 'Tanvi',
      phone: '9888011122',
      date: '2027-01-15',
      events: 'Haldi',
      budget: 0,
      source: 'Instagram',
      stage: 2,
      convertedBookingId: null,
      packageId: 'p1',
    };
    const pkg = { id: 'p1', name: 'Gold', events: 'Haldi, Shaadi', deliverables: '', price: 300000 };
    const r = leadToBooking(l, '50-50', TODAY, idGen('x'), pkg);
    expect(r.booking).toMatchObject({ package: 'Gold: Haldi, Shaadi', packageId: 'p1', total: 300000 });
    expect(r.milestones.map((m) => m.amount)).toEqual([150000, 150000]);
  });
});
