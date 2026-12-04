import { Stack } from 'expo-router';
import { useTheme } from '@/hooks/useTheme';

export const unstable_settings = { initialRouteName: 'welcome' };

export default function AuthLayout() {
  const { c } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.rail } }} />;
}
