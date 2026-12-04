import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { Row } from '@/components/domain';
import { Field } from '@/components/form';
import { CrewLedgerSheet } from '@/components/Phase9b';
import { Sheet, SheetActions } from '@/components/Sheet';
import { Banner, Btn, Card, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { validateCrew, type Errors } from '@/lib/builders';
import { clashes, crewStats } from '@/lib/calc';
import { fmtShort } from '@/lib/dates';
import { payoutsDue } from '@/lib/payouts';
import { parseAmount, rs } from '@/lib/money';
import type { Crew } from '@/lib/types';
import { firstName, normalizeIndianMobile } from '@/lib/whatsapp';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { cloudStudioId, useAuth } from '@/store/useAuth';
import { router } from 'expo-router';
import { callPhone } from '@/utils/share';

export default function CrewScreen() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const cloud = useAuth(() => !!cloudStudioId());
  const [form, setForm] = useState<Crew | 'new' | null>(null);
  const [payFor, setPayFor] = useState<Crew | null>(null);

  const v = useMemo(() => {
    const rows = data.crew.map((x) => ({ x, ...crewStats(x, data.events, data.payouts, today) }));
    return { rows, cl: clashes(data, today), dueTotal: rows.reduce((a, r) => a + r.due, 0), owed: payoutsDue(data, today) };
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
        {cloud ? <Btn label="🔍 Crew dhoondo (freelancers free on your date)" onPress={() => router.push('/crew-find')} /> : null}
      </View>

      {v.owed.length ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Title size={22}>Kisko kitna dena hai</Title>
            <Txt w="bold" color={c.red}>
              {rs(v.dueTotal)}
            </Txt>
          </View>
          {v.owed.map((o) => (
            <Row key={o.crew.id} onPress={() => setPayFor(o.crew)} a11y={`${o.crew.name} payouts`} right={<Txt w="bold">{rs(o.balance)}</Txt>}>
              <Txt w="semibold">{o.crew.name}</Txt>
              <Txt size={14} muted>
                {o.crew.role}
              </Txt>
            </Row>
          ))}
        </Card>
      ) : null}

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
                  <Btn small kind={r.due ? 'primary' : 'plain'} label="Payouts" onPress={() => setPayFor(r.x)} />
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
      <CrewLedgerSheet crew={payFor} onClose={() => setPayFor(null)} />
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
