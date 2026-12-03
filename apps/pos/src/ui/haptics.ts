import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

function quietly(run: () => Promise<void>) {
  if (Platform.OS === "web") return;
  // A device without a vibration motor, or with system haptics off, just stays still.
  run().catch(() => undefined);
}

/**
 * Small vibrations, as native apps give them: a tick for a key or an item, a success when a
 * payment or a clock-in goes through, an error buzz for a wrong PIN. Never on the path of taking
 * or paying an order: each is fire-and-forget.
 */
export const haptic = {
  tick: () => quietly(() => Haptics.selectionAsync()),
  success: () => quietly(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  error: () => quietly(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
  warning: () => quietly(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
};
