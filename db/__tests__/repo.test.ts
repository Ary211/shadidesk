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

  test('v10 rebuilds bookings/expenses/contracts: rows kept, old stages remapped, links intact', async () => {
    const db = fakeDb();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    for (let v = 0; v < 9; v++) await db.execAsync(MIGRATIONS[v]!);
    await db.execAsync('PRAGMA user_version = 9;');
    const t = '2020-01-01T00:00:00.000Z';
    for (const [id, stage] of [['b0', 0], ['b1', 1], ['b2', 2], ['b3', 3], ['b4', 4], ['b5', 5]] as const)
      await db.runAsync(
        "INSERT INTO bookings (id, client, phone, total, created, stage, updated_at, invoice_no) VALUES (?, 'C', '9', 100, '2026-01-01', ?, ?, 'X/1')",
        id,
        stage,
        t,
      );
    await db.runAsync("INSERT INTO events (id, booking_id, type, date, updated_at) VALUES ('e1', 'b1', 'Wedding', '2026-12-10', ?)", t);
    await db.runAsync("INSERT INTO expenses (id, booking_id, category, amount, date, updated_at) VALUES ('x1', 'b1', 'Travel', 50, '2026-12-10', ?)", t);
    await db.runAsync("INSERT INTO contracts (id, booking_id, terms, created, updated_at) VALUES ('k1', 'b1', 'T', '2026', ?)", t);
    await migrate(db);
    const rows = await db.getAllAsync<{ id: string; stage: number; updated_at: string; invoice_no: string; stage_dues: string }>(
      'SELECT id, stage, updated_at, invoice_no, stage_dues FROM bookings ORDER BY id',
    );
    expect(rows.map((r) => r.stage)).toEqual([0, 3, 2, 4, 5, 6]);
    expect(rows.every((r) => r.updated_at === t && r.invoice_no === 'X/1' && r.stage_dues === '{}')).toBe(true);
    expect(await db.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);
    expect((await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM expenses WHERE id = 'x1'"))?.n).toBe(1);
    expect((await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM contracts WHERE id = 'k1'"))?.n).toBe(1);
    // The new rules: stage 6 allowed, 7 not; booking-less expenses and quote terms allowed; foreign keys still on.
    await db.runAsync("UPDATE bookings SET stage = 6 WHERE id = 'b0'");
    await expect(db.runAsync("UPDATE bookings SET stage = 7 WHERE id = 'b0'")).rejects.toThrow();
    await db.runAsync("INSERT INTO expenses (id, booking_id, category, amount, date, updated_at) VALUES ('g', NULL, 'Other', 5, '2026-12-10', ?)", t);
    await db.runAsync("INSERT INTO contracts (id, booking_id, quote_id, terms, created, updated_at) VALUES ('k2', NULL, 'q1', 'T', '2026', ?)", t);
    await expect(
      db.runAsync("INSERT INTO events (id, booking_id, type, date, updated_at) VALUES ('e2', 'missing', 'Wedding', '2026-12-10', ?)", t),
    ).rejects.toThrow();
    const idx = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('expenses', 'contracts')");
    expect(idx.map((i) => i.name).filter((n) => n.startsWith('idx_')).sort()).toEqual(['idx_contracts_booking', 'idx_expenses_booking']);
  });

  test('phase 9b fields round-trip: agreed rate, payout event/mode, stage dues, links, general expense, quote terms', async () => {
    const db = fakeDb();
    await migrate(db);
    const d = buildSampleData(TODAY, ids());
    const e = d.events.find((x) => x.crew.length)!;
    const c = e.crew[0]!;
    const b = d.bookings[0]!;
    const next = {
      ...d,
      bookings: d.bookings.map((x) => (x.id === b.id ? { ...x, stage: 6, stageDues: { '3': '2027-01-10' }, deliveryLinks: 'https://we.tl/x' } : x)),
      events: d.events.map((x) => (x.id === e.id ? { ...x, rates: { [c]: 7777 } } : x)),
      payouts: [{ id: 'po', crewId: c, bookingId: e.bookingId, amount: 500, date: TODAY, eventId: e.id, mode: 'UPI' as const }],
      expenses: [...d.expenses, { id: 'gen', bookingId: null, category: 'Other' as const, amount: 900, date: TODAY, note: 'Rent' }],
      contracts: [
        ...d.contracts,
        { id: 'qk', bookingId: null, quoteId: 'q1', terms: 'T', created: TODAY, acceptedAt: '', acceptedName: '', acceptedIp: '', acceptedDevice: '' },
      ],
    };
    await replaceAll(db, next);
    const got = (await loadAll(db))!;
    expect(got.bookings.find((x) => x.id === b.id)).toMatchObject({ stage: 6, stageDues: { '3': '2027-01-10' }, deliveryLinks: 'https://we.tl/x' });
    expect(got.events.find((x) => x.id === e.id)!.rates).toEqual({ [c]: 7777 });
    expect(got.payouts).toEqual([next.payouts[0]]);
    expect(got.expenses.find((x) => x.id === 'gen')).toMatchObject({ bookingId: null });
    expect(got.contracts.find((x) => x.id === 'qk')).toMatchObject({ bookingId: null, quoteId: 'q1' });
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
