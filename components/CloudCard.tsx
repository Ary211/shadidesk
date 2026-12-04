/** Studio > Cloud sync: login with an emailed 6-digit code, see sync status, sync now, logout. */
import { formatDistanceToNow } from 'date-fns';
import { useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { useStore } from '@/store/useStore';
import { useSync } from '@/store/useSync';
import { confirm } from './Dialog';
import { Field } from './form';
import { Banner, Btn, Card, Note, Title, Txt } from './ui';

export function CloudCard() {
  const { c } = useTheme();
  const s = useSync();
  const isSample = useStore((x) => x.data.settings.isSample);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!s.configured) {
    return (
      <Card>
        <Title size={22}>Cloud sync</Title>
        <Txt muted>
          Cloud is not set up in this build. Data is only on this phone, so keep taking backups. (Setup: see "Cloud sync" in the README.)
        </Txt>
      </Card>
    );
  }

  const go = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!s.userId) {
    return (
      <Card>
        <Title size={22}>Cloud sync</Title>
        <Txt>
          Log in to keep your data in the cloud too: switch phones or use two phones and everything stays the same. The app still works
          without internet.
        </Txt>
        {step === 'email' ? (
          <>
            <Field
              label="Email"
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              placeholder="studio@gmail.com"
            />
            <Btn
              label="Send code"
              kind="primary"
              disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())}
              onPress={() =>
                go(async () => {
                  await s.sendCode(email);
                  setStep('code');
                })
              }
            />
          </>
        ) : (
          <>
            <Txt>{email.trim()} — we sent a 6-digit code there. (Check the spam folder too.)</Txt>
            <Field label="Code" keyboardType="number-pad" autoComplete="one-time-code" maxLength={8} value={code} onChangeText={setCode} />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Btn
                label="Log in"
                kind="primary"
                disabled={busy || code.trim().length < 6}
                onPress={() => go(() => s.verify(email, code))}
              />
              <Btn
                label="Change email"
                onPress={() => {
                  setStep('email');
                  setCode('');
                }}
              />
            </View>
          </>
        )}
        {isSample ? (
          <Note>You have sample data now: it won't go to the cloud. If this email already has data, it will come to this phone.</Note>
        ) : null}
        {err ? <Txt color={c.red}>{err}</Txt> : null}
      </Card>
    );
  }

  const last = s.lastSync ? formatDistanceToNow(new Date(s.lastSync), { addSuffix: true }) : 'never';
  return (
    <Card>
      <Title size={22}>Cloud sync</Title>
      <Txt>
        Login: <Txt w="bold">{s.email}</Txt>
      </Txt>
      <Txt muted>{s.status === 'syncing' ? 'Syncing…' : `Last sync: ${last}`}</Txt>
      {s.message ? (
        <Banner tone={s.status === 'error' ? 'red' : 'green'}>{s.status === 'error' ? 'Sync failed: ' + s.message : s.message}</Banner>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Btn label="Sync now" kind="primary" disabled={s.status === 'syncing'} onPress={() => void s.syncNow()} />
        <Btn
          small
          kind="ghost"
          label="Full re-sync"
          onPress={() =>
            confirm('All data will be re-matched with the cloud (nothing is deleted). This may take a while.', () => s.fullResync(), 'Yes')
          }
        />
        <Btn
          small
          kind="ghost"
          label="Logout"
          onPress={() => confirm('Log out? Data stays on this phone; only sync stops.', () => s.logout(), 'Logout')}
        />
      </View>
    </Card>
  );
}
