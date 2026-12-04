import * as M from '../mutations';
import { loadAll, replaceAll } from '../repo';
import { migrate } from '../schema';
import { pendingCount, syncOnce } from '../sync';
import { booking, data, ms } from '@/lib/__tests__/helpers';
import { baakiAmount, msOf, paidAmount } from '@/lib/calc';
import { receiptView } from '@/lib/receipt';
import { fakeDb } from './fakeDb';
import { memoryRemote } from './memoryRemote';

async function phone() {
  const db = fakeDb();
  await migrate(db);
  await replaceAll(db, data({ bookings: [booking()], milestones: [ms(), ms({ id: 'm2', label: 'Final', amount: 70000, due: '2026-12-20' })] }));
  return db;
}
const m1 = async (db: Awaited<ReturnType<typeof phone>>) => (await loadAll(db))!.milestones.find((m) => m.id === 'm1')!;

test('part-payments: balance drops, milestone paid only when covered', async () => {
  const db = await phone();
  await M.recordPayment(db, await m1(db), { id: 'p1', amount: 10000, mode: 'Cash', date: '2026-12-01' });
  let d = (await loadAll(db))!;
  expect(d.milestones.find((m) => m.id === 'm1')).toMatchObject({ paid: false, received: 10000 });
  expect(paidAmount(msOf(d, 'b1'))).toBe(10000);
  expect(baakiAmount(100000, msOf(d, 'b1'))).toBe(90000);

  await M.recordPayment(db, await m1(db), { id: 'p2', amount: 20000, mode: 'UPI', date: '2026-12-02' });
  d = (await loadAll(db))!;
  expect(d.milestones.find((m) => m.id === 'm1')).toMatchObject({ paid: true, paidOn: '2026-12-02', mode: 'UPI', received: 30000 });
  expect(paidAmount(msOf(d, 'b1'))).toBe(30000); // not counted twice
});

test('paying the whole amount at once keeps the old simple way (no extra row)', async () => {
  const db = await phone();
  await M.recordPayment(db, await m1(db), { id: 'p1', amount: 30000, mode: 'Cash', date: '2026-12-01' });
  const d = (await loadAll(db))!;
  expect(d.payments).toEqual([]);
  expect(d.milestones.find((m) => m.id === 'm1')).toMatchObject({ paid: true });
});

test('receipt numbers: each part gets one, the receipt lists parts, numbers are never repeated', async () => {
  const db = await phone();
  await M.recordPayment(db, await m1(db), { id: 'p1', amount: 10000, mode: 'Cash', date: '2026-12-01' });
  await M.assignReceiptNos(db, 'b1', '2026-12-01');
  await M.recordPayment(db, await m1(db), { id: 'p2', amount: 20000, mode: 'UPI', date: '2026-12-02' });
  await M.assignReceiptNos(db, 'b1', '2026-12-02');
  const d = (await loadAll(db))!;
  const v = receiptView(d, d.bookings[0]!, '2026-12-02');
  expect(v.payments.map((p) => [p.label, p.amount, p.receiptNo])).toEqual([
    ['Advance (part)', 10000, 'BAY-2026-0001'],
    ['Advance (part)', 20000, 'BAY-2026-0002'],
  ]);
  expect(v.no).toBe('BAY-2026-0002');
  expect(v.balance).toBe(70000);
});

test('server numbering: numbers come from claim(), the phone counter is untouched', async () => {
  const db = await phone();
  await M.recordPayment(db, await m1(db), { id: 'p1', amount: 10000, mode: 'Cash', date: '2026-12-01' });
  const claim = jest.fn(async (n: number) => Array.from({ length: n }, (_, i) => `BAY-2026-00${41 + i}`));
  await M.assignReceiptNos(db, 'b1', '2026-12-01', claim);
  await M.assignReceiptNos(db, 'b1', '2026-12-01', claim); // nothing left: no second call
  expect(claim).toHaveBeenCalledTimes(1);
  const d = (await loadAll(db))!;
  expect(d.payments[0]!.receiptNo).toBe('BAY-2026-0041');
  expect(d.settings.receiptNext).toBe(1);
});

test('undo removes hand-recorded parts; delete one part un-pays the milestone', async () => {
  const db = await phone();
  await M.recordPayment(db, await m1(db), { id: 'p1', amount: 10000, mode: 'Cash', date: '2026-12-01' });
  await M.recordPayment(db, await m1(db), { id: 'p2', amount: 20000, mode: 'Cash', date: '2026-12-02' });
  await M.deletePayment(db, 'p2');
  let d = (await loadAll(db))!;
  expect(d.milestones.find((m) => m.id === 'm1')).toMatchObject({ paid: false, received: 10000 });
  await M.unpayMilestone(db, await m1(db));
  d = (await loadAll(db))!;
  expect(d.payments).toEqual([]);
});

test('online (Razorpay) payments come down from the cloud but are never pushed back', async () => {
  const cloud = memoryRemote();
  const db = await phone();
  await syncOnce(db, cloud);
  // The webhook writes this on the server.
  cloud.rows.set('payments', new Map([['rp1', {
    id: 'rp1', booking_id: 'b1', milestone_id: 'm1', amount: 30000, mode: 'UPI', paid_on: '2026-12-03', receipt_no: 'BAY-2026-0009',
    source: 'razorpay', ref: 'pay_ABC123456789', updated_at: '2099-01-01T00:00:00.000Z', deleted_at: null, server_updated_at: '2099-01-01T00:00:00.000Z',
  }]]));
  const r = await syncOnce(db, cloud);
  expect(r.pulled).toBeGreaterThanOrEqual(1); // (+ its own first upload echoing back)
  expect(r.pushed).toBe(0);
  expect(await pendingCount(db)).toBe(0);
  const d = (await loadAll(db))!;
  expect(d.payments[0]).toMatchObject({ source: 'razorpay', amount: 30000, receiptNo: 'BAY-2026-0009' });
  // and a delete attempt on the phone does nothing
  await M.deletePayment(db, 'rp1');
  expect((await loadAll(db))!.payments).toHaveLength(1);
});
