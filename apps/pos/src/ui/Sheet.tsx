import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  type ScrollViewProps,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, space } from "./theme";
import { makeStyles } from "./use-theme";

/** How far down, or how fast, a drag has to go to close the sheet rather than spring back. */
const CLOSE_DISTANCE = 120;
const CLOSE_VELOCITY = 1;
/** How far a touch goes down before it counts as dragging the panel. */
const DRAG_SLOP = 10;

/**
 * The panel's position is animated in JavaScript, not by the native driver. A native-driven slide
 * only tells JavaScript where it ended once it's over, and a re-render meanwhile (the keyboard of
 * a field that focuses as the sheet opens resizes it) put the panel back where JavaScript last
 * had it, below the screen: the bill discount sheet vanished behind its keyboard on iPhones.
 */
const NATIVE_DRIVER = false;

/** Whether the current touch began in one of the sheet's lists (set by SheetScrollView). */
const SheetTouch = createContext<{ current: boolean } | null>(null);

/**
 * A panel that slides up over the screen: full width on phones, centred on tablets. Tapping
 * the dimmed screen behind it, dragging it down, or Android's back closes it, as its own
 * Cancel or Close button does.
 *
 * The dimming fades with the modal (a native animation, also when the sheet is removed from the
 * screen), while the panel slides on its own: a sliding modal moved the dimming up with it.
 */
export function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  // The modal draws under the home indicator (iOS) and the edge-to-edge navigation bar
  // (Android), so keep the sheet's buttons clear of them.
  const { bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // 0 when the sheet is up; positive when it's below its place (sliding in, or dragged down).
  const offset = useRef(new Animated.Value(height)).current;
  const closing = useRef(false);
  const latest = useRef({ onClose, height, visible });
  latest.current = { onClose, height, visible };
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  useEffect(() => {
    if (!visible) return;
    closing.current = false;
    offset.setValue(latest.current.height);
    Animated.spring(offset, {
      toValue: 0,
      stiffness: 320,
      damping: 32,
      overshootClamping: true,
      useNativeDriver: NATIVE_DRIVER,
    }).start();
  }, [visible, offset]);

  const inList = useRef(false);

  const pan = useMemo(() => {
    const back = () =>
      Animated.spring(offset, {
        toValue: 0,
        stiffness: 320,
        damping: 32,
        useNativeDriver: NATIVE_DRIVER,
      }).start();
    /** Slides the panel away, then lets the screen close it (the dimming fades out then). */
    const dismiss = () => {
      if (closing.current) return;
      closing.current = true;
      Animated.timing(offset, {
        toValue: latest.current.height,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: NATIVE_DRIVER,
      }).start(() => {
        latest.current.onClose();
        // A screen that kept the sheet open (nothing to close yet) gets it back rather than
        // an invisible modal over everything.
        setTimeout(() => {
          if (!mounted.current || !latest.current.visible) return;
          closing.current = false;
          back();
        }, 400);
      });
    };
    // Where the drag began to move the panel, once it's clearly a downward drag (not a tap, and
    // not a list starting to scroll).
    let from: number | null = null;
    // Taken over from a button partway through a drag: already clearly downward, and the
    // gesture's distance starts again from where it was taken over.
    let tookOver = false;
    // On Android the view holding a touch takes all of it from the views inside, a list's own
    // scrolling too, and on both platforms a list starts scrolling before anything around it
    // can take the drag. So the panel drags from outside its lists (the handle, the title,
    // buttons under the list); a SheetScrollView says when a touch began inside one.
    const responder = PanResponder.create({
      // Runs first for every new touch, before a list marks it as its own.
      onStartShouldSetPanResponderCapture: () => {
        inList.current = false;
        return false;
      },
      // Touches nothing inside wants (Android only offers a later move to a view that took the
      // touch when it began); buttons and fields still take theirs first.
      onStartShouldSetPanResponder: () => !inList.current,
      // A touch that began on a button becomes a drag once it clearly goes down.
      onMoveShouldSetPanResponder: (_, g) => {
        tookOver = !inList.current && g.dy > DRAG_SLOP && g.dy > Math.abs(g.dx) * 1.5;
        return tookOver;
      },
      onShouldBlockNativeResponder: () => false,
      onPanResponderTerminationRequest: () => from === null,
      onPanResponderGrant: () => {
        from = tookOver ? 0 : null;
        tookOver = false;
      },
      onPanResponderMove: (_, g) => {
        if (from === null) {
          if (g.dy <= DRAG_SLOP || g.dy <= Math.abs(g.dx) * 1.5) return;
          from = g.dy;
        }
        offset.setValue(Math.max(0, g.dy - from));
      },
      onPanResponderRelease: (_, g) => {
        const dragged = from === null ? 0 : g.dy - from;
        from = null;
        if (dragged > CLOSE_DISTANCE || (dragged > 0 && g.vy > CLOSE_VELOCITY)) dismiss();
        else back();
      },
      onPanResponderTerminate: () => {
        from = null;
        back();
      },
    });
    return { dismiss, handlers: responder.panHandlers };
  }, [offset]);

  // The dimming lightens as the panel is dragged down, so it reads as going away.
  const dim = offset.interpolate({
    inputRange: [0, Math.max(1, height * 0.6)],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={pan.dismiss}
    >
      {/* The sheet sits at the bottom, so lift it above the keyboard (a void reason or note
          field would otherwise be hidden). Edge-to-edge Android doesn't resize the modal. */}
      <KeyboardAvoidingView behavior="padding" style={styles.container}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: dim }]}>
          {/* Screen readers close with the sheet's own button or the escape gesture. */}
          <Pressable style={StyleSheet.absoluteFill} onPress={pan.dismiss} accessible={false} />
        </Animated.View>
        <Animated.View
          {...pan.handlers}
          onAccessibilityEscape={pan.dismiss}
          style={[
            styles.sheet,
            { paddingBottom: space.lg + bottom, transform: [{ translateY: offset }] },
          ]}
        >
          <View style={styles.handle} />
          <SheetTouch.Provider value={inList}>{children}</SheetTouch.Provider>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A scrolling list inside a sheet: dragging in it scrolls it rather than moving the sheet. */
export function SheetScrollView(props: ScrollViewProps) {
  const styles = useStyles();
  const inList = useContext(SheetTouch);
  return (
    <View
      style={styles.list}
      // The capture phase reaches this before any button in the list takes the touch.
      onStartShouldSetResponderCapture={() => {
        if (inList) inList.current = true;
        return false;
      }}
    >
      <ScrollView {...props} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  list: { flexShrink: 1 },
  container: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  dim: { backgroundColor: c.scrim },
  sheet: {
    width: "100%",
    maxWidth: 560,
    maxHeight: "92%",
    backgroundColor: c.overlay,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    gap: space.md,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: c.border,
  },
}));
