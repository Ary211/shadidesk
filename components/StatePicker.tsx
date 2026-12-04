/** Pick an Indian state (GST state code). Tap the field -> list of states. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { STATES, stateLabel } from '@/lib/gst';
import { TOUCH } from '@/src/theme';
import { Label, PickerButton } from './form';
import { Sheet } from './Sheet';
import { Txt } from './ui';

export function StatePicker({
  label,
  value,
  onChange,
  emptyText = 'Not set',
  error,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  emptyText?: string;
  error?: string;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const pick = (code: string) => {
    onChange(code);
    setOpen(false);
  };
  return (
    <View style={{ gap: 4 }}>
      <Label text={label} error={error} />
      <PickerButton
        text={stateLabel(value) || emptyText}
        onPress={() => setOpen(true)}
        error={error}
        a11y={`${label}: ${stateLabel(value) || emptyText}`}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' }}>
          {[{ code: '', name: emptyText }, ...STATES].map((s, i) => (
            <Pressable
              key={s.code || 'none'}
              onPress={() => pick(s.code)}
              accessibilityRole="button"
              accessibilityState={{ selected: s.code === value }}
              style={({ pressed }) => ({
                minHeight: TOUCH,
                justifyContent: 'center',
                paddingHorizontal: 14,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: c.line,
                backgroundColor: s.code === value ? c.goldBg : pressed ? c.panel : 'transparent',
              })}
            >
              <Txt w={s.code === value ? 'bold' : undefined}>{s.code ? `${s.name} (${s.code})` : s.name}</Txt>
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}
