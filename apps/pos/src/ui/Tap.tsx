import { Platform, Pressable, type PressableProps, StyleSheet } from "react-native";
import type { Palette } from "./theme";
import { useColors } from "./use-theme";

export const ANDROID = Platform.OS === "android";

type Ripple = { color: string; foreground: boolean };

/** Each theme's two ripples, made once. */
const ripples = new WeakMap<Palette, { plain: Ripple; onFill: Ripple }>();

function rippleOf(c: Palette, onFill: boolean): Ripple {
  let made = ripples.get(c);
  if (!made) {
    made = {
      plain: { color: c.ripple, foreground: true },
      onFill: { color: c.rippleOnFill, foreground: true },
    };
    ripples.set(c, made);
  }
  return onFill ? made.onFill : made.plain;
}

/**
 * React Native's `Pressable` with each platform's pressed look: Android's ripple from the finger,
 * a dim on iOS (and the web). `onFill` for filled amber or red buttons, where the ripple is light;
 * `dim={false}` where the style has its own pressed look on iOS.
 */
export function Tap({
  style,
  onFill = false,
  dim = true,
  ...props
}: PressableProps & { onFill?: boolean; dim?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      android_ripple={ANDROID ? rippleOf(c, onFill) : undefined}
      style={(state) => [
        typeof style === "function" ? style(state) : style,
        dim && !ANDROID && state.pressed && styles.dim,
      ]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.7 },
});
