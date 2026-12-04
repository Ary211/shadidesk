/**
 * Date Hold Token UI (spec 12.3): the hold box on a lead card, the "Date hold karo" sheet, the "date is on hold"
 * warning for new enquiries, and the refund policy card in Settings. The server decides everything; this only asks.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import {
  checkHold,
  HOLD_DEFAULT_AMOUNT,
  HOLD_DEFAULT_HOURS,
  type Hold,
  holdConfirmText,
  holdMessage,
  holdOn,
  heldText,
  hoursLeft,
  isLive,
} from '@/lib/holds';
import { parseAmount, rs } from '@/lib/money';
import type { Lead } from '@/lib/types';
import { isValidVpa, upiLink } from '@/lib/upi';
import { cancelHold, confirmHold, createHold, HoldError, holdLink } from '@/services/holds';
import * as A from '@/store/actions';
import { cloudStudioId, useAuth, useIsOffice } from '@/store/useAuth';
import { reloadHolds, useHolds } from '@/store/useHolds';
import { useFeature } from '@/store/usePlan';
import { useStore } from '@/store/useStore';
import { openWhatsApp } from '@/utils/share';
import { confirm, showDialog } from './Dialog';
import { Field } from './form';
import { ProBadge } from './Network';
import { Sheet, SheetActions } from './Sheet';
import { Banner, Btn, Card, Chip, Note, Title, Txt } from './ui';

const errText = (e: unknown) => (e instanceof HoldError ? e.message : 'Something went wrong. Try again.');

/** The time now; re-renders once a minute so "hours left" stays right. */
function useNow(): Date {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  return new Date();
}

/** Payment link for the token: Razorpay (dies with the hold) if connected, else the studio's UPI link. */
async function tokenLink(h: Hold): Promise<string> {
  try {
    return (await holdLink(h.id)).url;
  } catch (e) {
    if (!(e instanceof HoldError) || !/Razorpay is not connected/.test(e.message)) throw e;
    const s = useStore.getState().data.settings;
    return isValidVpa(s.upi) ? upiLink({ vpa: s.upi, payee: s.studio, amount: h.amount, note: 'Date hold token' }) : '';
  }
}

async function sendTokenMessage(h: Hold): Promise<void> {
  const s = useStore.getState().data.settings;
  const link = await tokenLink(h);
  await openWhatsApp(h.phone, holdMessage({ client: h.client, studio: s.studio, day: h.day, amount: h.amount, expiresAt: h.expiresAt, link, policy: s.holdRefundPolicy }));
}

/** On a lead card: hold button, or the live hold with its actions. */
export function HoldBox({ l }: { l: Lead }) {
  const { c } = useTheme();
  const now = useNow();
  const office = useIsOffice();
  const cloud = useAuth(() => !!cloudStudioId());
  const pro = useFeature('date_hold');
  const holds = useHolds((s) => s.holds);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!cloud || !office) return null;

  const mine = holds.filter((h) => h.leadId === l.id);
  const live = mine.find((h) => isLive(h, now)) ?? null;
  const paid = mine.find((h) => h.status === 'paid') ?? null;
  const late = mine.find((h) => h.status === 'late_paid') ?? null;
  const other = l.date ? holdOn(holds, l.date, now, l.id) : null;

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setMsg('');
    try {
      await f();
      await reloadHolds();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      {other ? <Banner tone="gold">{heldText(other, now)} ({other.client})</Banner> : null}
      {paid ? (
        <View style={{ backgroundColor: c.panel, borderRadius: 10, padding: 10, gap: 6 }}>
          <Chip tone="green" label={`Token mila · ${rs(paid.paidAmount)}`} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Btn
              small
              kind="whatsapp"
              label="Send confirmation"
              onPress={() => {
                const s = useStore.getState().data.settings;
                void openWhatsApp(
                  paid.phone,
                  holdConfirmText({ client: paid.client, studio: s.studio, day: paid.day, amount: paid.paidAmount, mode: paid.paidMode, receipts: paid.receipts }),
                );
              }}
            />
            {paid.bookingId ? <Btn small label="Open booking" onPress={() => router.push(`/booking/${paid.bookingId}`)} /> : null}
          </View>
        </View>
      ) : null}
      {late ? <Banner>Token came after the hold ended and the date is held for someone else. Refund {rs(late.paidAmount)} or talk to them.</Banner> : null}
      {live ? (
        <View style={{ backgroundColor: c.panel, borderRadius: 10, padding: 10, gap: 6 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <Chip tone="gold" label={`On hold · ${hoursLeft(live, now)}h left`} />
            <Txt w="bold">Token {rs(live.amount)}</Txt>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Btn small kind="whatsapp" label="Send token link" loading={busy} onPress={() => void act(() => sendTokenMessage(live))} />
            <Btn
              small
              kind="primary"
              label="Token mila"
              onPress={() =>
                showDialog({
                  title: `Token of ${rs(live.amount)} received?`,
                  message: 'This creates the booking, records the token against the advance and confirms the date. Only if the money is in your account.',
                  buttons: [
                    { label: 'Not yet' },
                    ...(['UPI', 'Cash', 'Bank'] as const).map((m) => ({
                      label: m,
                      kind: 'primary' as const,
                      onPress: () =>
                        void act(async () => {
                          const bid = await confirmHold(live.id, m);
                          setMsg('Booking ban gayi. Send the confirmation to the client.');
                          if (bid) router.push(`/booking/${bid}`);
                        }),
                    })),
                  ],
                })
              }
            />
            <Btn
              small
              kind="ghost"
              label="Release"
              onPress={() => confirm(`Release ${l.date} for ${l.name}?`, () => void act(() => cancelHold(live.id)), 'Release')}
            />
          </View>
        </View>
      ) : !paid && l.stage < 2 && l.date ? (
        pro ? (
          <Btn small label={other ? 'Date hold pe hai' : 'Date hold karo'} disabled={!!other} onPress={() => setOpen(true)} />
        ) : (
          <Txt size={13} muted onPress={() => router.push('/upgrade')}>
            Date hold token (Pro) — <Txt size={13} w="bold">see Pro</Txt>
          </Txt>
        )
      ) : null}
      {mine.some((h) => h.status === 'released') && !live && !paid ? (
        <Txt size={13} muted>
          Last hold ended, token not paid.
        </Txt>
      ) : null}
      {msg ? <Banner tone="gold">{msg}</Banner> : null}
      <HoldSheet lead={open ? l : null} onClose={() => setOpen(false)} />
    </View>
  );
}

function HoldSheet({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const settings = useStore((s) => s.data.settings);
  const [amount, setAmount] = useState(String(HOLD_DEFAULT_AMOUNT));
  const [hours, setHours] = useState(String(HOLD_DEFAULT_HOURS));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (lead) {
      setAmount(String(HOLD_DEFAULT_AMOUNT));
      setHours(String(HOLD_DEFAULT_HOURS));
      setMsg('');
    }
  }, [lead]);
  const amt = parseAmount(amount);
  const hrs = /^\d{1,3}$/.test(hours.trim()) ? Number(hours) : null;
  const err = checkHold(amt, hrs);
  return (
    <Sheet visible={!!lead} onClose={onClose} title={`Date hold karo · ${lead?.date ?? ''}`}>
      <Txt>
        {lead?.name}: the date shows as "On hold" for everyone in the studio. When the token comes, the booking is created by
        itself. If not, the date is released and you get a notification.
      </Txt>
      <Field label="Token amount (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} />
      <Field label="Hold for (hours)" keyboardType="number-pad" value={hours} onChangeText={setHours} />
      {err ? <Banner>{err}</Banner> : null}
      {settings.holdRefundPolicy.trim() ? (
        <Note>Refund policy on the message: {settings.holdRefundPolicy.trim()}</Note>
      ) : (
        <Note>Tip: add your refund policy in Settings → Date hold token. It is shown on the message.</Note>
      )}
      {!isValidVpa(settings.upi) ? (
        <Note>No UPI ID in Settings: the message gets a pay link only if Razorpay is connected.</Note>
      ) : null}
      {msg ? <Banner>{msg}</Banner> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Hold + send link"
          kind="primary"
          disabled={!!err}
          loading={busy}
          onPress={async () => {
            const sid = cloudStudioId();
            if (!lead || !sid || amt === null || hrs === null) return;
            setBusy(true);
            setMsg('');
            try {
              await createHold(sid, lead.id, amt, hrs);
              await reloadHolds();
              const h = useHolds.getState().holds.find((x) => x.leadId === lead.id && x.status === 'active');
              if (h) await sendTokenMessage(h);
              onClose();
            } catch (e) {
              setMsg(errText(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/** New enquiry for a held date: "Date hold pe hai — N ghante baaki". */
export function HoldWarning({ date, leadId }: { date: string; leadId?: string }) {
  const now = useNow();
  const h = useHolds((s) => holdOn(s.holds, date, now, leadId));
  return h ? (
    <Banner tone="gold">
      {heldText(h, now)} ({h.client})
    </Banner>
  ) : null;
}

/** Settings: refund policy for the token message. */
export function HoldSettings() {
  const sid = useAuth(() => cloudStudioId());
  const settings = useStore((s) => s.data.settings);
  const [policy, setPolicy] = useState(settings.holdRefundPolicy);
  useEffect(() => setPolicy(settings.holdRefundPolicy), [settings.holdRefundPolicy]);
  if (!sid) return null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Title size={22}>Date hold token</Title>
        <ProBadge />
      </View>
      <Txt size={14} muted>
        On a lead: "Date hold karo" → token (default {rs(HOLD_DEFAULT_AMOUNT)}) for {HOLD_DEFAULT_HOURS} hours. Paid → booking is created by
        itself. Not paid → date is released.
      </Txt>
      <Field
        label="Refund policy (shown on the token message)"
        value={policy}
        onChangeText={setPolicy}
        multiline
        maxLength={500}
        placeholder="e.g. The token is adjusted in your advance. Refundable only if we cancel."
      />
      <Btn
        small
        label="Save policy"
        disabled={policy.trim() === settings.holdRefundPolicy}
        onPress={() => void A.saveSettings({ ...settings, holdRefundPolicy: policy.trim() })}
      />
    </Card>
  );
}
