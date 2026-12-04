import { orderBill, orderParts, parseReceiptCode } from "@openkedai/core";
import { INTL_TAGS } from "@openkedai/i18n";
import { useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Platform, View } from "react-native";
import {
  acceptCameraSighting,
  type CameraScanState,
  type CameraSighting,
  cameraScanSwitched,
  NO_CAMERA_SCAN,
} from "../pos/camera-scan";
import {
  findReceiptByCode,
  RECEIPT_SEARCH_DAYS,
  type ReceiptFound,
  searchReceipts,
} from "../pos/receipt-lookup";
import { CameraScanner, ScanButton } from "../register/CameraScanner";
import { CAN_SCAN } from "../register/ProductSide";
import { ScanNotice } from "../register/ScanNotice";
import { SearchIcon } from "../register/SearchBar";
import { useRegisterKeys } from "../register/use-key-scanner";
import type { ScanNotice as Notice } from "../register/use-retail-register";
import { useReadyPos } from "../state/pos-provider";
import { useBottomSpace, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text, TextInput } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles, useColors } from "../ui/use-theme";

/** How long typing rests before the search runs. */
const DEBOUNCE_MS = 250;

/**
 * The Paid tab's search by receipt number (ADR 0042): `42`, `0042`, `T2-0042`, `KL1-T2-0042/2` or
 * a receipt's code, over the last 90 days, newest first. A code scanned (camera, a keyboard
 * scanner, or typed with Enter) opens its receipt at once. With nothing typed, `children` (today's
 * list) shows.
 */
export function ReceiptSearch({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const c = useColors();
  const shared = useShared();
  const { t, ctx, money, locale } = useReadyPos();
  const router = useRouter();
  const bottomSpace = useBottomSpace();
  const [text, setText] = useState("");
  const [found, setFound] = useState<ReceiptFound[] | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [scanning, setScanning] = useState(false);
  const camera = useRef<CameraScanState>(NO_CAMERA_SCAN);

  const open = useCallback(
    ({ order, partId }: ReceiptFound) =>
      router.push(partId ? `/receipt/${order.id}?part=${partId}` : `/receipt/${order.id}`),
    [router],
  );

  /** A receipt's code: its sale, or why it isn't here. */
  const openCode = useCallback(
    async (raw: string) => {
      const code = parseReceiptCode(raw);
      if (!code) return false;
      const scan = await findReceiptByCode(ctx, code);
      if (scan.kind === "found") {
        setNotice(null);
        setText("");
        open(scan.found);
      } else {
        setNotice({ kind: "receiptMissing", code: scan.code, elsewhere: scan.elsewhere });
      }
      return true;
    },
    [ctx, open],
  );

  useEffect(() => {
    const query = text.trim();
    if (query === "") return setFound(null);
    let current = true;
    const timer = setTimeout(() => {
      void searchReceipts(ctx, query).then((matches) => {
        if (current) setFound(matches);
      });
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ctx, text]);

  // A keyboard scanner with nothing focused: its code opens the receipt; typing lands here.
  useRegisterKeys({
    active: true,
    onScan: (code) => void openCode(code),
    onTyped: (typed) => setText((current) => current + typed),
  });

  const cameraCode = useCallback(
    (sighting: CameraSighting) => {
      // The frame's time where the scanner gives one (Android), so a late burst counts once.
      const seen = acceptCameraSighting(camera.current, sighting, Date.now());
      camera.current = seen.state;
      if (seen.accept) void openCode(sighting.data);
    },
    [openCode],
  );

  // The web build has no camera: the smoke test reaches the camera's path through this hook.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const target = globalThis as { openkedaiCameraScan?: (code: string) => void };
    const scanned = (code: string) => cameraCode({ data: code });
    target.openkedaiCameraScan = scanned;
    return () => {
      if (target.openkedaiCameraScan === scanned) delete target.openkedaiCameraScan;
    };
  }, [cameraCode]);

  const date = (iso: string) =>
    new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(INTL_TAGS[locale], {
      dateStyle: "medium",
    });

  return (
    <>
      <View style={styles.bar}>
        <View style={styles.field}>
          <SearchIcon />
          <TextInput
            value={text}
            onChangeText={(next) => {
              setText(next);
              setNotice(null);
            }}
            onSubmitEditing={() => void openCode(text.trim())}
            placeholder={t("orders.searchReceipt")}
            placeholderTextColor={c.textMuted}
            accessibilityLabel={t("orders.searchReceipt")}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
            submitBehavior="submit"
            style={styles.input}
            testID="receipt-search"
          />
        </View>
        {CAN_SCAN ? (
          <ScanButton
            scanning={scanning}
            onScanning={(on) => {
              camera.current = cameraScanSwitched(camera.current, on);
              setScanning(on);
            }}
            small={false}
            onDenied={() => setScanning(false)}
          />
        ) : null}
      </View>
      <Text style={styles.hint}>{t("orders.searchHint")}</Text>
      {CAN_SCAN && scanning ? <CameraScanner onCode={cameraCode} height={220} /> : null}
      {notice ? (
        <ScanNotice notice={notice} onAddItem={() => {}} onClose={() => setNotice(null)} />
      ) : null}
      {found === null ? (
        children
      ) : (
        <FlatList
          data={found}
          keyExtractor={(entry) => `${entry.order.id}:${entry.partId ?? ""}`}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.list, bottomSpace]}
          ListEmptyComponent={
            <Text style={shared.subtitle}>
              {t("orders.searchNone", { query: text.trim(), days: RECEIPT_SEARCH_DAYS })}
            </Text>
          }
          renderItem={({ item }) => {
            const part = orderParts(item.order).find((entry) => entry.partId === item.partId);
            const closed = part?.closed ?? item.order.closed;
            const total = part ? part.total : orderBill(item.order).total;
            return (
              <Tap
                accessibilityRole="button"
                onPress={() => open(item)}
                style={styles.card}
                testID="receipt-result"
              >
                <View style={styles.cardMain}>
                  <Text style={styles.cardTitle}>{closed?.receiptNumber ?? ""}</Text>
                  <Text style={shared.subtitle}>
                    {closed ? `${date(closed.at)} · ${closed.at.slice(11, 16)}` : ""}
                  </Text>
                </View>
                <Text style={styles.amount}>{money(total)}</Text>
              </Tap>
            );
          }}
        />
      )}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: touch,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
    paddingLeft: space.md,
    minWidth: 0,
  },
  input: { flex: 1, minWidth: 0, minHeight: touch, fontSize: font.body, color: c.text },
  hint: {
    fontSize: font.small,
    color: c.textMuted,
    paddingHorizontal: space.lg,
    paddingTop: space.xs,
    paddingBottom: space.md,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  list: {
    paddingHorizontal: space.lg,
    gap: space.md,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    backgroundColor: c.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
  },
  cardMain: { flex: 1, gap: space.xs },
  cardTitle: { fontSize: font.large, fontWeight: "700", color: c.text },
  amount: {
    fontSize: font.large,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
}));
