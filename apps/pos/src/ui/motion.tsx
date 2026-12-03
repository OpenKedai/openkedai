import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

// One reading of the setting for the whole app, shared by every FadeIn (a cart can hold dozens
// of lines; each asking the system on its own was a native call and a listener per line).
let reduceMotion = false;
const listeners = new Set<() => void>();
let watching = false;

function setReduceMotion(value: boolean) {
  if (value === reduceMotion) return;
  reduceMotion = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!watching) {
    watching = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
  }
  return () => listeners.delete(listener);
}

/** Whether the person asked the system for less motion (iOS Reduce Motion, Android's setting). */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduceMotion);
}

/**
 * Something that eases in when it first appears, instead of popping in: it fades, and rises a
 * few points unless Reduce Motion is on (then it only fades). A native-driver animation
 * of the view itself: React Native's LayoutAnimation crashed the iPad's register on the new
 * architecture. `animate={false}` shows it at once (a cart line that was already there).
 */
export function FadeIn({
  animate = true,
  rise = 8,
  style,
  children,
}: {
  animate?: boolean;
  rise?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduce = useReduceMotion();
  const shown = useRef(new Animated.Value(animate ? 0 : 1)).current;
  useEffect(() => {
    if (!animate) return;
    Animated.timing(shown, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [animate, shown]);
  const offset = reduce ? 0 : rise;
  const translateY = shown.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] });
  return (
    <Animated.View style={[style, { opacity: shown, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}
