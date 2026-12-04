/** First screen for a logged-out phone: create an account or log in. */
import { router } from 'expo-router';
import { View } from 'react-native';
import { AuthShell, LinkBtn } from '@/components/auth';
import { confirm } from '@/components/Dialog';
import { Btn, Note, Txt } from '@/components/ui';
import { useAuth } from '@/store/useAuth';
import { useStore } from '@/store/useStore';

export default function Welcome() {
  const useOffline = useAuth((s) => s.useOffline);
  // An existing ShaadiDesk user must never be locked out of the data already on this phone.
  const hasLocalData = useStore(
    (s) =>
      !s.data.settings.isSample &&
      [s.data.bookings, s.data.leads, s.data.crew, s.data.packages, s.data.expenses].some((l) => l.length > 0),
  );
  return (
    <AuthShell title="Welcome" subtitle="Bookings, crew and payments for your studio, on every phone of your team.">
      <View style={{ gap: 12 }}>
        <Btn label="Create account" kind="primary" onPress={() => router.push('/signup')} />
        <Btn label="Log in" onPress={() => router.push('/login')} />
      </View>
      <Txt muted size={14}>
        Joining a studio team? Create your account with the email your studio owner invited.
      </Txt>
      {hasLocalData ? (
        <View style={{ gap: 4, marginTop: 8 }}>
          <Note>Your bookings on this phone are safe. After you log in, the app asks before uploading them.</Note>
          <LinkBtn
            label="Continue without account (this phone only)"
            onPress={() =>
              confirm(
                'Use the app without an account? Data stays only on this phone and does not sync. You can log in later from Settings.',
                () => void useOffline(),
                'Continue',
              )
            }
          />
        </View>
      ) : null}
    </AuthShell>
  );
}
