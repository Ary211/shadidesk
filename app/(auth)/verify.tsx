/** "Check your email": the account exists, the link in the email verifies it. Resend with a 60 s cooldown. */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AuthShell, ErrorText, LinkBtn, useSubmit } from '@/components/auth';
import { Banner, Btn, Note, Txt } from '@/components/ui';
import { RESEND_COOLDOWN_S } from '@/lib/auth';
import { resendVerification } from '@/services/auth';

export default function Verify() {
  const { email = '' } = useLocalSearchParams<{ email?: string }>();
  const [left, setLeft] = useState(RESEND_COOLDOWN_S);
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  return (
    <AuthShell title="Check your email" subtitle="Open the link we sent to verify your account.">
      <Txt>
        We sent a link to <Txt w="bold">{email}</Txt>. Tap it on this phone, then come back and log in.
      </Txt>
      <Note>Not there? Check the Spam / Promotions folder.</Note>
      {sent ? <Banner tone="green">Sent again. The newest email's link works.</Banner> : null}
      <ErrorText text={error} />
      <Btn label="I've verified, log in" kind="primary" onPress={() => router.replace({ pathname: '/login', params: { email } })} />
      <Btn
        label={left > 0 ? `Resend email in ${left}s` : 'Resend email'}
        disabled={left > 0 || !email}
        loading={busy}
        onPress={() =>
          void run(async () => {
            await resendVerification(email);
            setSent(true);
            setLeft(RESEND_COOLDOWN_S);
          })
        }
      />
      <LinkBtn label="Wrong email? Sign up again" onPress={() => router.replace('/signup')} />
    </AuthShell>
  );
}
