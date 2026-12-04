/**
 * Home for crew and editors. Crew: their own upcoming events (client contact, venue, other crew, shot list)
 * and "Mark done". Editors: bookings they deliver and the delivery stage. No money anywhere: the server
 * functions behind this screen don't return any. Cached on the phone so it opens offline on the wedding day.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { confirm } from '@/components/Dialog';
import { Field } from '@/components/form';
import { Banner, Btn, Card, Chip, Note, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { ROLE_LABEL } from '@/lib/auth';
import { diffDays, fmtLong } from '@/lib/dates';
import { checkLinks, stageDue } from '@/lib/delivery';
import { rs } from '@/lib/money';
import { earningTotals, type EarningRow } from '@/lib/payouts';
import { planReminders } from '@/lib/reminders';
import { DEFAULT_SHOTS } from '@/lib/shots';
import { scheduleReminders } from '@/services/notifications';
import { type Assignment, byDate, type Delivery } from '@/lib/team';
import { STAGE_DELIVERED, STAGES } from '@/lib/types';
import { crewAssignments, editorDeliveries, markEventDone, myEarnings, setDeliveryLinks, setDeliveryStage, TeamError } from '@/services/team';
import { router } from 'expo-router';
import { useAuth, useIsFreelancer } from '@/store/useAuth';
import { callPhone, openWhatsApp } from '@/utils/share';

const CACHE = 'bayana_my_work';
const TICKS = 'bayana_shot_ticks';

interface Cached {
  studioId: string;
  events: Assignment[];
  deliveries: Delivery[];
  earnings?: EarningRow[];
}

const errText = (e: unknown) => (e instanceof TeamError ? e.message : 'No internet. Try again when you are online.');

export default function MyWork() {
  const { c } = useTheme();
  const today = useToday();
  const studio = useAuth((s) => s.studio);
  const user = useAuth((s) => s.user);
  const signOut = useAuth((s) => s.signOut);
  const studios = useAuth((s) => s.studios);
  const switchStudio = useAuth((s) => s.switchStudio);
  const freelancer = useIsFreelancer();
  const [events, setEvents] = useState<Assignment[] | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [earnings, setEarnings] = useState<EarningRow[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [state, setState] = useState<'loading' | 'ok' | 'offline'>('loading');
  const [err, setErr] = useState('');
  const [ticks, setTicks] = useState<Record<string, true>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const sid = studio?.id ?? '';
  const isEditor = studio?.role === 'editor';

  const refresh = useCallback(async () => {
    if (!sid) return;
    setState('loading');
    try {
      const [ev, dl, earn] = await Promise.all([
        crewAssignments(),
        isEditor ? editorDeliveries() : Promise.resolve([]),
        myEarnings().catch(() => [] as EarningRow[]), // older server without phase 9b: just no earnings card
      ]);
      const mine = {
        studioId: sid,
        events: ev.filter((a) => a.studioId === sid),
        deliveries: dl.filter((d) => d.studioId === sid),
        earnings: earn.filter((r) => r.studioId === sid),
      };
      setEvents(mine.events);
      setDeliveries(mine.deliveries);
      setEarnings(mine.earnings);
      setLinks(Object.fromEntries(mine.deliveries.map((d) => [d.bookingId, d.deliveryLinks])));
      setState('ok');
      await AsyncStorage.setItem(CACHE, JSON.stringify(mine));
    } catch {
      setState('offline');
    }
  }, [sid, isEditor]);

  useEffect(() => {
    void (async () => {
      const [cached, t] = await Promise.all([AsyncStorage.getItem(CACHE), AsyncStorage.getItem(TICKS)]);
      const c0 = cached ? (JSON.parse(cached) as Cached) : null;
      if (c0 && c0.studioId === sid) {
        setEvents(c0.events);
        setDeliveries(c0.deliveries);
        setEarnings(c0.earnings ?? []);
        setLinks(Object.fromEntries(c0.deliveries.map((d) => [d.bookingId, d.deliveryLinks ?? ''])));
      }
      if (t) setTicks(JSON.parse(t) as Record<string, true>);
      await refresh();
    })();
  }, [refresh, sid]);

  const tick = (key: string) =>
    setTicks((p) => {
      const n = { ...p };
      if (n[key]) delete n[key];
      else n[key] = true;
      void AsyncStorage.setItem(TICKS, JSON.stringify(n));
      return n;
    });

  const toggleDone = async (a: Assignment) => {
    setBusy(a.eventId);
    setErr('');
    try {
      await markEventDone(sid, a.eventId, !a.done);
      setEvents((l) => (l ?? []).map((x) => (x.eventId === a.eventId ? { ...x, done: !a.done } : x)));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const moveStage = async (d: Delivery, stage: number) => {
    setBusy(d.bookingId);
    setErr('');
    try {
      await setDeliveryStage(sid, d.bookingId, stage);
      setDeliveries((l) => l.map((x) => (x.bookingId === d.bookingId ? { ...x, stage } : x)));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const saveLinks = async (d: Delivery) => {
    const r = checkLinks(links[d.bookingId] ?? '');
    if (r.error) return setErr(r.error);
    setBusy(d.bookingId);
    setErr('');
    try {
      await setDeliveryLinks(sid, d.bookingId, r.links.join('\n'));
      setDeliveries((l) => l.map((x) => (x.bookingId === d.bookingId ? { ...x, deliveryLinks: r.links.join('\n') } : x)));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const tot = earningTotals(earnings, today);

  // Phone reminders for this crew member: 7 pm before each shoot, late delivery stages (editor).
  useEffect(() => {
    if (!events) return;
    void scheduleReminders(planReminders({ now: new Date(), assignments: events, deliveries, studio: studio?.name })).catch(() => undefined);
  }, [events, deliveries, studio?.name]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}
        refreshControl={<RefreshControl refreshing={state === 'loading'} onRefresh={() => void refresh()} />}
      >
        <View>
          <Title size={30}>{isEditor ? 'My work' : 'My events'}</Title>
          <Txt muted>
            {studio?.name || 'Studio'} · {studio ? ROLE_LABEL[studio.role] : ''} · {user?.fullName || user?.email}
          </Txt>
        </View>
        {freelancer ? <Btn label="Crew Network (my freelance requests)" onPress={() => router.push('/freelancer')} /> : null}
        {state === 'offline' ? <Banner tone="gold">No internet. Showing the last saved list.</Banner> : null}
        {err ? <Banner tone="red">{err}</Banner> : null}

        {earnings.length ? (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Title size={22}>Meri kamaai</Title>
              <Txt w="bold" color={tot.balance ? c.red : c.green}>
                {tot.balance ? `${rs(tot.balance)} baaki` : 'Sab mil gaya'}
              </Txt>
            </View>
            <Txt muted>
              Earned {rs(tot.earned)} · Paid {rs(tot.paid)}
              {tot.upcoming ? ` · Upcoming ${rs(tot.upcoming)}` : ''}
            </Txt>
            {earnings.slice(0, 8).map((r, i) => (
              <View key={(r.eventId ?? 'other') + i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Txt size={14} style={{ flex: 1 }}>
                  {r.eventId ? `${r.type} · ${fmtLong(r.date)}` : 'Other payouts'}
                  {r.client ? ` · ${r.client.split(' ')[0]}` : ''}
                </Txt>
                <Txt size={14} muted>
                  {r.eventId ? `${rs(r.rate)} · paid ${rs(r.paid)}` : `paid ${rs(r.paid)}`}
                </Txt>
              </View>
            ))}
          </Card>
        ) : null}

        {isEditor ? (
          <View style={{ gap: 8 }}>
            <Title size={22}>Deliveries</Title>
            {deliveries.length === 0 ? (
              <Card>
                <Txt muted>No bookings assigned to you for delivery yet.</Txt>
              </Card>
            ) : null}
            {deliveries.map((d) => (
              <Card key={d.bookingId}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Txt w="bold" size={18} style={{ flex: 1 }}>
                    {d.client}
                    {d.city ? ' · ' + d.city : ''}
                  </Txt>
                  <Chip label={STAGES[d.stage] ?? ''} tone={d.stage === STAGE_DELIVERED ? 'green' : 'gold'} />
                </View>
                {d.events ? <Note>{d.events}</Note> : null}
                {d.stage < STAGE_DELIVERED && d.lastEvent ? (
                  (() => {
                    const due = stageDue(d, d.lastEvent, d.stage + 1);
                    const late = d.lastEvent < today && due < today;
                    return (
                      <Txt w="semibold" size={14} color={late ? c.red : c.ink}>
                        {late ? 'Late: ' : 'Next: '}
                        {STAGES[d.stage + 1]} by {fmtLong(due)}
                      </Txt>
                    );
                  })()
                ) : null}
                {d.galleryLink ? (
                  <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(d.galleryLink)}>
                    <Txt color={c.wa} style={{ textDecorationLine: 'underline' }}>
                      Gallery link
                    </Txt>
                  </Pressable>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {STAGES.map((label, i) => (
                    <Btn
                      key={label}
                      small
                      kind={i === d.stage ? 'primary' : 'plain'}
                      label={label}
                      disabled={busy === d.bookingId}
                      onPress={() => void moveStage(d, i)}
                    />
                  ))}
                </View>
                <Field
                  label="Delivery links (one per line)"
                  multiline
                  autoCapitalize="none"
                  value={links[d.bookingId] ?? ''}
                  onChangeText={(v) => setLinks((x) => ({ ...x, [d.bookingId]: v }))}
                  placeholder="https://drive.google.com/..."
                />
                {(links[d.bookingId] ?? '') !== d.deliveryLinks ? (
                  <View style={{ alignItems: 'flex-start' }}>
                    <Btn small label="Save links" disabled={busy === d.bookingId} onPress={() => void saveLinks(d)} />
                  </View>
                ) : null}
                {d.phone ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn small label="Call client" onPress={() => void callPhone(d.phone)} />
                    <Btn small kind="whatsapp" label="WhatsApp" onPress={() => void openWhatsApp(d.phone)} />
                  </View>
                ) : null}
              </Card>
            ))}
          </View>
        ) : null}

        {!isEditor || (events && events.length > 0) ? (
          <View style={{ gap: 8 }}>
            {isEditor ? <Title size={22}>Shoots</Title> : null}
            {events && events.length === 0 ? (
              <Card>
                <Txt muted>No events assigned to you yet. Your studio owner adds you to events.</Txt>
              </Card>
            ) : null}
            {byDate(events ?? []).map(([date, items]) => {
              const d = diffDays(date, today);
              return (
                <View key={date} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Txt w="bold" size={17}>
                      {fmtLong(date)}
                    </Txt>
                    {d === 0 ? (
                      <Chip tone="gold" label="Today" />
                    ) : d === 1 ? (
                      <Chip label="Tomorrow" />
                    ) : d < 0 ? (
                      <Chip label="Past" />
                    ) : null}
                  </View>
                  {items.map((a) => {
                    const shots = a.shots.length ? a.shots : (DEFAULT_SHOTS[a.type] ?? []);
                    const done = shots.filter((s) => ticks[a.eventId + '|' + s]).length;
                    const isOpen = open === a.eventId;
                    return (
                      <Card key={a.eventId}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                          <Txt w="bold" size={18}>
                            {a.type} · {a.time || '—'}
                          </Txt>
                          {a.done ? <Chip label="Done ✓" tone="green" /> : null}
                        </View>
                        <Txt>
                          {a.client}
                          {a.city ? ' · ' + a.city : ''}
                        </Txt>
                        {a.venue ? (
                          <Pressable
                            accessibilityRole="link"
                            onPress={() =>
                              void Linking.openURL(
                                'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.venue + ' ' + a.city),
                              )
                            }
                          >
                            <Txt color={c.wa} style={{ textDecorationLine: 'underline', paddingVertical: 4 }}>
                              📍 {a.venue}
                            </Txt>
                          </Pressable>
                        ) : null}
                        {a.crew.length ? <Note>With: {a.crew.join(', ')}</Note> : null}
                        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                          {a.phone ? <Btn small label="Call client" onPress={() => void callPhone(a.phone)} /> : null}
                          {a.phone ? <Btn small kind="whatsapp" label="WhatsApp" onPress={() => void openWhatsApp(a.phone)} /> : null}
                          <Btn
                            small
                            kind={isOpen ? 'primary' : 'plain'}
                            label={`📋 Shots ${done}/${shots.length}`}
                            onPress={() => setOpen(isOpen ? null : a.eventId)}
                          />
                          {d <= 0 ? (
                            <Btn
                              small
                              kind={a.done ? 'plain' : 'primary'}
                              label={a.done ? 'Mark not done' : 'Mark done'}
                              loading={busy === a.eventId}
                              onPress={() => void toggleDone(a)}
                            />
                          ) : null}
                        </View>
                        {isOpen
                          ? shots.map((s) => {
                              const on = !!ticks[a.eventId + '|' + s];
                              return (
                                <Pressable
                                  key={s}
                                  onPress={() => tick(a.eventId + '|' + s)}
                                  accessibilityRole="checkbox"
                                  accessibilityState={{ checked: on }}
                                  style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }}
                                >
                                  <View
                                    style={{
                                      width: 24,
                                      height: 24,
                                      borderRadius: 6,
                                      borderWidth: 2,
                                      borderColor: on ? c.green : c.line,
                                      backgroundColor: on ? c.green : 'transparent',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    {on ? (
                                      <Txt w="bold" color={c.onChip}>
                                        ✓
                                      </Txt>
                                    ) : null}
                                  </View>
                                  <Txt muted={on} style={{ flex: 1, textDecorationLine: on ? 'line-through' : 'none' }}>
                                    {s}
                                  </Txt>
                                </Pressable>
                              );
                            })
                          : null}
                      </Card>
                    );
                  })}
                </View>
              );
            })}
          </View>
        ) : null}
        {studios.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Note>Your studios</Note>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {studios.map((x) => (
                <Btn
                  key={x.id}
                  small
                  kind={x.id === studio?.id ? 'primary' : 'plain'}
                  label={`${x.name} (${ROLE_LABEL[x.role]})`}
                  onPress={() => void switchStudio(x.id)}
                />
              ))}
            </View>
          </View>
        ) : null}
        <Btn label="Refresh" loading={state === 'loading'} onPress={() => void refresh()} />
        <Btn label="Log out" kind="ghost" onPress={() => confirm('Log out?', () => signOut(), 'Log out')} />
      </ScrollView>
    </SafeAreaView>
  );
}
