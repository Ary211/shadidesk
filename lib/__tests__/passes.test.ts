import { budgetText, checkPassForm, expiresIn, nextActions, parseMyPasses, parseOpenPasses, referralHisaab, type MyPass, type PassForm } from '../passes';

const form = (p: Partial<PassForm> = {}): PassForm => ({
  dates: ['2026-12-20'],
  city: 'Mohali',
  events: 'Wedding',
  budgetMin: '100000',
  budgetMax: '200000',
  feeType: 'percent',
  feeValue: '10',
  clientName: 'Rohit',
  clientPhone: '98765 43210',
  consent: true,
  ...p,
});

test('form: consent is required, dates from today, sensible fee', () => {
  expect(checkPassForm(form(), '2026-12-04')).toEqual({});
  expect(checkPassForm(form({ consent: false }), '2026-12-04')).toHaveProperty('consent');
  expect(checkPassForm(form({ dates: ['2026-12-01'] }), '2026-12-04')).toHaveProperty('dates');
  expect(checkPassForm(form({ feeValue: '60' }), '2026-12-04')).toHaveProperty('feeValue');
  expect(checkPassForm(form({ feeType: 'fixed', feeValue: '5000' }), '2026-12-04')).toEqual({});
  expect(checkPassForm(form({ budgetMin: '300000' }), '2026-12-04')).toHaveProperty('budgetMax');
  expect(checkPassForm(form({ clientPhone: '12345' }), '2026-12-04')).toHaveProperty('clientPhone');
});

test('open passes never carry client details (parser drops anything extra)', () => {
  const [p] = parseOpenPasses([{ id: 'p1', studio: 'A', dates: ['2026-12-20'], city: 'Mohali', client_name: 'X', client_phone: '9' }]);
  expect(p).not.toHaveProperty('clientName');
  expect(p).not.toHaveProperty('clientPhone');
});

test('next steps per side and status', () => {
  expect(nextActions({ direction: 'sent', status: 'accepted' })).toEqual(['share', 'cancel', 'declined']);
  expect(nextActions({ direction: 'taken', status: 'shared' })).toEqual(['booked', 'declined']);
  expect(nextActions({ direction: 'taken', status: 'booked' })).toEqual(['fee_paid']);
  expect(nextActions({ direction: 'sent', status: 'fee_paid' })).toEqual(['fee_received']);
  expect(nextActions({ direction: 'taken', status: 'closed' })).toEqual([]);
});

test('referral hisaab', () => {
  const list = parseMyPasses([
    { id: '1', direction: 'sent', status: 'closed', fee_due: 15000 },
    { id: '2', direction: 'sent', status: 'fee_paid', fee_due: 5000 },
    { id: '3', direction: 'taken', status: 'booked', fee_due: 8000 },
    { id: '4', direction: 'taken', status: 'closed', fee_due: 9000 },
  ]) as MyPass[];
  expect(referralHisaab(list)).toEqual({ earned: 15000, toPay: 8000, pending: 5000 });
});

test('texts', () => {
  expect(budgetText({ budgetMin: 0, budgetMax: 0 })).toBe('Budget not given');
  expect(expiresIn('2026-12-05T10:00:00Z', new Date('2026-12-04T10:00:00Z'))).toBe('Expires in 24 h');
  expect(expiresIn('2026-12-03T10:00:00Z', new Date('2026-12-04T10:00:00Z'))).toBe('Expired');
});
