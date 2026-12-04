import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BookingForm } from '@/components/BookingForm';
import { MsChip, openBooking, PaySheet, Row, sendReminder } from '@/components/domain';
import { MoneyBar } from '@/components/MoneyBar';
import { Banner, Btn, Card, Chip, Kpi, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashEventIds, clashes, lockedAlbums, newLeadsCount, season, upcomingEvents, wasooli } from '@/lib/calc';
import { diffDays, fmtLong, fmtShort, fmtWeekday } from '@/lib/dates';
import { rs } from '@/lib/money';
import { lateLabOrders } from '@/lib/lab';
import { peak } from '@/lib/peak';
import type { Booking, Milestone } from '@/lib/types';
import { firstName } from '@/lib/whatsapp';
import { useStore } from '@/store/useStore';

const WASOOLI_SHOW = 8;

export default function Aaj() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [newOpen, setNewOpen] = useState(false);
  const [pay, setPay] = useState<{ b: Booking; m: Milestone } | null>(null);
  const [showAllDue, setShowAllDue] = useState(false);

  const v = useMemo(() => {
    const cl = clashes(data, today);
    return {
      s: season(data, today),
      up: upcomingEvents(data, today, 14),
      cl,
      clIds: clashEventIds(cl),
      leads: newLeadsCount(data.leads),
      due: wasooli(data, today, 14),
      locked: lockedAlbums(data),
      lab: lateLabOrders(data, today),
      muh: data.muhurat
        .filter((d) => d >= today && diffDays(d, today) <= 90)
        .slice(0, 8)
        .map((d) => ({ d, p: peak(data, d) })),
    };
  }, [data, today]);

  const crewName = (id: string) => data.crew.find((x) => x.id === id)?.name ?? '?';
  const dueList = showAllDue ? v.due : v.due.slice(0, WASOOLI_SHOW);

  return (
    <Screen>
      <View style={{ gap: 10 }}>
        <View>
          <Title size={32}>Aaj ka hisaab</Title>
          <Txt muted>
            {fmtLong(today)} · {data.settings.studio}
          </Txt>
        </View>
        <Btn label="+ Nayi booking" kind="primary" onPress={() => setNewOpen(true)} />
      </View>

      {data.bookings.length === 0 ? (
        <Card>
          <Title size={22}>Shuru kaise karein</Title>
          <Txt>1. Studio tab mein apna studio naam, phone aur UPI ID daalo.</Txt>
          <Txt>2. Crew tab mein apne photographers / video wale add karo.</Txt>
          <Txt>3. "+ Nayi booking" se pehli shaadi daalo — payment schedule apne aap ban jayega.</Txt>
          <Note>Purana data hai? Studio tab → "Backup file se wapas lao".</Note>
        </Card>
      ) : null}

      <Card>
        <Txt w="semibold" muted>
          Season mein abhi baaki
        </Txt>
        <Title size={48} numberOfLines={1} adjustsFontSizeToFit>
          {rs(v.s.baaki)}
        </Title>
        <Txt w="semibold">
          {v.s.overdue > 0 ? (
            <Txt w="semibold" color={c.red}>
              {rs(v.s.overdue)} overdue hai ·{' '}
            </Txt>
          ) : null}
          {rs(v.s.collected)} aa chuka, total {rs(v.s.total)}
        </Txt>
        <MoneyBar s={v.s} />
        <Btn small kind="ghost" label="📊 Poori report dekho →" onPress={() => router.push('/reports')} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
          <Kpi label="Bookings" value={data.bookings.length} />
          <Kpi label="Agle 14 din events" value={v.up.length} />
          <Kpi label="Crew clash" value={v.cl.length} color={v.cl.length ? c.red : undefined} />
          <Kpi label="Naye leads" value={v.leads} />
        </View>
      </Card>

      <Card>
        <Title size={24}>Paisa wasooli</Title>
        {v.due.length === 0 ? (
          <Txt muted>Agle 14 din mein koi payment due nahi. Badhiya!</Txt>
        ) : (
          <View>
            {dueList.map(({ booking: b, milestone: m }, i) => (
              <Row
                key={m.id}
                last={i === dueList.length - 1}
                onPress={() => openBooking(b.id)}
                actions={
                  <>
                    <Btn small kind="whatsapp" label="WhatsApp" onPress={() => sendReminder(b, m)} />
                    <Btn small label="Paid" onPress={() => setPay({ b, m })} />
                  </>
                }
              >
                <Txt w="bold">{b.client}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  <Txt size={14} muted>
                    {m.label} ·
                  </Txt>
                  <Txt w="bold" size={14}>
                    {rs(m.amount)}
                  </Txt>
                  <MsChip m={m} today={today} />
                </View>
              </Row>
            ))}
            {v.due.length > WASOOLI_SHOW ? (
              <Btn
                kind="ghost"
                label={showAllDue ? 'Kam dikhao' : `Aur ${v.due.length - WASOOLI_SHOW} dekho`}
                onPress={() => setShowAllDue((x) => !x)}
              />
            ) : null}
          </View>
        )}
      </Card>

      {v.cl.length ? (
        <Banner>
          Crew clash:{' '}
          {v.cl
            .map(
              (x) =>
                `${crewName(x.crewId)} ek hi din (${fmtShort(x.date)}) ${x.items.length} jagah: ${x.items.map((i) => firstName(i.booking.client)).join(' aur ')}`,
            )
            .join('; ')}
          . Crew tab mein badlo.
        </Banner>
      ) : null}
      {v.lab.length ? (
        <Banner tone="gold">
          Lab se late: {v.lab.map((x) => `${firstName(x.booking.client)} ka ${x.order.item} (${x.days} din)`).join(', ')}. Lab ko call karo.
        </Banner>
      ) : null}
      {v.locked.length ? (
        <Banner>
          Album ready hai par paisa baaki: {v.locked.map((x) => `${firstName(x.booking.client)} (${rs(x.baaki)})`).join(', ')}. Delivery
          lock lagi hai.
        </Banner>
      ) : null}

      <Card>
        <Title size={24}>Agle 14 din ke events</Title>
        {v.up.length === 0 ? (
          <Txt muted>Agle 14 din koi event nahi.</Txt>
        ) : (
          v.up.map(({ booking: b, event: e }, i) => (
            <Row key={e.id} last={i === v.up.length - 1} onPress={() => openBooking(b.id)}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ width: 64 }}>
                  <Title size={20}>{fmtShort(e.date)}</Title>
                  <Txt size={13} muted>
                    {fmtWeekday(e.date)} {e.time}
                  </Txt>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <Txt w="bold">
                      {e.type} · {b.client}
                    </Txt>
                    {v.clIds.has(e.id) ? <Chip tone="red" label="Crew clash" /> : null}
                  </View>
                  <Txt size={14} muted>
                    {[e.venue, 'Crew: ' + (e.crew.map((x) => crewName(x).split(' ')[0]).join(', ') || '')].filter(Boolean).join(' · ')}
                    {e.crew.length === 0 ? (
                      <Txt size={14} color={c.red}>
                        koi assign nahi
                      </Txt>
                    ) : null}
                  </Txt>
                </View>
              </View>
            </Row>
          ))
        )}
      </Card>

      <Card>
        <Title size={24}>Agle muhurat — yahan zyada kamaai hai</Title>
        {v.muh.length === 0 ? (
          <Txt muted>Agle 90 din mein koi muhurat date list mein nahi. Studio tab mein dates daalo.</Txt>
        ) : (
          <>
            {v.muh.map(({ d, p }, i) => (
              <Row key={d} last={i === v.muh.length - 1}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Txt w="bold">
                      {fmtShort(d)} <Txt muted>{fmtWeekday(d)}</Txt>
                    </Txt>
                    <Txt size={14} muted>
                      {p.ev} event ·{' '}
                      <Txt size={14} color={p.free ? c.mut : c.red}>
                        {p.free}/{p.totalCrew} crew free
                      </Txt>{' '}
                      · {p.leads} leads
                    </Txt>
                  </View>
                  <Chip tone="gold" label={`+${p.markup}%`} />
                </View>
              </Row>
            ))}
            <Note>
              Muhurat dates pe har koi shaadi karna chahta hai aur har photographer busy hota hai. In dates ki inquiry pe quote{' '}
              {data.settings.markup}% zyada rakho; agar us din pehle se event hai toh +10% aur. Dates Studio tab mein badal sakte ho.
            </Note>
          </>
        )}
      </Card>

      {data.settings.isSample ? (
        <Note>Yeh sample data hai taaki app chalta hua dikhe. Studio tab se reset karke apna data daalo.</Note>
      ) : null}

      <BookingForm visible={newOpen} onClose={() => setNewOpen(false)} onSaved={openBooking} />
      <PaySheet target={pay} onClose={() => setPay(null)} />
    </Screen>
  );
}
