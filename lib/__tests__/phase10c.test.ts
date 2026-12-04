import { holdLinkRequest, parseHoldWebhook, parseWebhook } from '../../supabase/functions/_shared/razorpay';
import { makeBackup, parseBackup } from '../backup';
import { checkHold, heldText, holdConfirmText, holdMessage, holdOn, holdsByDay, hoursLeft, isLive, parseHolds } from '../holds';
import { buildSampleData } from '../sample';
import { idGen, TODAY } from './helpers';

const now = new Date('2026-12-04T06:00:00Z');
const iso = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const rows = [
  { id: 'h1', lead_id: 'l1', client: 'Ananya Mehra', phone: '9810011223', day: '2027-05-10', amount: '5000', expires_at: iso(30.2), status: 'active', link_url: '', booking_id: null },
  { id: 'h2', lead_id: 'l2', client: 'Kabir', phone: '9', day: '2027-05-11', amount: 5000, expires_at: iso(-1), status: 'active' },
  { id: 'h3', lead_id: 'l3', client: 'Riya', phone: '9', day: '2027-05-12', amount: 5000, expires_at: iso(-50), status: 'paid', booking_id: 'b3', paid_amount: 5000, paid_mode: 'UPI', receipts: 'BAY-2027-001' },
  { id: 'h4', lead_id: 'l4', client: 'Junk', day: '2027-05-13', status: 'weird' },
];

describe('date holds', () => {
  const hs = parseHolds(rows);
  test('parse', () => {
    expect(hs[0]).toMatchObject({ id: 'h1', leadId: 'l1', amount: 5000, status: 'active', bookingId: null });
    expect(hs[2]).toMatchObject({ bookingId: 'b3', paidAmount: 5000, receipts: 'BAY-2027-001' });
    expect(hs[3]!.status).toBe('released');
    expect(parseHolds(null)).toEqual([]);
  });
  test('live, hours left, on a date', () => {
    expect(isLive(hs[0]!, now)).toBe(true);
    expect(isLive(hs[1]!, now)).toBe(false); // ran out; the cron releases it soon
    expect(hoursLeft(hs[0]!, now)).toBe(31);
    expect(hoursLeft(hs[1]!, now)).toBe(0);
    expect(holdOn(hs, '2027-05-10', now)?.id).toBe('h1');
    expect(holdOn(hs, '2027-05-10', now, 'l1')).toBeNull(); // the lead's own hold is no warning
    expect(holdOn(hs, '2027-05-11', now)).toBeNull();
    expect(heldText(hs[0]!, now)).toBe('Date hold pe hai — 31 ghante baaki');
    expect([...holdsByDay(hs, now).keys()]).toEqual(['2027-05-10']);
  });
  test('client messages (English)', () => {
    const m = holdMessage({ client: 'Ananya Mehra', studio: 'Lens Craft', day: '2027-05-10', amount: 5000, expiresAt: iso(48), link: 'https://rzp.io/i/h1', policy: 'Adjusted in the advance. Not refundable.' });
    expect(m).toMatch(/^Hi Ananya, Lens Craft will keep Monday, 10 May 2027 reserved/);
    expect(m).toMatch(/token of ₹5,000/);
    expect(m).toMatch(/Pay here: https:\/\/rzp\.io\/i\/h1/);
    expect(m).toMatch(/Refund policy: Adjusted in the advance\. Not refundable\./);
    expect(holdMessage({ client: 'A', studio: 'S', day: '2027-05-10', amount: 1, expiresAt: iso(1), link: '', policy: ' ' })).not.toMatch(/Pay here|Refund policy/);
    const c = holdConfirmText({ client: 'Riya Kapoor', studio: 'Lens Craft', day: '2027-05-12', amount: 5000, mode: 'UPI', receipts: 'BAY-2027-001' });
    expect(c).toMatch(/^Hi Riya, thank you! We received your token of ₹5,000 \(UPI\)\./);
    expect(c).toMatch(/Your date Wednesday, 12 May 2027 is confirmed with Lens Craft\./);
    expect(c).toMatch(/Receipt no: BAY-2027-001/);
  });
  test('sheet check', () => {
    expect(checkHold(5000, 48)).toBe('');
    expect(checkHold(0, 48)).toMatch(/Token/);
    expect(checkHold(null, 48)).toMatch(/Token/);
    expect(checkHold(5000, 169)).toMatch(/1 to 168/);
    expect(checkHold(5000, 1.5)).toMatch(/1 to 168/);
  });
});

describe('date hold: Razorpay', () => {
  const HID = '3f2a1c9e-1111-4222-8333-444455556666';
  test('link expires with the hold and carries the hold id', () => {
    const r = holdLinkRequest(
      { studio_id: 's', studio: 'Lens', client: 'Ananya', phone: '+91 98100 11223', day: '2027-05-10', amount: 5000, expires_at: '2026-12-06T06:00:00.000Z', link_url: '' },
      HID,
    );
    expect(r.amount).toBe(500000);
    expect(r.expire_by).toBe(Date.parse('2026-12-06T06:00:00.000Z') / 1000);
    expect(r.notes).toEqual({ studio_id: 's', hold_id: HID });
    expect(r.customer.contact).toBe('+919810011223');
    expect(r.reference_id.length).toBeLessThanOrEqual(40);
  });
  test('webhook: hold payments go to the hold, milestone payments stay as before', () => {
    const pay = { id: 'pay_ABC123456789', amount: 500000, method: 'upi', created_at: 1700000000, status: 'captured' };
    const body = { event: 'payment_link.paid', payload: { payment: { entity: pay }, payment_link: { entity: { id: 'plink_1', notes: { hold_id: HID } } } } };
    expect(parseWebhook(body)).toBeNull();
    expect(parseHoldWebhook(body)).toEqual({ paymentId: 'pay_ABC123456789', amountPaise: 500000, method: 'upi', paidAt: 1700000000, holdId: HID });
    expect(parseHoldWebhook({ event: 'payment.failed', payload: body.payload })).toBeNull();
    expect(parseHoldWebhook({ ...body, payload: { payment: { entity: pay } } })).toBeNull();
  });
});

test('backup keeps the refund policy', () => {
  const s = buildSampleData(TODAY, idGen('s'));
  const r = parseBackup(JSON.stringify(makeBackup({ ...s, settings: { ...s.settings, holdRefundPolicy: 'Not refundable.' } }, 'x')), TODAY, idGen('n'));
  if (!r.ok) throw new Error(r.error);
  expect(r.data.settings.holdRefundPolicy).toBe('Not refundable.');
});
