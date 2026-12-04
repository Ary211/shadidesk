/** "Is price pe andaazan munafa ₹X (Y%)" under a price, before a quote or booking is saved (owner/manager screens). */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { avgCrewRate, estimateFor, profitBy, type ProfitBy } from '@/lib/profit';
import { rs } from '@/lib/money';
import { monthLabel } from '@/lib/reports';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { ChipSelect, Field } from './form';
import { Btn, Card, Note, Title, Txt } from './ui';

export function ProfitEstimate({
  price,
  events,
  packageId,
  onUse,
}: {
  price: number;
  events: number;
  packageId: string | null;
  onUse?: (price: number) => void;
}) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  if (!(price > 0)) return null;
  const pkg = packageId ? (data.packages.find((p) => p.id === packageId) ?? null) : null;
  const target = data.settings.profitTargetPct;
  const e = estimateFor(price, Math.max(1, events), pkg, data.crew, target);
  if (e.cost === 0) {
    return (
      <Txt size={13} muted>
        Profit estimate: add crew rates (Crew) or package costs (Settings → Packages) to see it.
      </Txt>
    );
  }
  const rate = avgCrewRate(data.crew);
  const low = e.pct < data.settings.profitWarnPct;
  return (
    <View style={{ backgroundColor: low ? c.redBg : c.greenBg, borderRadius: 12, padding: 10, gap: 4 }}>
      <Txt w="semibold" color={low ? c.red : c.green}>
        Is price pe andaazan munafa {rs(e.profit)} ({e.pct}%)
      </Txt>
      <Txt size={13} muted>
        Costs about {rs(e.cost)}: {Math.max(1, events)} event{events === 1 ? '' : 's'} × {pkg?.crewCount ?? 2} crew × {rs(rate)}
        {pkg?.albumCost ? ` + album ${rs(pkg.albumCost)}` : ''}
        {pkg?.otherCost ? ` + other ${rs(pkg.otherCost)}` : ''}.
      </Txt>
      {e.belowTarget ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Txt size={14} w="semibold">
            For {target}% profit: at least {rs(e.minPrice)}
          </Txt>
          {onUse ? <Btn small label="Use this price" onPress={() => onUse(e.minPrice)} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Reports: expected profit grouped by month, package or lead source. */
export function ProfitByCard() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const [by, setBy] = useState<ProfitBy>('month');
  const rows = useMemo(() => profitBy(data, by).slice(0, 12), [data, by]);
  const warn = data.settings.profitWarnPct;
  return (
    <Card>
      <Title size={20}>Profit by {by === 'month' ? 'month' : by === 'package' ? 'package' : 'lead source'}</Title>
      <ChipSelect label="Group by" options={['Month', 'Package', 'Source'] as const} value={by === 'month' ? 'Month' : by === 'package' ? 'Package' : 'Source'} onChange={(v) => setBy(v.toLowerCase() as ProfitBy)} />
      {rows.length === 0 ? <Txt muted>No bookings yet.</Txt> : null}
      {rows.map((r) => (
        <View key={r.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 4, borderTopWidth: 1, borderTopColor: c.line }}>
          <View style={{ flex: 1 }}>
            <Txt w="semibold">{by === 'month' ? monthLabel(r.key) : r.key}</Txt>
            <Txt size={13} muted>
              {r.bookings} booking{r.bookings === 1 ? '' : 's'} · {rs(r.revenue)} − {rs(r.cost)}
            </Txt>
          </View>
          <Txt w="bold" color={r.profit < 0 || r.pct < warn ? c.red : c.green}>
            {rs(r.profit)} ({r.pct}%)
          </Txt>
        </View>
      ))}
      <Note>Expected profit per booking: total − crew (paid or assigned) − expenses − package album/other costs not entered yet.</Note>
    </Card>
  );
}

/** Settings: profit warning and target. */
export function ProfitSettings() {
  const settings = useStore((s) => s.data.settings);
  const [warn, setWarn] = useState(String(settings.profitWarnPct));
  const [target, setTarget] = useState(String(settings.profitTargetPct));
  useEffect(() => {
    setWarn(String(settings.profitWarnPct));
    setTarget(String(settings.profitTargetPct));
  }, [settings.profitWarnPct, settings.profitTargetPct]);
  const w = /^\d{1,2}$/.test(warn.trim()) ? Number(warn) : NaN;
  const t = /^\d{1,2}$/.test(target.trim()) ? Number(target) : NaN;
  const bad = !(w >= 0 && w <= 90) || !(t >= 1 && t <= 90);
  return (
    <Card>
      <Title size={22}>Profit</Title>
      <Field label="Warn me when profit is below (%)" keyboardType="number-pad" value={warn} onChangeText={setWarn} />
      <Field label="Target profit for price suggestions (%)" keyboardType="number-pad" value={target} onChangeText={setTarget} />
      {bad ? <Txt size={13} muted>Whole numbers: warning 0–90, target 1–90.</Txt> : null}
      <Btn
        small
        label="Save"
        disabled={bad || (w === settings.profitWarnPct && t === settings.profitTargetPct)}
        onPress={() => void A.saveSettings({ ...settings, profitWarnPct: w, profitTargetPct: t })}
      />
      <Note>Only owner and manager see profit. Crew and editors never do.</Note>
    </Card>
  );
}
