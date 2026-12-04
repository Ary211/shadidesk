/** Shared animated bits: skeleton shimmer, the "Paid" celebration, and an animated list row wrapper. */
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useEffect, type ReactNode } from 'react';
import { Platform, View, type DimensionValue, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { create } from 'zustand';
import { useTheme } from '@/hooks/useTheme';
import { DUR, listEnter, SPRING, useReduceMotion } from '@/src/motion';
import { Txt } from './ui';

/* ---------- skeleton ---------- */

/** A grey block that gently pulses while real content loads (instead of a spinner). */
export function Skeleton({ w = '100%', h = 16, r = 8, style }: { w?: DimensionValue; h?: number; r?: number; style?: ViewStyle }) {
  const { c } = useTheme();
  const reduce = useReduceMotion();
  const o = useSharedValue(0.55);
  useEffect(() => {
    if (reduce) return;
    o.value = withRepeat(withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [o, reduce]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: c.line }, st, style]} />;
}

/** A few skeleton rows shaped like a list of cards. */
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 10 }} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ backgroundColor: c.panel, borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: 16, gap: 10 }}>
          <Skeleton w="55%" h={18} />
          <Skeleton w="85%" h={14} />
          <Skeleton w="35%" h={14} />
        </View>
      ))}
    </View>
  );
}

/* ---------- list row entrance ---------- */

/** Wrap a list row: it fades/slides in with a small stagger (instant with Reduce motion). */
export function EnterRow({ index, children }: { index: number; children: ReactNode }) {
  return <Animated.View entering={listEnter(index)}>{children}</Animated.View>;
}

/* ---------- "Paid" celebration ---------- */

const usePaid = create<{ n: number; text: string }>(() => ({ n: 0, text: '' }));

/** Call after money is saved: green flash + check pop + a light haptic tap. */
export function celebratePaid(text = 'Paid') {
  usePaid.setState((s) => ({ n: s.n + 1, text }));
  if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Mount once at the root. Draws the celebration above everything, never blocks touches. */
export function PaidHost() {
  const { c } = useTheme();
  const { n, text } = usePaid();
  const reduce = useReduceMotion();
  const flash = useSharedValue(0);
  const pop = useSharedValue(0);
  useEffect(() => {
    if (!n) return;
    const rm = ReduceMotion.System;
    flash.value = withSequence(withTiming(0.35, { duration: DUR.fast, reduceMotion: rm }), withTiming(0, { duration: DUR.slow, reduceMotion: rm }));
    pop.value = withSequence(
      reduce ? withTiming(1, { duration: 0 }) : withSpring(1, SPRING),
      withDelay(900, withTiming(0, { duration: DUR.base, reduceMotion: rm })),
    );
  }, [n, flash, pop, reduce]);
  const flashSt = useAnimatedStyle(() => ({ opacity: flash.value }));
  const popSt = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 1.5), transform: [{ scale: 0.6 + pop.value * 0.4 }] }));
  if (!n) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.green }, flashSt]} />
      <Animated.View
        accessibilityLiveRegion="polite"
        style={[{ backgroundColor: c.panel, borderRadius: 24, paddingVertical: 22, paddingHorizontal: 30, alignItems: 'center', gap: 6, borderWidth: 1, borderColor: c.line }, popSt]}
      >
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.green, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="checkmark" size={40} color={c.onChip} />
        </View>
        <Txt w="bold" size={18}>
          {text}
        </Txt>
      </Animated.View>
    </View>
  );
}
