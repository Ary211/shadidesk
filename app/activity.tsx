/** Activity log (owner + manager): who marked paid, edited/deleted a booking, sent payment links, team changes. */
import { format } from 'date-fns';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Banner, Btn, Card, Note, Screen, Title, Txt } from '@/components/ui';
import { SkeletonList } from '@/components/Motion';
import { useTheme } from '@/hooks/useTheme';
import { type Activity, activityText } from '@/lib/team';
import { activityLog, studioTeam } from '@/services/team';
import { useAuth } from '@/store/useAuth';

export default function ActivityScreen() {
  const { c } = useTheme();
  const studio = useAuth((s) => s.studio);
  const me = useAuth((s) => s.user);
  const [items, setItems] = useState<Activity[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [state, setState] = useState<'loading' | 'ok' | 'offline'>('loading');

  const load = useCallback(async () => {
    if (!studio) return;
    setState('loading');
    try {
      const [log, team] = await Promise.all([activityLog(studio.id), studioTeam(studio.id)]);
      setItems(log);
      setNames(Object.fromEntries(team.map((m) => [m.userId, m.name || m.email])));
      setState('ok');
    } catch {
      setState('offline');
    }
  }, [studio]);

  useEffect(() => void load(), [load]);

  const who = (id: string) => (id === me?.id ? 'You' : (names[id] ?? 'Former member'));

  return (
    <Screen>
      <Title size={28}>Activity log</Title>
      <Note>Written by the server, so it can't be changed from a phone. Latest 100.</Note>
      {state === 'offline' ? <Banner tone="gold">No internet. The log needs internet.</Banner> : null}
      {state === 'loading' && !items.length ? <SkeletonList rows={4} /> : null}
      {state === 'ok' && items.length === 0 ? (
        <Card>
          <Txt muted>Nothing yet. Marking payments, editing bookings and team changes show up here.</Txt>
        </Card>
      ) : null}
      {items.length ? (
        <Card>
          {items.map((a, i) => (
            <View key={a.id} style={{ paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: c.line, gap: 2 }}>
              <Txt>
                <Txt w="bold">{who(a.userId)}</Txt> {activityText(a.action)}
              </Txt>
              {a.summary ? <Txt size={14}>{a.summary}</Txt> : null}
              <Note>{a.at ? format(new Date(a.at), 'd MMM yyyy, h:mm a') : ''}</Note>
            </View>
          ))}
        </Card>
      ) : null}
      <Btn label="Refresh" loading={state === 'loading'} onPress={() => void load()} />
    </Screen>
  );
}
