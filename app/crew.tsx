import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { Row } from '@/components/domain';
import { ChipSelect, DateField, Field } from '@/components/form';
import { Sheet, SheetActions } from '@/components/Sheet';
import { Banner, Btn, Card, Screen, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { validateCrew, type Errors } from '@/lib/builders';
import { clashes, crewStats } from '@/lib/calc';
import { fmtShort, todayYMD } from '@/lib/dates';
import { parseAmount, parsePositiveAmount, rs } from '@/lib/money';
import type { Crew } from '@/lib/types';
import { firstName, normalizeIndianMobile } from '@/lib/whatsapp';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { callPhone } from '@/utils/share';

export default function CrewScreen() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [form, setForm] = useState<Crew | 'new' | null>(null);
  const [payFor, setPayFor] = useState<Crew | null>(null);

  const v = useMemo(() => {
    const rows = data.crew.map((x) => ({ x, ...crewStats(x, data.events, data.payouts, today) }));
    return { rows, cl: clashes(data, today), dueTotal: rows.reduce((a, r) => a + r.due, 0) };
  }, [data, today]);

  const name = (id: string) => data.crew.find((x) => x.id === id)?.name ?? '?';

  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <View>
          <Txt muted>
            {data.crew.length} people · {rs(v.dueTotal)} payouts due
          </Txt>
        </View>
        {data.crew.length ? <Btn label="+ New crew member" kind="primary" onPress={() => setForm('new')} /> : null}
      </View>

      {v.cl.length ? (
        v.cl.map((x) => (
          <Banner key={x.date + x.crewId}>
            {name(x.crewId)} {fmtShort(x.date)} is assigned to {x.items.length} places on{' '}
            {x.items.map((i) => `${firstName(i.booking.client)} (${i.event.type} ${i.event.time})`).join(', ')}
          </Banner>
        ))
      ) : data.crew.length ? (
        <Banner tone="green">No crew clashes.</Banner>
      ) : null}

      {v.rows.length === 0 ? (
        <Card>
          <Txt muted>No crew yet. Add your photographers, videographers and editors here, then assign them to events.</Txt>
          <Btn label="+ Add first crew member" kind="primary" onPress={() => setForm('new')} />
        </Card>
      ) : (
        <Card>
          {v.rows.map((r, i) => (
            <Row
              key={r.x.id}
              last={i === v.rows.length - 1}
              onPress={() => setForm(r.x)}
              a11y={`${r.x.name} edit`}
              actions={
                <>
                  <Btn small kind={r.due ? 'primary' : 'plain'} label="Payout" onPress={() => setPayFor(r.x)} />
                  {r.x.phone ? <Btn small label="Call" onPress={() => void callPhone(r.x.phone)} /> : null}
                  <Btn
                    small
                    kind="ghost"
                    label="Delete"
                    onPress={() =>
                      confirm(`Delete ${r.x.name}? They will be removed from events too. (Payout history is kept.)`, () =>
                        A.deleteCrew(r.x.id),
                      )
                    }
                  />
                </>
              }
            >
              <Txt w="bold">{r.x.name}</Txt>
              <Txt size={14} muted>
                {r.x.role} · {rs(r.x.rate)}/event
              </Txt>
              <Txt size={14}>
                Done {r.done} · Upcoming {r.upcoming} · Earned {rs(r.earned)} · Paid {rs(r.paid)}
              </Txt>
              <Txt w="bold" size={14} color={r.due ? c.red : c.green}>
                {r.due ? `Payout due ${rs(r.due)}` : 'Payout clear'}
              </Txt>
            </Row>
          ))}
        </Card>
      )}

      <CrewSheet target={form} onClose={() => setForm(null)} />
      <PayoutSheet crew={payFor} onClose={() => setPayFor(null)} />
    </Screen>
  );
}

function CrewSheet({ target, onClose }: { target: Crew | 'new' | null; onClose: () => void }) {
  const editing = target && target !== 'new' ? target : null;
  const [f, setF] = useState({ name: '', role: '', rate: '', phone: '' });
  const [err, setErr] = useState<Errors<'name' | 'role' | 'rate' | 'phone'>>({});
  useEffect(() => {
    if (target) {
      setF(
        editing
          ? { name: editing.name, role: editing.role, rate: String(editing.rate), phone: editing.phone }
          : { name: '', role: '', rate: '', phone: '' },
      );
      setErr({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <Sheet visible={!!target} onClose={onClose} title={editing ? 'Edit crew' : 'New crew member'}>
      <Field label="Name" value={f.name} onChangeText={set('name')} error={err.name} />
      <Field label="Role" placeholder="Candid photographer" value={f.role} onChangeText={set('role')} error={err.role} />
      <Field label="Rate per event (₹)" keyboardType="number-pad" value={f.rate} onChangeText={set('rate')} error={err.rate} />
      <Field label="Phone (optional)" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} error={err.phone} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label={editing ? 'Save' : 'Add'}
          kind="primary"
          onPress={async () => {
            const e = validateCrew(f);
            setErr(e);
            if (Object.keys(e).length) return;
            const ok = await A.saveCrew({
              id: editing?.id,
              name: f.name.trim(),
              role: f.role.trim(),
              rate: parseAmount(f.rate) ?? 0,
              phone: f.phone.trim() ? (normalizeIndianMobile(f.phone) ?? '') : '',
            });
            if (ok) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

function PayoutSheet({ crew, onClose }: { crew: Crew | null; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const today = useToday();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayYMD());
  const [bookingId, setBookingId] = useState<string>('');
  const [err, setErr] = useState('');

  const st = crew ? crewStats(crew, data.events, data.payouts, today) : null;
  // Bookings this person worked on (newest first), so the payout can count as that booking's expense.
  const worked = useMemo(() => {
    if (!crew) return [];
    const ids = new Set(data.events.filter((e) => e.crew.includes(crew.id)).map((e) => e.bookingId));
    return data.bookings.filter((b) => ids.has(b.id)).reverse();
  }, [crew, data]);

  useEffect(() => {
    if (crew && st) {
      setAmount(st.due ? String(st.due) : '');
      setDate(todayYMD());
      setBookingId('');
      setErr('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew?.id]);

  const NONE = '';
  return (
    <Sheet visible={!!crew} onClose={onClose} title={crew ? `Payout to ${crew.name}` : 'Payout'}>
      {crew && st ? (
        <Txt>
          Due: <Txt w="bold">{rs(st.due)}</Txt> ({st.done} events × {rs(crew.rate)} − {rs(st.paid)} paid)
        </Txt>
      ) : null}
      <Field label="Amount paid (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} error={err} />
      <DateField label="Date" value={date} onChange={setDate} />
      {worked.length ? (
        <ChipSelect
          label="For which booking? (optional, counted as a cost in its profit)"
          options={[NONE, ...worked.map((b) => b.id)]}
          value={bookingId}
          onChange={setBookingId}
          render={(id) => (id ? firstName(data.bookings.find((b) => b.id === id)?.client ?? '?') : 'None')}
          scroll
        />
      ) : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save"
          kind="primary"
          onPress={async () => {
            const amt = parsePositiveAmount(amount);
            if (amt === null) return setErr('Amount must be more than 0');
            if (crew && (await A.recordPayout(crew.id, amt, date, bookingId || null))) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}
