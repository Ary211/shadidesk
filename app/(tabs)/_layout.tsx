import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useMemo } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashes, milestoneStatus, newLeadsCount } from '@/lib/calc';
import { useStore } from '@/store/useStore';
import { SyncChip } from '@/components/SyncChip';
import { isOffice } from '@/lib/auth';
import { useRole } from '@/store/useAuth';
import { BRAND } from '@/src/config/brand';

type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Today', icon: 'sunny-outline' },
  { name: 'bookings', title: 'Bookings', icon: 'book-outline' },
  { name: 'calendar', title: 'Calendar', icon: 'calendar-outline' },
  { name: 'crew', title: 'Crew', icon: 'people-outline' },
  { name: 'leads', title: 'Leads', icon: 'funnel-outline' },
  { name: 'studio', title: 'Studio', icon: 'settings-outline' },
];

export default function TabsLayout() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const insets = useSafeAreaInsets();

  // Same badges as the prototype's nav: overdue count, bookings count, new leads, "!" on crew clash.
  const badges = useMemo<Record<string, string | number | undefined>>(() => {
    const overdue = data.milestones.filter((m) => milestoneStatus(m, today) === 'overdue').length;
    const leads = newLeadsCount(data.leads);
    return {
      index: overdue || undefined,
      bookings: data.bookings.length || undefined,
      leads: leads || undefined,
      crew: clashes(data, today).length ? '!' : undefined,
    };
  }, [data, today]);

  // Crew and editors never see the office tabs (or any money): only their own work. The server enforces this too.
  const role = useRole();
  if (!isOffice(role)) return <Redirect href="/my-work" />;

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.rail },
        headerTintColor: c.onRail,
        headerTitleStyle: { fontFamily: fonts.title, fontSize: 24 },
        headerRight: () => <SyncChip />,
        tabBarStyle: {
          backgroundColor: c.rail,
          borderTopColor: 'rgba(255,255,255,0.12)',
          height: 62 + insets.bottom,
          paddingBottom: insets.bottom,
        },
        tabBarActiveBackgroundColor: c.gold,
        tabBarActiveTintColor: c.onGold,
        tabBarInactiveTintColor: 'rgba(255,255,255,0.82)',
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 11 },
        tabBarItemStyle: { borderRadius: 10, marginHorizontal: 2, marginVertical: 4, minHeight: 48 },
        tabBarBadgeStyle: { backgroundColor: 'rgba(255,255,255,0.9)', color: c.rail, fontFamily: fonts.bold, fontSize: 10 },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            headerTitle: t.name === 'index' ? BRAND.name : t.title,
            tabBarBadge: badges[t.name],
            tabBarIcon: ({ color, size }) => (
              <Ionicons name={t.icon} color={typeof color === 'string' ? color : undefined} size={size - 2} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
