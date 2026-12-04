/**
 * Animated splash. The native splash (maroon + logo, from app.json) is held until this view has drawn
 * its first frame, which looks exactly the same — so there is no white flash. Then the logo settles in,
 * a gold ring draws around it, and once data + session are ready the whole thing fades into the app.
 */
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { GOLD, MAROON } from '@/src/theme';
import { useReduceMotion } from '@/src/motion';

// Keep the native splash up until our first frame. Safe to call more than once.
void SplashScreen.preventAutoHideAsync().catch(() => {});

const ACircle = Animated.createAnimatedComponent(Circle);
const LOGO = 200; // same size as the native splash image (app.json imageWidth)
const RING = 160; // hugs the logo's own circle (~130 px)
const R = RING / 2 - 4;
const LEN = 2 * Math.PI * R;

export function Splash({ done }: { done: boolean }) {
  const reduce = useReduceMotion();
  const [gone, setGone] = useState(false);
  const scale = useSharedValue(1);
  const ring = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    if (reduce) {
      ring.value = 1;
      return;
    }
    // Starts at exactly the native splash size, breathes in a touch, ring draws.
    scale.value = withTiming(0.92, { duration: 260, easing: Easing.out(Easing.cubic) });
    ring.value = withDelay(120, withTiming(1, { duration: 700, easing: Easing.inOut(Easing.cubic) }));
  }, [reduce, ring, scale]);

  useEffect(() => {
    if (!done) return;
    // Let the ring finish (unless motion is reduced), then fade out and unmount.
    fade.value = withDelay(reduce ? 0 : 450, withTiming(0, { duration: reduce ? 120 : 280 }, (fin) => fin && runOnJS(setGone)(true)));
  }, [done, fade, reduce]);

  const box = useAnimatedStyle(() => ({ opacity: fade.value }));
  const logo = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: LEN * (1 - ring.value) }));

  if (gone) return null;
  return (
    <Animated.View
      pointerEvents={done ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, { backgroundColor: MAROON, alignItems: 'center', justifyContent: 'center' }, box]}
      onLayout={() => void SplashScreen.hideAsync().catch(() => {})}
      accessibilityLabel="Loading Bayana"
    >
      <Svg width={RING} height={RING} style={{ position: 'absolute' }}>
        <ACircle
          cx={RING / 2}
          cy={RING / 2}
          r={R}
          stroke={GOLD}
          strokeWidth={4}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${LEN} ${LEN}`}
          animatedProps={ringProps}
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
        />
      </Svg>
      <Animated.Image source={require('@/assets/splash-icon.png')} style={[{ width: LOGO, height: LOGO, resizeMode: 'contain' }, logo]} />
    </Animated.View>
  );
}
