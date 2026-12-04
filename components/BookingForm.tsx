import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { editedBooking, validateBooking, type BookingInput, type BookingField, type Errors } from '@/lib/builders';
import { eventsOf, firstEventDate } from '@/lib/calc';
import { addDays, todayYMD } from '@/lib/dates';
import { parsePositiveAmount, rs } from '@/lib/money';
import { peak, suggestedPrice } from '@/lib/peak';
import { type Booking, type EventType, EVENT_TYPES, SPLIT_KEYS, type SplitKey } from '@/lib/types';
import { eventTypesFromText } from '@/lib/quotes';
import { createBooking, saveBooking } from '@/store/actions';
import { FEATURES } from '@/src/config/features';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { ChipSelect, DateField, Field } from './form';
import { HoldWarning } from './DateHold';
import { ProfitEstimate } from './ProfitEstimate';
import { PackagePicker, packageText } from './Packages';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Note, Txt } from './ui';

function initial(b: Booking | undefined, split: SplitKey): BookingInput {
  return {
    client: b?.client ?? '',
    phone: b?.phone ?? '',
    city: b?.city ?? '',
    pkg: b?.package ?? '',
    total: b ? String(b.total) : '',
    type: 'Wedding',
    date: addDays(todayYMD(), 30),
    venue: '',
    split,
    packageId: b ? b.packageId : null,
    inclusions: b?.inclusions ?? '',
    events: b ? undefined : [{ type: 'Wedding', date: addDays(todayYMD(), 30) }],
  };
}

const MAX_EVENTS = 12;

/** New booking (booking undefined) or edit. onSaved gets the booking id. */
export function BookingForm({
  visible,
  booking,
  onClose,
  onSaved,
}: {
  visible: boolean;
  booking?: Booking;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const cityBusy = useMuhurat((s) => s.cityBusy);
  const isNew = !booking;
  const [f, setF] = useState<BookingInput>(() => initial(booking, data.settings.split));
  const [err, setErr] = useState<Errors<BookingField>>({});
  const [busy, setBusy] = useState(false);

  // Fresh form every time the sheet opens.
  useEffect(() => {
    if (visible) {
      setF(initial(booking, data.settings.split));
      setErr({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, booking?.id]);

  const set = <K extends keyof BookingInput>(k: K, v: BookingInput[K]) => setF((p) => ({ ...p, [k]: v }));

  const evs = f.events ?? [];
  const setEv = (i: number, p: Partial<{ type: EventType; date: string }>) =>
    setF((x) => ({ ...x, events: (x.events ?? []).map((e, j) => (j === i ? { ...e, ...p } : e)) }));
  const firstDate = evs.map((e) => e.date).sort()[0];

  // Muhurat pricing hint for the (first) event date.
  const hintDate = isNew ? firstDate : booking ? firstEventDate(eventsOf(data, booking.id), booking.created) : undefined;
  const hint = useMemo(() => {
    if (!hintDate) return null;
    const p = peak(data, hintDate, cityBusy);
    if (!FEATURES.muhurat || !p.isPeak) return null;
    const total = parsePositiveAmount(f.total) ?? 0;
    return { p, total, sug: suggestedPrice(total, p.markup) };
  }, [data, hintDate, f.total, cityBusy]);

  const submit = async () => {
    const e = validateBooking(f, isNew);
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    let id: string | null = null;
    if (booking) id = (await saveBooking(editedBooking(booking, f))) ? booking.id : null;
    else id = await createBooking(f);
    setBusy(false);
    if (id) {
      onClose();
      onSaved?.(id);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={isNew ? 'New booking' : 'Edit booking'}>
      <Field
        label="Client (couple)"
        placeholder="Simran & Aditya"
        value={f.client}
        onChangeText={(v) => set('client', v)}
        error={err.client}
      />
      <Field
        label="Phone"
        keyboardType="phone-pad"
        placeholder="98765 43210"
        value={f.phone}
        onChangeText={(v) => set('phone', v)}
        error={err.phone}
      />
      <Field label="City" value={f.city} onChangeText={(v) => set('city', v)} />
      <PackagePicker
        value={f.packageId ?? null}
        onPick={(p) =>
          setF((x) => {
            if (!p) return { ...x, packageId: null };
            // Fill price, text, inclusions and (new booking) the package's events, all on the first chosen date.
            const types = eventTypesFromText(p.events);
            const d = (x.events ?? []).map((e) => e.date).sort()[0] ?? addDays(todayYMD(), 30);
            return {
              ...x,
              packageId: p.id,
              pkg: packageText(p),
              total: String(p.price),
              inclusions: p.deliverables,
              ...(isNew && types.length ? { events: types.map((type) => ({ type, date: d })) } : {}),
            };
          })
        }
      />
      <Field label="Package" placeholder="Gold: 3 days, album, film" value={f.pkg} onChangeText={(v) => set('pkg', v)} />
      <Field
        label="Inclusions (one per line)"
        multiline
        value={f.inclusions ?? ''}
        onChangeText={(v) => set('inclusions', v)}
        placeholder={'2 photographers\nDrone\n40-page album'}
        style={{ minHeight: 80 }}
      />
      <Field label="Total amount (₹)" keyboardType="number-pad" value={f.total} onChangeText={(v) => set('total', v)} error={err.total} />
      <ProfitEstimate
        price={parsePositiveAmount(f.total) ?? 0}
        events={isNew ? (f.events?.length ?? 1) : data.events.filter((e) => e.bookingId === booking?.id).length}
        packageId={f.packageId ?? null}
        onUse={(v) => set('total', String(v))}
      />

      {isNew ? (
        <>
          {evs.map((e, i) => (
            <View key={i} style={{ gap: 8, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 10 }}>
              <ChipSelect<EventType>
                label={`Event ${i + 1}`}
                options={EVENT_TYPES}
                value={e.type}
                onChange={(v) => setEv(i, { type: v })}
                scroll
              />
              <DateField label="Date" value={e.date} onChange={(v) => setEv(i, { date: v })} />
              <HoldWarning date={e.date} />
              {evs.length > 1 ? (
                <View style={{ alignItems: 'flex-start' }}>
                  <Btn
                    small
                    kind="ghost"
                    label="Remove event"
                    onPress={() => setF((x) => ({ ...x, events: evs.filter((_, j) => j !== i) }))}
                  />
                </View>
              ) : null}
            </View>
          ))}
          {err.date ? <Txt color={c.red}>{err.date}</Txt> : null}
          {evs.length < MAX_EVENTS ? (
            <View style={{ alignItems: 'flex-start' }}>
              <Btn
                small
                label="+ Add event"
                onPress={() =>
                  setF((x) => ({ ...x, events: [...evs, { type: 'Wedding', date: evs[evs.length - 1]?.date ?? addDays(todayYMD(), 30) }] }))
                }
              />
            </View>
          ) : null}
        </>
      ) : null}

      {hint ? (
        <View style={{ backgroundColor: c.goldBg, borderRadius: 12, padding: 12, gap: 8 }}>
          <Txt w="semibold" color={c.goldText}>
            Peak date{hint.total ? ` — suggested price ${rs(hint.sug)}` : ''}.{' '}
            {[
              hint.p.muh && 'Muhurat',
              hint.p.demand && 'demand day (2+ of your inquiries/bookings)',
              hint.p.cityDemand && 'busy day in your city',
            ]
              .filter(Boolean)
              .join(', ')}
            . You have {hint.p.ev} events that day, {hint.p.free}/{hint.p.totalCrew} crew free
            {hint.p.leads ? `, and ${hint.p.leads} more inquiries for this date` : ''}.{' '}
            {hint.total ? `Suggested price: ${rs(hint.sug)} (+${hint.p.markup}%)` : `Quote ${hint.p.markup}% higher.`}
          </Txt>
          {hint.p.free === 0 ? (
            <Txt w="bold" color={c.red}>
              No crew free — check crew first.
            </Txt>
          ) : null}
          {hint.total && hint.sug !== hint.total ? (
            <View style={{ alignItems: 'flex-start' }}>
              <Btn small label="Use this price" onPress={() => set('total', String(hint.sug))} />
            </View>
          ) : null}
        </View>
      ) : null}

      {isNew ? (
        <>
          <Field label="Venue" value={f.venue} onChangeText={(v) => set('venue', v)} />
          <ChipSelect<SplitKey>
            label="Payment split"
            options={SPLIT_KEYS}
            value={f.split ?? '30-40-30'}
            onChange={(v) => set('split', v)}
          />
          <Note>
            Advance due today, the middle payment 7 days before the first event, the last one 30 days after the last event. You can change
            these later.
          </Note>
        </>
      ) : null}

      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn label={isNew ? 'Create booking' : 'Save'} kind="primary" disabled={busy} onPress={submit} />
      </SheetActions>
    </Sheet>
  );
}
