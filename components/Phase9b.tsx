/**
 * Phase 9b pieces that live inside existing screens:
 *  - DeliveryPlan: due date per delivery stage + delivery links (booking screen, Delivery card)
 *  - CrewLedgerSheet: per-event agreed rate, paid, balance + payout with mode (Crew screen)
 *  - GeneralExpenseSheet: studio expenses not tied to a booking (Reports screen)
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { lastEventDate } from '@/lib/calc';
import { addDays, fmtShort, isValidYMD, todayYMD } from '@/lib/dates';
import { checkLinks, deliveryText, stageDueList } from '@/lib/delivery';
import { parseAmount, parsePositiveAmount, rs } from '@/lib/money';
import { checkPayout, crewLedger, type LedgerRow } from '@/lib/payouts';
import {
  type Booking,
  type Crew,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  PAYMENT_MODES,
  type PaymentMode,
  STAGE_DELIVERED,
  STAGES,
} from '@/lib/types';
import { firstName } from '@/lib/whatsapp';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { openWhatsApp } from '@/utils/share';
import { confirm } from './Dialog';
import { Row } from './domain';
import { ChipSelect, DateField, Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Banner, Btn, Note, Txt } from './ui';

/* ---------- delivery: due dates + links ---------- */

export function DeliveryPlan({ b }: { b: Booking }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [editDues, setEditDues] = useState(false);
  const [links, setLinks] = useState(b.deliveryLinks);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  useEffect(() => setLinks(b.deliveryLinks), [b.deliveryLinks]);

  const evs = data.events.filter((e) => e.bookingId === b.id);
  const last = lastEventDate(evs, b.created);
  const dues = stageDueList(b, last);
  const next = b.stage < STAGE_DELIVERED ? b.stage + 1 : null;
  const late = next !== null && last < today && dues[next]! < today;
  const editor = b.editorCrewId ? data.crew.find((x) => x.id === b.editorCrewId) : undefined;
  const saved = checkLinks(b.deliveryLinks).links;

  const saveLinks = async () => {
    const r = checkLinks(links);
    setLinkErr(r.error);
    if (r.error) return;
    await A.patchBookingFields(b.id, { deliveryLinks: r.links.join('\n') });
  };

  return (
    <View style={{ gap: 10 }}>
      {next !== null ? (
        late ? (
          <Banner>
            Late: "{STAGES[next]}" was due {fmtShort(dues[next]!)}
            {editor ? ` (editor: ${editor.name})` : ''}.
          </Banner>
        ) : (
          <Txt muted>
            Next: {STAGES[next]} by {fmtShort(dues[next]!)}
            {editor ? ` · editor ${editor.name}` : ' · no editor assigned'}
          </Txt>
        )
      ) : null}
      <View style={{ gap: 2 }}>
        {STAGES.map((s, i) =>
          i === 0 ? null : (
            <View key={s} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt size={14} color={i <= b.stage ? c.green : i === next && late ? c.red : c.ink}>
                {i <= b.stage ? '✓ ' : ''}
                {s}
              </Txt>
              <Txt size={14} muted>
                {fmtShort(dues[i]!)}
              </Txt>
            </View>
          ),
        )}
      </View>
      <View style={{ alignItems: 'flex-start' }}>
        <Btn small label="Edit due dates" onPress={() => setEditDues(true)} />
      </View>

      <Field
        label="Delivery links (Google Drive / WeTransfer), one per line"
        multiline
        value={links}
        onChangeText={setLinks}
        error={linkErr ?? undefined}
        placeholder="https://drive.google.com/..."
        autoCapitalize="none"
        style={{ minHeight: 70 }}
      />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Btn small label="Save links" disabled={links === b.deliveryLinks} onPress={() => void saveLinks()} />
        {saved.length ? (
          <Btn
            small
            kind="whatsapp"
            label="Send links on WhatsApp"
            onPress={() => void openWhatsApp(b.phone, deliveryText(firstName(b.client), data.settings.studio, saved))}
          />
        ) : null}
      </View>
      <Note>Links only: photos stay on your Drive / WeTransfer.</Note>
      <DueSheet visible={editDues} b={b} dues={dues} onClose={() => setEditDues(false)} />
    </View>
  );
}

function DueSheet({ visible, b, dues, onClose }: { visible: boolean; b: Booking; dues: string[]; onClose: () => void }) {
  const [f, setF] = useState<string[]>(dues);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (visible) {
      setF(dues);
      setErr('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Delivery due dates">
      <Note>Defaults count from the last event. Change any date; the rest stay as they are.</Note>
      {STAGES.map((s, i) =>
        i === 0 ? null : (
          <DateField key={s} label={s} value={f[i]!} onChange={(v) => setF((x) => x.map((d, j) => (j === i ? v : d)))} />
        ),
      )}
      {err ? <Banner>{err}</Banner> : null}
      <SheetActions>
        <Btn label="Reset to defaults" onPress={async () => (await A.patchBookingFields(b.id, { stageDues: {} })) && onClose()} />
        <Btn
          label="Save"
          kind="primary"
          onPress={async () => {
            if (f.some((d, i) => i > 0 && !isValidYMD(d))) return setErr('Every stage needs a valid date');
            // Store only the dates that differ from the defaults, so later event changes still move the rest.
            const stageDues: Record<string, string> = { ...b.stageDues };
            f.forEach((d, i) => {
              if (i > 0 && d !== dues[i]) stageDues[String(i)] = d;
            });
            if (await A.patchBookingFields(b.id, { stageDues })) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/* ---------- crew ledger: per event agreed rate / paid / balance ---------- */

export function CrewLedgerSheet({ crew, onClose }: { crew: Crew | null; onClose: () => void }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [pay, setPay] = useState<{ row: LedgerRow | null } | null>(null);
  const [rateFor, setRateFor] = useState<LedgerRow | null>(null);
  const led = useMemo(() => (crew ? crewLedger(crew, data, today) : null), [crew, data, today]);
  const hist = crew ? data.payouts.filter((p) => p.crewId === crew.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const evLabel = (id: string | null) => {
    const e = id ? data.events.find((x) => x.id === id) : undefined;
    const b = e ? data.bookings.find((x) => x.id === e.bookingId) : undefined;
    return e ? `${e.type} ${fmtShort(e.date)}${b ? ' · ' + firstName(b.client) : ''}` : 'General';
  };

  return (
    <Sheet visible={!!crew} onClose={onClose} title={crew ? `${crew.name}: kisko kitna` : ''}>
      {crew && led ? (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt muted>
              Earned {rs(led.earned)} · Paid {rs(led.paid)}
            </Txt>
            <Txt w="bold" color={led.balance ? c.red : c.green}>
              {led.balance ? `Due ${rs(led.balance)}` : 'Clear'}
            </Txt>
          </View>
          {led.upcoming ? <Note>Upcoming events: {rs(led.upcoming)} (counted once the event date comes)</Note> : null}
          <Btn label={`Pay ${firstName(crew.name)}`} kind="primary" onPress={() => setPay({ row: null })} />
          {led.rows.length === 0 ? <Txt muted>Not assigned to any event yet.</Txt> : null}
          {led.rows.map((r, i) => (
            <Row
              key={r.event.id}
              last={i === led.rows.length - 1}
              right={
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt w="bold">{rs(r.rate)}</Txt>
                  <Txt size={13} color={r.balance && r.due ? c.red : c.green}>
                    {!r.due ? 'upcoming' : r.balance ? `${rs(r.balance)} due` : 'paid'}
                  </Txt>
                </View>
              }
              actions={
                <>
                  <Btn small label="Rate" onPress={() => setRateFor(r)} />
                  {r.balance && r.due ? <Btn small kind="primary" label="Pay" onPress={() => setPay({ row: r })} /> : null}
                </>
              }
            >
              <Txt w="semibold">
                {r.event.type} · {fmtShort(r.event.date)}
              </Txt>
              <Txt size={14} muted>
                {r.booking ? firstName(r.booking.client) : ''}
                {r.paid ? ` · paid ${rs(r.paid)}` : ''}
                {r.event.rates?.[crew.id] !== undefined ? ' · agreed rate' : ''}
              </Txt>
            </Row>
          ))}
          {hist.length ? (
            <View style={{ gap: 4 }}>
              <Txt w="semibold">Payouts</Txt>
              {hist.map((p) => (
                <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <Txt size={14} style={{ flex: 1 }}>
                    {fmtShort(p.date)} · {evLabel(p.eventId)}
                    {p.mode ? ` · ${p.mode}` : ''}
                  </Txt>
                  <Txt w="semibold" size={14}>
                    {rs(p.amount)}
                  </Txt>
                  <Btn
                    small
                    kind="ghost"
                    label="✕"
                    accessibilityLabel={`Delete payout ${rs(p.amount)}`}
                    onPress={() => confirm(`Delete payout of ${rs(p.amount)}?`, () => A.deletePayout(p.id))}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      <PaySheet crew={crew} target={pay} balance={led?.balance ?? 0} onClose={() => setPay(null)} />
      <RateSheet crew={crew} row={rateFor} onClose={() => setRateFor(null)} />
    </Sheet>
  );
}

function PaySheet({
  crew,
  target,
  balance,
  onClose,
}: {
  crew: Crew | null;
  target: { row: LedgerRow | null } | null;
  balance: number;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayYMD());
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [err, setErr] = useState('');
  const row = target?.row ?? null;
  useEffect(() => {
    if (target) {
      const a = row ? row.balance : balance;
      setAmount(a ? String(a) : '');
      setDate(todayYMD());
      setErr('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return (
    <Sheet visible={!!target && !!crew} onClose={onClose} title={row ? `Pay for ${row.event.type} ${fmtShort(row.event.date)}` : 'Payout'}>
      <Field label="Amount paid (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} error={err || undefined} />
      <DateField label="Date" value={date} onChange={setDate} />
      <ChipSelect label="Paid by" options={PAYMENT_MODES} value={mode} onChange={setMode} scroll />
      {row ? <Note>Also counted as a cost of {row.booking ? firstName(row.booking.client) : 'this'} booking.</Note> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save"
          kind="primary"
          onPress={async () => {
            const amt = parsePositiveAmount(amount);
            const e = checkPayout(amt);
            if (e) return setErr(e);
            if (!isValidYMD(date) || date > addDays(todayYMD(), 1)) return setErr('Pick a valid date (not in the future)');
            if (crew && (await A.recordPayout(crew.id, amt!, date, null, { eventId: row?.event.id ?? null, mode }))) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

function RateSheet({ crew, row, onClose }: { crew: Crew | null; row: LedgerRow | null; onClose: () => void }) {
  const [rate, setRate] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (row) {
      setRate(String(row.rate));
      setErr('');
    }
  }, [row]);
  return (
    <Sheet visible={!!row && !!crew} onClose={onClose} title="Agreed rate for this event">
      {crew ? <Note>Normal rate: {rs(crew.rate)} per event. Change it here only for this event.</Note> : null}
      <Field label="Agreed rate (₹)" keyboardType="number-pad" value={rate} onChangeText={setRate} error={err || undefined} />
      <SheetActions>
        <Btn
          label="Use normal rate"
          onPress={async () => crew && row && (await A.setCrewRate(row.event.id, crew.id, null)) && onClose()}
        />
        <Btn
          label="Save"
          kind="primary"
          onPress={async () => {
            const r = parseAmount(rate);
            if (r === null || r > 10_000_000) return setErr('Enter a rate (0 or more)');
            if (crew && row && (await A.setCrewRate(row.event.id, crew.id, r))) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/* ---------- general expenses (not tied to a booking) ---------- */

export function GeneralExpenseSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [category, setCategory] = useState<ExpenseCategory>('Equipment rent');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayYMD());
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (visible) {
      setAmount('');
      setNote('');
      setDate(todayYMD());
      setErr('');
    }
  }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Studio expense">
      <Note>Rent, software, equipment, ads... anything not for one booking.</Note>
      <ChipSelect label="Category" options={EXPENSE_CATEGORIES} value={category} onChange={setCategory} scroll />
      <Field label="Amount (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} error={err || undefined} />
      <DateField label="Date" value={date} onChange={setDate} />
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Office rent December" />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save"
          kind="primary"
          onPress={async () => {
            const amt = parsePositiveAmount(amount);
            if (amt === null || amt > 100_000_000) return setErr('Amount must be more than 0');
            if (!isValidYMD(date)) return setErr('Pick a valid date');
            if (await A.saveExpense({ bookingId: null, category, amount: amt, date, note: note.trim().slice(0, 300) })) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

