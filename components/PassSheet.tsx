/** "Booking pass karo": offer a client I can't take to other Bayana studios (referral fee). */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { fmtShort, todayYMD } from '@/lib/dates';
import { checkPassForm, type FeeType, type PassForm } from '@/lib/passes';
import type { YMD } from '@/lib/types';
import { createPass, PassError } from '@/services/passes';
import { cloudStudioId, useAuth } from '@/store/useAuth';
import { useFeature } from '@/store/usePlan';
import { ProNeeded } from './Network';
import { ChipSelect, DateField, Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Chip, Note, Txt } from './ui';

export interface PassPrefill {
  dates: YMD[];
  city: string;
  events: string;
  budget: number;
  clientName: string;
  clientPhone: string;
}

const FEE_TYPES: readonly FeeType[] = ['percent', 'fixed'];

export function PassSheet({ prefill, onClose, onDone }: { prefill: PassPrefill | null; onClose: () => void; onDone?: () => void }) {
  const { c } = useTheme();
  const sid = useAuth(() => cloudStudioId());
  const pro = useFeature('booking_pass');
  const [f, setF] = useState<PassForm | null>(null);
  const [add, setAdd] = useState('');
  const [err, setErr] = useState<Partial<Record<keyof PassForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!prefill) return;
    setF({
      dates: prefill.dates.filter((d) => d >= todayYMD()),
      city: prefill.city,
      events: prefill.events,
      budgetMin: '',
      budgetMax: prefill.budget ? String(prefill.budget) : '',
      feeType: 'percent',
      feeValue: '10',
      clientName: prefill.clientName,
      clientPhone: prefill.clientPhone,
      consent: false,
    });
    setErr({});
    setMsg('');
  }, [prefill]);

  if (!prefill || !f) return null;
  const set = <K extends keyof PassForm>(k: K, v: PassForm[K]) => setF((p) => (p ? { ...p, [k]: v } : p));

  const submit = async () => {
    const e = checkPassForm(f, todayYMD());
    setErr(e);
    if (Object.keys(e).length || !sid) return;
    setBusy(true);
    setMsg('');
    try {
      await createPass(sid, f);
      onClose();
      onDone?.();
    } catch (x) {
      setMsg(x instanceof PassError ? x.message : 'Could not send the pass.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose} title="Booking pass karo">
      {!sid ? (
        <Note>Booking pass needs a studio account (owner or manager) and internet.</Note>
      ) : (
        <>
          <Note>
            Other Bayana studios in your city (free on these dates) see the date, city, events, budget and your fee — not the client's
            name or number. You share those only after a studio accepts and you confirm.
          </Note>
          <Txt w="semibold">Dates</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {f.dates.map((d) => (
              <Pressable key={d} onPress={() => set('dates', f.dates.filter((x) => x !== d))} accessibilityLabel={`Remove ${d}`}>
                <Chip tone="gold" label={`${fmtShort(d)} ✕`} />
              </Pressable>
            ))}
          </View>
          <DateField
            label="Add a date"
            value={add}
            onChange={(v) => {
              setAdd('');
              if (v && !f.dates.includes(v)) set('dates', [...f.dates, v].sort());
            }}
            error={err.dates}
          />
          <Field label="City" value={f.city} onChangeText={(v) => set('city', v)} error={err.city} />
          <Field label="Events" placeholder="Haldi, Wedding" value={f.events} onChangeText={(v) => set('events', v)} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="Budget from (₹)" keyboardType="number-pad" value={f.budgetMin} onChangeText={(v) => set('budgetMin', v)} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="to (₹)" keyboardType="number-pad" value={f.budgetMax} onChangeText={(v) => set('budgetMax', v)} error={err.budgetMax} />
            </View>
          </View>
          <ChipSelect<FeeType>
            label="Referral fee"
            options={FEE_TYPES}
            render={(x) => (x === 'percent' ? '% of booking' : 'Fixed ₹')}
            value={f.feeType}
            onChange={(v) => set('feeType', v)}
          />
          <Field
            label={f.feeType === 'percent' ? 'Fee %' : 'Fee ₹'}
            keyboardType="number-pad"
            value={f.feeValue}
            onChangeText={(v) => set('feeValue', v)}
            error={err.feeValue}
          />
          <Field label="Client name (hidden until you share)" value={f.clientName} onChangeText={(v) => set('clientName', v)} error={err.clientName} />
          <Field label="Client phone" keyboardType="phone-pad" value={f.clientPhone} onChangeText={(v) => set('clientPhone', v)} error={err.clientPhone} />
          <Pressable
            onPress={() => set('consent', !f.consent)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: f.consent }}
            style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}
          >
            <Txt size={22}>{f.consent ? '☑' : '☐'}</Txt>
            <Txt style={{ flex: 1 }} color={err.consent ? c.red : undefined}>
              Client se pooch liya hai ki unka number doosre studio ko de sakte hain
            </Txt>
          </Pressable>
          {msg ? <Txt color={c.red}>{msg}</Txt> : null}
          <Note>Open for 48 hours. Max 10 passes a day.</Note>
        </>
      )}
      {sid && !pro ? <ProNeeded what="Posting a booking pass" /> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        {sid ? <Btn label="Send pass" kind="primary" loading={busy} disabled={!f.consent || !pro} onPress={() => void submit()} /> : null}
      </SheetActions>
    </Sheet>
  );
}
