import { loadAll, replaceAll, setMuhurat } from '../repo';
import { migrate, MIGRATIONS } from '../schema';
import { buildSampleData, emptyData } from '@/lib/sample';
import { fakeDb } from './fakeDb';

const TODAY = '2026-12-03';
const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};
const sorted = <T extends { id: string }>(a: T[]) => [...a].sort((x, y) => x.id.localeCompare(y.id));

describe('db', () => {
  test('fresh DB has no settings -> loadAll returns null (first launch)', async () => {
    const db = fakeDb();
    await migrate(db);
    expect(await loadAll(db)).toBeNull();
    const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(v?.user_version).toBe(MIGRATIONS.length);
  });

  test('v4 renames old Shaadi events to Wedding and bumps updated_at', async () => {
    const db = fakeDb();
    for (let v = 0; v < 3; v++) await db.execAsync(MIGRATIONS[v]!);
    await db.execAsync('PRAGMA user_version = 3; PRAGMA foreign_keys = OFF;');
    await db.runAsync(
      "INSERT INTO events (id, booking_id, type, date, time, venue, updated_at) VALUES ('e1', 'b1', 'Shaadi', '2026-12-10', '', '', '2020-01-01T00:00:00.000Z')",
    );
    await db.runAsync("INSERT INTO shot_templates (event_type, items, updated_at) VALUES ('Shaadi', 'Pheras', '2020-01-01T00:00:00.000Z')");
    await migrate(db);
    const e = await db.getFirstAsync<{ type: string; updated_at: string }>("SELECT type, updated_at FROM events WHERE id = 'e1'");
    expect(e?.type).toBe('Wedding');
    expect(e!.updated_at > '2020-01-01T00:00:00.000Z').toBe(true);
    const t = await db.getFirstAsync<{ event_type: string }>('SELECT event_type FROM shot_templates');
    expect(t?.event_type).toBe('Wedding');
  });

  test('migrate twice is harmless', async () => {
    const db = fakeDb();
    await migrate(db);
    await migrate(db);
  });

  test('sample data round-trips through SQLite unchanged', async () => {
    const db = fakeDb();
    await migrate(db);
    const sample = buildSampleData(TODAY, ids());
    await replaceAll(db, sample);
    const got = (await loadAll(db))!;
    expect(got.settings).toEqual(sample.settings);
    expect(got.muhurat).toEqual(sample.muhurat);
    for (const k of ['bookings', 'milestones', 'crew', 'payouts', 'leads', 'packages', 'expenses', 'labOrders', 'contracts'] as const) {
      expect(sorted(got[k] as { id: string }[])).toEqual(sorted(sample[k] as { id: string }[]));
    }
    // events: compare with crew order-insensitive
    const norm = (e: (typeof sample.events)[number]) => ({ ...e, crew: [...e.crew].sort() });
    expect(sorted(got.events).map(norm)).toEqual(sorted(sample.events).map(norm));
  });

  test('clear all keeps settings + muhurat, hides old rows (soft delete), and sample can come back', async () => {
    const db = fakeDb();
    await migrate(db);
    const sample = buildSampleData(TODAY, ids());
    await replaceAll(db, sample);
    await replaceAll(db, emptyData({ ...sample.settings, isSample: false }), { keepMuhurat: true });
    const got = (await loadAll(db))!;
    expect(got.bookings).toEqual([]);
    expect(got.crew).toEqual([]);
    expect(got.events).toEqual([]);
    expect(got.settings.studio).toBe('Lens & Lights Studio');
    expect(got.settings.isSample).toBe(false);
    expect(got.muhurat).toHaveLength(sample.muhurat.length);
    // rows still physically there, marked deleted (needed for sync later)
    const raw = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM bookings WHERE deleted_at IS NOT NULL');
    expect(raw?.n).toBe(6);

    await replaceAll(
      db,
      buildSampleData(TODAY, () => 'x' + Math.random().toString(36).slice(2)),
    );
    expect((await loadAll(db))!.bookings).toHaveLength(6);
  });

  test('a failing write rolls back everything', async () => {
    const db = fakeDb();
    await migrate(db);
    const sample = buildSampleData(TODAY, ids());
    await replaceAll(db, sample);
    const bad = buildSampleData(TODAY, () => 'n' + Math.random());
    bad.events.push({ ...bad.events[0]!, id: 'orphan', bookingId: 'no-such-booking' }); // foreign key fails mid-way
    await expect(replaceAll(db, bad)).rejects.toThrow();
    const after = (await loadAll(db))!;
    expect(sorted(after.bookings)).toEqual(sorted(sample.bookings));
    expect((await loadAll(db))!.bookings).toHaveLength(6);
  });

  test('restoring the same data again (same ids) works and revives soft-deleted rows', async () => {
    const db = fakeDb();
    await migrate(db);
    const sample = buildSampleData(TODAY, ids());
    await replaceAll(db, sample);
    await replaceAll(db, emptyData(sample.settings), { keepMuhurat: true });
    await replaceAll(db, sample);
    const got = (await loadAll(db))!;
    expect(got.bookings).toHaveLength(6);
    expect(got.events.reduce((a, e) => a + e.crew.length, 0)).toBe(sample.events.reduce((a, e) => a + e.crew.length, 0));
  });

  test('setMuhurat replaces the list and can restore a removed date', async () => {
    const db = fakeDb();
    await migrate(db);
    await replaceAll(db, emptyData());
    await setMuhurat(db, ['2027-01-15', '2027-01-18']);
    await setMuhurat(db, ['2027-01-18']);
    expect((await loadAll(db))!.muhurat).toEqual(['2027-01-18']);
    await setMuhurat(db, ['2027-01-15', '2027-01-18', '2027-01-15']);
    expect((await loadAll(db))!.muhurat).toEqual(['2027-01-15', '2027-01-18']);
  });
});
