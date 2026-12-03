import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { openBooking, Row } from '@/components/domain';
import { Btn, Card, Chip, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashEventIds, clashes, type EventItem } from '@/lib/calc';
import { fmtLong, fmtMonth, monthGrid, parseYMD, WEEKDAYS_HI } from '@/lib/dates';
import { peak } from '@/lib/peak';
import { firstName } from '@/lib/whatsapp';
import { useStore } from '@/store/useStore';

const MAX_CHIPS = 2;

export default function Calendar() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const t = parseYMD(today);
  const [ym, setYm] = useState({ y: t.getFullYear(), m: t.getMonth() });
  const [sel, setSel] = useState<string>(today);

  const v = useMemo(() => {
    const byDate = new Map<string, EventItem[]>();
    const byId = new Map(data.bookings.map((b) => [b.id, b]));
    for (const e of data.events) {
      const booking = byId.get(e.bookingId);
      if (!booking) continue;
      byDate.set(e.date, [...(byDate.get(e.date) ?? []), { booking, event: e }]);
    }
    for (const list of byDate.values()) list.sort((a, b) => a.event.time.localeCompare(b.event.time));
    const prefix = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}`;
    return {
      grid: monthGrid(ym.y, ym.m),
      byDate,
      clIds: clashEventIds(clashes(data, today)),
      muh: new Set(data.muhurat),
      monthCount: data.events.filter((e) => e.date.startsWith(prefix)).length,
    };
  }, [data, today, ym]);

  const shift = (d: number) =>
    setYm((p) => {
      const m = p.m + d;
      return { y: p.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 };
    });

  const selEvents = v.byDate.get(sel) ?? [];
  const selPeak = peak(data, sel);

  return (
    <Screen>
      <View style={{ gap: 6 }}>
        <Title size={30}>{fmtMonth(ym.y, ym.m)}</Title>
        <Txt muted size={14}>
          {v.monthCount} events is mahine · peeli border = muhurat date · laal = crew clash
        </Txt>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="←" accessibilityLabel="Pichhla mahina" onPress={() => shift(-1)} />
          <Btn
            label="Aaj"
            onPress={() => {
              setYm({ y: t.getFullYear(), m: t.getMonth() });
              setSel(today);
            }}
          />
          <Btn label="→" accessibilityLabel="Agla mahina" onPress={() => shift(1)} />
        </View>
      </View>

      <View style={{ borderTopWidth: 1, borderLeftWidth: 1, borderColor: c.line, borderRadius: 4 }}>
        <View style={{ flexDirection: 'row' }}>
          {WEEKDAYS_HI.map((d) => (
            <View
              key={d}
              style={{ flex: 1, padding: 3, backgroundColor: c.panel, borderRightWidth: 1, borderBottomWidth: 1, borderColor: c.line }}
            >
              <Txt w="bold" size={11} muted numberOfLines={1}>
                {d}
              </Txt>
            </View>
          ))}
        </View>
        {[0, 1, 2, 3, 4, 5].map((w) => (
          <View key={w} style={{ flexDirection: 'row' }}>
            {v.grid.slice(w * 7, w * 7 + 7).map((cell) => {
              const evs = v.byDate.get(cell.date) ?? [];
              const isMuh = v.muh.has(cell.date);
              const isSel = cell.date === sel;
              return (
                <Pressable
                  key={cell.date}
                  onPress={() => setSel(cell.date)}
                  accessibilityRole="button"
                  accessibilityLabel={`${fmtLong(cell.date)}, ${evs.length} event${isMuh ? ', muhurat' : ''}`}
                  style={{
                    flex: 1,
                    minHeight: 72,
                    padding: 2,
                    borderRightWidth: 1,
                    borderBottomWidth: 1,
                    borderColor: c.line,
                    backgroundColor: cell.date === today ? c.goldBg : c.bg,
                    opacity: cell.inMonth ? 1 : 0.4,
                  }}
                >
                  <View
                    style={{
                      flex: 1,
                      borderRadius: 4,
                      padding: 1,
                      borderWidth: isSel ? 2 : isMuh ? 2 : 0,
                      borderColor: isSel ? c.rail : c.gold,
                      borderStyle: isSel ? 'dashed' : 'solid',
                    }}
                  >
                    <Txt w="bold" size={13}>
                      {cell.day}
                    </Txt>
                    {isMuh ? (
                      <Txt w="bold" size={9} color={c.goldText} numberOfLines={1}>
                        Muhurat
                      </Txt>
                    ) : null}
                    {evs.slice(0, MAX_CHIPS).map(({ booking, event }) => (
                      <View
                        key={event.id}
                        style={{
                          backgroundColor: v.clIds.has(event.id) ? c.red : c.rail,
                          borderRadius: 4,
                          paddingHorizontal: 2,
                          marginTop: 2,
                        }}
                      >
                        <Txt w="semibold" size={9} color="#fff" numberOfLines={1}>
                          {event.type.slice(0, 4)}: {firstName(booking.client)}
                        </Txt>
                      </View>
                    ))}
                    {evs.length > MAX_CHIPS ? (
                      <Txt w="bold" size={9} muted>
                        +{evs.length - MAX_CHIPS}
                      </Txt>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Title size={22}>{fmtLong(sel)}</Title>
          {selPeak.muh ? <Chip tone="gold" label={`Muhurat · +${selPeak.markup}%`} /> : null}
        </View>
        {selEvents.length === 0 ? (
          <Txt muted>Is din koi event nahi. {selPeak.totalCrew ? `${selPeak.free}/${selPeak.totalCrew} crew free.` : ''}</Txt>
        ) : (
          selEvents.map(({ booking: b, event: e }, i) => (
            <Row key={e.id} last={i === selEvents.length - 1} onPress={() => openBooking(b.id)}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <Txt w="bold">
                  {e.time} {e.type} · {b.client}
                </Txt>
                {v.clIds.has(e.id) ? <Chip tone="red" label="Crew clash" /> : null}
              </View>
              <Txt size={14} muted>
                {[
                  e.venue,
                  e.crew.map((x) => data.crew.find((cc) => cc.id === x)?.name.split(' ')[0] ?? '?').join(', ') || 'Crew assign nahi',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
            </Row>
          ))
        )}
        <Note>Kisi bhi din pe tap karo, us din ke events yahan dikhenge. Event pe tap = booking khulegi.</Note>
      </Card>
    </Screen>
  );
}
