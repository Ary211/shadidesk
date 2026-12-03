/** App-specific pieces reused across screens. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '@/hooks/useTheme';
import { reminderText } from '@/lib/builders';
import { milestoneStatus, type BookingStatus } from '@/lib/calc';
import { diffDays, fmtShort, todayYMD } from '@/lib/dates';
import { rs } from '@/lib/money';
import { type Booking, type Milestone, type PaymentMode, PAYMENT_MODES, STAGES, type YMD } from '@/lib/types';
import { markPaid } from '@/store/actions';
import { useStore } from '@/store/useStore';
import { openWhatsApp } from '@/utils/share';
import { ChipSelect, DateField } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Chip, Txt } from './ui';

export function MsChip({ m, today }: { m: Milestone; today: YMD }) {
  const s = milestoneStatus(m, today);
  if (s === 'paid') return <Chip tone="green" label={`Paid ${fmtShort(m.paidOn)}`} />;
  if (s === 'overdue') return <Chip tone="red" label={`${diffDays(today, m.due)} din overdue`} />;
  if (s === 'soon') {
    const d = diffDays(m.due, today);
    return <Chip tone="gold" label={d === 0 ? 'Aaj due' : `${d} din mein`} />;
  }
  return <Chip label={fmtShort(m.due)} />;
}

export function BookingStatusChip({ st }: { st: BookingStatus }) {
  switch (st.kind) {
    case 'paid':
      return <Chip tone="green" label="Poora paid" />;
    case 'overdue':
      return <Chip tone="red" label="Overdue" />;
    case 'stage':
      return <Chip tone="gold" label={STAGES[st.stage] ?? ''} />;
    default:
      return <Chip label="Upcoming" />;
  }
}

export function openBooking(id: string) {
  router.push({ pathname: '/booking/[id]', params: { id } });
}

/**
 * A list row. `onPress` makes the text area tappable; `actions` (buttons) sit below it,
 * outside the tappable area, so a button tap never doubles as a row tap.
 */
export function Row({
  children,
  onPress,
  right,
  actions,
  last,
  a11y,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  right?: React.ReactNode;
  actions?: React.ReactNode;
  last?: boolean;
  a11y?: string;
}) {
  const { c } = useTheme();
  const main = (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
      <View style={{ flex: 1, gap: 3 }}>{children}</View>
      {right}
    </View>
  );
  return (
    <View style={{ paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.line, gap: 8 }}>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={a11y}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: 44, justifyContent: 'center' })}
        >
          {main}
        </Pressable>
      ) : (
        main
      )}
      {actions ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{actions}</View> : null}
    </View>
  );
}

/** "Payment aayi" sheet: choose mode + date, then mark paid. */
export function PaySheet({ target, onClose }: { target: { b: Booking; m: Milestone } | null; onClose: () => void }) {
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [date, setDate] = useState(todayYMD());
  const [busy, setBusy] = useState(false);
  return (
    <Sheet visible={!!target} onClose={onClose} title="Payment aayi">
      {target ? (
        <>
          <View>
            <Txt w="bold">{target.b.client}</Txt>
            <Txt>
              {target.m.label} · {rs(target.m.amount)}
            </Txt>
          </View>
          <ChipSelect label="Kaise aayi" options={PAYMENT_MODES} value={mode} onChange={setMode} />
          <DateField label="Date" value={date} onChange={setDate} />
          <SheetActions>
            <Btn label="Cancel" onPress={onClose} />
            <Btn
              label="Paid mark karo"
              kind="primary"
              disabled={busy}
              onPress={async () => {
                setBusy(true);
                const ok = await markPaid(target.m, mode, date);
                setBusy(false);
                if (ok) {
                  setMode('UPI');
                  setDate(todayYMD());
                  onClose();
                }
              }}
            />
          </SheetActions>
        </>
      ) : null}
    </Sheet>
  );
}

export function sendReminder(b: Booking, m: Milestone) {
  const s = useStore.getState().data.settings;
  void openWhatsApp(b.phone, reminderText(s, b, m));
}
