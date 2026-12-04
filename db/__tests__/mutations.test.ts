import * as M7 from '../mutations';
import { assignInvoiceNo, deleteBooking, deletePackage, patchBooking, upsertExpense } from '../mutations';
import { loadAll, replaceAll } from '../repo';
import { migrate } from '../schema';
import { buildSampleData } from '@/lib/sample';
import { fakeDb } from './fakeDb';

const TODAY = '2026-12-03';
const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

async function setup() {
  const db = fakeDb();
  await migrate(db);
  const sample = buildSampleData(TODAY, ids());
  await replaceAll(db, sample);
  return { db, sample };
}

describe('phase 6 mutations', () => {
  test('invoice numbers: sequential, stable per booking, restart in new FY', async () => {
    const { db, sample } = await setup();
    const [b1, b2, b3] = sample.bookings;
    expect(await assignInvoiceNo(db, b1!.id, TODAY)).toBe('SD/2026-27/001');
    expect(await assignInvoiceNo(db, b1!.id, TODAY)).toBe('SD/2026-27/001'); // same booking, same number
    expect(await assignInvoiceNo(db, b2!.id, TODAY)).toBe('SD/2026-27/002');
    expect(await assignInvoiceNo(db, b3!.id, '2027-04-01')).toBe('SD/2027-28/001');
    const d = (await loadAll(db))!;
    expect(d.settings).toMatchObject({ invoiceFy: '2027-28', invoiceNext: 2 });
    expect(d.bookings.find((b) => b.id === b2!.id)!.invoiceNo).toBe('SD/2026-27/002');
  });

  test('GST patch', async () => {
    const { db, sample } = await setup();
    const id = sample.bookings[0]!.id;
    await patchBooking(db, id, { gst: true, gstRate: 12, igst: true });
    expect((await loadAll(db))!.bookings.find((b) => b.id === id)).toMatchObject({ gst: true, gstRate: 12, igst: true });
  });

  test('deleting a booking removes its expenses and unlinks payouts', async () => {
    const { db, sample } = await setup();
    const gill = sample.payouts[0]!.bookingId!;
    await upsertExpense(db, { id: 'x1', bookingId: gill, category: 'Travel', amount: 100, date: TODAY, note: '' });
    await deleteBooking(db, gill);
    const d = (await loadAll(db))!;
    expect(d.expenses.some((x) => x.bookingId === gill)).toBe(false);
    expect(d.payouts).toHaveLength(sample.payouts.length);
    expect(d.payouts.every((p) => p.bookingId === null)).toBe(true);
  });

  test('deleting a package clears links but keeps booking text', async () => {
    const { db, sample } = await setup();
    const gold = sample.packages.find((p) => p.name === 'Gold')!.id;
    await deletePackage(db, gold);
    const d = (await loadAll(db))!;
    expect(d.packages.map((p) => p.name)).not.toContain('Gold');
    expect(d.bookings.some((b) => b.packageId === gold)).toBe(false);
    expect(d.leads.some((l) => l.packageId === gold)).toBe(false);
    expect(d.bookings.find((b) => b.client.startsWith('Ananya'))!.package).toContain('Gold');
  });
});

describe('phase 7 mutations', () => {
  test('shot template set/clear, shot ticks, cascades on event + booking delete', async () => {
    const { db, sample } = await setup();
    const e = sample.events[0]!;
    await M7.setShotTemplate(db, e.type, 'A\nB');
    await M7.setShotDone(db, e.id, 'A', true);
    await M7.setShotDone(db, e.id, 'B', true);
    await M7.setShotDone(db, e.id, 'B', false);
    let d = (await loadAll(db))!;
    expect(d.shotTemplates).toEqual([{ eventType: e.type, items: 'A\nB' }]);
    expect(d.shotDone).toEqual([{ eventId: e.id, item: 'A' }]);
    await M7.setShotTemplate(db, e.type, '  ');
    await M7.deleteEvent(db, e.id);
    d = (await loadAll(db))!;
    expect(d.shotTemplates).toEqual([]);
    expect(d.shotDone).toEqual([]);

    const b6 = sample.labOrders[0]!.bookingId;
    await M7.deleteBooking(db, b6);
    d = (await loadAll(db))!;
    expect(d.labOrders).toEqual([]);
    await M7.deleteBooking(db, sample.contracts[0]!.bookingId);
    expect((await loadAll(db))!.contracts).toEqual([]);
  });

  test('gallery link patch', async () => {
    const { db, sample } = await setup();
    const id = sample.bookings[0]!.id;
    await patchBooking(db, id, { galleryLink: 'https://x.y/z' });
    expect((await loadAll(db))!.bookings.find((b) => b.id === id)!.galleryLink).toBe('https://x.y/z');
  });
});
