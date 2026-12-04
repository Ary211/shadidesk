/**
 * Sign up: name, email, password (twice), account type (studio / freelancer / team invite), then studio name (studios),
 * city and 10-digit phone. Then the verify-email screen.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { AuthShell, ErrorText, LinkBtn, PasswordField, useSubmit } from '@/components/auth';
import { ChipSelect, Field } from '@/components/form';
import { Btn, Note } from '@/components/ui';
import { checkSignUp, type FormErrors, hasErrors, MIN_PASSWORD, normEmail, type SignUpForm } from '@/lib/auth';
import { useAuth } from '@/store/useAuth';

const EMPTY: SignUpForm = { fullName: '', email: '', password: '', confirm: '', joining: false, freelancer: false, studioName: '', city: '', phone: '' };

type Kind = 'studio' | 'freelancer' | 'team';
const KINDS: readonly Kind[] = ['studio', 'freelancer', 'team'];
const KIND_LABEL: Record<Kind, string> = { studio: 'Main studio hoon', freelancer: 'Main freelancer hoon', team: 'Team invite mila hai' };

export default function SignUp() {
  const signUp = useAuth((s) => s.signUp);
  const [f, setF] = useState<SignUpForm>(EMPTY);
  const [errs, setErrs] = useState<FormErrors<SignUpForm>>({});
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useSubmit();
  const kind: Kind = f.joining ? 'team' : f.freelancer ? 'freelancer' : 'studio';

  const set = <K extends keyof SignUpForm>(k: K, v: SignUpForm[K]) => {
    const next = { ...f, [k]: v };
    setF(next);
    if (tried) setErrs(checkSignUp(next)); // inline errors update as you fix them
  };

  const submit = () => {
    setTried(true);
    const e = checkSignUp(f);
    setErrs(e);
    if (hasErrors(e)) return;
    void run(async () => {
      const { needsVerify } = await signUp(f);
      if (needsVerify) router.replace({ pathname: '/verify', params: { email: normEmail(f.email) } });
      else router.replace('/login');
    });
  };

  return (
    <AuthShell title="Create account" subtitle="Takes a minute. You'll verify your email next.">
      <Field label="Your full name" value={f.fullName} onChangeText={(v) => set('fullName', v)} error={errs.fullName} autoComplete="name" />
      <Field
        label="Email"
        value={f.email}
        onChangeText={(v) => set('email', v)}
        error={errs.email}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
        placeholder="studio@gmail.com"
      />
      <PasswordField
        label={`Password (min ${MIN_PASSWORD})`}
        value={f.password}
        onChangeText={(v) => set('password', v)}
        error={errs.password}
        autoComplete="new-password"
      />
      <PasswordField
        label="Confirm password"
        value={f.confirm}
        onChangeText={(v) => set('confirm', v)}
        error={errs.confirm}
        autoComplete="new-password"
      />
      <ChipSelect
        label="Account type"
        options={KINDS}
        value={kind}
        render={(k) => KIND_LABEL[k]}
        onChange={(k) => {
          const next = { ...f, joining: k === 'team', freelancer: k === 'freelancer' };
          setF(next);
          if (tried) setErrs(checkSignUp(next));
        }}
      />
      {f.joining ? (
        <Note>Use the same email your studio owner invited. You'll join their studio after you log in.</Note>
      ) : (
        <>
          {f.freelancer ? (
            <Note>Studios in your city find you in the Crew Network and send booking requests. Always free.</Note>
          ) : (
            <Field label="Studio name" value={f.studioName} onChangeText={(v) => set('studioName', v)} error={errs.studioName} />
          )}
          <Field label="City" value={f.city} onChangeText={(v) => set('city', v)} error={errs.city} placeholder="Chandigarh" />
          <Field
            label="Mobile number"
            value={f.phone}
            onChangeText={(v) => set('phone', v.replace(/[^\d+ ]/g, ''))}
            error={errs.phone}
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={15}
            placeholder="98765 43210"
          />
          {f.freelancer ? <Note>Your number stays hidden until you confirm a booking.</Note> : null}
        </>
      )}
      <ErrorText text={error} />
      <Btn label="Create account" kind="primary" loading={busy} onPress={submit} />
      <LinkBtn label="Already have an account? Log in" onPress={() => router.replace('/login')} />
    </AuthShell>
  );
}
