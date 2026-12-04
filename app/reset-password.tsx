/** Opened by the password-reset email: choose a new password (the link already logged this phone in). */
import { router } from 'expo-router';
import { useState } from 'react';
import { AuthShell, ErrorText, PasswordField, useSubmit } from '@/components/auth';
import { Banner, Btn } from '@/components/ui';
import { MIN_PASSWORD } from '@/lib/auth';
import { updatePassword } from '@/services/auth';
import { useAuth } from '@/store/useAuth';

export default function ResetPassword() {
  const finish = useAuth((s) => s.finishRecovery);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [errs, setErrs] = useState<{ pw?: string; pw2?: string }>({});
  const [ok, setOk] = useState(false);
  const { busy, error, run } = useSubmit();

  const submit = () => {
    const e = { pw: pw.length < MIN_PASSWORD ? `At least ${MIN_PASSWORD} characters` : undefined, pw2: pw2 !== pw ? "Passwords don't match" : undefined };
    setErrs(e);
    if (e.pw || e.pw2) return;
    void run(async () => {
      await updatePassword(pw);
      setOk(true);
    });
  };

  return (
    <AuthShell title="Set a new password">
      {ok ? (
        <>
          <Banner tone="green">Password changed. You're logged in.</Banner>
          <Btn
            label="Continue"
            kind="primary"
            onPress={() => {
              finish();
              router.replace('/');
            }}
          />
        </>
      ) : (
        <>
          <PasswordField label={`New password (min ${MIN_PASSWORD})`} value={pw} onChangeText={setPw} error={errs.pw} autoComplete="new-password" />
          <PasswordField label="Confirm new password" value={pw2} onChangeText={setPw2} error={errs.pw2} autoComplete="new-password" />
          <ErrorText text={error} />
          <Btn label="Save password" kind="primary" loading={busy} onPress={submit} />
        </>
      )}
    </AuthShell>
  );
}
