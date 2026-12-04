/**
 * "Crew dhoondo" (Crew Network, studio side). Pick one of your upcoming events, a role and a budget: see freelancers in
 * that city who are free that day (verified first, then rating). Send a booking request (Pro). Track replies,
 * accept counters, call / WhatsApp once confirmed, rate after the event.
 * Searching is free; sending needs Pro (the server checks the plan again).
 */
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { ChipSelect, Field } from '@/components/form';
import { InboxCard, netErr, ProNeeded, RateSheet, SafetySheet } from '@/components/Network';
import { Sheet, SheetActions } from '@/components/Sheet';
import { SkeletonList } from '@/components/Motion';
import { Banner, Btn, Card, Chip, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { fmtLong, fmtShort } from '@/lib/dates';
import { parseAmount, rs } from '@/lib/money';
import {
  canCancel,
  canRate,
  confirmText,
  currentRate,
  type FoundCrew,
  hireableEvents,
  NET_ROLES,
  type NetRole,
  ratingText,
  searchDates,
  type SentRequest,
  sortInbox,
  STATUS_LABEL,
  timeLeft,
} from '@/lib/network';
import type { WeddingEvent } from '@/lib/types';
import { findCrew, sendRequest, sentRequests, studioAnswer } from '@/services/network';
import { cloudStudioId, useAuth } from '@/store/useAuth';
import { useFeature } from '@/store/usePlan';
import { useStore } from '@/store/useStore';
import { callPhone, openWhatsApp } from '@/utils/share';
import { firstName } from '@/lib/whatsapp';

type Tab = 'find' | 'sent';

export default function CrewFind() {
  const { c } = useTheme();
  const today = useToday();
  const sid = useAuth(() => cloudStudioId());
  const studioCity = useAuth((s) => s.studio?.city ?? '');
  const data = useStore((s) => s.data);
  const canSend = useFeature('crew_network');
  const params = useLocalSearchParams<{ event?: string }>();
  const [tab, setTab] = useState<Tab>('find');
  const [eventId, setEventId] = useState<string | null>(params.event ?? null);
  const [role, setRole] = useState<NetRole>('Photographer');
  const [city, setCity] = useState('');
  const [budget, setBudget] = useState('');
  const [found, setFound] = useState<FoundCrew[] | null>(null);
  const [sent, setSent] = useState<SentRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [ask, setAsk] = useState<FoundCrew | null>(null);
  const [rateFor, setRateFor] = useState<{ id: string; name: string } | null>(null);
  const [safety, setSafety] = useState<{ id: string; name: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [showAll, setShowAll] = useState(false);

  const bookingOf = useMemo(() => new Map(data.bookings.map((b) => [b.id, b])), [data.bookings]);
  const events = useMemo(() => hireableEvents(data.events, today), [data.events, today]);
  const ev = events.find((e) => e.id === eventId) ?? null;
  const evLabel = (e: WeddingEvent) => `${e.type} · ${fmtShort(e.date)} · ${firstName(bookingOf.get(e.bookingId)?.client ?? '')}`;

  useEffect(() => {
    if (ev) setCity(bookingOf.get(ev.bookingId)?.city || studioCity);
    setFound(null);
  }, [ev, bookingOf, studioCity]);

  const loadSent = useCallback(async () => {
    if (!sid) return;
    try {
      setSent(await sentRequests(sid));
      setTick((t) => t + 1);
    } catch (e) {
      setMsg(netErr(e));
    }
  }, [sid]);
  useEffect(() => void loadSent(), [loadSent]);

  if (!sid) {
    return (
      <Screen>
        <Banner tone="gold">Crew Network needs a cloud login (More → Settings → Account).</Banner>
      </Screen>
    );
  }

  const search = async () => {
    if (!ev) return;
    setBusy('search');
    setMsg('');
    try {
      setFound(await findCrew(sid, searchDates(ev.date, []), city, role, parseAmount(budget) ?? 0));
    } catch (e) {
      setMsg(netErr(e));
    } finally {
      setBusy(null);
    }
  };

  const act = async (id: string, f: () => Promise<unknown>, done: string) => {
    setBusy(id);
    setMsg('');
    try {
      await f();
      setMsg(done);
      await loadSent();
    } catch (e) {
      setMsg(netErr(e));
    } finally {
      setBusy(null);
    }
  };

  const waiting = sent.filter((r) => r.status === 'countered').length;
  const shownEvents = showAll ? events : events.slice(0, 8);
  const sortedSent = sortInbox(sent, today, 'countered');

  return (
    <Screen>
      <ChipSelect
        options={['find', 'sent'] as const}
        value={tab}
        onChange={setTab}
        render={(t) => (t === 'find' ? 'Dhoondo' : `My requests${waiting ? ` (${waiting} counter)` : sent.length ? ` (${sent.length})` : ''}`)}
      />
      {msg ? <Banner tone="gold">{msg}</Banner> : null}
      <InboxCard refreshKey={tick} />

      {tab === 'find' ? (
        <>
          <Card>
            <Title size={20}>1. Kis event ke liye?</Title>
            {events.length === 0 ? <Txt muted>No upcoming events. Add a booking with event dates first.</Txt> : null}
            {shownEvents.map((e) => (
              <Pressable
                key={e.id}
                onPress={() => setEventId(e.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: e.id === eventId }}
                style={{
                  minHeight: 48,
                  justifyContent: 'center',
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: e.id === eventId ? c.gold : c.line,
                  backgroundColor: e.id === eventId ? c.goldBg : 'transparent',
                }}
              >
                <Txt w={e.id === eventId ? 'bold' : 'regular'}>{evLabel(e)}</Txt>
              </Pressable>
            ))}
            {events.length > 8 && !showAll ? <Btn small kind="ghost" label={`Show all ${events.length}`} onPress={() => setShowAll(true)} /> : null}
          </Card>
          {ev ? (
            <Card>
              <Title size={20}>2. Kaun chahiye?</Title>
              <ChipSelect label="Role" options={NET_ROLES} value={role} onChange={setRole} />
              <Field label="City" value={city} onChangeText={setCity} />
              <Field label="Budget per day up to (₹, optional)" keyboardType="number-pad" value={budget} onChangeText={setBudget} />
              <Btn label="Search free crew" kind="primary" loading={busy === 'search'} disabled={city.trim().length < 2} onPress={() => void search()} />
              <Note>Only people free on {fmtLong(ev.date)} are shown. Verified (✔) first, then by rating.</Note>
            </Card>
          ) : null}
          {busy === 'search' ? <SkeletonList rows={3} /> : null}
          {found && busy !== 'search' ? (
            found.length === 0 ? (
              <Card>
                <Txt muted>No free {role.toLowerCase()} found in {city} on that day. Try another role, a higher budget, or a nearby city.</Txt>
              </Card>
            ) : (
              <>
                {!canSend ? <ProNeeded what="Sending booking requests" /> : null}
                {found.map((f) => (
                  <Card key={f.id}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Txt w="bold" size={17}>
                          {f.name}
                          {f.verified ? ' ✔' : ''}
                        </Txt>
                        <Txt size={14} muted>
                          {f.roles.join(', ')} · {f.experience} yr · {ratingText(f.rating, f.ratings)}
                        </Txt>
                      </View>
                      {f.tentative ? <Chip label="Tentative" tone="gold" /> : <Chip label="Free" tone="green" />}
                    </View>
                    <Txt w="semibold">
                      {rs(f.rateMin)}
                      {f.rateMax > f.rateMin ? ` – ${rs(f.rateMax)}` : ''} / day
                    </Txt>
                    {f.languages.length ? <Txt size={14}>Languages: {f.languages.join(', ')}</Txt> : null}
                    {f.equipment ? <Txt size={14}>Kit: {f.equipment}</Txt> : null}
                    {f.portfolio.map((l) => (
                      <Pressable key={l} accessibilityRole="link" onPress={() => void Linking.openURL(l).catch(() => undefined)}>
                        <Txt size={14} color={c.wa} style={{ textDecorationLine: 'underline' }} numberOfLines={1}>
                          {l.replace(/^https:\/\//, '')}
                        </Txt>
                      </Pressable>
                    ))}
                    <Btn small kind="primary" label="Send booking request" disabled={!canSend} onPress={() => setAsk(f)} />
                  </Card>
                ))}
              </>
            )
          ) : null}
        </>
      ) : sent.length === 0 ? (
        <Card>
          <Txt muted>No requests yet. Find crew for an event and send a request. They have 24 hours to reply.</Txt>
        </Card>
      ) : (
        sortedSent.map((r) => {
          const left = r.status === 'open' || r.status === 'countered' ? timeLeft(r.expiresAt) : '';
          return (
            <Card key={r.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Txt w="bold" size={17}>
                    {r.name}
                    {r.verified ? ' ✔' : ''}
                  </Txt>
                  <Txt size={14} muted>
                    {r.role} · {r.eventType} · {fmtShort(r.date)}
                  </Txt>
                </View>
                <Chip
                  label={STATUS_LABEL[r.status]}
                  tone={r.status === 'accepted' ? 'green' : r.status === 'countered' ? 'red' : r.status === 'open' ? 'gold' : 'plain'}
                />
              </View>
              <Txt w="bold">
                {rs(currentRate(r))}
                {r.status === 'countered' ? ` asked (you offered ${rs(r.offeredRate)})` : ''}
              </Txt>
              {left ? <Txt size={14} muted>{left}</Txt> : null}
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {r.status === 'countered' && left ? (
                  <Btn
                    small
                    kind="primary"
                    label={`Accept ${rs(r.counterRate ?? 0)}`}
                    loading={busy === r.id}
                    onPress={() => void act(r.id, () => studioAnswer(r.id, 'accept'), 'Confirmed ✓ Added to your crew and the event.')}
                  />
                ) : null}
                {r.status === 'accepted' && r.phone ? (
                  <>
                    <Btn small label="Call" onPress={() => void callPhone(r.phone)} />
                    <Btn small kind="whatsapp" label="WhatsApp" onPress={() => void openWhatsApp(r.phone, confirmText(r, data.settings.studio))} />
                  </>
                ) : null}
                {canRate(r, today) ? <Btn small kind="primary" label="Rate" onPress={() => setRateFor({ id: r.id, name: r.name })} /> : null}
                {canCancel(r, today) ? (
                  <Btn
                    small
                    kind="danger"
                    label="Cancel"
                    onPress={() =>
                      confirm(
                        r.status === 'accepted'
                          ? `Cancel ${r.name}'s confirmed booking? They are removed from the event and told.`
                          : 'Cancel this request?',
                        () => act(r.id, () => studioAnswer(r.id, 'cancel'), 'Cancelled.'),
                        'Yes, cancel',
                      )
                    }
                  />
                ) : null}
                <Btn small kind="ghost" label="Report / block" onPress={() => setSafety({ id: r.id, name: r.name })} />
              </View>
            </Card>
          );
        })
      )}

      <AskSheet
        target={ask && ev ? { f: ask, ev } : null}
        role={role}
        sid={sid}
        onClose={() => setAsk(null)}
        onSent={(name) => {
          setAsk(null);
          setMsg(`Request sent to ${name}. They have 24 hours to reply.`);
          setFound((p) => p?.filter((x) => x.id !== ask?.id) ?? null);
          void loadSent();
        }}
      />
      <RateSheet
        target={rateFor}
        question="How was their work? Were they on time?"
        onClose={() => setRateFor(null)}
        onDone={() => void loadSent()}
      />
      <SafetySheet target={safety} onClose={() => setSafety(null)} onDone={() => void loadSent()} />
    </Screen>
  );
}

function AskSheet({
  target,
  role,
  sid,
  onClose,
  onSent,
}: {
  target: { f: FoundCrew; ev: WeddingEvent } | null;
  role: NetRole;
  sid: string;
  onClose: () => void;
  onSent: (name: string) => void;
}) {
  const [rate, setRate] = useState('');
  const [area, setArea] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!target) return;
    setRate(String(target.f.rateMin || ''));
    setArea(target.ev.venue);
    setTime(target.ev.time);
    setNote('');
    setMsg('');
  }, [target]);
  const amount = parseAmount(rate) ?? 0;
  return (
    <Sheet visible={!!target} onClose={onClose} title={`Request ${target?.f.name ?? ''}`}>
      <Txt w="semibold">
        {role} · {target?.ev.type} · {target ? fmtLong(target.ev.date) : ''}
      </Txt>
      <Field label="Your offer per day (₹)" keyboardType="number-pad" value={rate} onChangeText={setRate} />
      <Field label="Venue area" value={area} onChangeText={setArea} maxLength={120} placeholder="Sector 17, Chandigarh" />
      <Field label="Call time" value={time} onChangeText={setTime} maxLength={20} placeholder="5:30 pm" />
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} multiline />
      <Note>They see only these details: no client name, phone or money. Their phone is shared with you when they accept.</Note>
      {msg ? <Banner>{msg}</Banner> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label={amount > 0 ? `Send · ${rs(amount)}` : 'Send'}
          kind="primary"
          disabled={amount <= 0}
          loading={busy}
          onPress={async () => {
            if (!target) return;
            setBusy(true);
            setMsg('');
            try {
              await sendRequest(sid, { freelancerId: target.f.id, eventId: target.ev.id, role, rate: amount, area, callTime: time, note });
              onSent(target.f.name);
            } catch (e) {
              setMsg(netErr(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </SheetActions>
    </Sheet>
  );
}
