import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { BookingForm } from '@/components/BookingForm';
import { askReview, ExpensesCard, GstCard, makeInvoice, QrSheet } from '@/components/BookingExtras';
import { ContractCard, GalleryCard, LabCard, ShotButton } from '@/components/Phase7';
import { confirm, showDialog } from '@/components/Dialog';
import { MsChip, PaySheet, Row, sendReminder } from '@/components/domain';
import { ChipSelect, DateField, Field, TimeField, ToggleRow } from '@/components/form';
import { Sheet, SheetActions } from '@/components/Sheet';
import { Banner, Btn, Card, Chip, Kpi, Screen, Title, Txt } from '@/components/ui';
import { fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { receiptText, validateEvent, validateMilestone, type Errors } from '@/lib/builders';
import {
  baakiAmount,
  clashEventIds,
  clashes,
  eventsOf,
  isDeliveryBlocked,
  lastEventDate,
  milestoneMismatch,
  msOf,
  paidAmount,
} from '@/lib/calc';
import { fmtShort } from '@/lib/dates';
import { parsePositiveAmount, rs } from '@/lib/money';
import { type Booking, type EventType, EVENT_TYPES, type Milestone, STAGES, STAGE_DELIVERED, type WeddingEvent } from '@/lib/types';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { copyText, openWhatsApp, shareText } from '@/utils/share';

export default function BookingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const b = data.bookings.find((x) => x.id === id);

  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState<{ b: Booking; m: Milestone } | null>(null);
  const [addEv, setAddEv] = useState(false);
  const [addMs, setAddMs] = useState(false);
  const [crewFor, setCrewFor] = useState<WeddingEvent | null>(null);
  const [receipt, setReceipt] = useState(false);
  const [qr, setQr] = useState<{ b: Booking; m: Milestone } | null>(null);

  const v = useMemo(() => {
    if (!b) return null;
    const ms = msOf(data, b.id);
    return {
      ms,
      evs: eventsOf(data, b.id),
      paid: paidAmount(ms),
      baaki: baakiAmount(b.total, ms),
      mismatch: milestoneMismatch(b.total, ms),
      clIds: clashEventIds(clashes(data, today)),
    };
  }, [data, b, today]);

  if (!b || !v) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Booking' }} />
        <Txt muted>Yeh booking nahi mili (shayad hata di gayi).</Txt>
        <Btn label="← Saari bookings" onPress={() => router.back()} />
      </Screen>
    );
  }

  const crewName = (cid: string) => data.crew.find((x) => x.id === cid)?.name ?? '?';

  const onStage = (s: number) => {
    if (isDeliveryBlocked(b, v.baaki, s)) {
      const m = v.ms.find((x) => !x.paid);
      showDialog({
        title: 'Delivery lock hai',
        message: `${b.client} ka ${rs(v.baaki)} abhi baaki hai. Pehle payment lo, ya lock hatao.`,
        buttons: [
          ...(m ? [{ label: 'Reminder bhejo', kind: 'whatsapp' as const, onPress: () => sendReminder(b, m) }] : []),
          { label: 'Theek hai', kind: 'primary' as const },
        ],
      });
      return;
    }
    void A.setStage(b.id, s);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: b.client }} />

      <View style={{ gap: 6 }}>
        <Title size={28}>{b.client}</Title>
        <Txt muted>{[b.city, b.package].filter(Boolean).join(' · ')}</Txt>
        <Pressable onPress={() => void openWhatsApp(b.phone)} accessibilityRole="link" accessibilityLabel={`WhatsApp ${b.phone}`}>
          <Txt w="semibold" color={c.wa} style={{ textDecorationLine: 'underline', paddingVertical: 6 }}>
            {b.phone} (WhatsApp)
          </Txt>
        </Pressable>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Btn label="Receipt" onPress={() => setReceipt(true)} />
          <Btn label="Invoice PDF" onPress={() => void makeInvoice(b)} />
          <Btn label="Edit" onPress={() => setEdit(true)} />
          <Btn
            label="Delete"
            kind="danger"
            onPress={() =>
              confirm(`${b.client} ki booking poori hatani hai? Events aur payments bhi hat jayenge.`, async () => {
                if (await A.deleteBooking(b.id)) router.back();
              })
            }
          />
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="Total" value={rs(b.total)} />
        <Kpi label="Aa gaya" value={rs(v.paid)} accent={c.green} />
        <Kpi label="Baaki" value={rs(v.baaki)} accent={v.baaki ? c.gold : c.green} />
        <Kpi label="Events" value={v.evs.length} />
      </View>

      {/* Events */}
      <Card>
        <Title size={24}>Events</Title>
        {v.evs.length === 0 ? <Txt muted>Koi event nahi.</Txt> : null}
        {v.evs.map((e, i) => (
          <Row
            key={e.id}
            last={i === v.evs.length - 1}
            actions={
              <>
                {e.crew.map((cid) => (
                  <Btn
                    key={cid}
                    small
                    label={`${crewName(cid)} ×`}
                    accessibilityLabel={`${crewName(cid)} ko hatao`}
                    onPress={() => void A.unassignCrew(e.id, cid)}
                  />
                ))}
                <ShotButton e={e} />
                {data.crew.some((x) => !e.crew.includes(x.id)) ? (
                  <Btn small kind="primary" label="+ Crew" onPress={() => setCrewFor(e)} />
                ) : null}
                <Btn
                  small
                  kind="ghost"
                  label="Event hatao"
                  onPress={() => confirm(`${e.type} (${fmtShort(e.date)}) hatana hai?`, () => A.deleteEvent(e.id))}
                />
              </>
            }
          >
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Txt w="bold">
                {e.type} · {fmtShort(e.date)} {e.time}
              </Txt>
              {v.clIds.has(e.id) ? <Chip tone="red" label="Crew clash" /> : null}
            </View>
            {e.venue ? (
              <Txt size={14} muted>
                {e.venue}
              </Txt>
            ) : null}
          </Row>
        ))}
        <Btn label="+ Event" onPress={() => setAddEv(true)} />
      </Card>

      {/* Payments */}
      <Card>
        <Title size={24}>Payment schedule</Title>
        {v.mismatch !== 0 ? (
          <Banner>
            Milestones ka total {rs(b.total + v.mismatch)} hai, booking total {rs(b.total)} se {v.mismatch > 0 ? 'zyada' : 'kam'}.
          </Banner>
        ) : null}
        {v.ms.length === 0 ? <Txt muted>Koi payment milestone nahi.</Txt> : null}
        {v.ms.map((m, i) => (
          <Row
            key={m.id}
            last={i === v.ms.length - 1}
            actions={
              <>
                {m.paid ? (
                  <Btn small kind="ghost" label="Undo" onPress={() => void A.markUnpaid(m)} />
                ) : (
                  <>
                    <Btn small kind="whatsapp" label="Reminder" onPress={() => sendReminder(b, m)} />
                    <Btn small label="QR" accessibilityLabel={`${m.label} ka UPI QR`} onPress={() => setQr({ b, m })} />
                    <Btn small kind="primary" label="Paid" onPress={() => setPay({ b, m })} />
                  </>
                )}
                <Btn
                  small
                  kind="ghost"
                  label="Hatao"
                  accessibilityLabel={`${m.label} milestone hatao`}
                  onPress={() => confirm(`"${m.label}" (${rs(m.amount)}) hatana hai?`, () => A.deleteMilestone(m.id))}
                />
              </>
            }
          >
            <Txt w="bold">
              {m.label} · {rs(m.amount)}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Txt size={14} muted>
                Due {fmtShort(m.due)}
              </Txt>
              <MsChip m={m} today={today} />
              {m.paid && m.mode ? (
                <Txt size={14} muted>
                  {m.mode}
                </Txt>
              ) : null}
            </View>
          </Row>
        ))}
        <Btn label="+ Milestone" onPress={() => setAddMs(true)} />
      </Card>

      {/* Delivery */}
      <Card>
        <Title size={24}>Delivery</Title>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {STAGES.map((s, i) => {
            const done = i < b.stage;
            const cur = i === b.stage;
            const locked = i === STAGE_DELIVERED && b.lock && v.baaki > 0;
            return (
              <Pressable
                key={s}
                onPress={() => onStage(i)}
                accessibilityRole="button"
                accessibilityState={{ selected: cur }}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  borderRadius: 22,
                  justifyContent: 'center',
                  borderWidth: 1.5,
                  borderColor: cur ? c.gold : done ? 'transparent' : c.line,
                  backgroundColor: cur ? c.gold : done ? c.greenBg : c.bg,
                }}
              >
                <Txt w="semibold" size={14} color={cur ? c.onGold : done ? c.green : c.ink}>
                  {locked ? '🔒 ' : ''}
                  {s}
                </Txt>
              </Pressable>
            );
          })}
        </View>
        <ToggleRow
          label='Pehle paisa, phir delivery (poora paid hone tak "Delivered" nahi hoga)'
          value={b.lock}
          onChange={(x) => void A.setLock(b.id, x)}
        />
        {b.lock && v.baaki > 0 && b.stage >= 3 ? (
          <Banner>{rs(v.baaki)} baaki hai. Client ko watermark wali preview bhejo, final files payment ke baad.</Banner>
        ) : null}
        {b.stage === STAGE_DELIVERED ? <Btn label="⭐ Google review maango" kind="whatsapp" onPress={() => askReview(b)} /> : null}
      </Card>

      <GstCard b={b} />
      <ExpensesCard b={b} />
      <ContractCard b={b} />
      <LabCard b={b} />
      <GalleryCard b={b} />

      <Card>
        <Title size={24}>Notes</Title>
        <NotesBox key={b.id} id={b.id} initial={b.notes} />
      </Card>

      <BookingForm visible={edit} booking={b} onClose={() => setEdit(false)} />
      <PaySheet target={pay} onClose={() => setPay(null)} />
      <QrSheet target={qr} onClose={() => setQr(null)} />
      <AddEventSheet visible={addEv} bookingId={b.id} defaultDate={lastEventDate(v.evs, b.created)} onClose={() => setAddEv(false)} />
      <AddMsSheet visible={addMs} bookingId={b.id} today={today} onClose={() => setAddMs(false)} />
      <CrewPickSheet event={crewFor} onClose={() => setCrewFor(null)} />
      <ReceiptSheet visible={receipt} booking={b} onClose={() => setReceipt(false)} />
    </Screen>
  );
}

/** Notes save while typing (debounced) and when leaving the box, so nothing is lost. */
function NotesBox({ id, initial }: { id: string; initial: string }) {
  const { c } = useTheme();
  const [text, setText] = useState(initial);
  const saved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = (t: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (t !== saved.current) {
      saved.current = t;
      void A.setNotes(id, t);
    }
  };
  const textRef = useRef(text);
  textRef.current = text;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => flush(textRef.current), []); // save when leaving the screen

  return (
    <TextInput
      multiline
      value={text}
      onChangeText={(t) => {
        setText(t);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => flush(t), 800);
      }}
      onBlur={() => flush(text)}
      placeholder="Client ki koi baat yaad rakhni hai…"
      placeholderTextColor={c.mut}
      accessibilityLabel="Notes"
      style={{
        minHeight: 100,
        textAlignVertical: 'top',
        fontFamily: fonts.regular,
        fontSize: 16,
        color: c.ink,
        borderWidth: 1.5,
        borderColor: c.line,
        borderRadius: 10,
        padding: 12,
        backgroundColor: c.bg,
      }}
    />
  );
}

function AddEventSheet({
  visible,
  bookingId,
  defaultDate,
  onClose,
}: {
  visible: boolean;
  bookingId: string;
  defaultDate: string;
  onClose: () => void;
}) {
  const [type, setType] = useState<EventType>('Shaadi');
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState('18:00');
  const [venue, setVenue] = useState('');
  const [err, setErr] = useState<Errors<'date' | 'time'>>({});
  useEffect(() => {
    if (visible) {
      setDate(defaultDate);
      setVenue('');
      setErr({});
    }
  }, [visible, defaultDate]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Naya event">
      <ChipSelect label="Event" options={EVENT_TYPES} value={type} onChange={setType} />
      <DateField label="Date" value={date} onChange={setDate} error={err.date} />
      <TimeField label="Time" value={time} onChange={setTime} error={err.time} />
      <Field label="Venue" value={venue} onChangeText={setVenue} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="+ Event"
          kind="primary"
          onPress={async () => {
            const e = validateEvent({ date, time });
            setErr(e);
            if (Object.keys(e).length) return;
            if (await A.addEvent(bookingId, { type, date, time, venue })) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

function AddMsSheet({ visible, bookingId, today, onClose }: { visible: boolean; bookingId: string; today: string; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState(today);
  const [err, setErr] = useState<Errors<'label' | 'amount' | 'due'>>({});
  useEffect(() => {
    if (visible) {
      setLabel('');
      setAmount('');
      setDue(today);
      setErr({});
    }
  }, [visible, today]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Naya milestone">
      <Field label="Label" placeholder="Jaise: Album pe" value={label} onChangeText={setLabel} error={err.label} />
      <Field label="Amount (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} error={err.amount} />
      <DateField label="Due date" value={due} onChange={setDue} error={err.due} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="+ Milestone"
          kind="primary"
          onPress={async () => {
            const e = validateMilestone({ label, amount, due });
            setErr(e);
            if (Object.keys(e).length) return;
            if (await A.addMilestone(bookingId, { label, amount: parsePositiveAmount(amount)!, due })) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/** Pick crew for an event. Shows who is already busy that day so clashes are avoided up front. */
function CrewPickSheet({ event, onClose }: { event: WeddingEvent | null; onClose: () => void }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const busy = useMemo(() => {
    const set = new Set<string>();
    if (event) data.events.filter((e) => e.date === event.date && e.id !== event.id).forEach((e) => e.crew.forEach((x) => set.add(x)));
    return set;
  }, [data, event]);
  const free = event ? data.crew.filter((x) => !event.crew.includes(x.id)) : [];
  return (
    <Sheet visible={!!event} onClose={onClose} title="Crew add karo">
      {event ? (
        <Txt muted>
          {event.type} · {fmtShort(event.date)}
        </Txt>
      ) : null}
      {free.map((x, i) => (
        <Row
          key={x.id}
          last={i === free.length - 1}
          onPress={async () => {
            if (event && (await A.assignCrew(event.id, x.id))) onClose();
          }}
          right={busy.has(x.id) ? <Chip tone="red" label="Us din busy" /> : <Chip tone="green" label="Free" />}
        >
          <Txt w="bold">{x.name}</Txt>
          <Txt size={14} muted>
            {x.role} · {rs(x.rate)}/event
          </Txt>
        </Row>
      ))}
      {free.length === 0 ? <Txt color={c.mut}>Saara crew pehle se is event pe hai.</Txt> : null}
      <SheetActions>
        <Btn label="Band karo" onPress={onClose} />
      </SheetActions>
    </Sheet>
  );
}

function ReceiptSheet({ visible, booking, onClose }: { visible: boolean; booking: Booking; onClose: () => void }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [copied, setCopied] = useState<string | null>(null);
  const text = useMemo(() => receiptText(data, booking, today), [data, booking, today]);
  useEffect(() => {
    if (visible) setCopied(null);
  }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Receipt">
      <View style={{ backgroundColor: c.panel, borderRadius: 12, borderWidth: 1, borderColor: c.line, padding: 14 }}>
        <Txt selectable size={15}>
          {text}
        </Txt>
      </View>
      {copied ? <Txt color={c.green}>{copied}</Txt> : null}
      <SheetActions>
        <Btn
          label="Copy"
          onPress={async () => setCopied((await copyText(text)) ? 'Copy ho gaya' : 'Copy nahi hua, text daba ke select karo')}
        />
        <Btn label="Share" onPress={() => void shareText(text)} />
        <Btn label="WhatsApp pe bhejo" kind="whatsapp" onPress={() => void openWhatsApp(booking.phone, text)} />
      </SheetActions>
    </Sheet>
  );
}
