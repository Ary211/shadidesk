/** Owner's first login: 3 short, skippable steps: studio details → first crew member → first booking. */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AuthShell, LinkBtn } from '@/components/auth';
import { BookingForm } from '@/components/BookingForm';
import { Field } from '@/components/form';
import { Btn, Note, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { tenDigitPhone } from '@/lib/auth';
import { updateStudio } from '@/services/auth';
import * as A from '@/store/actions';
import { useAuth } from '@/store/useAuth';
import { useStore } from '@/store/useStore';

const STEPS = ['Studio details', 'First crew member', 'First booking'] as const;

export default function Onboarding() {
  const { c } = useTheme();
  const user = useAuth((s) => s.user);
  const studio = useAuth((s) => s.studio);
  const finish = useAuth((s) => s.finishOnboarding);
  const settings = useStore((s) => s.data.settings);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  // Step 1
  const [name, setName] = useState(settings.studio && !settings.isSample ? settings.studio : (studio?.name ?? ''));
  const [owner, setOwner] = useState(settings.owner && !settings.isSample ? settings.owner : (user?.fullName ?? ''));
  const [phone, setPhone] = useState(settings.phone && !settings.isSample ? settings.phone : (user?.meta.phone ?? ''));
  const [upi, setUpi] = useState(settings.isSample ? '' : settings.upi);
  // Step 2
  const [crewName, setCrewName] = useState('');
  const [crewRole, setCrewRole] = useState('Photographer');
  const [crewPhone, setCrewPhone] = useState('');
  // Step 3
  const [formOpen, setFormOpen] = useState(false);

  const done = async (bookingId?: string) => {
    await finish();
    router.replace(bookingId ? { pathname: '/booking/[id]', params: { id: bookingId } } : '/');
  };
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : void done());

  const saveStudio = async () => {
    setBusy(true);
    try {
      const ok = await A.saveSettings({ ...settings, studio: name.trim(), owner: owner.trim(), phone: tenDigitPhone(phone) || phone.trim(), upi: upi.trim() });
      if (studio && name.trim()) await updateStudio(studio.id, { name: name.trim(), phone: tenDigitPhone(phone) }).catch(() => undefined);
      if (ok) next();
    } finally {
      setBusy(false);
    }
  };

  const saveCrew = async () => {
    if (!crewName.trim()) return next();
    setBusy(true);
    try {
      if (await A.saveCrew({ name: crewName.trim(), role: crewRole.trim() || 'Photographer', phone: tenDigitPhone(crewPhone) || crewPhone.trim(), rate: 0 })) next();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={STEPS[step] ?? ""} subtitle={`Step ${step + 1} of ${STEPS.length} · you can skip any step`}>
      <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <View key={s} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? c.gold : c.line }} />
        ))}
      </View>

      {step === 0 ? (
        <>
          <Field label="Studio name" value={name} onChangeText={setName} />
          <Field label="Your name (on quotes and receipts)" value={owner} onChangeText={setOwner} />
          <Field label="Studio mobile" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={15} />
          <Field label="UPI ID (for payment links)" value={upi} onChangeText={setUpi} autoCapitalize="none" placeholder="studio@okhdfcbank" />
          <Btn label="Save and continue" kind="primary" loading={busy} onPress={() => void saveStudio()} />
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Txt muted>Add the photographer or videographer you work with most. You can invite them to the app later.</Txt>
          <Field label="Name" value={crewName} onChangeText={setCrewName} />
          <Field label="Work" value={crewRole} onChangeText={setCrewRole} placeholder="Photographer / Videographer / Drone" />
          <Field label="Mobile" value={crewPhone} onChangeText={setCrewPhone} keyboardType="phone-pad" maxLength={15} />
          <Btn label={crewName.trim() ? 'Add and continue' : 'Continue'} kind="primary" loading={busy} onPress={() => void saveCrew()} />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Txt muted>Add one real booking: client, events, total. The app makes the payment plan for you.</Txt>
          <Btn label="+ New booking" kind="primary" onPress={() => setFormOpen(true)} />
          <Note>You'll find everything in the Bookings tab afterwards.</Note>
        </>
      ) : null}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {step > 0 ? <LinkBtn label="Back" onPress={() => setStep(step - 1)} /> : <View />}
        <LinkBtn label={step < STEPS.length - 1 ? 'Skip' : 'Finish'} onPress={next} />
      </View>
      <LinkBtn label="Skip setup" onPress={() => void done()} />
      <BookingForm visible={formOpen} onClose={() => setFormOpen(false)} onSaved={(id: string) => void done(id)} />
    </AuthShell>
  );
}
