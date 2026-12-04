import { usePullSync } from '@/hooks/usePullSync';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BookingForm } from '@/components/BookingForm';
import { QrSheet } from '@/components/BookingExtras';
import { MsChip, openBooking, PaySheet, Row, sendReminder } from '@/components/domain';
import { CollectSheet } from '@/components/Payments';
import { dueOf } from '@/lib/payments';
import { MoneyBar } from '@/components/MoneyBar';
import { Banner, Btn, Card, Chip, Kpi, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { clashEventIds, clashes, lockedAlbums, newLeadsCount, season, upcomingEvents, wasooli } from '@/lib/calc';
import { diffDays, fmtLong, fmtShort, fmtWeekday } from '@/lib/dates';
import { rs } from '@/lib/money';
import { lateLabOrders } from '@/lib/lab';
import { lateDeliveries } from '@/lib/delivery';
import { peak } from '@/lib/peak';
import { type Booking, type Milestone, STAGES } from '@/lib/types';
import { firstName } from '@/lib/whatsapp';
import { BhejnaHaiCard } from '@/components/Autopilot';
import { useStore } from '@/store/useStore';

const WASOOLI_SHOW = 8;

export default function Today() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [newOpen, setNewOpen] = useState(false);
  const [pay, setPay] = useState<{ b: Booking; m: Milestone } | null>(null);
  const [collect, setCollect] = useState<{ b: Booking; m: Milestone } | null>(null);
  const [qr, setQr] = useState<{ b: Booking; m: Milestone } | null>(null);
  const [showAllDue, setShowAllDue] = useState(false);
  const pull = usePullSync();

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
      late: lateDeliveries(data, today),
      muh: data.muhurat
        .filter((d) => d >= today && diffDays(d, today) <= 90)
        .slice(0, 8)
        .map((d) => ({ d, p: peak(data, d) })),
    };
  }, [data, today]);

  const crewName = (id: string) => data.crew.find((x) => x.id === id)?.name ?? '?';
  const dueList = showAllDue ? v.due : v.due.slice(0, WASOOLI_SHOW);

  return (
    <Screen refresh={pull}>
      <View style={{ gap: 10 }}>
        <View>
          <Title size={32}>Today</Title>
          <Txt muted>
            {fmtLong(today)} · {data.settings.studio}
          </Txt>
        </View>
        <Btn label="+ New booking" kind="primary" onPress={() => setNewOpen(true)} />
      </View>

      {data.bookings.length === 0 ? (
        <Card>
          <Title size={22}>Getting started</Title>
          <Txt>1. Settings: enter your studio name, phone and UPI ID.</Txt>
          <Btn small label="Open Settings" onPress={() => router.push('/studio')} />
          <Txt>2. Crew: add your photographers / videographers.</Txt>
          <Btn small label="Add crew" onPress={() => router.push('/crew')} />
          <Txt>3. Add your first wedding with "+ New booking" — the payment schedule is created automatically.</Txt>
          <Note>Have old data? More → Settings → "Restore from backup file".</Note>
        </Card>
      ) : null}

      <BhejnaHaiCard />

      <Card>
        <Txt w="semibold" muted>
          Still to collect this season
        </Txt>
        <Title size={48} numberOfLines={1} adjustsFontSizeToFit>
          {rs(v.s.baaki)}
        </Title>
        <Txt w="semibold">
          {v.s.overdue > 0 ? (
            <Txt w="semibold" color={c.red}>
              {rs(v.s.overdue)} overdue ·{' '}
            </Txt>
          ) : null}
          {rs(v.s.collected)} collected, total {rs(v.s.total)}
        </Txt>
        <MoneyBar s={v.s} />
        <Btn small kind="ghost" label="📊 Full report →" onPress={() => router.push('/reports')} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
          <Kpi label="Bookings" value={data.bookings.length} />
          <Kpi label="Events next 14 days" value={v.up.length} />
          <Kpi label="Crew clash" value={v.cl.length} color={v.cl.length ? c.red : undefined} />
          <Kpi label="New leads" value={v.leads} />
        </View>
      </Card>

      <Card>
        <Title size={24}>Collections</Title>
        {v.due.length === 0 ? (
          <Txt muted>No payments due in the next 14 days. Nice!</Txt>
        ) : (
          <View>
            {dueList.map(({ booking: b, milestone: m }, i) => (
              <Row
                key={m.id}
                last={i === dueList.length - 1}
                onPress={() => openBooking(b.id)}
                actions={
                  <>
                    <Btn small kind="whatsapp" label="Reminder" onPress={() => sendReminder(b, m)} />
                    <Btn small kind="primary" label="Payment lo" onPress={() => setCollect({ b, m })} />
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
                    {rs(dueOf(m))}
                  </Txt>
                  <MsChip m={m} today={today} />
                </View>
              </Row>
            ))}
            {v.due.length > WASOOLI_SHOW ? (
              <Btn
                kind="ghost"
                label={showAllDue ? 'Show less' : `Show ${v.due.length - WASOOLI_SHOW} more`}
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
                `${crewName(x.crewId)} is at ${x.items.length} places on ${fmtShort(x.date)}: ${x.items.map((i) => firstName(i.booking.client)).join(' and ')}`,
            )
            .join('; ')}
          . Fix it in the Crew tab.
        </Banner>
      ) : null}
      {v.lab.length ? (
        <Banner tone="gold">
          Late from lab: {v.lab.map((x) => `${firstName(x.booking.client)}'s ${x.order.item} (${x.days} days)`).join(', ')}. Call the lab.
        </Banner>
      ) : null}
      {v.late.length ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Title size={22}>Delivery late</Title>
            <Chip tone="red" label={String(v.late.length)} />
          </View>
          {v.late.slice(0, 5).map((x, i) => (
            <Row
              key={x.booking.id}
              last={i === Math.min(5, v.late.length) - 1}
              onPress={() => openBooking(x.booking.id)}
              a11y={`${x.booking.client} delivery late`}
              right={<Chip tone="red" label={`${x.daysLate}d late`} />}
            >
              <Txt w="semibold">{x.booking.client}</Txt>
              <Txt size={14} muted>
                {STAGES[x.next]} was due {fmtShort(x.due)}
              </Txt>
            </Row>
          ))}
        </Card>
      ) : null}
      {v.locked.length ? (
        <Banner>
          Album ready but payment due: {v.locked.map((x) => `${firstName(x.booking.client)} (${rs(x.baaki)})`).join(', ')}. Delivery is
          locked.
        </Banner>
      ) : null}

      <Card>
        <Title size={24}>Events in the next 14 days</Title>
        {v.up.length === 0 ? (
          <Txt muted>No events in the next 14 days.</Txt>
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
                        none assigned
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
        <Title size={24}>Upcoming muhurat dates — earn more here</Title>
        {v.muh.length === 0 ? (
          <Txt muted>No muhurat dates in the next 90 days. Long-press a date in the Calendar to mark one for your studio.</Txt>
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
              Everyone wants to marry on muhurat dates and every photographer is busy. Quote {data.settings.markup}% higher for inquiries on
              these dates; +10% more if you already have an event that day. Long-press a Calendar date to mark or unmark it.
            </Note>
          </>
        )}
      </Card>

      {data.settings.isSample ? (
        <Note>This is sample data so you can see the app working. Reset it from the Studio tab and add your own data.</Note>
      ) : null}

      <BookingForm visible={newOpen} onClose={() => setNewOpen(false)} onSaved={openBooking} />
      <PaySheet target={pay} onClose={() => setPay(null)} />
      <CollectSheet target={collect} onClose={() => setCollect(null)} onMarkPaid={setPay} onQr={setQr} />
      <QrSheet target={qr} onClose={() => setQr(null)} />
    </Screen>
  );
}
