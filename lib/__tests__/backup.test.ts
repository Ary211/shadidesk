import { backupFileName, makeBackup, parseBackup } from '../backup';
import { buildSampleData } from '../sample';
import { idGen, TODAY } from './helpers';

describe('backup', () => {
  const sample = buildSampleData(TODAY, idGen('s'));

  test('own format round-trips exactly (except the sample flag)', () => {
    const json = JSON.stringify(makeBackup(sample, '2026-12-03T10:00:00.000Z'));
    const r = parseBackup(json, TODAY, idGen('n'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.format).toBe('shaadidesk');
    expect(r.data).toEqual({ ...sample, settings: { ...sample.settings, isSample: false } });
    expect(r.counts).toEqual({ bookings: 6, events: 12, payments: 17, crew: 5, leads: 5 });
  });

  test('rejects junk', () => {
    expect(parseBackup('not json', TODAY, idGen())).toMatchObject({ ok: false });
    expect(parseBackup('[]', TODAY, idGen())).toMatchObject({ ok: false });
    expect(parseBackup('{"hello":1}', TODAY, idGen())).toMatchObject({ ok: false });
    expect(parseBackup('null', TODAY, idGen())).toMatchObject({ ok: false });
  });

  test('refuses a backup from a newer app version', () => {
    const r = parseBackup(JSON.stringify({ ...makeBackup(sample, ''), version: 99 }), TODAY, idGen());
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('update') });
  });

  test('cleans broken records and dangling links', () => {
    const bad = makeBackup(sample, '');
    const b0 = sample.bookings[0]!.id;
    const c0 = sample.crew[0]!.id;
    bad.data = {
      ...sample,
      bookings: [...sample.bookings, { ...sample.bookings[0]! }], // duplicate id
      events: [
        { ...sample.events[0]!, crew: [c0, 'ghost', c0] },
        { ...sample.events[1]!, id: 'orphan', bookingId: 'missing' },
        { ...sample.events[2]!, id: 'baddate', date: '2027-02-30' },
      ],
      milestones: [{ ...sample.milestones[0]!, amount: -5 as number }],
      payouts: [{ id: 'p', crewId: 'ghost', bookingId: null, amount: 100, date: TODAY, eventId: null, mode: '' }],
      leads: [{ ...sample.leads[0]!, convertedBookingId: 'missing' }],
      muhurat: ['2027-01-15', 'junk', '2027-01-15'],
    };
    const r = parseBackup(JSON.stringify(bad), TODAY, idGen());
    if (!r.ok) throw new Error(r.error);
    expect(r.data.bookings).toHaveLength(6);
    expect(r.data.events.map((e) => e.id)).toEqual([sample.events[0]!.id]);
    expect(r.data.events[0]!.crew).toEqual([c0]);
    expect(r.data.milestones[0]!.amount).toBe(0);
    expect(r.data.payouts).toEqual([]);
    expect(r.data.leads[0]!.convertedBookingId).toBeNull();
    expect(r.data.muhurat).toEqual(['2027-01-15']);
    expect(r.data.events[0]!.bookingId).toBe(b0);
  });

  test('imports the old web prototype format', () => {
    const proto = {
      v: 1,
      settings: {
        studio: 'Lens & Lights Studio',
        owner: 'A',
        phone: '9800000000',
        upi: 'x@upi',
        split: '50-50',
        markup: 25,
        tmpl: 'R {client}',
        qtmpl: 'Q {name}',
      },
      bookings: [
        {
          id: 'b1',
          client: 'Ananya',
          phone: '9810011223',
          city: 'Chd',
          pkg: 'Gold',
          total: 320000,
          created: '2026-10-04',
          notes: 'n',
          stage: 0,
          lock: true,
          events: [{ id: 'e1', type: 'Haldi', date: '2026-12-09', time: '10:00', venue: 'V', crew: ['c1'] }],
          ms: [
            { id: 'm1', label: 'Advance (30%)', amt: 96000, due: '2026-10-04', paid: true, paidOn: '2026-10-06', mode: 'UPI' },
            { id: 'm2', label: 'Baaki', amt: 224000, due: '2026-12-04', paid: false, paidOn: '', mode: '' },
          ],
        },
      ],
      crew: [{ id: 'c1', name: 'Rohit', role: 'Candid', rate: 6000, phone: '9876500011', paid: 6000 }],
      leads: [
        { id: 'l1', name: 'Tanvi', phone: '9888011122', date: '2027-01-15', events: 'Haldi', budget: 150000, src: 'Instagram', stage: 1 },
      ],
      sample: true,
      muhurat: ['2027-01-15'],
    };
    const r = parseBackup(JSON.stringify(proto), TODAY, idGen('n'));
    if (!r.ok) throw new Error(r.error);
    expect(r.format).toBe('prototype');
    expect(r.data.settings).toMatchObject({
      split: '50-50',
      markup: 25,
      reminderTemplate: 'R {client}',
      quoteTemplate: 'Q {name}',
      isSample: false,
    });
    expect(r.data.bookings[0]).toMatchObject({ id: 'b1', package: 'Gold', total: 320000 });
    expect(r.data.events[0]).toMatchObject({ bookingId: 'b1', type: 'Haldi', crew: ['c1'] });
    expect(r.data.milestones.map((m) => [m.amount, m.paid, m.paidOn, m.mode])).toEqual([
      [96000, true, '2026-10-06', 'UPI'],
      [224000, false, '', ''],
    ]);
    expect(r.data.payouts).toEqual([{ id: 'n1', crewId: 'c1', bookingId: null, amount: 6000, date: TODAY, eventId: null, mode: '' }]);
    expect(r.data.leads[0]).toMatchObject({ source: 'Instagram', stage: 1, convertedBookingId: null });
    expect(r.data.muhurat).toEqual(['2027-01-15']);
  });

  test('prototype backup with missing pieces still loads', () => {
    const r = parseBackup(
      JSON.stringify({ settings: {}, bookings: [{ client: 'X', ms: [{ amt: '5,000', due: '2026-12-10' }] }] }),
      TODAY,
      idGen('n'),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.data.settings.studio).toBe('My Studio');
    expect(r.data.bookings[0]).toMatchObject({ id: 'n1', client: 'X', total: 0, created: TODAY, lock: true });
    expect(r.data.milestones[0]).toMatchObject({ amount: 5000, bookingId: 'n1' });
    expect(r.data.muhurat.length).toBeGreaterThan(10); // default list
  });

  test('file name', () => {
    expect(backupFileName('Lens & Lights Studio', TODAY)).toBe('bayana-lens-lights-studio-2026-12-03.json');
    expect(backupFileName('!!!', TODAY)).toBe('bayana-studio-2026-12-03.json');
  });
});
