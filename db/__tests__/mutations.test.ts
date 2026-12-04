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
    expect(await assignInvoiceNo(db, b1!.id, TODAY)).toBe('BAY/2026-27/001');
    expect(await assignInvoiceNo(db, b1!.id, TODAY)).toBe('BAY/2026-27/001'); // same booking, same number
    expect(await assignInvoiceNo(db, b2!.id, TODAY)).toBe('BAY/2026-27/002');
    expect(await assignInvoiceNo(db, b3!.id, '2027-04-01')).toBe('BAY/2027-28/001');
    const d = (await loadAll(db))!;
    expect(d.settings).toMatchObject({ invoiceFy: '2027-28', invoiceNext: 2 });
    expect(d.bookings.find((b) => b.id === b2!.id)!.invoiceNo).toBe('BAY/2026-27/002');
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
    await M7.deleteBooking(db, sample.contracts[0]!.bookingId!);
    expect((await loadAll(db))!.contracts).toEqual([]);
  });

  test('gallery link patch', async () => {
    const { db, sample } = await setup();
    const id = sample.bookings[0]!.id;
    await patchBooking(db, id, { galleryLink: 'https://x.y/z' });
    expect((await loadAll(db))!.bookings.find((b) => b.id === id)!.galleryLink).toBe('https://x.y/z');
  });
});

describe('Bayana phase 1: receipt numbers', () => {
  test('numbered in payment order, stable on repeat, per studio series, never reused', async () => {
    const { db, sample } = await setup();
    const gill = sample.bookings.find((b) => b.client.startsWith('Harpreet'))!; // 2 paid milestones
    const bansal = sample.bookings.find((b) => b.client.startsWith('Pooja'))!; // 3 paid milestones
    await M7.assignReceiptNos(db, gill.id, TODAY);
    await M7.assignReceiptNos(db, gill.id, TODAY); // second tap: nothing new
    await M7.assignReceiptNos(db, bansal.id, TODAY);
    let d = (await loadAll(db))!;
    const nos = (bid: string) =>
      d.milestones
        .filter((m) => m.bookingId === bid && m.paid)
        .sort((a, b) => a.paidOn.localeCompare(b.paidOn))
        .map((m) => m.receiptNo);
    expect(nos(gill.id)).toEqual(['BAY-2026-0001', 'BAY-2026-0002']);
    expect(nos(bansal.id)).toEqual(['BAY-2026-0003', 'BAY-2026-0004', 'BAY-2026-0005']);
    expect(d.milestones.filter((m) => !m.paid).every((m) => m.receiptNo === '')).toBe(true);
    expect(d.settings).toMatchObject({ receiptYear: '2026', receiptNext: 6 });

    // un-mark then re-mark a payment: it keeps its number, the counter does not move
    const m = d.milestones.find((x) => x.receiptNo === 'BAY-2026-0001')!;
    await M7.upsertMilestone(db, { ...m, paid: false, paidOn: '', mode: '' });
    await M7.upsertMilestone(db, { ...m, paid: true, paidOn: TODAY, mode: 'Cash' });
    await M7.assignReceiptNos(db, gill.id, TODAY);
    d = (await loadAll(db))!;
    expect(d.milestones.find((x) => x.id === m.id)!.receiptNo).toBe('BAY-2026-0001');
    expect(d.settings.receiptNext).toBe(6);
  });
});
