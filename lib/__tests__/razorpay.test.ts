import { createHmac } from 'node:crypto';
import {
  decryptSecret,
  encryptSecret,
  hmacHex,
  isKeyId,
  linkRequest,
  parseWebhook,
  referenceId,
  safeEqual,
  verifyWebhook,
} from '../../supabase/functions/_shared/razorpay';

const MID = '7d0f2a3e-1111-4222-8333-944445555666';

describe('webhook signature', () => {
  const secret = 'whsec_12345678';
  const body = JSON.stringify({ event: 'payment_link.paid', x: 1 });
  const good = createHmac('sha256', secret).update(body).digest('hex');

  test('same as Razorpay: hex HMAC-SHA256 of the raw body', async () => {
    expect(await hmacHex(secret, body)).toBe(good);
    expect(await verifyWebhook(body, good, secret)).toBe(true);
    expect(await verifyWebhook(body, good.toUpperCase(), secret)).toBe(true);
  });

  test('rejects a wrong signature, a changed body, a missing header or secret', async () => {
    expect(await verifyWebhook(body, good.replace(/.$/, (c) => (c === '0' ? '1' : '0')), secret)).toBe(false);
    expect(await verifyWebhook(body + ' ', good, secret)).toBe(false);
    expect(await verifyWebhook(body, null, secret)).toBe(false);
    expect(await verifyWebhook(body, good, '')).toBe(false);
    expect(await verifyWebhook(body, good, 'other_secret')).toBe(false);
  });

  test('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

test('secrets: encrypt/decrypt round trip, random IV, wrong key fails', async () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const a = await encryptSecret('rzp_secret_value', key);
  const b = await encryptSecret('rzp_secret_value', key);
  expect(a).not.toBe(b);
  expect(a).not.toContain('rzp_secret_value');
  expect(await decryptSecret(a, key)).toBe('rzp_secret_value');
  await expect(decryptSecret(a, Buffer.alloc(32, 8).toString('base64'))).rejects.toBeTruthy();
  await expect(encryptSecret('x', Buffer.alloc(16).toString('base64'))).rejects.toThrow(/32 bytes/);
});

test('key id format', () => {
  expect(isKeyId('rzp_test_ABCdef123456')).toBe(true);
  expect(isKeyId('rzp_live_ABCdef123456')).toBe(true);
  expect(isKeyId('sk_live_123')).toBe(false);
  expect(isKeyId('rzp_test_ab')).toBe(false);
});

test('link request: amount in paise from the DB balance, reference fits 40 chars, notes carry the milestone', () => {
  const r = linkRequest(
    { studio_id: 's1', booking_id: 'b1', studio: 'Lens Craft', label: 'Advance', client: 'Rohit', phone: '98765 43210', due: 20000 },
    MID,
    1,
    1000,
  );
  expect(r.amount).toBe(2000000);
  expect(r.reference_id).toBe(referenceId(MID, 1));
  expect(r.reference_id.length).toBeLessThanOrEqual(40);
  expect(r.customer).toEqual({ name: 'Rohit', contact: '+919876543210' });
  expect(r.notes).toEqual({ studio_id: 's1', milestone_id: MID });
  expect(r.description).toBe('Bayana · Lens Craft · Advance');
  expect(r.accept_partial).toBe(false);
});

describe('parseWebhook', () => {
  const pay = { id: 'pay_ABC123456789', amount: 2000000, method: 'upi', status: 'captured', created_at: 1700000000, notes: {} };
  test('payment_link.paid: milestone from the link notes', () => {
    expect(
      parseWebhook({
        event: 'payment_link.paid',
        payload: { payment: { entity: pay }, payment_link: { entity: { id: 'plink_1', notes: { milestone_id: MID } } } },
      }),
    ).toEqual({ paymentId: 'pay_ABC123456789', amountPaise: 2000000, method: 'upi', paidAt: 1700000000, milestoneId: MID, linkId: 'plink_1' });
  });
  test('payment.captured with notes works; without our notes it is ignored', () => {
    expect(parseWebhook({ event: 'payment.captured', payload: { payment: { entity: { ...pay, notes: { milestone_id: MID } } } } })?.milestoneId).toBe(MID);
    expect(parseWebhook({ event: 'payment.captured', payload: { payment: { entity: pay } } })).toBeNull();
  });
  test('other events and junk are ignored', () => {
    expect(parseWebhook({ event: 'payment.failed', payload: {} })).toBeNull();
    expect(parseWebhook(null)).toBeNull();
    expect(parseWebhook({ event: 'payment_link.paid', payload: { payment: { entity: { ...pay, amount: 0 } } } })).toBeNull();
  });
});
