/**
 * SQLite schema + migrations, tracked with PRAGMA user_version.
 * To change the schema later: APPEND a new migration. Never edit an old one —
 * phones that already ran it would never see the change.
 *
 * Every synced table has updated_at (ISO timestamp, for Phase 6 last-write-wins) and
 * deleted_at (soft delete: rows are hidden, not removed, so a delete can be synced too).
 */
import type { SQLiteDatabase } from 'expo-sqlite';

export const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    studio TEXT NOT NULL,
    owner TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    upi TEXT NOT NULL DEFAULT '',
    split TEXT NOT NULL DEFAULT '30-40-30',
    markup INTEGER NOT NULL DEFAULT 20,
    reminder_template TEXT NOT NULL,
    quote_template TEXT NOT NULL,
    is_sample INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE bookings (
    id TEXT PRIMARY KEY NOT NULL,
    client TEXT NOT NULL,
    phone TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    package TEXT NOT NULL DEFAULT '',
    total INTEGER NOT NULL,
    created TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    stage INTEGER NOT NULL DEFAULT 0 CHECK (stage BETWEEN 0 AND 5),
    lock INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE events (
    id TEXT PRIMARY KEY NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    type TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL DEFAULT '',
    venue TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_events_booking ON events(booking_id);
  CREATE INDEX idx_events_date ON events(date);

  CREATE TABLE crew (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    rate_per_event INTEGER NOT NULL DEFAULT 0,
    phone TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE event_crew (
    event_id TEXT NOT NULL REFERENCES events(id),
    crew_id TEXT NOT NULL REFERENCES crew(id),
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    PRIMARY KEY (event_id, crew_id)
  );
  CREATE INDEX idx_event_crew_crew ON event_crew(crew_id);

  CREATE TABLE milestones (
    id TEXT PRIMARY KEY NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    label TEXT NOT NULL,
    amount INTEGER NOT NULL,
    due TEXT NOT NULL,
    paid INTEGER NOT NULL DEFAULT 0,
    paid_on TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_milestones_booking ON milestones(booking_id);

  CREATE TABLE crew_payouts (
    id TEXT PRIMARY KEY NOT NULL,
    crew_id TEXT NOT NULL REFERENCES crew(id),
    booking_id TEXT REFERENCES bookings(id),
    amount INTEGER NOT NULL,
    date TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_payouts_crew ON crew_payouts(crew_id);

  CREATE TABLE leads (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    date TEXT NOT NULL,
    events_text TEXT NOT NULL DEFAULT '',
    budget INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT '',
    stage INTEGER NOT NULL DEFAULT 0 CHECK (stage BETWEEN 0 AND 3),
    converted_booking_id TEXT REFERENCES bookings(id),
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE muhurat_dates (
    date TEXT PRIMARY KEY NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE app_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
  // v2: GST invoices, packages, expenses, review link
  `
  ALTER TABLE settings ADD COLUMN gstin TEXT NOT NULL DEFAULT '';
  ALTER TABLE settings ADD COLUMN address TEXT NOT NULL DEFAULT '';
  ALTER TABLE settings ADD COLUMN gst_rate INTEGER NOT NULL DEFAULT 18;
  ALTER TABLE settings ADD COLUMN invoice_prefix TEXT NOT NULL DEFAULT 'SD';
  ALTER TABLE settings ADD COLUMN invoice_fy TEXT NOT NULL DEFAULT '';
  ALTER TABLE settings ADD COLUMN invoice_next INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE settings ADD COLUMN review_link TEXT NOT NULL DEFAULT '';

  ALTER TABLE bookings ADD COLUMN gst INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bookings ADD COLUMN gst_rate INTEGER NOT NULL DEFAULT 18;
  ALTER TABLE bookings ADD COLUMN igst INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bookings ADD COLUMN invoice_no TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN package_id TEXT;

  ALTER TABLE leads ADD COLUMN package_id TEXT;

  CREATE TABLE packages (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    events_text TEXT NOT NULL DEFAULT '',
    deliverables TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE expenses (
    id TEXT PRIMARY KEY NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    category TEXT NOT NULL,
    amount INTEGER NOT NULL,
    date TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_expenses_booking ON expenses(booking_id);
  `,
  // v3: contracts, lab orders, shot lists, gallery link
  `
  ALTER TABLE settings ADD COLUMN contract_template TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN gallery_link TEXT NOT NULL DEFAULT '';

  CREATE TABLE lab_orders (
    id TEXT PRIMARY KEY NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    lab TEXT NOT NULL,
    item TEXT NOT NULL DEFAULT '',
    sent TEXT NOT NULL,
    expected TEXT NOT NULL DEFAULT '',
    received TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_lab_orders_booking ON lab_orders(booking_id);

  CREATE TABLE contracts (
    id TEXT PRIMARY KEY NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    terms TEXT NOT NULL,
    created TEXT NOT NULL,
    accepted_at TEXT NOT NULL DEFAULT '',
    accepted_name TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_contracts_booking ON contracts(booking_id);

  CREATE TABLE shot_templates (
    event_type TEXT PRIMARY KEY NOT NULL,
    items TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE shot_done (
    event_id TEXT NOT NULL REFERENCES events(id),
    item TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    PRIMARY KEY (event_id, item)
  );
  `,
  // v4: the app is in English now: event type 'Shaadi' becomes 'Wedding' (updated_at bumped so it syncs)
  `
  UPDATE events SET type = 'Wedding', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE type = 'Shaadi';
  UPDATE shot_templates SET event_type = 'Wedding', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE event_type = 'Shaadi' AND NOT EXISTS (SELECT 1 FROM shot_templates WHERE event_type = 'Wedding');
  `,
  // v5: receipt numbers (BAY-2026-0001) per paid milestone + the studio's counter
  `
  ALTER TABLE milestones ADD COLUMN receipt_no TEXT NOT NULL DEFAULT '';
  ALTER TABLE settings ADD COLUMN receipt_year TEXT NOT NULL DEFAULT '';
  ALTER TABLE settings ADD COLUMN receipt_next INTEGER NOT NULL DEFAULT 1;
  `,
  // v6: team: who edits/delivers a booking (a crew member with the Editor role) + event marked done by crew
  `
  ALTER TABLE bookings ADD COLUMN editor_crew_id TEXT;
  ALTER TABLE events ADD COLUMN done INTEGER NOT NULL DEFAULT 0;
  `,
  // v7: muhurat. Central dates (per region) are cached here; the studio's own add/hide marks sync.
  // The old muhurat_dates table stays: it is the fallback list until central dates have been downloaded.
  `
  CREATE TABLE muhurat_overrides (
    date TEXT PRIMARY KEY NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('add', 'hide')),
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE muhurat_central (
    date TEXT NOT NULL,
    region TEXT NOT NULL,
    PRIMARY KEY (date, region)
  );
  `,
  // v8: payments. Part-payments (and online ones from the server) against milestones; gateway fee estimate.
  `
  CREATE TABLE payments (
    id TEXT PRIMARY KEY NOT NULL,
    booking_id TEXT NOT NULL,
    milestone_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    mode TEXT NOT NULL DEFAULT '',
    paid_on TEXT NOT NULL DEFAULT '',
    receipt_no TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    ref TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX payments_milestone ON payments (milestone_id);
  ALTER TABLE settings ADD COLUMN gateway_fee REAL NOT NULL DEFAULT 2;
  `,
  // v9: GST invoice details (studio state, SAC, client GSTIN/state/address), package inclusions on bookings, quotations.
  `
  ALTER TABLE settings ADD COLUMN state TEXT NOT NULL DEFAULT '';
  ALTER TABLE settings ADD COLUMN sac TEXT NOT NULL DEFAULT '998383';
  ALTER TABLE settings ADD COLUMN quote_terms TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN client_gstin TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN client_state TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN client_address TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN inclusions TEXT NOT NULL DEFAULT '';
  CREATE TABLE quotes (
    id TEXT PRIMARY KEY NOT NULL,
    lead_id TEXT NOT NULL,
    created TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    items TEXT NOT NULL DEFAULT '[]',
    discount INTEGER NOT NULL DEFAULT 0,
    events_json TEXT NOT NULL DEFAULT '[]',
    split TEXT NOT NULL DEFAULT '30-40-30',
    terms TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    booking_id TEXT,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX quotes_lead ON quotes (lead_id);
  `,
  // v10: crew payouts per event (agreed rate, mode), 7 delivery stages with due dates + links, general expenses,
  // terms links on quotes with acceptance proof. The table rebuilds (stage check, nullable booking ids) run first,
  // in REBUILDS[9]; this part only adds columns.
  `
  ALTER TABLE event_crew ADD COLUMN rate INTEGER;
  ALTER TABLE crew_payouts ADD COLUMN event_id TEXT;
  ALTER TABLE crew_payouts ADD COLUMN mode TEXT NOT NULL DEFAULT '';
  ALTER TABLE bookings ADD COLUMN stage_dues TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE bookings ADD COLUMN delivery_links TEXT NOT NULL DEFAULT '';
  ALTER TABLE contracts ADD COLUMN quote_id TEXT;
  ALTER TABLE contracts ADD COLUMN accepted_ip TEXT NOT NULL DEFAULT '';
  ALTER TABLE contracts ADD COLUMN accepted_device TEXT NOT NULL DEFAULT '';
  `,
  // v11: Wasooli Autopilot: on/off per booking (on by default; works only on Pro), and the reminder days.
  `
  ALTER TABLE bookings ADD COLUMN autopilot INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE settings ADD COLUMN autopilot_days TEXT NOT NULL DEFAULT '-3,0,3,7';
  `,
  // v12: Date Hold Token: the refund policy shown on the token payment message.
  `
  ALTER TABLE settings ADD COLUMN hold_refund_policy TEXT NOT NULL DEFAULT '';
  `,
  // v13: Profit per booking: package cost defaults and the profit warning/target.
  `
  ALTER TABLE packages ADD COLUMN crew_count INTEGER NOT NULL DEFAULT 2;
  ALTER TABLE packages ADD COLUMN album_cost INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE packages ADD COLUMN other_cost INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE settings ADD COLUMN profit_warn INTEGER NOT NULL DEFAULT 20;
  ALTER TABLE settings ADD COLUMN profit_target INTEGER NOT NULL DEFAULT 35;
  `,
];

/**
 * Rebuild a table with a changed definition (SQLite can't alter a CHECK or NOT NULL), keeping every row:
 * the official "make other kinds of table schema changes" steps. Runs with foreign keys OFF (see migrate).
 * `edit` changes the stored CREATE TABLE text; columns and their order stay the same.
 */
async function rebuild(db: SQLiteDatabase, table: string, edit: (sql: string) => string, after = ''): Promise<void> {
  const row = await db.getFirstAsync<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", table);
  if (!row) return;
  const created = edit(row.sql).replace(new RegExp(`^CREATE TABLE "?${table}"?`), `CREATE TABLE ${table}_new`);
  if (!created.startsWith(`CREATE TABLE ${table}_new`)) throw new Error(`rebuild ${table}: unexpected schema`);
  const idx = await db.getAllAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL",
    table,
  );
  await db.execAsync(`${created};
    INSERT INTO ${table}_new SELECT * FROM ${table};
    ${after}
    DROP TABLE ${table};
    ALTER TABLE ${table}_new RENAME TO ${table};`);
  for (const i of idx) await db.execAsync(i.sql);
}

/** Old delivery stage (6 stages) -> new (7 stages): the same label keeps the same meaning. */
export const OLD_STAGE_TO_NEW = [0, 3, 2, 4, 5, 6] as const;

/** Steps run before MIGRATIONS[i], inside its transaction, with foreign keys off. */
export const REBUILDS: Record<number, (db: SQLiteDatabase) => Promise<void>> = {
  9: async (db) => {
    // 7 delivery stages. updated_at is not bumped: every phone and the server remap their own copy the same way.
    await rebuild(
      db,
      'bookings',
      (sql) => sql.replace('CHECK (stage BETWEEN 0 AND 5)', 'CHECK (stage BETWEEN 0 AND 6)'),
      `UPDATE bookings_new SET stage = CASE stage ${OLD_STAGE_TO_NEW.map((n, o) => `WHEN ${o} THEN ${n}`).join(' ')} ELSE stage END;`,
    );
    // General expenses (no booking) and terms links on a quote (no booking yet).
    await rebuild(db, 'expenses', (sql) => sql.replace('booking_id TEXT NOT NULL REFERENCES', 'booking_id TEXT REFERENCES'));
    await rebuild(db, 'contracts', (sql) => sql.replace('booking_id TEXT NOT NULL REFERENCES', 'booking_id TEXT REFERENCES'));
  },
};

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version]!;
    const next = version + 1;
    const pre = REBUILDS[version];
    // Foreign keys can only be switched off outside a transaction; checked again right after.
    if (pre) await db.execAsync('PRAGMA foreign_keys = OFF;');
    try {
      await db.withTransactionAsync(async () => {
        if (pre) await pre(db);
        await db.execAsync(sql);
        await db.execAsync(`PRAGMA user_version = ${next}`);
      });
    } finally {
      if (pre) await db.execAsync('PRAGMA foreign_keys = ON;');
    }
    version = next;
  }
}
