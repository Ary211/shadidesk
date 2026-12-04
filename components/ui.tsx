/** Small shared building blocks. Keep screens free of repeated styling. */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fonts, TOUCH, type Colors } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';

type Weight = 'regular' | 'semibold' | 'bold';

export function Txt({
  w = 'regular',
  size = 16,
  color,
  muted,
  style,
  ...rest
}: TextProps & { w?: Weight; size?: number; color?: string; muted?: boolean }) {
  const { c } = useTheme();
  return (
    <Text
      {...rest}
      style={[{ fontFamily: fonts[w], fontSize: size, lineHeight: Math.round(size * 1.4), color: color ?? (muted ? c.mut : c.ink) }, style]}
    />
  );
}

/** Rozha One display text: titles and big money figures. */
export function Title({ size = 30, color, style, ...rest }: TextProps & { size?: number; color?: string }) {
  const { c } = useTheme();
  return (
    <Text
      {...rest}
      style={[{ fontFamily: fonts.title, fontSize: size, lineHeight: Math.round(size * 1.2), color: color ?? c.ink }, style]}
    />
  );
}

export function Screen({
  children,
  scroll = true,
  refresh,
}: {
  children: ReactNode;
  scroll?: boolean;
  /** Pull-to-refresh (e.g. from usePullSync). */
  refresh?: { refreshing: boolean; onRefresh: () => void };
}) {
  const { c } = useTheme();
  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: c.bg }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={refresh ? <RefreshControl {...refresh} tintColor={c.primary} colors={[c.primary]} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, padding: 16, gap: 16 }}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const { c } = useTheme();
  return (
    <View style={[{ backgroundColor: c.panel, borderColor: c.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 8 }, style]}>
      {children}
    </View>
  );
}

export type Tone = 'plain' | 'red' | 'green' | 'gold' | 'maroon';

function toneColors(c: Colors, tone: Tone): { bg: string; fg: string } {
  switch (tone) {
    case 'red':
      return { bg: c.redBg, fg: c.red };
    case 'green':
      return { bg: c.greenBg, fg: c.green };
    case 'gold':
      return { bg: c.goldBg, fg: c.goldText };
    case 'maroon':
      return { bg: c.rail, fg: c.onRail };
    default:
      return { bg: c.line, fg: c.ink };
  }
}

export function Chip({ label, tone = 'plain' }: { label: string; tone?: Tone }) {
  const { c } = useTheme();
  const t = toneColors(c, tone);
  return (
    <View style={{ backgroundColor: t.bg, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 1, alignSelf: 'flex-start' }}>
      <Txt w="bold" size={13} color={t.fg}>
        {label}
      </Txt>
    </View>
  );
}

export function Kpi({ label, value, color, accent }: { label: string; value: string | number; color?: string; accent?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexBasis: '45%', flexGrow: 1, borderTopWidth: 3, borderTopColor: accent ?? c.line, paddingTop: 6 }}>
      <Txt w="semibold" size={14} muted>
        {label}
      </Txt>
      <Title size={24} color={color} numberOfLines={1} adjustsFontSizeToFit>
        {String(value)}
      </Title>
    </View>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <Txt size={13} muted>
      {children}
    </Txt>
  );
}

export function Banner({ children, tone = 'red' }: { children: ReactNode; tone?: 'red' | 'green' | 'gold' }) {
  const { c } = useTheme();
  const t = toneColors(c, tone);
  return (
    <View style={{ backgroundColor: t.bg, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
      <Txt w="semibold" color={t.fg}>
        {children}
      </Txt>
    </View>
  );
}

type BtnKind = 'primary' | 'plain' | 'whatsapp' | 'ghost' | 'danger';

export function Btn({
  label,
  onPress,
  kind = 'plain',
  small,
  disabled,
  loading,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  kind?: BtnKind;
  small?: boolean;
  disabled?: boolean;
  /** Shows a spinner and blocks taps (async actions). */
  loading?: boolean;
  accessibilityLabel?: string;
}) {
  const { c } = useTheme();
  const look: Record<BtnKind, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.primary, fg: c.onRail, border: c.primary },
    plain: { bg: c.bg, fg: c.ink, border: c.line },
    whatsapp: { bg: c.wa, fg: c.onWa, border: c.wa },
    ghost: { bg: 'transparent', fg: c.ink, border: 'transparent' },
    danger: { bg: c.bg, fg: c.red, border: c.line },
  };
  const l = look[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={small ? 6 : 0}
      style={({ pressed }) => [
        styles.btn,
        {
          minHeight: small ? 40 : TOUCH,
          paddingHorizontal: small ? 12 : 16,
          backgroundColor: l.bg,
          borderColor: l.border,
          opacity: disabled && !loading ? 0.5 : pressed ? 0.75 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={l.fg} />
      ) : (
        <Txt w="semibold" size={small ? 14 : 15} color={l.fg}>
          {label}
        </Txt>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
