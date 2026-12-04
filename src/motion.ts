/**
 * Motion rules for the whole app. Everything stays under ~300 ms, and when the phone's
 * "Reduce motion" setting is on, animations become instant (or a plain fade).
 */
import { FadeInDown, ReduceMotion, useReducedMotion } from 'react-native-reanimated';

export const DUR = { fast: 150, base: 220, slow: 300 } as const;
/** A soft spring for sheets and pops: settles fast, tiny overshoot. */
export const SPRING = { damping: 20, stiffness: 220, mass: 0.9 } as const;

/** True when the OS asks for less motion. */
export const useReduceMotion = useReducedMotion;

/** List rows: fade + small slide up, with a short stagger (capped so long lists don't wait). */
export function listEnter(index: number) {
  return FadeInDown.duration(DUR.base)
    .delay(Math.min(index, 8) * 30)
    .reduceMotion(ReduceMotion.System);
}
