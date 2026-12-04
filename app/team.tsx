/**
 * What a team photographer sees: only their own upcoming events (from the server's my_assignments()),
 * with client contact, venue, other crew and the shot list. No money anywhere.
 * Cached on the phone so it still opens without internet on the wedding day.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { Banner, Btn, Card, Chip, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { diffDays, fmtLong } from '@/lib/dates';
import { DEFAULT_SHOTS } from '@/lib/shots';
import { type Assignment, byDate, parseAssignments } from '@/lib/team';
import { myAssignmentRows } from '@/services/cloud';
import { useAuth } from '@/store/useAuth';
import { callPhone, openWhatsApp } from '@/utils/share';

const CACHE = 'sd_assignments';
const TICKS = 'sd_member_ticks';

export default function TeamHome() {
  const { c } = useTheme();
  const today = useToday();
  const studio = useAuth((s) => s.studio);
  const member = studio ? { studio: studio.name, crewName: '' } : null;
  const email = useAuth((s) => s.user?.email ?? '');
  const logout = useAuth((s) => s.signOut);
  const [list, setList] = useState<Assignment[] | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'offline'>('loading');
  const [ticks, setTicks] = useState<Record<string, true>>({});
  const [open, setOpen] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState('loading');
    try {
      const rows = await myAssignmentRows();
      const l = parseAssignments(rows);
      setList(l);
      setState('ok');
      await AsyncStorage.setItem(CACHE, JSON.stringify(rows));
    } catch {
      setState('offline');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const [cached, t] = await Promise.all([AsyncStorage.getItem(CACHE), AsyncStorage.getItem(TICKS)]);
      if (cached) setList(parseAssignments(JSON.parse(cached)));
      if (t) setTicks(JSON.parse(t) as Record<string, true>);
      await refresh();
    })();
  }, [refresh]);

  const tick = (key: string) =>
    setTicks((p) => {
      const n = { ...p };
      if (n[key]) delete n[key];
      else n[key] = true;
      void AsyncStorage.setItem(TICKS, JSON.stringify(n));
      return n;
    });

  return (
    <Screen>
      <View>
        <Title size={30}>My events</Title>
        <Txt muted>
          {member?.studio || 'Studio'} · {member?.crewName || email}
        </Txt>
      </View>
      {state === 'offline' ? <Banner tone="gold">No internet. Showing the last saved list.</Banner> : null}
      {list && list.length === 0 ? (
        <Card>
          <Txt muted>No events assigned to you yet. Ask the studio owner.</Txt>
        </Card>
      ) : null}
      {byDate(list ?? []).map(([date, items]) => {
        const d = diffDays(date, today);
        return (
          <View key={date} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt w="bold" size={17}>
                {fmtLong(date)}
              </Txt>
              {d === 0 ? <Chip tone="gold" label="Today" /> : d === 1 ? <Chip label="Tomorrow" /> : d < 0 ? <Chip label="Past" /> : null}
            </View>
            {items.map((a) => {
              const shots = a.shots.length ? a.shots : (DEFAULT_SHOTS[a.type] ?? []);
              const done = shots.filter((s) => ticks[a.eventId + '|' + s]).length;
              const isOpen = open === a.eventId;
              return (
                <Card key={a.eventId}>
                  <Txt w="bold" size={18}>
                    {a.type} · {a.time || '—'}
                  </Txt>
                  <Txt>
                    {a.client}
                    {a.city ? ' · ' + a.city : ''}
                  </Txt>
                  {a.venue ? (
                    <Pressable
                      accessibilityRole="link"
                      onPress={() =>
                        void Linking.openURL(
                          'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.venue + ' ' + a.city),
                        )
                      }
                    >
                      <Txt color={c.wa} style={{ textDecorationLine: 'underline', paddingVertical: 4 }}>
                        📍 {a.venue}
                      </Txt>
                    </Pressable>
                  ) : null}
                  {a.crew.length ? <Note>With: {a.crew.join(', ')}</Note> : null}
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {a.phone ? <Btn small label="Call client" onPress={() => void callPhone(a.phone)} /> : null}
                    {a.phone ? <Btn small kind="whatsapp" label="WhatsApp" onPress={() => void openWhatsApp(a.phone)} /> : null}
                    <Btn
                      small
                      kind={isOpen ? 'primary' : 'plain'}
                      label={`📋 Shots ${done}/${shots.length}`}
                      onPress={() => setOpen(isOpen ? null : a.eventId)}
                    />
                  </View>
                  {isOpen
                    ? shots.map((s) => {
                        const on = !!ticks[a.eventId + '|' + s];
                        return (
                          <Pressable
                            key={s}
                            onPress={() => tick(a.eventId + '|' + s)}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: on }}
                            style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }}
                          >
                            <View
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: 6,
                                borderWidth: 2,
                                borderColor: on ? c.green : c.line,
                                backgroundColor: on ? c.green : 'transparent',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {on ? (
                                <Txt w="bold" color="#fff">
                                  ✓
                                </Txt>
                              ) : null}
                            </View>
                            <Txt muted={on} style={{ flex: 1, textDecorationLine: on ? 'line-through' : 'none' }}>
                              {s}
                            </Txt>
                          </Pressable>
                        );
                      })
                    : null}
                </Card>
              );
            })}
          </View>
        );
      })}
      <Btn label={state === 'loading' ? 'Loading…' : 'Refresh'} disabled={state === 'loading'} onPress={() => void refresh()} />
      <Btn label="Logout" kind="ghost" onPress={() => confirm('Log out?', () => logout(), 'Logout')} />
    </Screen>
  );
}
