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
          Is build mein cloud set nahi hai. Data sirf is phone mein hai, isliye Backup zaroor lete raho. (Setup: README mein "Cloud sync"
          dekho.)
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
          Login karo to data cloud mein bhi rahega: naya phone lo ya do phone chalao, sab same dikhega. Bina internet bhi app chalta rahega.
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
              label="Code bhejo"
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
            <Txt>{email.trim()} pe 6 digit ka code bheja hai. (Spam folder bhi dekh lo.)</Txt>
            <Field label="Code" keyboardType="number-pad" autoComplete="one-time-code" maxLength={8} value={code} onChangeText={setCode} />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Btn
                label="Login karo"
                kind="primary"
                disabled={busy || code.trim().length < 6}
                onPress={() => go(() => s.verify(email, code))}
              />
              <Btn
                label="Email badlo"
                onPress={() => {
                  setStep('email');
                  setCode('');
                }}
              />
            </View>
          </>
        )}
        {isSample ? (
          <Note>Abhi sample data hai: woh cloud pe nahi jayega. Agar is email pe pehle se data hai to woh is phone pe aa jayega.</Note>
        ) : null}
        {err ? <Txt color={c.red}>{err}</Txt> : null}
      </Card>
    );
  }

  const last = s.lastSync ? formatDistanceToNow(new Date(s.lastSync), { addSuffix: true }) : 'abhi tak nahi';
  return (
    <Card>
      <Title size={22}>Cloud sync</Title>
      <Txt>
        Login: <Txt w="bold">{s.email}</Txt>
      </Txt>
      <Txt muted>{s.status === 'syncing' ? 'Sync ho raha hai…' : `Last sync: ${last}`}</Txt>
      {s.message ? (
        <Banner tone={s.status === 'error' ? 'red' : 'green'}>{s.status === 'error' ? 'Sync nahi hua: ' + s.message : s.message}</Banner>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Btn label="Abhi sync karo" kind="primary" disabled={s.status === 'syncing'} onPress={() => void s.syncNow()} />
        <Btn
          small
          kind="ghost"
          label="Poora dobara sync"
          onPress={() =>
            confirm(
              'Saara data cloud se dobara milaya jayega (kuch delete nahi hoga). Thoda time lag sakta hai.',
              () => s.fullResync(),
              'Haan',
            )
          }
        />
        <Btn
          small
          kind="ghost"
          label="Logout"
          onPress={() => confirm('Logout karna hai? Data is phone mein rahega, bas sync band ho jayega.', () => s.logout(), 'Logout')}
        />
      </View>
    </Card>
  );
}
