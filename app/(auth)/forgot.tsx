/** Password reset by email: the link opens the app on "Set a new password". */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { AuthShell, ErrorText, LinkBtn, useSubmit } from '@/components/auth';
import { Field } from '@/components/form';
import { Banner, Btn, Note } from '@/components/ui';
import { isEmail } from '@/lib/auth';
import { sendPasswordReset } from '@/services/auth';

export default function Forgot() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const { busy, error, run } = useSubmit();

  const submit = () => {
    if (!isEmail(email)) return setErr('Enter a valid email');
    setErr('');
    void run(async () => {
      await sendPasswordReset(email);
      setSent(true);
    });
  };

  return (
    <AuthShell title="Forgot password?" subtitle="We'll email you a link to set a new one.">
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={err}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
      />
      {sent ? (
        <Banner tone="green">If this email has an account, a reset link is on its way. Open it on this phone.</Banner>
      ) : (
        <Note>Open the email on this phone so the link opens the app.</Note>
      )}
      <ErrorText text={error} />
      <Btn label={sent ? 'Send again' : 'Send reset link'} kind="primary" loading={busy} onPress={submit} />
      <LinkBtn label="Back to login" onPress={() => router.replace('/login')} />
    </AuthShell>
  );
}
