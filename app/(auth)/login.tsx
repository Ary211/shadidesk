/** Login with email + password. Stays logged in (session in SecureStore). */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { AuthShell, ErrorText, LinkBtn, PasswordField, useSubmit } from '@/components/auth';
import { Field } from '@/components/form';
import { Btn } from '@/components/ui';
import { checkLogin, hasErrors, normEmail } from '@/lib/auth';
import { useAuth } from '@/store/useAuth';

export default function Login() {
  const params = useLocalSearchParams<{ email?: string }>();
  const signIn = useAuth((s) => s.signIn);
  const [email, setEmail] = useState(params.email ?? '');
  const [password, setPassword] = useState('');
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});
  const { busy, error, run } = useSubmit();

  const submit = () => {
    const e = checkLogin(email, password);
    setErrs(e);
    if (hasErrors(e)) return;
    void run(() => signIn(email, password)); // the root layout moves on once logged in
  };

  return (
    <AuthShell title="Log in">
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={errs.email}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
      />
      <PasswordField label="Password" value={password} onChangeText={setPassword} error={errs.password} autoComplete="current-password" onSubmitEditing={submit} />
      <ErrorText text={error} />
      <Btn label="Log in" kind="primary" loading={busy} onPress={submit} />
      <LinkBtn label="Forgot password?" onPress={() => router.push({ pathname: '/forgot', params: { email: normEmail(email) } })} />
      <LinkBtn label="New here? Create account" onPress={() => router.replace('/signup')} />
    </AuthShell>
  );
}
