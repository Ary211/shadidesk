import { newBookingRecords } from '../builders';
import { invoiceKind, isInterState, isValidInvoicePrefix, isValidSac, stateFromGstin, stateLabel } from '../gst';
import { invoiceHtml, quoteHtml } from '../pdf';
import {
  checkQuote,
  DEFAULT_QUOTE_TERMS,
  eventTypesFromText,
  isExpired,
  latestQuote,
  newQuote,
  parseEvents,
  parseItems,
  quoteToBooking,
  quoteTotal,
  splitTerms,
} from '../quotes';
import { buildSampleData } from '../sample';
import type { Lead, Package, Quote } from '../types';
import { idGen, TODAY } from './helpers';

const lead: Lead = {
  id: 'L1',
  name: 'Neha & Karan',
  phone: '9812345678',
  date: '2027-02-10',
  events: 'Haldi, Sangeet, Shaadi',
  budget: 200000,
  source: 'Instagram',
  stage: 0,
  convertedBookingId: null,
  packageId: null,
};
const gold: Package = {
  crewCount: 2,
  albumCost: 0,
  otherCost: 0,
  id: 'P1',
  name: 'Gold',
  events: 'Haldi, Sangeet, Shaadi',
  deliverables: '2 photographers\n1 cinematographer\nDrone',
  price: 250000,
};

describe('GST helpers', () => {
  test('state from GSTIN, labels, SAC and prefix rules', () => {
    expect(stateFromGstin('03abcde1234f1z5')).toBe('03');
    expect(stateFromGstin('99ABCDE1234F1Z5')).toBe(''); // not a state code
    expect(stateFromGstin('junk')).toBe('');
    expect(stateLabel('07')).toBe('Delhi (07)');
    expect(isValidSac('998383')).toBe(true);
    expect(isValidSac('12345')).toBe(false);
    expect(isValidInvoicePrefix('BAY')).toBe(true);
    expect(isValidInvoicePrefix('STUDIO')).toBe(false); // number would pass 16 characters
  });

  test('IGST when states differ; old manual switch when the client state is unknown', () => {
    expect(isInterState('03', { clientState: '07', igst: false })).toBe(true);
    expect(isInterState('03', { clientState: '03', igst: true })).toBe(false);
    expect(isInterState('03', { clientState: '', igst: true })).toBe(true);
    expect(isInterState('', { clientState: '', igst: false })).toBe(false);
  });

  test('document type', () => {
    expect(invoiceKind('03ABCDE1234F1Z5', true)).toBe('tax');
    expect(invoiceKind('03ABCDE1234F1Z5', false)).toBe('supply');
    expect(invoiceKind('', true)).toBe('bill');
  });
});

describe('quotes', () => {
  test('event types from package text, in order, no repeats', () => {
    expect(eventTypesFromText('Haldi, Sangeet, Shaadi')).toEqual(['Haldi', 'Sangeet', 'Wedding']);
    expect(eventTypesFromText('Pre-wedding + wedding and Reception, Wedding')).toEqual(['Pre-wedding', 'Wedding', 'Reception']);
    expect(eventTypesFromText('')).toEqual([]);
  });

  test('new quote from a lead with a package', () => {
    const q = newQuote({ ...lead, packageId: 'P1' }, { split: '50-50', quoteTerms: '' }, [gold], TODAY, idGen('q'));
    expect(q.items).toEqual([{ name: 'Gold', details: gold.deliverables, amount: 250000, packageId: 'P1' }]);
    expect(q.events.map((e) => e.type)).toEqual(['Haldi', 'Sangeet', 'Wedding']);
    expect(q.events.every((e) => e.date === '2027-02-10')).toBe(true);
    expect(q.split).toBe('50-50');
    expect(q.terms).toBe(DEFAULT_QUOTE_TERMS);
    expect(q.validUntil > TODAY).toBe(true);
  });

  test('new quote without a package uses the budget; a past lead date moves to the future', () => {
    const q = newQuote({ ...lead, date: '2020-01-01' }, { split: '30-40-30', quoteTerms: 'Mine' }, [], TODAY, idGen('q'));
    expect(q.items[0]!.amount).toBe(200000);
    expect(q.events[0]!.date > TODAY).toBe(true);
    expect(q.terms).toBe('Mine');
  });

  test('studio with packages + lead without one: start empty (pick in the sheet), not a budget guess', () => {
    const q = newQuote(lead, { split: '30-40-30', quoteTerms: '' }, [gold], TODAY, idGen('q'));
    expect(q.items).toEqual([]);
    expect(q.events.map((e) => e.type)).toEqual(['Haldi', 'Sangeet', 'Wedding']); // from the lead's text
  });

  test('total, discount and checks', () => {
    const q = newQuote({ ...lead, packageId: 'P1' }, { split: '30-40-30', quoteTerms: '' }, [gold], TODAY, idGen('q'));
    const two: Quote = { ...q, items: [...q.items, { name: 'Album', details: '', amount: 30000, packageId: null }], discount: 20000 };
    expect(quoteTotal(two)).toBe(260000);
    expect(checkQuote(two, TODAY)).toBeNull();
    expect(checkQuote({ ...two, items: [] }, TODAY)?.field).toBe('items');
    expect(checkQuote({ ...two, discount: 280000 }, TODAY)?.field).toBe('discount');
    expect(checkQuote({ ...two, discount: -1 }, TODAY)?.field).toBe('discount');
    expect(checkQuote({ ...two, validUntil: '2020-01-01' }, TODAY)?.field).toBe('validUntil');
    expect(checkQuote({ ...two, items: [{ name: ' ', details: '', amount: 5, packageId: null }] }, TODAY)?.field).toBe('items');
    expect(checkQuote({ ...two, events: [] }, TODAY)?.field).toBe('events');
    expect(isExpired({ ...two, validUntil: '2020-01-01' }, TODAY)).toBe(true);
    expect(isExpired({ ...two, validUntil: '2020-01-01', status: 'accepted' }, TODAY)).toBe(false);
  });

  test('payment terms text', () => {
    expect(splitTerms('30-40-30')).toBe('30% advance to book, 40% 7 days before the first event, 30% within 30 days after the last event.');
    expect(splitTerms('100')).toBe('100% advance to confirm the booking.');
  });

  test('latest quote of a lead', () => {
    const a = { ...newQuote(lead, { split: '100', quoteTerms: '' }, [], TODAY, idGen('a')), created: '2026-01-01' };
    const b = { ...a, id: 'b', created: '2026-02-01' };
    const c = { ...a, id: 'c', leadId: 'other', created: '2026-03-01' };
    expect(latestQuote([a, b, c], 'L1')?.id).toBe('b');
    expect(latestQuote([c], 'L1')).toBeUndefined();
  });

  test('stored JSON is parsed safely', () => {
    expect(parseItems('not json')).toEqual([]);
    expect(parseItems('[{"name":"A","amount":"500","details":7}]')).toEqual([{ name: 'A', details: '7', amount: 500, packageId: null }]);
    expect(
      parseEvents('[{"type":"Haldi","date":"2027-01-01"},{"type":"Party","date":"2027-01-01"},{"type":"Wedding","date":"bad"}]'),
    ).toEqual([{ type: 'Haldi', date: '2027-01-01' }]);
  });

  test('quote accepted -> booking with all events, inclusions and schedule (no re-typing)', () => {
    const q: Quote = {
      ...newQuote({ ...lead, packageId: 'P1' }, { split: '50-50', quoteTerms: '' }, [gold], TODAY, idGen('q')),
      events: [
        { type: 'Wedding', date: '2027-02-11' },
        { type: 'Haldi', date: '2027-02-09' },
      ],
      discount: 10000,
    };
    const r = quoteToBooking({ ...lead, packageId: 'P1' }, q, { gstin: '03ABCDE1234F1Z5', gstRate: 18 }, TODAY, idGen('x'), [gold]);
    expect(r.booking.total).toBe(240000);
    expect(r.booking.client).toBe('Neha & Karan');
    expect(r.booking.package).toBe('Gold: Haldi, Sangeet, Shaadi');
    expect(r.booking.inclusions).toBe(gold.deliverables);
    expect(r.booking.gst).toBe(true);
    expect(r.events.map((e) => e.type)).toEqual(['Haldi', 'Wedding']);
    expect(r.milestones.map((m) => m.amount)).toEqual([120000, 120000]);
    expect(r.milestones.reduce((a, m) => a + m.amount, 0)).toBe(240000);
    expect(r.lead).toMatchObject({ stage: 2, convertedBookingId: r.booking.id });
    expect(r.quote).toMatchObject({ status: 'accepted', bookingId: r.booking.id });
  });
});

describe('new booking with several events', () => {
  test('creates every event; schedule uses the first and last dates', () => {
    const r = newBookingRecords(
      {
        client: 'A',
        phone: '9876543210',
        city: '',
        pkg: 'Gold',
        total: '100000',
        split: '30-40-30',
        inclusions: ' Drone ',
        events: [
          { type: 'Wedding', date: '2027-02-12' },
          { type: 'Haldi', date: '2027-02-10' },
        ],
      },
      TODAY,
      idGen('n'),
    );
    expect(r.events.map((e) => `${e.type} ${e.date}`)).toEqual(['Haldi 2027-02-10', 'Wedding 2027-02-12']);
    expect(r.milestones[1]!.due).toBe('2027-02-03'); // 7 days before the first event
    expect(r.milestones[2]!.due).toBe('2027-03-14'); // 30 days after the last event
    expect(r.booking.inclusions).toBe('Drone');
  });
});

describe('PDFs', () => {
  const sample = buildSampleData(TODAY, idGen('s'));
  const s = { ...sample.settings, state: '03' };
  const b = { ...sample.bookings[0]!, gst: true, gstRate: 18, igst: false, inclusions: '2 photographers\nDrone' };
  const d = { ...sample, settings: s, bookings: [b, ...sample.bookings.slice(1)] };

  test('tax invoice: client GSTIN + other state = IGST, place of supply, SAC, inclusions', () => {
    const h = invoiceHtml({
      data: d,
      booking: { ...b, clientGstin: '07ABCDE1234F1Z5', clientState: '07', clientAddress: 'Saket' },
      invoiceNo: 'BAY/2026-27/001',
      date: TODAY,
    });
    expect(h).toContain('Tax Invoice');
    expect(h).toContain('IGST @ 18%');
    expect(h).toContain('07ABCDE1234F1Z5');
    expect(h).toContain('Place of supply: Delhi (07)');
    expect(h).toContain('998383');
    expect(h).toContain('Drone');
  });

  test('same state: CGST + SGST', () => {
    const h = invoiceHtml({ data: d, booking: { ...b, clientState: '03' }, invoiceNo: 'X', date: TODAY });
    expect(h).toContain('CGST @ 9%');
    expect(h).toContain('Place of supply: Punjab (03)');
  });

  test('Bill of Supply and plain Bill have no tax', () => {
    const sup = invoiceHtml({ data: d, booking: { ...b, gst: false }, invoiceNo: 'X', date: TODAY });
    expect(sup).toContain('Bill of Supply');
    expect(sup).not.toContain('GST @');
    const bill = invoiceHtml({ data: { ...d, settings: { ...s, gstin: '' } }, booking: b, invoiceNo: 'X', date: TODAY });
    expect(bill).toContain('not registered under GST');
    expect(bill).not.toContain('Tax Invoice');
    expect(bill).not.toContain('GST @');
  });

  test('quotation: items, discount, total in words, events, payment terms, escaped', () => {
    const q: Quote = {
      ...newQuote({ ...lead, packageId: 'P1' }, { split: '30-40-30', quoteTerms: '' }, [gold], TODAY, idGen('q')),
      discount: 50000,
      terms: '<b>No refunds</b>',
    };
    const h = quoteHtml({ settings: s, lead: { ...lead, name: '<i>Neha</i>' }, quote: q });
    expect(h).toContain('Quotation');
    expect(h).toContain('Gold');
    expect(h).toContain('Drone');
    expect(h).toContain('− ₹50,000');
    expect(h).toContain('₹2,00,000');
    expect(h).toContain('Rupees Two Lakh Only');
    expect(h).toContain('Sangeet');
    expect(h).toContain('30% advance to book');
    expect(h).toContain('&lt;b&gt;No refunds&lt;/b&gt;');
    expect(h).not.toContain('<i>Neha</i>');
  });
});
