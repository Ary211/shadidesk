/** Email links land here (shaadidesk://auth/callback#access_token=...): open the session, then go on. */
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AuthShell } from '@/components/auth';
import { Btn, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/store/useAuth';

export default function AuthCallback() {
  const { c } = useTheme();
  const url = Linking.useURL();
  const fromLink = useAuth((s) => s.fromLink);
  const [error, setError] = useState('');
  const done = useRef<string | null>(null);

  useEffect(() => {
    if (!url || done.current === url) return;
    done.current = url;
    fromLink(url)
      .then((type) => router.replace(type === 'recovery' ? '/reset-password' : '/'))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'This link did not work.'));
  }, [url, fromLink]);

  return (
    <AuthShell title={error ? 'Link did not work' : 'Opening…'}>
      {error ? (
        <>
          <Txt>{error}</Txt>
          <Btn label="Go to login" kind="primary" onPress={() => router.replace('/login')} />
        </>
      ) : (
        <View style={{ paddingVertical: 24 }}>
          <ActivityIndicator color={c.primary} size="large" />
        </View>
      )}
    </AuthShell>
  );
}
