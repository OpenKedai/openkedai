import { Redirect } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, View } from "react-native";
import { clockByPin, clockTime } from "../pos/attendance";
import { usePos } from "../state/pos-provider";
import { Button, Screen, useShared } from "../ui/components";
import { haptic } from "../ui/haptics";
import { LanguagePicker } from "../ui/LanguagePicker";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { Wordmark } from "../ui/Wordmark";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "delete", "0", "enter"] as const;
/** After this many wrong PINs in a row, the keypad locks for a while. */
const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 30;

export default function Login() {
  const styles = useStyles();
  const shared = useShared();
  const { t, login, status, staff } = usePos();
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  /** The PIN pad signs in, or clocks staff in and out without signing in (ADR 0034). */
  const [clocking, setClocking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The dots shake sideways at a wrong PIN, as on a phone's own lock screen. */
  const shake = useRef(new Animated.Value(0)).current;
  const shaking = useRef(false);

  useEffect(() => {
    if (lockedUntil <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [lockedUntil, now]);

  if (status.kind !== "ready") return <Redirect href="/" />;
  if (staff) return <Redirect href="/register" />;
  const locked = lockedUntil > now;

  function fail() {
    const attempts = wrong + 1;
    haptic.error();
    // The dots shake, then clear; keys wait for the shake (300 ms) so no digit is lost.
    shaking.current = true;
    const clear = () => {
      shaking.current = false;
      setPin("");
    };
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return clear();
      shake.setValue(0);
      Animated.sequence(
        [12, -12, 8, -8, 4, 0].map((toValue) =>
          Animated.timing(shake, { toValue, duration: 50, useNativeDriver: true }),
        ),
      ).start(clear);
    });
    if (attempts < MAX_ATTEMPTS) return setWrong(attempts);
    setWrong(0);
    setLockedUntil(Date.now() + LOCK_SECONDS * 1000);
    setNow(Date.now());
  }

  /** Logs in as soon as the digits match someone; OK (or 8 digits) counts as a wrong PIN. */
  async function press(key: (typeof KEYS)[number]) {
    if (locked || shaking.current) return;
    if (key !== "enter") haptic.tick();
    if (key === "delete") return setPin((current) => current.slice(0, -1));
    if (key === "enter") return pin.length >= 4 ? fail() : undefined;
    const next = `${pin}${key}`;
    setPin(next);
    setNotice(null);
    if (clocking && next.length >= 4 && status.kind === "ready") {
      const clocked = await clockByPin(status.ctx, next);
      if (clocked) {
        const params = { name: clocked.member.name, time: clockTime(clocked.at) };
        setNotice(t(clocked.kind === "in" ? "login.clockedIn" : "login.clockedOut", params));
        haptic.success();
        setPin("");
        setWrong(0);
        setClocking(false);
        return;
      }
    } else if (next.length >= 4 && (await login(next))) {
      // Signed in: the screens start over at the register (useStartOver).
      return;
    }
    if (next.length === 8) fail();
  }

  return (
    <Screen>
      <View style={shared.center}>
        <View style={styles.panel}>
          <Wordmark size={20} />
          <Text style={shared.title}>{t(clocking ? "login.clockTitle" : "login.title")}</Text>
          <Animated.View style={{ transform: [{ translateX: shake }] }}>
            <Text style={styles.dots} testID="pin-dots">
              {pin.length > 0 ? "●".repeat(pin.length) : " "}
            </Text>
          </Animated.View>
          {locked ? (
            <Text style={shared.error}>
              {t("login.locked", { seconds: Math.ceil((lockedUntil - now) / 1000) })}
            </Text>
          ) : wrong > 0 ? (
            <Text style={shared.error}>{t("login.wrong")}</Text>
          ) : notice ? (
            <Text style={styles.notice} testID="clock-notice">
              {notice}
            </Text>
          ) : null}
          <View style={styles.pad}>
            {KEYS.map((key) => (
              <Tap
                dim={false}
                key={key}
                accessibilityRole="button"
                testID={`pin-${key}`}
                disabled={locked}
                onPress={() => press(key)}
                style={({ pressed }) => [
                  styles.key,
                  pressed && !ANDROID && styles.keyPressed,
                  locked && shared.disabled,
                ]}
              >
                <Text style={key.length === 1 ? styles.digit : styles.word}>
                  {key === "enter" ? t("login.enter") : key === "delete" ? t("login.delete") : key}
                </Text>
              </Tap>
            ))}
          </View>
          <Button
            label={t(clocking ? "login.signIn" : "login.clock")}
            variant="secondary"
            onPress={() => {
              setClocking(!clocking);
              setPin("");
              setNotice(null);
            }}
            testID="clock-mode"
          />
          <LanguagePicker />
        </View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  // Wide enough for the three languages on one row under the keys (简体中文 wrapped alone).
  panel: { width: 368, maxWidth: "100%", alignItems: "center", gap: space.lg, padding: space.lg },
  dots: { fontSize: font.hero, letterSpacing: 8, color: c.text, minHeight: 44 },
  pad: { flexDirection: "row", flexWrap: "wrap", gap: space.md, justifyContent: "center" },
  key: {
    width: 84,
    height: 72,
    borderRadius: radius.lg,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: "center",
    justifyContent: "center",
  },
  keyPressed: { backgroundColor: c.primarySoft },
  digit: { fontSize: font.hero, color: c.text },
  word: { fontSize: font.body, color: c.textMuted },
  notice: { fontSize: font.body, color: c.text, textAlign: "center" },
}));
