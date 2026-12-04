/**
 * Logged in but not part of any studio yet: either the invite hasn't arrived (team member)
 * or the studio couldn't be made at first login. Create one, or check again for an invite.
 */
import { useState } from 'react';
import { AuthShell, ErrorText, LinkBtn, useSubmit } from '@/components/auth';
import { confirm } from '@/components/Dialog';
import { Field } from '@/components/form';
import { Banner, Btn, Note, Txt } from '@/components/ui';
import { tenDigitPhone } from '@/lib/auth';
import { useAuth } from '@/store/useAuth';

export default function StudioSetup() {
  const user = useAuth((s) => s.user);
  const offline = useAuth((s) => s.studioOffline);
  const loading = useAuth((s) => s.loadingStudio);
  const { loadStudio, createStudio, signOut, becomeFreelancer } = useAuth.getState();
  const [name, setName] = useState(user?.meta.studioName ?? '');
  const [city, setCity] = useState(user?.meta.city ?? '');
  const [phone, setPhone] = useState(user?.meta.phone ?? '');
  const [errs, setErrs] = useState<{ name?: string; city?: string; phone?: string }>({});
  const { busy, error, run } = useSubmit();

  const create = () => {
    const e = {
      name: name.trim().length < 2 ? 'Enter the studio name' : undefined,
      city: city.trim().length < 2 ? 'Enter the city' : undefined,
      phone: tenDigitPhone(phone) ? undefined : '10-digit mobile number',
    };
    setErrs(e);
    if (e.name || e.city || e.phone) return;
    void run(() => createStudio(name, city, phone));
  };

  return (
    <AuthShell title="Your studio" subtitle={user?.email}>
      {offline ? <Banner tone="gold">No internet. Connect and tap "Check again".</Banner> : null}
      <Txt w="semibold">Joining a team?</Txt>
      <Note>Ask your studio owner to invite this email from More → Team, then tap Check again.</Note>
      <Btn label="Check again for an invite" loading={loading} onPress={() => void loadStudio()} />
      <Txt w="semibold" style={{ marginTop: 8 }}>
        Or start your own studio
      </Txt>
      <Field label="Studio name" value={name} onChangeText={setName} error={errs.name} />
      <Field label="City" value={city} onChangeText={setCity} error={errs.city} />
      <Field label="Mobile number" value={phone} onChangeText={setPhone} error={errs.phone} keyboardType="phone-pad" maxLength={15} />
      <ErrorText text={error} />
      <Btn label="Create studio" kind="primary" loading={busy} onPress={create} />
      <Txt w="semibold" style={{ marginTop: 8 }}>
        Freelancer ho?
      </Txt>
      <Note>Photographer, cinematographer, drone, editor... Make a Crew Network profile and get booking requests from studios.</Note>
      <Btn label="Main freelancer hoon" loading={busy} onPress={() => void run(() => becomeFreelancer())} />
      <LinkBtn label="Log out" onPress={() => confirm('Log out?', () => void signOut(), 'Log out')} />
    </AuthShell>
  );
}
