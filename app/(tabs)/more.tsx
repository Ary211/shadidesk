/** More: everything that isn't Home / Bookings / Calendar. One list, big rows. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Chip, Screen, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashes, newLeadsCount } from '@/lib/calc';
import { isOffice } from '@/lib/auth';
import { useAuth, useRole } from '@/store/useAuth';
import { useIsPro } from '@/store/usePlan';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { TOUCH } from '@/src/theme';

type IconName = keyof typeof Ionicons.glyphMap;
interface Item {
  href: Href;
  title: string;
  sub: string;
  icon: IconName;
  badge?: string;
  show?: boolean;
}

export default function More() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const cloud = useAuth((s) => s.status === 'signedIn' && !!s.studio);
  const admin = useMuhurat((s) => s.isAdmin);
  const role = useRole();
  const owner = role === 'owner';
  const office = isOffice(role);
  const pro = useIsPro();
  const leads = newLeadsCount(data.leads);
  const clash = clashes(data, today).length;

  const items: Item[] = [
    { href: '/leads', title: 'Leads', sub: 'Inquiries to bookings', icon: 'funnel-outline', badge: leads ? `${leads} new` : undefined },
    { href: '/crew', title: 'Crew', sub: 'Your photographers and their payouts', icon: 'people-outline', badge: clash ? 'Clash!' : undefined },
    { href: '/team', title: 'Team', sub: 'Logins and roles', icon: 'person-add-outline', show: cloud },
    { href: '/passes', title: 'Booking pass', sub: 'Pass a client, earn a referral fee', icon: 'swap-horizontal-outline', show: cloud },
    { href: '/reports', title: 'Reports', sub: 'Money in, money out, best months', icon: 'bar-chart-outline', show: owner },
    { href: '/activity', title: 'Activity log', sub: 'Who did what', icon: 'time-outline', show: cloud },
    { href: '/studio', title: 'Settings', sub: 'Studio, payments, muhurat, backup', icon: 'settings-outline' },
    { href: '/crew-find', title: 'Crew dhoondo', sub: 'Book free freelancers in your city', icon: 'search-outline', show: cloud && office },
    {
      href: '/upgrade',
      title: pro ? 'Bayana Pro' : 'Upgrade to Pro',
      sub: pro ? 'Your Pro features' : 'Autopilot, date hold, crew booking, booking pass',
      icon: 'star-outline',
      badge: pro ? 'PRO' : undefined,
      show: cloud && office,
    },
    { href: '/admin', title: 'Admin', sub: 'Plans, freelancers, reports, muhurat dates', icon: 'shield-checkmark-outline', show: admin },
  ];

  return (
    <Screen>
      <View style={{ backgroundColor: c.panel, borderRadius: 16, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
        {items
          .filter((i) => i.show !== false)
          .map((i, n) => (
            <Pressable
              key={i.title}
              onPress={() => router.push(i.href)}
              accessibilityRole="button"
              accessibilityLabel={i.title}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 14,
                minHeight: TOUCH + 16,
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderTopWidth: n ? 1 : 0,
                borderTopColor: c.line,
                backgroundColor: pressed ? c.goldBg : 'transparent',
              })}
            >
              <Ionicons name={i.icon} size={24} color={c.primary} />
              <View style={{ flex: 1 }}>
                <Txt w="semibold" size={17}>
                  {i.title}
                </Txt>
                <Txt size={14} muted>
                  {i.sub}
                </Txt>
              </View>
              {i.badge ? <Chip tone={i.badge === 'Clash!' ? 'red' : i.badge === 'PRO' ? 'maroon' : 'gold'} label={i.badge} /> : null}
              <Ionicons name="chevron-forward" size={18} color={c.mut} />
            </Pressable>
          ))}
      </View>
    </Screen>
  );
}
