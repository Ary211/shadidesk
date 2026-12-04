import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { openBooking, Row } from '@/components/domain';
import { Btn, Card, Chip, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashEventIds, clashes, type EventItem } from '@/lib/calc';
import { fmtLong, fmtMonth, monthGrid, parseYMD, WEEKDAYS_HI } from '@/lib/dates';
import { isDemandDay } from '@/lib/muhurat';
import { peak } from '@/lib/peak';
import { rs } from '@/lib/money';
import { firstName } from '@/lib/whatsapp';
import { FEATURES } from '@/src/config/features';
import { toggleMuhurat } from '@/store/actions';
import { useIsOffice } from '@/store/useAuth';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { useHolds } from '@/store/useHolds';
import { type Hold, holdsByDay, hoursLeft } from '@/lib/holds';

const MAX_CHIPS = 2;

export default function Calendar() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const t = parseYMD(today);
  const [ym, setYm] = useState({ y: t.getFullYear(), m: t.getMonth() });
  const [sel, setSel] = useState<string>(today);
  const office = useIsOffice();
  const cityBusy = useMuhurat((s) => s.cityBusy);
  const [msg, setMsg] = useState('');
  const allHolds = useHolds((s) => s.holds);
  const held = useMemo(() => (office ? holdsByDay(allHolds, new Date()) : new Map<string, Hold>()), [allHolds, office]);

  // Long-press: mark / unmark a muhurat date for my studio only (office only; synced to the team).
  const longPress = async (date: string) => {
    if (!FEATURES.muhurat || !office) return;
    setSel(date);
    const now = await toggleMuhurat(date);
    if (now) setMsg(`${fmtLong(date)}: ${now === 'muhurat' ? 'marked as muhurat' : 'not a muhurat'} for your studio. Long-press again to undo.`);
  };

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
      mine: new Set(data.muhuratOverrides.map((o) => o.date)),
      monthCount: data.events.filter((e) => e.date.startsWith(prefix)).length,
    };
  }, [data, today, ym]);

  const shift = (d: number) =>
    setYm((p) => {
      const m = p.m + d;
      return { y: p.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 };
    });

  const selEvents = v.byDate.get(sel) ?? [];
  const selPeak = peak(data, sel, cityBusy);

  return (
    <Screen>
      <View style={{ gap: 6 }}>
        <Title size={30}>{fmtMonth(ym.y, ym.m)}</Title>
        <Txt muted size={14}>
          {v.monthCount} events this month · gold ring = muhurat · 🔥 = demand day · red = crew clash
        </Txt>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="←" accessibilityLabel="Previous month" onPress={() => shift(-1)} />
          <Btn
            label="Today"
            onPress={() => {
              setYm({ y: t.getFullYear(), m: t.getMonth() });
              setSel(today);
            }}
          />
          <Btn label="→" accessibilityLabel="Next month" onPress={() => shift(1)} />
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
              const hot = FEATURES.muhurat && (cityBusy.has(cell.date) || isDemandDay(data, cell.date));
              const isSel = cell.date === sel;
              return (
                <Pressable
                  key={cell.date}
                  onPress={() => setSel(cell.date)}
                  onLongPress={() => void longPress(cell.date)}
                  delayLongPress={450}
                  accessibilityRole="button"
                  accessibilityLabel={`${fmtLong(cell.date)}, ${evs.length} event${isMuh ? ', muhurat' : ''}${held.has(cell.date) ? ', on hold' : ''}`}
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
                      {hot ? ' 🔥' : ''}
                    </Txt>
                    {isMuh ? (
                      <Txt w="bold" size={9} color={c.goldText} numberOfLines={1}>
                        {v.mine.has(cell.date) ? 'Muhurat*' : 'Muhurat'}
                      </Txt>
                    ) : null}
                    {held.has(cell.date) ? (
                      <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: c.gold, borderRadius: 4, paddingHorizontal: 2, marginTop: 2 }}>
                        <Txt w="semibold" size={9} color={c.goldText} numberOfLines={1}>
                          Hold: {firstName(held.get(cell.date)!.client)}
                        </Txt>
                      </View>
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
                        <Txt w="semibold" size={9} color={c.onChip} numberOfLines={1}>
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
          {selPeak.muh ? <Chip tone="gold" label="Muhurat" /> : null}
          {selPeak.demand ? <Chip tone="gold" label="🔥 Demand day" /> : null}
          {selPeak.cityDemand ? <Chip tone="gold" label="🔥 City busy" /> : null}
          {selPeak.isPeak && office ? <Chip tone="green" label={`Peak price +${selPeak.markup}%`} /> : null}
        </View>
        {held.has(sel) ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <Chip tone="gold" label="On hold (tentative)" />
            <Txt>
              {held.get(sel)!.client} · token {rs(held.get(sel)!.amount)} · {hoursLeft(held.get(sel)!, new Date())}h left
            </Txt>
          </View>
        ) : null}
        {selPeak.cityDemand ? <Txt size={14} muted>3+ studios in your city already have this date. Expect more inquiries.</Txt> : null}
        {selEvents.length === 0 ? (
          <Txt muted>No events on this day. {selPeak.totalCrew ? `${selPeak.free}/${selPeak.totalCrew} crew free.` : ''}</Txt>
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
                  e.crew.map((x) => data.crew.find((cc) => cc.id === x)?.name.split(' ')[0] ?? '?').join(', ') || 'No crew assigned',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
            </Row>
          ))
        )}
        {msg ? <Txt size={14} color={c.goldText}>{msg}</Txt> : null}
        <Note>
          Tap any day to see its events. Tap an event to open the booking.
          {FEATURES.muhurat && office ? ' Long-press a day to mark or unmark it as muhurat for your studio (Muhurat* = your own mark).' : ''}
        </Note>
      </Card>
    </Screen>
  );
}
