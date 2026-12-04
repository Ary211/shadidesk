/** Sign up: name, email, password (twice), studio name, city, 10-digit phone. Then the verify-email screen. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { AuthShell, ErrorText, LinkBtn, PasswordField, useSubmit } from '@/components/auth';
import { Field } from '@/components/form';
import { Btn, Note, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { checkSignUp, type FormErrors, hasErrors, MIN_PASSWORD, normEmail, type SignUpForm } from '@/lib/auth';
import { useAuth } from '@/store/useAuth';

const EMPTY: SignUpForm = { fullName: '', email: '', password: '', confirm: '', joining: false, studioName: '', city: '', phone: '' };

export default function SignUp() {
  const { c } = useTheme();
  const signUp = useAuth((s) => s.signUp);
  const [f, setF] = useState<SignUpForm>(EMPTY);
  const [errs, setErrs] = useState<FormErrors<SignUpForm>>({});
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useSubmit();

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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
        <Switch
          value={f.joining}
          onValueChange={(v) => set('joining', v)}
          trackColor={{ true: c.primary, false: c.line }}
          accessibilityLabel="I am joining a studio team"
        />
        <Txt style={{ flex: 1 }}>I'm joining a studio team (I got an invite)</Txt>
      </View>
      {f.joining ? (
        <Note>Use the same email your studio owner invited. You'll join their studio after you log in.</Note>
      ) : (
        <>
          <Field label="Studio name" value={f.studioName} onChangeText={(v) => set('studioName', v)} error={errs.studioName} />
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
        </>
      )}
      <ErrorText text={error} />
      <Btn label="Create account" kind="primary" loading={busy} onPress={submit} />
      <LinkBtn label="Already have an account? Log in" onPress={() => router.replace('/login')} />
    </AuthShell>
  );
}
