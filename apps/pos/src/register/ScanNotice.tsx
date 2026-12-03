import { INTL_TAGS, type Locale, type Translate } from "@openkedai/i18n";
import { View } from "react-native";
import { receiptCodeLabel } from "../pos/receipt-lookup";
import { useReadyPos } from "../state/pos-provider";
import { Button } from "../ui/components";
import { FadeIn } from "../ui/motion";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, space, touchSmall } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import type { ScanNotice as Notice } from "./use-retail-register";

/**
 * A scan the register couldn't use. Owners and managers may add an item with the code there
 * and then; cashiers see the message only. A receipt paid at another till offers Sync now.
 */
export function ScanNotice({
  notice,
  onAddItem,
  onClose,
}: {
  notice: Notice;
  onAddItem: (code: string) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { t, staff, locale, hub, syncNow } = useReadyPos();
  const mayAdd = notice.kind === "unknown" && staff.role !== "cashier";
  const maySync = notice.kind === "receiptMissing" && notice.elsewhere && hub !== null;
  return (
    <FadeIn rise={-6}>
      <View style={styles.notice} testID="scan-notice" accessibilityLiveRegion="polite">
        <Text style={styles.text}>{noticeText(t, locale, notice, hub !== null)}</Text>
        {maySync ? (
          <Button
            label={t("receiptScan.syncNow")}
            variant="secondary"
            size="small"
            onPress={() => {
              syncNow();
              onClose();
            }}
            testID="scan-notice-sync"
          />
        ) : null}
        {mayAdd && notice.kind === "unknown" ? (
          <Button
            label={t("register.addWithCode")}
            variant="secondary"
            size="small"
            onPress={() => onAddItem(notice.code)}
            testID="scan-notice-add"
          />
        ) : null}
        <Tap
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          onPress={onClose}
          style={styles.close}
          testID="scan-notice-close"
        >
          <Text style={styles.closeText}>×</Text>
        </Tap>
      </View>
    </FadeIn>
  );
}

function noticeText(t: Translate, locale: Locale, notice: Notice, onHub: boolean): string {
  switch (notice.kind) {
    case "unknown":
      return t("register.unknownCode", { code: notice.code });
    case "invalid":
      return t("register.invalidCode", { code: notice.code });
    case "scaleUnknown":
      return t("scan.scaleUnknown", { code: notice.itemCode });
    case "scaleMismatch":
      return t("scan.scaleMismatch", { name: notice.name });
    case "quantityRefused":
      return t("register.qtyWeighed", { name: notice.name });
    case "quantityInvalid":
      return t(notice.reason === "tooMany" ? "register.qtyTooMany" : "register.qtyWhole");
    case "receiptMissing": {
      // Noon of that day: the date can't slip a day in any time zone.
      const date = new Date(`${notice.code.date}T12:00:00`).toLocaleDateString(INTL_TAGS[locale], {
        dateStyle: "medium",
      });
      const missing = t("receiptScan.missing", { number: receiptCodeLabel(notice.code), date });
      // Another till's sale can only reach this one through a hub (ADR 0042).
      const why =
        notice.elsewhere && onHub
          ? t("receiptScan.elsewhere", { device: `T${notice.code.deviceNumber}` })
          : t("receiptScan.notThisShop");
      return `${missing} ${why}`;
    }
  }
}

const useStyles = makeStyles((c) => ({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginHorizontal: space.md,
    marginTop: space.sm,
    paddingLeft: space.md,
    borderRadius: 10,
    backgroundColor: c.dangerSoft,
  },
  text: { flex: 1, fontSize: font.body, color: c.text, paddingVertical: space.sm },
  close: {
    width: touchSmall,
    minHeight: touchSmall,
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: { fontSize: font.title, color: c.textMuted },
}));
