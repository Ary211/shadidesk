/** Form inputs: big, labelled, with inline Hinglish errors. */
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, ScrollView, Switch, TextInput, View, type TextInputProps } from 'react-native';
import { fonts, TOUCH } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { fmtLong, isValidYMD, parseYMD, toYMD } from '@/lib/dates';
import { Txt } from './ui';

export function Label({ text, error }: { text: string; error?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
      <Txt w="semibold" size={14} muted>
        {text}
      </Txt>
      {error ? (
        <Txt w="semibold" size={13} color={c.red}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

export function Field({ label, error, style, ...rest }: TextInputProps & { label: string; error?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Label text={label} error={error} />
      <TextInput
        placeholderTextColor={c.mut}
        {...rest}
        style={[
          {
            fontFamily: fonts.regular,
            fontSize: 16,
            minHeight: TOUCH,
            borderWidth: 1.5,
            borderColor: error ? c.red : c.line,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            color: c.ink,
            backgroundColor: c.bg,
            textAlignVertical: rest.multiline ? 'top' : 'center',
          },
          style,
        ]}
      />
    </View>
  );
}

export function PickerButton({ text, onPress, error, a11y }: { text: string; onPress: () => void; error?: string; a11y: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => ({
        minHeight: TOUCH,
        borderWidth: 1.5,
        borderColor: error ? c.red : c.line,
        borderRadius: 10,
        paddingHorizontal: 12,
        justifyContent: 'center',
        backgroundColor: c.bg,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Txt>{text}</Txt>
    </Pressable>
  );
}

/** Date input storing local 'YYYY-MM-DD'. Android: native dialog. iOS: compact native picker. */
export function DateField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const date = isValidYMD(value) ? parseYMD(value) : new Date();
  return (
    <View style={{ gap: 4 }}>
      <Label text={label} error={error} />
      {Platform.OS === 'android' ? (
        <PickerButton
          a11y={label}
          error={error}
          text={isValidYMD(value) ? fmtLong(value) : 'Pick date'}
          onPress={() =>
            DateTimePickerAndroid.open({
              value: date,
              mode: 'date',
              onValueChange: (_e, d) => onChange(toYMD(d)),
            })
          }
        />
      ) : (
        <View style={{ alignItems: 'flex-start' }}>
          <DateTimePicker value={date} mode="date" display="compact" onValueChange={(_e, d) => onChange(toYMD(d))} />
        </View>
      )}
    </View>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

export function TimeField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const [h, m] = (value || '18:00').split(':').map(Number);
  const d = new Date();
  d.setHours(h ?? 18, m ?? 0, 0, 0);
  const set = (x: Date) => onChange(`${pad(x.getHours())}:${pad(x.getMinutes())}`);
  return (
    <View style={{ gap: 4 }}>
      <Label text={label} error={error} />
      {Platform.OS === 'android' ? (
        <PickerButton
          a11y={label}
          error={error}
          text={value || 'Pick time'}
          onPress={() => DateTimePickerAndroid.open({ value: d, mode: 'time', is24Hour: true, onValueChange: (_e, x) => set(x) })}
        />
      ) : (
        <View style={{ alignItems: 'flex-start' }}>
          <DateTimePicker value={d} mode="time" display="compact" onValueChange={(_e, x) => set(x)} />
        </View>
      )}
    </View>
  );
}

/** Pick one of a few options as tappable chips (wraps, or scrolls sideways with `scroll`). */
export function ChipSelect<T extends string>({
  label,
  options,
  value,
  onChange,
  scroll,
  render,
}: {
  label?: string;
  options: readonly T[];
  value: T | null;
  onChange: (v: T) => void;
  scroll?: boolean;
  render?: (v: T) => string;
}) {
  const { c } = useTheme();
  const chips = options.map((o) => {
    const on = o === value;
    return (
      <Pressable
        key={o}
        onPress={() => onChange(o)}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        style={{
          minHeight: 44,
          paddingHorizontal: 14,
          borderRadius: 22,
          borderWidth: 1.5,
          borderColor: on ? c.gold : c.line,
          backgroundColor: on ? c.gold : c.bg,
          justifyContent: 'center',
        }}
      >
        <Txt w="semibold" size={15} color={on ? c.onGold : c.ink}>
          {render ? render(o) : o}
        </Txt>
      </Pressable>
    );
  });
  return (
    <View style={{ gap: 6 }}>
      {label ? <Label text={label} /> : null}
      {scroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {chips}
        </ScrollView>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{chips}</View>
      )}
    </View>
  );
}

/** Pick several options as chips; keeps the order they were tapped in. */
export function MultiChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label?: string;
  options: readonly T[];
  value: readonly T[];
  onChange: (v: T[]) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Label text={label} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <Pressable
              key={o}
              onPress={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={{
                minHeight: 44,
                paddingHorizontal: 14,
                borderRadius: 22,
                borderWidth: 1.5,
                borderColor: on ? c.gold : c.line,
                backgroundColor: on ? c.gold : c.bg,
                justifyContent: 'center',
              }}
            >
              <Txt w="semibold" size={15} color={on ? c.onGold : c.ink}>
                {on ? '✓ ' : ''}
                {o}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH }}
    >
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.gold, false: c.line }}
        thumbColor={value ? c.primary : undefined}
      />
      <Txt w="semibold" style={{ flex: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}
