import { Mukta_400Regular, Mukta_600SemiBold, Mukta_700Bold } from '@expo-google-fonts/mukta';
import { RozhaOne_400Regular } from '@expo-google-fonts/rozha-one';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useSync } from '@/store/useSync';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DialogHost } from '@/components/Dialog';
import { fonts, MAROON } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useStore } from '@/store/useStore';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ RozhaOne_400Regular, Mukta_400Regular, Mukta_600SemiBold, Mukta_700Bold });
  const ready = useStore((s) => s.ready);
  const error = useStore((s) => s.error);
  const init = useStore((s) => s.init);
  const { c } = useTheme();

  useEffect(() => {
    // Local data first (instant, offline); cloud sync starts after it.
    void init().then(() => useSync.getState().init());
  }, [init]);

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

  if (!ready || !fontsDone) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: MAROON }}>
        <ActivityIndicator color="#f2a900" size="large" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="booking/[id]"
          options={{
            headerShown: true,
            title: 'Booking',
            headerBackTitle: 'Bookings',
            headerStyle: { backgroundColor: c.rail },
            headerTintColor: c.onRail,
            headerTitleStyle: { fontFamily: fonts.semibold },
          }}
        />
        <Stack.Screen name="team" options={{ gestureEnabled: false }} />
        <Stack.Screen
          name="reports"
          options={{
            headerShown: true,
            title: 'Reports',
            headerBackTitle: 'Back',
            headerStyle: { backgroundColor: c.rail },
            headerTintColor: c.onRail,
            headerTitleStyle: { fontFamily: fonts.semibold },
          }}
        />
      </Stack>
      <DialogHost />
    </SafeAreaProvider>
  );
}
