import { receiptHtml } from '../pdf';
import { formatReceiptNo, planReceiptNos, receiptText, receiptView } from '../receipt';
import { booking, data, ev, ms, TODAY } from './helpers';

describe('receipt numbers', () => {
  test('format BAY-<year>-<4 digits>', () => {
    expect(formatReceiptNo('2026', 7)).toBe('BAY-2026-0007');
    expect(formatReceiptNo('2026', 12345)).toBe('BAY-2026-12345');
  });
  test('first ever receipt starts at 0001 in this year', () => {
    const p = planReceiptNos(['a', 'b'], { receiptYear: '', receiptNext: 1 }, TODAY);
    expect(p.assign).toEqual([
      { id: 'a', receiptNo: 'BAY-2026-0001' },
      { id: 'b', receiptNo: 'BAY-2026-0002' },
    ]);
    expect(p).toMatchObject({ receiptYear: '2026', receiptNext: 3 });
  });
  test('continues the series, restarts in a new year', () => {
    expect(planReceiptNos(['a'], { receiptYear: '2026', receiptNext: 41 }, TODAY).assign[0]!.receiptNo).toBe('BAY-2026-0041');
    const p = planReceiptNos(['a'], { receiptYear: '2026', receiptNext: 41 }, '2027-01-02');
    expect(p.assign[0]!.receiptNo).toBe('BAY-2027-0001');
    expect(p.receiptNext).toBe(2);
  });
  test('phone clock set back a year: keep counting, never reuse a number', () => {
    const p = planReceiptNos(['a'], { receiptYear: '2027', receiptNext: 5 }, TODAY);
    expect(p.assign[0]!.receiptNo).toBe('BAY-2027-0005');
  });
  test('nothing to number: counter unchanged', () => {
    expect(planReceiptNos([], { receiptYear: '2026', receiptNext: 9 }, TODAY)).toEqual({ assign: [], receiptYear: '2026', receiptNext: 9 });
  });
});

describe('receipt contents', () => {
  const d = data({
    bookings: [booking({ client: 'Ananya Mehra & Kabir', total: 125000, package: 'Gold' })],
    events: [ev({ date: '2026-12-20', type: 'Haldi' }), ev({ id: 'e2', date: '2026-12-21' })],
    milestones: [
      ms({ id: 'b', amount: 25000, paid: true, paidOn: '2026-11-20', mode: 'Cash', receiptNo: 'BAY-2026-0002', label: 'Second' }),
      ms({ id: 'a', amount: 30000, paid: true, paidOn: '2026-11-02', mode: 'UPI', receiptNo: 'BAY-2026-0001' }),
      ms({ id: 'c', amount: 70000 }),
    ],
  });

  test('view: latest payment number, totals, oldest payment first', () => {
    const v = receiptView(d, d.bookings[0]!, TODAY);
    expect(v.no).toBe('BAY-2026-0002');
    expect(v.payments.map((p) => p.receiptNo)).toEqual(['BAY-2026-0001', 'BAY-2026-0002']);
    expect(v).toMatchObject({ total: 125000, paid: 55000, balance: 70000 });
  });

  test('WhatsApp text: Hinglish greeting, English details, Indian amounts, doc dates', () => {
    const t = receiptText(d, d.bookings[0]!, TODAY);
    expect(t).toContain('Namaste Ananya ji');
    expect(t).toContain('*Receipt BAY-2026-0002*');
    expect(t).toContain('Date: 3 Dec 2026');
    expect(t).toContain('Client: Ananya Mehra & Kabir');
    expect(t).toContain('Package: Gold');
    expect(t).toContain('Events: Haldi 20 Dec 2026, Wedding 21 Dec 2026');
    expect(t).toContain('Payments received:\n• 2 Nov 2026 · Advance · ₹30,000 (UPI)\n• 20 Nov 2026 · Second · ₹25,000 (Cash)');
    expect(t).toContain('Total: ₹1,25,000\nPaid: ₹55,000\nBalance due: ₹70,000');
    expect(t).toContain('Sent via Bayana');
  });

  test('nothing paid: no number, "None yet", no crash on empty settings', () => {
    const e = data({ bookings: [booking({ package: '' })] });
    e.settings = { ...e.settings, owner: '', phone: '', upi: '' };
    const t = receiptText(e, e.bookings[0]!, TODAY);
    expect(t).toContain('*Receipt*\n');
    expect(t).toContain('• None yet');
    expect(t).toContain('Events: —');
    expect(t).not.toContain('Package:');
  });

  test('PDF: English labels, numbers, escaped client name', () => {
    const x = data({
      bookings: [booking({ client: '<b>Evil</b>', total: 125000 })],
      milestones: [ms({ paid: true, paidOn: '2026-11-02', receiptNo: 'BAY-2026-0001' })],
    });
    const h = receiptHtml(x.settings, receiptView(x, x.bookings[0]!, TODAY));
    for (const label of [
      'Receipt',
      'Client',
      'Events',
      'Payments received',
      'Total',
      'Paid',
      'Balance due',
      'BAY-2026-0001',
      '₹1,25,000',
      '3 Dec 2026',
      'Bayana',
    ])
      expect(h).toContain(label);
    expect(h).toContain('&lt;b&gt;Evil&lt;/b&gt;');
    expect(h).not.toContain('<b>Evil</b>');
  });
});
