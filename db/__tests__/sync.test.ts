import * as M from '../mutations';
import { loadAll, replaceAll, saveSettings } from '../repo';
import { migrate } from '../schema';
import { planFirstSync, prepareForUser, syncOnce, wipeLocal } from '../sync';
import { buildSampleData } from '@/lib/sample';
import type { Data } from '@/lib/types';
import { fakeDb } from './fakeDb';
import { memoryRemote } from './memoryRemote';

const TODAY = '2026-12-03';
const ids = (p: string) => {
  let n = 0;
  return () => `${p}-${++n}`;
};
const sortById = <T extends { id: string }>(a: T[]) => [...a].sort((x, y) => x.id.localeCompare(y.id));
const norm = (d: Data) => ({
  ...d,
  bookings: sortById(d.bookings),
  events: sortById(d.events).map((e) => ({ ...e, crew: [...e.crew].sort() })),
  milestones: sortById(d.milestones),
  crew: sortById(d.crew),
  payouts: sortById(d.payouts),
  leads: sortById(d.leads),
  packages: sortById(d.packages),
  expenses: sortById(d.expenses),
});

async function phone() {
  const db = fakeDb();
  await migrate(db);
  return db;
}
// updated_at comes from the wall clock; make sure two writes in a test never share a millisecond.
const later = () => new Promise((r) => setTimeout(r, 3));

describe('cloud sync', () => {
  test('phone A uploads, new phone B downloads the same data', async () => {
    const cloud = memoryRemote();
    const a = await phone();
    const real = { ...buildSampleData(TODAY, ids('a')), settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false } };
    await replaceAll(a, real);
    const r1 = await syncOnce(a, cloud);
    expect(r1.pushed).toBeGreaterThan(50);

    const b = await phone();
    const r2 = await syncOnce(b, cloud);
    expect(r2.pulled).toBe(r1.pushed);
    expect(norm((await loadAll(b))!)).toEqual(norm((await loadAll(a))!));
  });

  test('edits and deletes flow both ways; newer edit wins', async () => {
    const cloud = memoryRemote();
    const a = await phone();
    await replaceAll(a, {
      ...buildSampleData(TODAY, ids('a')),
      settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false },
    });
    await syncOnce(a, cloud);
    const b = await phone();
    await syncOnce(b, cloud);

    const dA = (await loadAll(a))!;
    const bk = dA.bookings[0]!;
    // A edits notes, then B edits the same booking later -> B wins everywhere.
    await M.patchBooking(a, bk.id, { notes: 'from A' });
    await later();
    await M.patchBooking(b, bk.id, { notes: 'from B' });
    // B deletes a lead, A adds an expense.
    const lead = dA.leads[0]!;
    await M.softDelete(b, 'leads', lead.id);
    await M.upsertExpense(a, { id: 'exp-new', bookingId: bk.id, category: 'Travel', amount: 1500, date: TODAY, note: 'cab' });

    await syncOnce(a, cloud);
    await syncOnce(b, cloud);
    await syncOnce(a, cloud);

    const fa = (await loadAll(a))!;
    const fb = (await loadAll(b))!;
    expect(norm(fa)).toEqual(norm(fb));
    expect(fa.bookings.find((x) => x.id === bk.id)!.notes).toBe('from B');
    expect(fa.leads.some((l) => l.id === lead.id)).toBe(false);
    expect(fb.expenses.some((x) => x.id === 'exp-new')).toBe(true);
  });

  test('an older write never overwrites a newer one (local side)', async () => {
    const cloud = memoryRemote();
    const a = await phone();
    const b = await phone();
    const base = { ...buildSampleData(TODAY, ids('a')), settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false } };
    await replaceAll(a, base);
    await syncOnce(a, cloud);
    await syncOnce(b, cloud);
    const id = base.bookings[0]!.id;
    await M.patchBooking(a, id, { notes: 'old' });
    await later();
    await M.patchBooking(b, id, { notes: 'new' });
    await syncOnce(b, cloud); // cloud has 'new'
    await syncOnce(a, cloud); // A pulls 'new'; its own 'old' push is rejected by the server
    expect((await loadAll(a))!.bookings.find((x) => x.id === id)!.notes).toBe('new');
    expect((await loadAll(b))!.bookings.find((x) => x.id === id)!.notes).toBe('new');
  });

  test('a failed push is retried next time (nothing is lost offline)', async () => {
    const cloud = memoryRemote();
    const a = await phone();
    await replaceAll(a, {
      ...buildSampleData(TODAY, ids('a')),
      settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false },
    });
    cloud.failNext = true;
    await expect(syncOnce(a, cloud)).rejects.toThrow('network down');
    await syncOnce(a, cloud);
    const b = await phone();
    await syncOnce(b, cloud);
    expect((await loadAll(b))!.bookings).toHaveLength(6);
  });

  test('settings sync (single row)', async () => {
    const cloud = memoryRemote();
    const a = await phone();
    await replaceAll(a, {
      ...buildSampleData(TODAY, ids('a')),
      settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false },
    });
    await syncOnce(a, cloud);
    const b = await phone();
    await syncOnce(b, cloud);
    await later();
    await saveSettings(b, { ...(await loadAll(b))!.settings, studio: 'Naya Naam' });
    await syncOnce(b, cloud);
    await syncOnce(a, cloud);
    expect((await loadAll(a))!.settings.studio).toBe('Naya Naam');
  });

  test('first-sync plan + wipe for sample data', async () => {
    expect(planFirstSync(true, true)).toBe('replace-sample');
    expect(planFirstSync(true, false)).toBe('keep-sample');
    expect(planFirstSync(false, true)).toBe('merge');
    const a = await phone();
    await replaceAll(a, buildSampleData(TODAY, ids('a')));
    await prepareForUser(a, 'u1');
    await wipeLocal(a);
    expect(await loadAll(a)).toBeNull();
    const n = await a.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM bookings');
    expect(n?.n).toBe(0);
  });
});
