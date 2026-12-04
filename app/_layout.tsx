import { Mukta_400Regular, Mukta_600SemiBold, Mukta_700Bold } from '@expo-google-fonts/mukta';
import { RozhaOne_400Regular } from '@expo-google-fonts/rozha-one';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { isOffice } from '@/lib/auth';
import { useAuth, useIsFreelancer, useRole } from '@/store/useAuth';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DialogHost } from '@/components/Dialog';
import { SyncChip, SyncHost } from '@/components/SyncChip';
import { fonts, MAROON } from '@/src/theme';
import { PaidHost } from '@/components/Motion';
import { CloudHost } from '@/components/CloudHost';
import { ReminderHost } from '@/components/ReminderHost';
import { Splash } from '@/components/Splash';
import { useReduceMotion } from '@/src/motion';
import { useTheme } from '@/hooks/useTheme';
import { useStore } from '@/store/useStore';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ RozhaOne_400Regular, Mukta_400Regular, Mukta_600SemiBold, Mukta_700Bold });
  const ready = useStore((s) => s.ready);
  const error = useStore((s) => s.error);
  const init = useStore((s) => s.init);
  const { c } = useTheme();
  const auth = useAuth((s) => s.status);
  const hasStudio = useAuth((s) => !!s.studio);
  const onboarding = useAuth((s) => s.onboarding);
  const recovering = useAuth((s) => s.recovering);
  const role = useRole();
  const freelancer = useIsFreelancer();
  const reduce = useReduceMotion();

  useEffect(() => {
    // Local data first (instant, offline), then the saved login (also works offline).
    void init().then(() => useAuth.getState().init());
  }, [init]);

  const headerOpts = (title: string, sync = false) => ({
    headerShown: true,
    title,
    headerBackTitle: 'Back',
    headerStyle: { backgroundColor: c.rail },
    headerTintColor: c.onRail,
    headerTitleStyle: { fontFamily: fonts.semibold },
    ...(sync ? { headerRight: () => <SyncChip /> } : {}),
  });
  const signedIn = auth === 'signedIn';
  const office = isOffice(role);
  // Which part of the app is open. The server checks every permission again; this only picks screens.
  const gate = {
    app: auth === 'local' || (signedIn && hasStudio && !onboarding && !recovering),
    signedOut: auth === 'signedOut',
    recovering: signedIn && recovering,
    needsStudio: signedIn && !hasStudio && !recovering && !freelancer,
    // Crew Network freelancer: their own home (also reachable from My work if they are on a studio team too).
    freelancer: signedIn && freelancer && !recovering && !onboarding,
    onboarding: signedIn && hasStudio && onboarding && !recovering,
  };

  // If fonts fail (rare), carry on with system fonts rather than block the app.
  const fontsDone = fontsLoaded || !!fontError;

  if (error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: c.bg }}>
        <Text style={{ fontSize: 18, fontWeight: '700', color: c.red, marginBottom: 8 }}>Could not load data</Text>
        <Text style={{ color: c.mut, textAlign: 'center' }}>{error}</Text>
      </View>
    );
  }

  const loading = !ready || !fontsDone || auth === 'loading';

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {loading ? (
        <View style={{ flex: 1, backgroundColor: MAROON }} />
      ) : (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: c.bg },
            animation: reduce ? 'fade' : 'slide_from_right',
            animationDuration: 250,
          }}
        >
          <Stack.Protected guard={gate.signedOut}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Protected guard={gate.recovering}>
            <Stack.Screen name="reset-password" />
          </Stack.Protected>
          <Stack.Protected guard={gate.needsStudio}>
            <Stack.Screen name="studio-setup" />
          </Stack.Protected>
          <Stack.Protected guard={gate.onboarding}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
          <Stack.Screen name="auth/callback" />
          <Stack.Protected guard={gate.app}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="my-work" options={{ gestureEnabled: false }} />
            {/* Office screens (owner/manager; local mode counts as owner). Crew/editors never get here; the server checks too. */}
            <Stack.Protected guard={office}>
              <Stack.Screen name="booking/[id]" options={{ ...headerOpts('Booking', true), headerBackTitle: 'Bookings' }} />
              <Stack.Screen name="leads" options={headerOpts('Leads', true)} />
              <Stack.Screen name="crew" options={headerOpts('Crew', true)} />
              <Stack.Screen name="studio" options={headerOpts('Settings', true)} />
              <Stack.Screen name="team" options={headerOpts('Team')} />
              <Stack.Screen name="activity" options={headerOpts('Activity')} />
              <Stack.Screen name="admin-muhurat" options={headerOpts('Muhurat admin')} />
              <Stack.Screen name="passes" options={headerOpts('Booking pass')} />
              <Stack.Screen name="reports" options={headerOpts('Reports')} />
              <Stack.Screen name="crew-find" options={headerOpts('Crew dhoondo')} />
              <Stack.Screen name="upgrade" options={headerOpts('Bayana Pro')} />
              <Stack.Screen name="admin" options={headerOpts('Admin')} />
            </Stack.Protected>
          </Stack.Protected>
          <Stack.Protected guard={gate.freelancer}>
            <Stack.Screen name="freelancer" options={{ gestureEnabled: false }} />
          </Stack.Protected>
        </Stack>
      )}
      <DialogHost />
      <SyncHost />
      {!loading && gate.app ? <ReminderHost /> : null}
      {!loading ? <CloudHost /> : null}
      <PaidHost />
      <Splash done={!loading} />
    </SafeAreaProvider>
  );
}
