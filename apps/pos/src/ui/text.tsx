import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import type { ComponentProps, ComponentRef } from "react";
import {
  Text as NativeText,
  TextInput as NativeTextInput,
  Platform,
  StyleSheet,
  type TextProps,
  type TextStyle,
} from "react-native";
import { makeStyles, useScheme } from "./use-theme";

/**
 * Plus Jakarta Sans, the brand's typeface, bundled with the app so it works offline. A
 * loaded font file is one weight, so each weight is its own family: these components turn a
 * style's `fontWeight` into the matching family. Chinese falls back to the system's font. Each
 * weight is imported on its own, so the other eleven files stay out of the app. Text nested in
 * text doesn't inherit its parent's weight, so it sets its own.
 */
export const FONT_FILES = {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} as const;

function family(weight: TextStyle["fontWeight"]): keyof typeof FONT_FILES {
  const value = typeof weight === "number" ? weight : weight === "bold" ? 700 : Number(weight);
  if (value >= 700) return "PlusJakartaSans_700Bold";
  if (value >= 500) return "PlusJakartaSans_600SemiBold";
  return "PlusJakartaSans_400Regular";
}

/** The style with the brand font for its weight, unless it names a font of its own. */
function branded(style: TextProps["style"]): TextStyle {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  if (flat.fontFamily) return flat;
  // The family carries the weight; a weight on top would make the system fake a bolder one.
  return { ...flat, fontFamily: family(flat.fontWeight), fontWeight: undefined };
}

/**
 * How far the phone's text size setting may enlarge text. It's followed up to here (130%), so
 * larger sizes stay readable without breaking the register's top bar, the cart or a receipt.
 */
export const MAX_TEXT_SCALE = 1.3;

/** React Native's `Text` in the brand font. A `ref` passes through with the other props. */
export function Text({ style, ...props }: ComponentProps<typeof NativeText>) {
  return <NativeText maxFontSizeMultiplier={MAX_TEXT_SCALE} {...props} style={branded(style)} />;
}

/** What a text field's `ref` holds: `focus()` moves the keyboard to it. */
export type TextInputRef = ComponentRef<typeof NativeTextInput>;

const WEB = Platform.OS === "web";
const useRing = makeStyles((c) => ({ ring: { outlineColor: c.primary } }));

/**
 * React Native's `TextInput` in the brand font. The keyboard matches the theme where the system
 * lets an app choose (iOS). The web build's focus ring is the brand's amber rather than the
 * browser's black (the web build is what the smoke test and the website's recordings show;
 * phones and tablets draw no ring).
 */
export function TextInput({ style, ...props }: ComponentProps<typeof NativeTextInput>) {
  const ring = useRing().ring;
  const scheme = useScheme();
  return (
    <NativeTextInput
      maxFontSizeMultiplier={MAX_TEXT_SCALE}
      keyboardAppearance={scheme}
      {...props}
      style={[branded(style), WEB ? ring : null]}
    />
  );
}
