/** Reports: money in, money out, outstanding, lead conversion. All numbers come from lib/reports.ts (tested). */
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { GeneralExpenseSheet } from '@/components/Phase9b';
import { ProfitByCard } from '@/components/ProfitEstimate';
import { Btn, Card, Kpi, Note, Screen, Title, Txt } from '@/components/ui';
import { fmtShort } from '@/lib/dates';
import * as A from '@/store/actions';
import { useRole } from '@/store/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { rs } from '@/lib/money';
import { lastMonths, monthLabel, monthly, summary, type MonthRow } from '@/lib/reports';
import { useStore } from '@/store/useStore';

/** ₹1,25,000 -> "1.3L", ₹45,000 -> "45K": short labels that fit above a bar. */
function short(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? '-' : '';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}K`;
  return `${s}${a}`;
}

const H = 140;

/** Single-series bar chart (one hue, no legend; title names it). Tap a bar to see its exact numbers. Handles negatives. */
function Bars({ rows, value, sel, onSel }: { rows: MonthRow[]; value: (r: MonthRow) => number; sel: string; onSel: (m: string) => void }) {
  const { c } = useTheme();
  const vals = rows.map(value);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const zero = (max / span) * H; // px from top to the baseline
  return (
    <View>
      <View style={{ flexDirection: 'row', height: H + 20, alignItems: 'flex-start', gap: 6 }}>
        {rows.map((r, i) => {
          const v = vals[i]!;
          const h = Math.max(v === 0 ? 0 : 3, (Math.abs(v) / span) * H);
          const on = r.month === sel;
          return (
            <Pressable
              key={r.month}
              onPress={() => onSel(r.month)}
              accessibilityRole="button"
              accessibilityLabel={`${monthLabel(r.month)}: ${rs(v)}`}
              style={{ flex: 1, height: H + 20 }}
            >
              {/* value label sits just outside the bar end */}
              <View style={{ position: 'absolute', left: 0, right: 0, top: v >= 0 ? zero - h + 4 : zero + h + 6, alignItems: 'center' }}>
                <Txt size={11} w={on ? 'bold' : 'regular'} muted={!on}>
                  {v ? short(v) : ''}
                </Txt>
              </View>
              <View
                style={{
                  position: 'absolute',
                  left: '12%',
                  right: '12%',
                  top: (v >= 0 ? zero - h : zero) + 18,
                  height: h,
                  backgroundColor: c.chart,
                  opacity: on ? 1 : 0.75,
                  borderTopLeftRadius: v >= 0 ? 4 : 0,
                  borderTopRightRadius: v >= 0 ? 4 : 0,
                  borderBottomLeftRadius: v < 0 ? 4 : 0,
                  borderBottomRightRadius: v < 0 ? 4 : 0,
                }}
              />
            </Pressable>
          );
        })}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: zero + 18, height: 1, backgroundColor: c.mut }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {rows.map((r) => (
          <Txt
            key={r.month}
            size={11}
            muted={r.month !== sel}
            w={r.month === sel ? 'bold' : 'regular'}
            style={{ flex: 1, textAlign: 'center' }}
          >
            {monthLabel(r.month).split(' ')[0]}
          </Txt>
        ))}
      </View>
    </View>
  );
}

/** Owner only (spec 11g). Managers already see each booking's money, but not the studio's totals and profit. */
export default function Reports() {
  const role = useRole();
  if (role !== 'owner')
    return (
      <Screen>
        <Title size={26}>Business report</Title>
        <Txt muted>Only the studio owner can see the business report.</Txt>
      </Screen>
    );
  return <OwnerReports />;
}

function OwnerReports() {
  const { c } = useTheme();
  const [addExp, setAddExp] = useState(false);
  const data = useStore((s) => s.data);
  const today = useToday();
  const v = useMemo(() => {
    const months = lastMonths(today, 6);
    return { rows: monthly(data, months), sum: summary(data) };
  }, [data, today]);
  // Start on the latest month that has any activity (the current month is often still empty).
  const [sel, setSel] = useState(
    () => [...v.rows].reverse().find((x) => x.collected || x.expenses || x.payouts)?.month ?? v.rows[v.rows.length - 1]!.month,
  );
  const r = v.rows.find((x) => x.month === sel) ?? v.rows[v.rows.length - 1]!;
  const s = v.sum;

  return (
    <Screen>
      <View>
        <Title size={30}>Business report</Title>
        <Txt muted>All bookings (all time), plus the last 6 months.</Txt>
      </View>

      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
          <Kpi label="Outstanding" value={rs(s.outstanding)} color={c.red} accent={c.red} />
          <Kpi label="Collected" value={rs(s.collected)} color={c.green} accent={c.green} />
          <Kpi label="Avg booking" value={rs(s.avgBooking)} accent={c.gold} />
          <Kpi label="Lead → booking" value={`${s.conversion}%`} accent={c.gold} />
          <Kpi label={`Pending ${monthLabel(r.month)}`} value={rs(r.pending)} accent={c.red} />
          <Kpi label={`Bookings ${monthLabel(r.month)}`} value={r.newBookings} accent={c.gold} />
        </View>
        <Note>
          {s.bookings} bookings · total {rs(s.totalBooked)} · of {s.leads} leads, {s.won} won, {s.lost} lost
        </Note>
      </Card>

      <Card>
        <Title size={20}>Collected each month</Title>
        <Bars rows={v.rows} value={(x) => x.collected} sel={sel} onSel={setSel} />
        <Note>Tap a bar to see that month's breakdown below.</Note>
      </Card>

      <Card>
        <Title size={20}>Profit each month</Title>
        <Bars rows={v.rows} value={(x) => x.profit} sel={sel} onSel={setSel} />
        <Note>Profit = collected − expenses − crew payouts (in that month).</Note>
      </Card>

      <Card>
        <Title size={20}>{monthLabel(r.month)}</Title>
        {(
          [
            ['Collected (payments)', r.collected],
            ['Expenses (bookings)', -(r.expenses - r.general) || 0],
            ['Studio expenses', -r.general || 0],
            ['Crew payouts', -r.payouts || 0],
          ] as const
        ).map(([k, n]) => (
          <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt>{k}</Txt>
            <Txt w="semibold">{n < 0 ? '− ' + rs(-n) : rs(n)}</Txt>
          </View>
        ))}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: c.line, paddingTop: 6 }}>
          <Txt w="bold">Profit</Txt>
          <Txt w="bold" color={r.profit < 0 ? c.red : c.green}>
            {r.profit < 0 ? '− ' + rs(-r.profit) : rs(r.profit)}
          </Txt>
        </View>
        <Note>
          {r.newBookings} new bookings this month · {rs(r.pending)} still pending of the payments due this month.
        </Note>
      </Card>

      <Card>
        <Title size={20}>Studio expenses</Title>
        <Note>Rent, software, ads... not tied to one booking. Shown for {monthLabel(r.month)}.</Note>
        {data.expenses
          .filter((x) => x.bookingId === null && x.date.slice(0, 7) === r.month)
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((x) => (
            <View key={x.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Txt style={{ flex: 1 }}>
                {fmtShort(x.date)} · {x.category}
                {x.note ? ` · ${x.note}` : ''}
              </Txt>
              <Txt w="semibold">{rs(x.amount)}</Txt>
              <Btn
                small
                kind="ghost"
                label="✕"
                accessibilityLabel={`Delete expense ${rs(x.amount)}`}
                onPress={() => confirm(`Delete ${x.category} ${rs(x.amount)}?`, () => A.deleteExpense(x.id))}
              />
            </View>
          ))}
        <Btn label="+ Studio expense" onPress={() => setAddExp(true)} />
        <GeneralExpenseSheet visible={addExp} onClose={() => setAddExp(false)} />
      </Card>

      <Card>
        <Title size={20}>Top lead sources</Title>
        {s.sources.length === 0 ? <Txt muted>No leads yet.</Txt> : null}
        {s.sources.map((x) => (
          <View key={x.source} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt w="semibold">{x.source}</Txt>
              <Txt muted>
                {x.leads} leads · {x.won} won
              </Txt>
            </View>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' }}>
              <View
                style={{
                  width: `${(x.leads / Math.max(1, s.sources[0]!.leads)) * 100}%`,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: c.chart,
                }}
              />
            </View>
          </View>
        ))}
      </Card>

      <ProfitByCard />

      <Card>
        <Title size={20}>All-time profit</Title>
        {(
          [
            ['Collected', s.collected],
            ['Expenses', -s.expenses || 0],
            ['Crew payouts', -s.crew || 0],
            ['Profit', s.profit],
          ] as const
        ).map(([k, n]) => (
          <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt w={k === 'Profit' ? 'bold' : 'regular'}>{k}</Txt>
            <Txt w="semibold">{n < 0 ? '− ' + rs(-n) : rs(n)}</Txt>
          </View>
        ))}
      </Card>
    </Screen>
  );
}
