import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { EnterRow } from '@/components/Motion';
import { usePullSync } from '@/hooks/usePullSync';
import { BookingForm } from '@/components/BookingForm';
import { BookingStatusChip, openBooking, Row } from '@/components/domain';
import { Field } from '@/components/form';
import { Btn, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { baakiAmount, bookingStatus, eventsOf, firstEventDate, lastEventDate, msOf } from '@/lib/calc';
import { fmtShort } from '@/lib/dates';
import { rs } from '@/lib/money';
import { useStore } from '@/store/useStore';

export default function Bookings() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const today = useToday();
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const pull = usePullSync();

  const rows = useMemo(() => {
    const all = data.bookings.map((b) => {
      const ms = msOf(data, b.id);
      const evs = eventsOf(data, b.id);
      return {
        b,
        evCount: evs.length,
        first: firstEventDate(evs, b.created),
        last: lastEventDate(evs, b.created),
        baaki: baakiAmount(b.total, ms),
        st: bookingStatus(b, ms, evs, today),
      };
    });
    const ql = q.trim().toLowerCase();
    const qd = ql.replace(/\D/g, '');
    return all
      .filter(({ b }) => !ql || (b.client + ' ' + b.city).toLowerCase().includes(ql) || (qd.length >= 3 && b.phone.includes(qd)))
      .sort((x, y) => y.first.localeCompare(x.first));
  }, [data, today, q]);

  const totalBaaki = useMemo(() => data.bookings.reduce((a, b) => a + baakiAmount(b.total, msOf(data, b.id)), 0), [data]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.b.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 6 }}>
            <View>
              <Title size={32}>Bookings</Title>
              <Txt muted>
                {data.bookings.length} weddings · {rs(totalBaaki)} due
              </Txt>
            </View>
            <Btn label="+ New booking" kind="primary" onPress={() => setNewOpen(true)} />
            <Field label="Search" placeholder="Name, city or phone" value={q} onChangeText={setQ} returnKeyType="search" />
          </View>
        }
        ListEmptyComponent={
          <View style={{ paddingVertical: 16, gap: 8 }}>
            <Txt muted>{data.bookings.length ? 'Nothing found.' : 'No bookings yet. Your first wedding is one tap away.'}</Txt>
            {data.bookings.length ? (
              <Btn small label="Clear search" onPress={() => setQ('')} />
            ) : (
              <Btn label="+ Add first booking" kind="primary" onPress={() => setNewOpen(true)} />
            )}
          </View>
        }
        refreshing={pull?.refreshing ?? false}
        onRefresh={pull?.onRefresh}
        renderItem={({ item: r, index }) => (
          <EnterRow index={index}>
            <Row
              last={index === rows.length - 1}
              onPress={() => openBooking(r.b.id)}
              right={
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Txt w="bold" color={r.st.kind === 'overdue' ? c.red : undefined}>
                    {r.baaki ? rs(r.baaki) : '—'}
                  </Txt>
                  <BookingStatusChip st={r.st} />
                </View>
              }
            >
              <Txt w="bold">{r.b.client}</Txt>
              <Txt size={13} muted numberOfLines={1}>
                {[r.b.city, r.b.package].filter(Boolean).join(' · ')}
              </Txt>
              <Txt size={13} muted>
                {r.evCount} event · {fmtShort(r.first)}
                {r.first !== r.last ? ' – ' + fmtShort(r.last) : ''} · Total {rs(r.b.total)}
              </Txt>
            </Row>
          </EnterRow>
        )}
      />
      <BookingForm visible={newOpen} onClose={() => setNewOpen(false)} onSaved={openBooking} />
    </View>
  );
}
