import { checkPayment, dueOf, gatewayFee, paymentLinkText, receivedOf } from '../payments';
import { ms } from './helpers';

test('received / due with part-payments', () => {
  expect(receivedOf(ms({ received: 10000 }))).toBe(10000);
  expect(dueOf(ms({ received: 10000 }))).toBe(20000);
  expect(dueOf(ms({ paid: true }))).toBe(0);
  expect(receivedOf(ms({ received: 99999 }))).toBe(30000); // never more than the milestone
});

test('typed amount: whole rupees, 1 … due', () => {
  const m = ms({ received: 10000 });
  expect(checkPayment(m, '20,000')).toEqual({ ok: true, amount: 20000, settles: true });
  expect(checkPayment(m, '5000')).toEqual({ ok: true, amount: 5000, settles: false });
  expect(checkPayment(m, '25000')).toMatchObject({ ok: false });
  expect(checkPayment(m, '0')).toMatchObject({ ok: false });
  expect(checkPayment(m, '10.5')).toMatchObject({ ok: false });
  expect(checkPayment(ms({ paid: true }), '1')).toMatchObject({ ok: false, error: 'Already paid in full' });
});

test('gateway fee estimate: 2% + 18% GST', () => {
  expect(gatewayFee(10000, 2)).toEqual({ fee: 236, youGet: 9764 });
  expect(gatewayFee(10000, 0)).toEqual({ fee: 0, youGet: 10000 });
});

test('payment link WhatsApp text is English (spec wording)', () => {
  expect(paymentLinkText({ client: 'Rohit', amount: 20000, label: 'Advance', link: 'https://rzp.io/i/x', studio: 'Lens Craft' })).toBe(
    'Hi Rohit, please pay ₹20,000 for Advance here: https://rzp.io/i/x. Thank you, Lens Craft',
  );
});
