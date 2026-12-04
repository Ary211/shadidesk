/** Settings → Account: who is logged in, which studio, role, switch studio, log out. */
import { View } from 'react-native';
import { ROLE_LABEL } from '@/lib/auth';
import { cloudConfigured } from '@/services/supabase';
import { useAuth } from '@/store/useAuth';
import { confirm } from './Dialog';
import { Banner, Btn, Card, Chip, Note, Title, Txt } from './ui';

export function AccountCard() {
  const a = useAuth();

  if (a.status !== 'signedIn') {
    return (
      <Card>
        <Title size={22}>Account</Title>
        {cloudConfigured() ? (
          <>
            <Txt>You're using the app without an account: data is only on this phone.</Txt>
            <Note>Log in to sync with your team and other phones. The app asks before uploading what's on this phone.</Note>
            <Btn label="Log in / Create account" kind="primary" onPress={() => void a.goToLogin()} />
          </>
        ) : (
          <Txt muted>Cloud is not set up in this build, so data is only on this phone. Keep taking backups.</Txt>
        )}
      </Card>
    );
  }

  return (
    <Card>
      <Title size={22}>Account</Title>
      <Txt>
        {a.user?.fullName ? `${a.user.fullName} · ` : ''}
        <Txt w="bold">{a.user?.email}</Txt>
      </Txt>
      {a.studio ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt>{a.studio.name}</Txt>
          <Chip label={ROLE_LABEL[a.studio.role]} tone="maroon" />
        </View>
      ) : null}
      {a.studioOffline ? <Banner tone="gold">Offline: showing your last saved studio.</Banner> : null}
      {a.studios.length > 1 ? (
        <View style={{ gap: 6 }}>
          <Note>Your studios</Note>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {a.studios.map((s) => (
              <Btn
                key={s.id}
                small
                kind={s.id === a.studio?.id ? 'primary' : 'plain'}
                label={`${s.name} (${ROLE_LABEL[s.role]})`}
                onPress={() => void a.switchStudio(s.id)}
              />
            ))}
          </View>
        </View>
      ) : null}
      <Btn
        kind="danger"
        label="Log out"
        onPress={() => confirm('Log out? Data already on this phone stays here.', () => void a.signOut(), 'Log out')}
      />
    </Card>
  );
}
