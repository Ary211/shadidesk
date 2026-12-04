import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { editedBooking, validateBooking, type BookingInput, type BookingField, type Errors } from '@/lib/builders';
import { eventsOf, firstEventDate } from '@/lib/calc';
import { addDays, todayYMD } from '@/lib/dates';
import { parsePositiveAmount, rs } from '@/lib/money';
import { peak, suggestedPrice } from '@/lib/peak';
import { type Booking, type EventType, EVENT_TYPES, SPLIT_KEYS, type SplitKey } from '@/lib/types';
import { createBooking, saveBooking } from '@/store/actions';
import { FEATURES } from '@/src/config/features';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { ChipSelect, DateField, Field } from './form';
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
  };
}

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

  // Muhurat pricing hint for the (first) event date.
  const hintDate = isNew ? f.date : booking ? firstEventDate(eventsOf(data, booking.id), booking.created) : undefined;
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
        onPick={(p) => setF((x) => ({ ...x, packageId: p?.id ?? null, ...(p ? { pkg: packageText(p), total: String(p.price) } : {}) }))}
      />
      <Field label="Package" placeholder="Gold: 3 days, album, film" value={f.pkg} onChangeText={(v) => set('pkg', v)} />
      <Field label="Total amount (₹)" keyboardType="number-pad" value={f.total} onChangeText={(v) => set('total', v)} error={err.total} />

      {isNew ? (
        <>
          <ChipSelect<EventType>
            label="First event"
            options={EVENT_TYPES}
            value={f.type ?? 'Wedding'}
            onChange={(v) => set('type', v)}
            scroll
          />
          <DateField label="Date" value={f.date ?? ''} onChange={(v) => set('date', v)} error={err.date} />
        </>
      ) : null}

      {hint ? (
        <View style={{ backgroundColor: c.goldBg, borderRadius: 12, padding: 12, gap: 8 }}>
          <Txt w="semibold" color={c.goldText}>
            Peak date{hint.total ? ` — suggested price ${rs(hint.sug)}` : ''}.{' '}
            {[hint.p.muh && 'Muhurat', hint.p.demand && 'demand day (2+ of your inquiries/bookings)', hint.p.cityDemand && 'busy day in your city']
              .filter(Boolean)
              .join(', ')}
            . You have {hint.p.ev} events that day,{' '}
            {hint.p.free}/{hint.p.totalCrew} crew free{hint.p.leads ? `, and ${hint.p.leads} more inquiries for this date` : ''}.{' '}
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
