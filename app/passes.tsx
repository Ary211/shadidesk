/** Booking pass: open passes from studios near me, my sent/taken passes, and the referral hisaab. */
import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { confirm } from '@/components/Dialog';
import { ChipSelect, Field } from '@/components/form';
import { Banner, Btn, Card, Chip, Kpi, Note, Screen, Title, Txt } from '@/components/ui';
import { SkeletonList } from '@/components/Motion';
import { useTheme } from '@/hooks/useTheme';
import { fmtShort } from '@/lib/dates';
import { rs } from '@/lib/money';
import {
  budgetText,
  expiresIn,
  feeText,
  type MyPass,
  nextActions,
  type OpenPass,
  PASS_STATUS_LABEL,
  type PassAction,
  referralHisaab,
} from '@/lib/passes';
import { upiLink } from '@/lib/upi';
import { acceptPass, endPass, myPasses, openPasses, PassError, passBooked, passFeePaid, passFeeReceived, sharePass } from '@/services/passes';
import { cloudStudioId, useAuth } from '@/store/useAuth';
import { useStore } from '@/store/useStore';
import { openWhatsApp } from '@/utils/share';

type Tab = 'open' | 'mine' | 'hisaab';
const TABS: readonly Tab[] = ['open', 'mine', 'hisaab'];
const TAB_LABEL: Record<Tab, string> = { open: 'Open passes', mine: 'My passes', hisaab: 'Referral hisaab' };

const ACTION_LABEL: Record<PassAction, string> = {
  share: 'Share client details',
  cancel: 'Cancel pass',
  declined: 'Client ne mana kiya',
  booked: 'Client booked',
  fee_paid: 'I paid the fee',
  fee_received: 'Fee received',
};

export default function Passes() {
  const { c } = useTheme();
  const sid = useAuth(() => cloudStudioId());
  const studioName = useStore((s) => s.data.settings.studio);
  const [tab, setTab] = useState<Tab>('open');
  const [open, setOpen] = useState<OpenPass[]>([]);
  const [mine, setMine] = useState<MyPass[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  const [value, setValue] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!sid) return;
    setState('loading');
    try {
      const [o, m] = await Promise.all([openPasses(sid), myPasses(sid)]);
      setOpen(o);
      setMine(m);
      setState('ok');
    } catch {
      setState('error');
    }
  }, [sid]);
  useEffect(() => void load(), [load]);

  if (!sid) {
    return (
      <Screen>
        <Title size={28}>Booking pass</Title>
        <Banner tone="gold">Booking pass needs a studio account (owner or manager) and internet.</Banner>
      </Screen>
    );
  }

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg('');
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      setMsg(e instanceof PassError ? e.message : 'Could not do that. Try again.');
    }
  };

  const doAction = (p: MyPass, a: PassAction) => {
    switch (a) {
      case 'share':
        return confirm(
          `Share ${p.clientName}'s name and number with ${p.otherStudio}? They get it as a new lead.`,
          () => act(() => sharePass(sid, p.id), 'Client details shared ✓'),
          'Share',
        );
      case 'cancel':
        return confirm('Cancel this pass?', () => act(() => endPass(sid, p.id, 'cancelled'), 'Cancelled'), 'Cancel pass');
      case 'declined':
        return confirm('Client ne mana kar diya?', () => act(() => endPass(sid, p.id, 'declined'), 'Marked: client said no'), 'Yes');
      case 'booked': {
        const v = Number((value[p.id] ?? '').replace(/[,\s]/g, ''));
        if (!(v > 0)) return setMsg('Enter the final booking value first.');
        return act(() => passBooked(sid, p.id, v), 'Marked booked ✓ Fee is now due.');
      }
      case 'fee_paid':
        return act(() => passFeePaid(sid, p.id), 'Marked paid ✓ The other studio will confirm.');
      case 'fee_received':
        return act(() => passFeeReceived(sid, p.id), 'Closed ✓');
    }
  };

  const h = referralHisaab(mine);
  return (
    <Screen>
      <Title size={28}>Booking pass</Title>
      <Note>Full on a date? Pass the client to another studio and earn a referral fee. Fees are paid directly, studio to studio.</Note>
      <ChipSelect<Tab> options={TABS} render={(t) => TAB_LABEL[t]} value={tab} onChange={setTab} scroll />
      {state === 'error' ? <Banner tone="gold">No internet. Booking pass needs internet.</Banner> : null}
      {msg ? <Txt w="semibold">{msg}</Txt> : null}

      {state === 'loading' && !open.length && !mine.length ? <SkeletonList rows={2} /> : null}
      {tab === 'open' ? (
        open.length === 0 && state === 'ok' ? (
          <Card>
            <Txt muted>No open passes in your city right now (only dates you're free on are shown).</Txt>
          </Card>
        ) : (
          open.map((p) => (
            <Card key={p.id}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <Txt w="bold">{p.dates.map(fmtShort).join(', ')}</Txt>
                <Chip tone="gold" label={`Fee ${feeText(p)}`} />
              </View>
              <Txt>
                {p.city}
                {p.events ? ` · ${p.events}` : ''}
              </Txt>
              <Txt size={14} muted>
                {budgetText(p)} · from {p.studio} · {expiresIn(p.expiresAt, new Date())}
              </Txt>
              <Btn
                small
                kind="primary"
                label="Accept"
                onPress={() => confirm(`Take this client for ${feeText(p)} referral fee?`, () => act(() => acceptPass(sid, p.id), 'Accepted ✓ Waiting for them to share the client.'), 'Accept')}
              />
            </Card>
          ))
        )
      ) : null}

      {tab === 'mine'
        ? mine.length === 0 && state === 'ok'
          ? (
              <Card>
                <Txt muted>No passes yet. Use "Booking pass karo" on a lead or a booking.</Txt>
                <Btn small label="Go to leads" onPress={() => router.push('/leads')} />
              </Card>
            )
          : mine.map((p) => (
              <Card key={p.id}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <Chip label={p.direction === 'sent' ? 'Sent' : 'Taken'} />
                  <Txt w="bold">{p.dates.map(fmtShort).join(', ')}</Txt>
                  <Chip tone={p.status === 'closed' ? 'green' : ['cancelled', 'declined', 'expired'].includes(p.status) ? 'red' : 'gold'} label={PASS_STATUS_LABEL[p.status]} />
                </View>
                <Txt size={14}>
                  {p.city}
                  {p.events ? ` · ${p.events}` : ''} · fee {feeText(p)}
                  {p.feeDue != null ? ` = ${rs(p.feeDue)}` : ''}
                </Txt>
                {p.otherStudio ? (
                  <Txt size={14} muted>
                    {p.direction === 'sent' ? 'Taken by' : 'From'} {p.otherStudio}
                  </Txt>
                ) : null}
                {p.clientName ? (
                  <Txt size={14}>
                    Client: {p.clientName} · {p.clientPhone}
                  </Txt>
                ) : null}
                {p.direction === 'taken' && p.status === 'shared' ? (
                  <Field label="Final booking value (₹)" keyboardType="number-pad" value={value[p.id] ?? ''} onChangeText={(v) => setValue({ ...value, [p.id]: v })} />
                ) : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {nextActions(p).map((a) => (
                    <Btn key={a} small kind={a === 'cancel' || a === 'declined' ? 'ghost' : 'primary'} label={ACTION_LABEL[a]} onPress={() => void doAction(p, a)} />
                  ))}
                  {p.direction === 'taken' && p.status === 'booked' && p.feeDue && p.otherUpi ? (
                    <Btn
                      small
                      kind="whatsapp"
                      label={`Pay ${rs(p.feeDue)} by UPI`}
                      onPress={() => void Linking.openURL(upiLink({ vpa: p.otherUpi, payee: p.otherStudio, amount: p.feeDue ?? 0, note: 'Bayana referral fee' })).catch(() => setMsg('No UPI app found on this phone.'))}
                    />
                  ) : null}
                  {p.direction === 'sent' && p.status === 'booked' && p.otherPhone ? (
                    <Btn
                      small
                      kind="whatsapp"
                      label="Remind fee"
                      onPress={() =>
                        void openWhatsApp(
                          p.otherPhone,
                          `Namaste ${p.otherStudio} 🙏 Booking pass (${p.city}, ${p.dates.map(fmtShort).join(', ')}) ki referral fee ${rs(p.feeDue ?? 0)} baaki hai. Dhanyavaad! — ${studioName}`,
                        )
                      }
                    />
                  ) : null}
                </View>
              </Card>
            ))
        : null}

      {tab === 'hisaab' ? (
        <Card>
          <Title size={22}>Referral hisaab</Title>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Kpi label="Earned" value={rs(h.earned)} accent={c.green} />
            <Kpi label="To pay" value={rs(h.toPay)} accent={c.red} />
            <Kpi label="Pending to you" value={rs(h.pending)} accent={c.gold} />
          </View>
          <Note>Earned = fees confirmed received. To pay = clients you booked from passes, fee not paid yet. Pending = fees other studios still owe you.</Note>
        </Card>
      ) : null}

      <Btn label="Refresh" loading={state === 'loading'} onPress={() => void load()} />
    </Screen>
  );
}
