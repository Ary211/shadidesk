import { useMemo } from 'react';
import { View } from 'react-native';
import { MoneyBar } from '@/components/MoneyBar';
import { Card, Kpi, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashes, newLeadsCount, season, upcomingEvents } from '@/lib/calc';
import { fmtLong } from '@/lib/dates';
import { rs } from '@/lib/money';
import { useStore } from '@/store/useStore';

export default function Aaj() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const loadedAt = useStore((s) => s.loadedAt);
  const today = useToday();

  const v = useMemo(
    () => ({
      s: season(data, today),
      up: upcomingEvents(data, today, 14).length,
      cl: clashes(data, today).length,
      leads: newLeadsCount(data.leads),
    }),
    [data, today],
  );

  return (
    <Screen>
      <View>
        <Title size={32}>Aaj ka hisaab</Title>
        <Txt muted>
          {fmtLong(today)} · {data.settings.studio}
        </Txt>
      </View>

      <Card>
        <Txt w="semibold" muted>
          Season mein abhi baaki
        </Txt>
        <Title size={48} numberOfLines={1} adjustsFontSizeToFit>
          {rs(v.s.baaki)}
        </Title>
        <Txt w="semibold">
          {v.s.overdue > 0 ? <Txt w="semibold" color={c.red}>{rs(v.s.overdue)} overdue hai · </Txt> : null}
          {rs(v.s.collected)} aa chuka, total {rs(v.s.total)}
        </Txt>
        <MoneyBar s={v.s} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
          <Kpi label="Bookings" value={data.bookings.length} />
          <Kpi label="Agle 14 din events" value={v.up} />
          <Kpi label="Crew clash" value={v.cl} color={v.cl ? c.red : undefined} />
          <Kpi label="Naye leads" value={v.leads} />
        </View>
      </Card>

      <Card>
        <Txt w="bold">Phase 1 check</Txt>
        <Txt size={14} muted>
          Database mein: {data.bookings.length} bookings · {data.events.length} events · {data.milestones.length} payments ·{' '}
          {data.crew.length} crew · {data.leads.length} leads · {data.muhurat.length} muhurat dates
        </Txt>
        <Txt size={14} muted>
          Data load hua: {loadedAt ? new Date(loadedAt).toLocaleString('en-IN') : '—'}
        </Txt>
        <Note>Paisa wasooli, warnings, muhurat aur events list Phase 2 mein aayenge.</Note>
      </Card>

      {data.settings.isSample ? (
        <Note>Yeh sample data hai taaki app chalta hua dikhe. Studio tab se reset karke apna data daalo.</Note>
      ) : null}
    </Screen>
  );
}
