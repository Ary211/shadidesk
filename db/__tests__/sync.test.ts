import * as M from '../mutations';
import { loadAll, replaceAll, saveSettings } from '../repo';
import { migrate } from '../schema';
import { bindStudio, boundStudio, dropTombstones, hasRealData, isUuid, normalizeIds, pendingCount, planStudioSync, resetSyncState, syncOnce, wipeLocal } from '../sync';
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
  muhurat: [], // phone-only (central dates on the server)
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

  test('studio plan: same studio syncs, empty/sample starts fresh, old data asks, other studio switches', () => {
    expect(planStudioSync('s1', 's1', true)).toBe('sync');
    expect(planStudioSync(null, 's1', false)).toBe('fresh');
    expect(planStudioSync(null, 's1', true)).toBe('ask');
    expect(planStudioSync('s0', 's1', true)).toBe('switch');
    expect(planStudioSync('s0', 's1', false)).toBe('switch');
  });

  test('sample data is not "real"; wipe keeps the muhurat dates typed on this phone', async () => {
    const a = await phone();
    await replaceAll(a, buildSampleData(TODAY, ids('a')));
    expect(await hasRealData(a)).toBe(false);
    const muhurat = (await a.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM muhurat_dates'))!.n;
    await wipeLocal(a);
    expect(await loadAll(a)).toBeNull();
    expect((await a.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM bookings'))!.n).toBe(0);
    expect((await a.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM muhurat_dates'))!.n).toBe(muhurat);
    await replaceAll(a, { ...buildSampleData(TODAY, ids('b')), settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false } });
    expect(await hasRealData(a)).toBe(true);
  });

  test('tombstones from a phone that never synced are dropped, live rows stay', async () => {
    const a = await phone();
    await replaceAll(a, { ...buildSampleData(TODAY, ids('a')), settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false } });
    const live = (await loadAll(a))!;
    await M.softDelete(a, 'leads', live.leads[0]!.id);
    expect(await dropTombstones(a)).toBe(1);
    expect((await loadAll(a))!.leads.length).toBe(live.leads.length - 1);
    expect((await a.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM leads WHERE deleted_at IS NOT NULL'))!.n).toBe(0);
  });

  test('binding a studio restarts cursors; resetting cursors keeps the binding', async () => {
    const a = await phone();
    await replaceAll(a, { ...buildSampleData(TODAY, ids('a')), settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false } });
    await syncOnce(a, memoryRemote());
    expect(await pendingCount(a)).toBe(0);
    await bindStudio(a, 'studio-1');
    expect(await boundStudio(a)).toBe('studio-1');
    expect(await pendingCount(a)).toBeGreaterThan(50); // everything goes up once to the new studio
    await resetSyncState(a);
    expect(await boundStudio(a)).toBe('studio-1');
  });

  test('old non-uuid ids get uuids everywhere they are used, then upload without duplicates', async () => {
    const a = await phone();
    await replaceAll(a, { ...buildSampleData(TODAY, ids('old')), settings: { ...buildSampleData(TODAY, ids('x')).settings, isSample: false } });
    const before = norm((await loadAll(a))!);
    let n = 0;
    const changed = await normalizeIds(a, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, '2026-12-04T00:00:00.000Z');
    expect(changed).toBeGreaterThan(10);
    const after = (await loadAll(a))!;
    expect(after.bookings.every((b) => isUuid(b.id))).toBe(true);
    expect(after.milestones.every((m) => isUuid(m.id) && isUuid(m.bookingId))).toBe(true);
    expect(after.events.every((e) => isUuid(e.bookingId) && e.crew.every(isUuid))).toBe(true);
    // Same shape and links, only the ids changed.
    expect(after.bookings.length).toBe(before.bookings.length);
    expect(after.events.flatMap((e) => e.crew).length).toBe(before.events.flatMap((e) => e.crew).length);
    for (const m of after.milestones) expect(after.bookings.some((b) => b.id === m.bookingId)).toBe(true);
    expect(await normalizeIds(a, () => 'never', 'x')).toBe(0); // second run: nothing left to change

    const cloud = memoryRemote();
    await syncOnce(a, cloud);
    const count = cloud.rows.get('bookings')!.size;
    await resetSyncState(a); // e.g. "Upload old data" pressed twice
    await syncOnce(a, cloud);
    expect(cloud.rows.get('bookings')!.size).toBe(count);
  });
});
