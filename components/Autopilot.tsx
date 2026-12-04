/**
 * Wasooli Autopilot UI: the "Bhejna hai" card on Home (Mode A tasks), the per-booking switch, and the Settings card
 * (reminder days, WhatsApp Business Platform for automatic sending). The server does the scheduling.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import {
  type AutopilotTask,
  checkAutopilotDays,
  describeDays,
  formatAutopilotDays,
  parseAutopilotDays,
  stepLabel,
  type WaStatus,
} from '@/lib/autopilot';
import { fmtShort } from '@/lib/dates';
import { rs } from '@/lib/money';
import type { Booking, YMD } from '@/lib/types';
import { AutopilotError, autopilotTasks, connectWa, disconnectWa, markTask, waStatus, webhookUrl } from '@/services/autopilot';
import { cloudStudioId, useAuth, useRole } from '@/store/useAuth';
import * as A from '@/store/actions';
import { useFeature } from '@/store/usePlan';
import { useStore } from '@/store/useStore';
import { copyText, openWhatsApp } from '@/utils/share';
import { confirm } from './Dialog';
import { Field, ToggleRow } from './form';
import { ProBadge } from './Network';
import { Banner, Btn, Card, Note, Title, Txt } from './ui';

const errText = (e: unknown) => (e instanceof AutopilotError ? e.message : 'Something went wrong. Try again.');

/** Home: reminders the server prepared that wait for one tap (Mode A). */
export function BhejnaHaiCard() {
  const { c } = useTheme();
  const sid = useAuth(() => cloudStudioId());
  const on = useFeature('autopilot');
  const [tasks, setTasks] = useState<AutopilotTask[]>([]);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    if (!sid || !on) return setTasks([]);
    try {
      setTasks(await autopilotTasks(sid));
    } catch {
      // offline: nothing to show
    }
  }, [sid, on]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5 * 60_000);
    return () => clearInterval(t);
  }, [load]);
  if (!tasks.length) return null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Title size={24}>Bhejna hai</Title>
        <Txt w="bold" color={c.primary}>
          {tasks.length}
        </Txt>
      </View>
      <Txt size={14} muted>
        Autopilot made these payment reminders. One tap opens WhatsApp with the message ready.
      </Txt>
      {msg ? <Banner tone="gold">{msg}</Banner> : null}
      {tasks.map((t) => (
        <View key={t.id} style={{ gap: 6, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.line }}>
          <Txt w="semibold">
            {t.client} · {rs(t.amount)}
          </Txt>
          <Txt size={14} muted>
            {t.label} · {stepLabel(t.step)}
            {t.due ? ` (${fmtShort(t.due as YMD)})` : ''}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Btn
              small
              kind="whatsapp"
              label="Send on WhatsApp"
              onPress={async () => {
                await openWhatsApp(t.phone, t.message);
                try {
                  await markTask(t.id, true);
                } catch (e) {
                  setMsg(errText(e));
                }
                setTasks((p) => p.filter((x) => x.id !== t.id));
              }}
            />
            <Btn small label="Open booking" onPress={() => router.push(`/booking/${t.bookingId}`)} />
            <Btn
              small
              kind="ghost"
              label="Skip"
              onPress={async () => {
                try {
                  await markTask(t.id, false);
                  setTasks((p) => p.filter((x) => x.id !== t.id));
                } catch (e) {
                  setMsg(errText(e));
                }
              }}
            />
          </View>
        </View>
      ))}
    </Card>
  );
}

/** Booking screen: Autopilot on/off for this booking. */
export function AutopilotSwitch({ b }: { b: Booking }) {
  const pro = useFeature('autopilot');
  const cloud = useAuth(() => !!cloudStudioId());
  const days = parseAutopilotDays(useStore((s) => s.data.settings.autopilotDays));
  if (!cloud) return null;
  if (!pro) {
    return (
      <Txt size={14} muted onPress={() => router.push('/upgrade')}>
        Autopilot reminders (Pro) — <Txt size={14} w="bold">see Pro</Txt>
      </Txt>
    );
  }
  return (
    <View>
      <ToggleRow label="Autopilot payment reminders" value={b.autopilot} onChange={(v) => void A.patchBookingFields(b.id, { autopilot: v })} />
      <Txt size={13} muted>
        {b.autopilot ? `Sends ${describeDays(days)}, 10 am–8 pm, max 1 a day. Stops when paid.` : 'Off for this booking.'}
      </Txt>
    </View>
  );
}

/** Settings: reminder days + WhatsApp Business Platform (Mode B). */
export function AutopilotSettings() {
  const { c } = useTheme();
  const sid = useAuth(() => cloudStudioId());
  const owner = useRole() === 'owner';
  const pro = useFeature('autopilot');
  const settings = useStore((s) => s.data.settings);
  const [days, setDays] = useState(formatAutopilotDays(parseAutopilotDays(settings.autopilotDays)));
  const [daysErr, setDaysErr] = useState('');
  const [wa, setWa] = useState<WaStatus | null | undefined>(undefined);
  const [form, setForm] = useState({ pnid: '', token: '', secret: '', template: 'payment_reminder', lang: 'en' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => setDays(formatAutopilotDays(parseAutopilotDays(settings.autopilotDays))), [settings.autopilotDays]);
  const loadWa = useCallback(async () => {
    if (!sid) return;
    try {
      setWa(await waStatus(sid));
    } catch {
      setWa(undefined);
    }
  }, [sid]);
  useEffect(() => void loadWa(), [loadWa]);

  if (!sid) return null;
  const parsed = parseAutopilotDays(days);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Title size={22}>Wasooli Autopilot</Title>
        <ProBadge />
      </View>
      {!pro ? (
        <>
          <Note>Payment reminders go out by themselves before and after each due date, and stop when the client pays.</Note>
          <Btn label="See Pro" kind="primary" onPress={() => router.push('/upgrade')} />
        </>
      ) : (
        <>
          <Field
            label="Remind on these days (minus = before due date)"
            value={days}
            onChangeText={(v) => {
              setDays(v);
              setDaysErr(checkAutopilotDays(v));
            }}
            error={daysErr}
            placeholder="-3, 0, 3, 7"
          />
          {!daysErr ? <Txt size={14} muted>Sends {describeDays(parsed)}. Only 10 am–8 pm. Max 1 message per client per day.</Txt> : null}
          <Btn
            small
            label="Save days"
            disabled={!!daysErr || parsed.join(',') === settings.autopilotDays}
            onPress={() => void A.saveSettings({ ...settings, autopilotDays: parsed.join(',') })}
          />

          <Title size={18}>How it sends</Title>
          {wa?.connected ? (
            <>
              <Banner tone="green">Automatic: WhatsApp Business {wa.phone ? `(${wa.phone})` : ''} · template "{wa.template}"</Banner>
              <Note>
                Meta charges a small fee for each reminder (a "utility" message), billed to your Meta account, not to Bayana. Check the
                current India rate on Meta's WhatsApp pricing page.
              </Note>
              {owner && wa.webhookToken ? (
                <View style={{ gap: 6 }}>
                  <Txt size={14} muted>
                    For "STOP" replies, in your Meta app → WhatsApp → Configuration → Webhook, use:
                  </Txt>
                  <Btn small label="Copy webhook URL" onPress={() => void copyText(webhookUrl(sid))} />
                  <Btn small label="Copy verify token" onPress={() => void copyText(wa.webhookToken)} />
                  <Txt size={13} muted>
                    Subscribe to the "messages" field.
                  </Txt>
                </View>
              ) : null}
              {owner ? (
                <Btn
                  small
                  kind="danger"
                  label="Disconnect WhatsApp"
                  onPress={() =>
                    confirm('Disconnect? Reminders go back to "tap to send".', async () => {
                      try {
                        await disconnectWa(sid);
                        await loadWa();
                      } catch (e) {
                        setMsg(errText(e));
                      }
                    }, 'Disconnect')
                  }
                />
              ) : null}
            </>
          ) : (
            <>
              <Txt>
                Tap to send: you get a "Bhejna hai" list on Home and a notification. One tap opens WhatsApp with the message ready.
              </Txt>
              {owner ? (
                open ? (
                  <View style={{ gap: 8 }}>
                    <Note>Needs a WhatsApp Business Platform (Meta Cloud API) number and an approved "payment_reminder" template. Steps: Bayana setup guide.</Note>
                    <Field label="Phone number ID" value={form.pnid} onChangeText={(v) => setForm((p) => ({ ...p, pnid: v }))} keyboardType="number-pad" />
                    <Field label="Permanent access token" value={form.token} onChangeText={(v) => setForm((p) => ({ ...p, token: v }))} autoCapitalize="none" secureTextEntry />
                    <Field label="App secret" value={form.secret} onChangeText={(v) => setForm((p) => ({ ...p, secret: v }))} autoCapitalize="none" secureTextEntry />
                    <Field label="Template name" value={form.template} onChangeText={(v) => setForm((p) => ({ ...p, template: v }))} autoCapitalize="none" />
                    <Field label="Template language" value={form.lang} onChangeText={(v) => setForm((p) => ({ ...p, lang: v }))} autoCapitalize="none" />
                    <Note>The token and secret are encrypted on the server and never shown again, not even to you.</Note>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Btn small label="Cancel" onPress={() => setOpen(false)} />
                      <Btn
                        small
                        kind="primary"
                        label="Connect"
                        loading={busy}
                        onPress={async () => {
                          setBusy(true);
                          setMsg('');
                          try {
                            await connectWa({ sid, phoneNumberId: form.pnid, token: form.token, appSecret: form.secret, template: form.template, lang: form.lang });
                            setForm((p) => ({ ...p, token: '', secret: '' }));
                            setOpen(false);
                            await loadWa();
                          } catch (e) {
                            setMsg(errText(e));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    </View>
                  </View>
                ) : (
                  <Btn small label="Send automatically (connect WhatsApp Business)" onPress={() => setOpen(true)} />
                )
              ) : null}
            </>
          )}
          {msg ? <Banner>{msg}</Banner> : null}
          <Txt size={13} color={c.mut}>
            Every reminder is written in the Activity log. Turn it off for one booking on the booking screen.
          </Txt>
        </>
      )}
    </Card>
  );
}
