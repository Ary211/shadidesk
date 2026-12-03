import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import type { Season } from '@/lib/calc';
import { Txt } from './ui';

/** Stacked bar: collected (green) / upcoming (gold) / overdue (red), with a legend. */
export function MoneyBar({ s }: { s: Season }) {
  const { c } = useTheme();
  const parts = [
    { pct: s.pctCollected, color: c.green, label: 'Aa gaya' },
    { pct: s.pctUpcoming, color: c.gold, label: 'Aane wala' },
    { pct: s.pctOverdue, color: c.red, label: 'Overdue' },
  ];
  return (
    <View style={{ gap: 8 }}>
      <View
        accessible
        accessibilityLabel={`Aa gaya ${s.pctCollected} percent, aane wala ${s.pctUpcoming} percent, overdue ${s.pctOverdue} percent`}
        style={{ flexDirection: 'row', height: 30, borderRadius: 10, overflow: 'hidden', backgroundColor: c.line }}
      >
        {parts.map((p) => (p.pct > 0 ? <View key={p.label} style={{ width: `${p.pct}%`, backgroundColor: p.color }} /> : null))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4 }}>
        {parts.map((p) => (
          <View key={p.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: p.color }} />
            <Txt size={14}>
              {p.label} {p.pct}%
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}
