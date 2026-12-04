import { financialYear, formatInvoiceNo, gstBreakup, isValidGstin, nextInvoice, rupeesInWords } from '../gst';
import { esc, invoiceHtml, paymentRequestHtml, quoteHtml } from '../pdf';
import { qrMatrix, qrSvg } from '../qr';
import { bookingProfit, lastMonths, monthly, reviewText, sourceKey, summary } from '../reports';
import { buildSampleData } from '../sample';
import { isValidVpa, paymentProvider, upiLink } from '../upi';
import { booking, data, idGen, ms, TODAY } from './helpers';

describe('gst', () => {
  test('financial year flips in April', () => {
    expect(financialYear('2026-12-03')).toBe('2026-27');
    expect(financialYear('2027-03-31')).toBe('2026-27');
    expect(financialYear('2027-04-01')).toBe('2027-28');
    expect(financialYear('2099-06-01')).toBe('2099-00');
  });

  test('invoice numbers: padded, continue within FY, restart in new FY', () => {
    expect(formatInvoiceNo('SD', '2026-27', 7)).toBe('SD/2026-27/007');
    expect(formatInvoiceNo('SD/', '2026-27', 1234)).toBe('SD/2026-27/1234');
    expect(formatInvoiceNo(' ', '2026-27', 1)).toBe('INV/2026-27/001');
    const s = { invoicePrefix: 'SD', invoiceFy: '2026-27', invoiceNext: 5 };
    expect(nextInvoice(s, TODAY)).toEqual({ invoiceNo: 'SD/2026-27/005', invoiceFy: '2026-27', invoiceNext: 6 });
    expect(nextInvoice(s, '2027-04-02')).toEqual({ invoiceNo: 'SD/2027-28/001', invoiceFy: '2027-28', invoiceNext: 2 });
    expect(nextInvoice({ invoicePrefix: 'SD', invoiceFy: '', invoiceNext: 1 }, TODAY).invoiceNo).toBe('SD/2026-27/001');
  });

  test('inclusive breakup always adds up', () => {
    expect(gstBreakup(118000, 18, false)).toEqual({
      rate: 18,
      total: 118000,
      taxable: 100000,
      tax: 18000,
      cgst: 9000,
      sgst: 9000,
      igst: 0,
    });
    expect(gstBreakup(118000, 18, true)).toMatchObject({ taxable: 100000, igst: 18000, cgst: 0, sgst: 0 });
    for (const t of [1, 99, 12345, 320001, 999999]) {
      for (const r of [0, 5, 12, 18, 28]) {
        const g = gstBreakup(t, r, false);
        expect(g.taxable + g.cgst + g.sgst).toBe(t);
        expect(Math.abs(g.cgst - g.sgst)).toBeLessThanOrEqual(1);
      }
    }
    expect(gstBreakup(50000, 0, false)).toMatchObject({ taxable: 50000, tax: 0 });
  });

  test('GSTIN format', () => {
    expect(isValidGstin('03ABCDE1234F1Z5')).toBe(true);
    expect(isValidGstin(' 03abcde1234f1z5 ')).toBe(true);
    expect(isValidGstin('03ABCDE1234F1X5')).toBe(false);
    expect(isValidGstin('3ABCDE1234F1Z5')).toBe(false);
  });

  test('amount in words (lakh/crore)', () => {
    expect(rupeesInWords(0)).toBe('Rupees Zero Only');
    expect(rupeesInWords(118000)).toBe('Rupees One Lakh Eighteen Thousand Only');
    expect(rupeesInWords(320500)).toBe('Rupees Three Lakh Twenty Thousand Five Hundred Only');
    expect(rupeesInWords(12345678)).toBe('Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only');
    expect(rupeesInWords(1015)).toBe('Rupees One Thousand Fifteen Only');
  });
});

describe('upi', () => {
  test('link has the NPCI fields, encoded', () => {
    expect(upiLink({ vpa: 'lens@okhdfc', payee: 'Lens & Lights', amount: 12000, note: 'Advance' })).toBe(
      'upi://pay?pa=lens@okhdfc&pn=Lens%20%26%20Lights&am=12000&cu=INR&tn=Advance',
    );
    expect(upiLink({ vpa: 'a@b', payee: 'X' })).toBe('upi://pay?pa=a@b&pn=X&cu=INR');
    expect(upiLink({ vpa: 'a@b', payee: 'X', note: 'n'.repeat(80) })).toContain('tn=' + 'n'.repeat(50));
  });

  test('VPA check + provider returns null without a valid UPI ID', async () => {
    expect(isValidVpa('lensandlights@upi')).toBe(true);
    expect(isValidVpa('9876543210@ybl')).toBe(true);
    expect(isValidVpa('nope')).toBe(false);
    expect(await paymentProvider({ upi: '', studio: 'S' }).create({ amount: 1, note: '' })).toBeNull();
    const link = await paymentProvider({ upi: 'lens@upi', studio: 'S' }).create({ amount: 500, note: 'x' });
    expect(link).toMatchObject({ provider: 'upi', label: 'UPI: lens@upi' });
    expect(link!.url).toContain('am=500');
  });
});

describe('qr', () => {
  test('matrix is square with finder patterns; svg is well formed', () => {
    const m = qrMatrix('upi://pay?pa=a%40b&pn=X&cu=INR');
    expect(m.length).toBeGreaterThanOrEqual(21);
    expect(m.every((r) => r.length === m.length)).toBe(true);
    // top-left finder: 7 dark modules on the first row
    expect(m[0]!.slice(0, 7).every(Boolean)).toBe(true);
    const svg = qrSvg('hello', 120);
    expect(svg).toMatch(/^<svg [^>]*width="120"/);
    expect(svg).toContain('<path d="M');
  });
});

describe('reports', () => {
  const sample = buildSampleData(TODAY, idGen('s'));

  test('last months, oldest first, across year end', () => {
    expect(lastMonths('2027-02-10', 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  test('monthly collected / costs / profit', () => {
    const d = data({
      bookings: [booking({ id: 'b1', total: 100000, created: '2026-11-05' })],
      milestones: [
        ms({ id: 'm1', amount: 30000, paid: true, paidOn: '2026-11-06' }),
        ms({ id: 'm2', amount: 40000, paid: true, paidOn: '2026-12-01' }),
        ms({ id: 'm3', amount: 30000, paid: false }),
        ms({ id: 'gone', bookingId: 'deleted', amount: 99999, paid: true, paidOn: '2026-12-01' }),
      ],
      expenses: [{ id: 'x', bookingId: 'b1', category: 'Travel', amount: 5000, date: '2026-12-02', note: '' }],
      payouts: [
        { id: 'p1', crewId: 'c1', bookingId: 'b1', amount: 6000, date: '2026-12-02' },
        { id: 'p2', crewId: 'c1', bookingId: null, amount: 1000, date: '2026-12-03' },
      ],
    });
    expect(monthly(d, ['2026-11', '2026-12'])).toEqual([
      { month: '2026-11', collected: 30000, expenses: 0, payouts: 0, profit: 30000, newBookings: 1 },
      { month: '2026-12', collected: 40000, expenses: 5000, payouts: 7000, profit: 28000, newBookings: 0 },
    ]);
    expect(bookingProfit(d, d.bookings[0]!)).toEqual({ total: 100000, expenses: 5000, crew: 6000, cost: 11000, profit: 89000, margin: 89 });
  });

  test('summary on sample data', () => {
    const s = summary(sample);
    expect(s.totalBooked).toBe(1225000);
    expect(s.collected).toBe(643000);
    expect(s.outstanding).toBe(582000);
    expect(s.bookings).toBe(6);
    expect(s.avgBooking).toBe(204167);
    expect(s.leads).toBe(5);
    expect(s.won).toBe(1);
    expect(s.lost).toBe(1);
    expect(s.conversion).toBe(20);
    expect(s.sources[0]).toEqual({ source: 'Instagram', leads: 2, won: 0 });
    expect(s.expenses).toBe(37000);
    expect(s.crew).toBe(18000);
    expect(s.profit).toBe(643000 - 37000 - 18000);
  });

  test('empty data does not divide by zero', () => {
    expect(summary(data())).toMatchObject({ avgBooking: 0, conversion: 0, sources: [] });
  });

  test('source names are grouped', () => {
    expect(sourceKey('Referral (Mehra family)')).toBe('Referral');
    expect(sourceKey('  ')).toBe('Unknown');
    expect(sourceKey('instagram')).toBe('Instagram');
  });

  test('review message', () => {
    const t = reviewText({ studio: 'Lens', reviewLink: ' https://g.page/x ' }, { client: 'Ananya Mehra & Kabir' });
    expect(t).toContain('Ananya ji');
    expect(t).toContain('https://g.page/x');
  });
});

describe('pdf html', () => {
  const sample = buildSampleData(TODAY, idGen('s'));
  const b = { ...sample.bookings[0]!, client: '<script>x</script>', gst: true, gstRate: 18, igst: false };
  const d = { ...sample, bookings: [b, ...sample.bookings.slice(1)] };

  test('escapes user text', () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const h = invoiceHtml({ data: d, booking: b, invoiceNo: 'BAY/2026-27/001', date: TODAY, pay: null });
    expect(h).not.toContain('<script>');
    expect(h).toContain('&lt;script&gt;');
  });

  test('GST invoice shows split, GSTIN, words and the QR for the balance', () => {
    const h = invoiceHtml({
      data: d,
      booking: b,
      invoiceNo: 'BAY/2026-27/001',
      date: TODAY,
      pay: { url: 'upi://pay?pa=a%40b', label: 'UPI: a@b' },
    });
    expect(h).toContain('Tax Invoice');
    expect(h).toContain('BAY/2026-27/001');
    expect(h).toContain('CGST @ 9%');
    expect(h).toContain(sample.settings.gstin);
    expect(h).toContain('Rupees Three Lakh Twenty Thousand Only');
    expect(h).toContain('<svg');
    expect(h).toContain('₹2,24,000'); // balance due
  });

  test('non-GST invoice has no tax lines; IGST shows one line', () => {
    const plain = invoiceHtml({ data: d, booking: { ...b, gst: false }, invoiceNo: 'X', date: TODAY });
    expect(plain).not.toContain('GST @');
    expect(plain).not.toContain('Tax Invoice');
    const ig = invoiceHtml({ data: d, booking: { ...b, igst: true }, invoiceNo: 'X', date: TODAY });
    expect(ig).toContain('IGST @ 18%');
    expect(ig).not.toContain('CGST');
  });

  test('quote lists one package or all, with peak markup', () => {
    const lead = sample.leads[0]!;
    const one = quoteHtml({ settings: sample.settings, lead, pkg: sample.packages[1]!, packages: sample.packages, today: TODAY });
    expect(one).toContain('Gold');
    expect(one).not.toContain('Silver');
    expect(one).toContain('₹3,00,000');
    const all = quoteHtml({ settings: sample.settings, lead, pkg: null, packages: sample.packages, today: TODAY, markup: 20 });
    for (const p of sample.packages) expect(all).toContain(p.name);
    expect(all).toContain('₹3,60,000');
    expect(all).toContain('20% peak');
  });

  test('payment request sheet', () => {
    const h = paymentRequestHtml(
      sample.settings,
      { client: 'A', label: 'Advance', amount: 5000, due: TODAY },
      { url: 'upi://x', label: 'UPI: y' },
    );
    expect(h).toContain('₹5,000');
    expect(h).toContain('<svg');
  });
});
