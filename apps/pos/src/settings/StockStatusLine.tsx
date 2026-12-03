import { INTL_TAGS } from "@openkedai/i18n";
import { useReadyPos } from "../state/pos-provider";
import { useShared } from "../ui/components";
import { Text } from "../ui/text";

/**
 * The stock projection's state (ADR 0040), under the catalog line in Settings → Hub: counting
 * (the first pass after the update, n events read), up to date at a time, or what failed.
 * Nothing while the till shows no stock.
 */
export function StockStatusLine() {
  const shared = useShared();
  const { t, stock, locale } = useReadyPos();
  if (!stock.shown) return null;
  const { status } = stock;
  const text = status.error
    ? t("hub.stockError", { message: status.error })
    : status.behind && status.rebuilding
      ? t("hub.stockCounting", { count: status.processed })
      : status.doneAt
        ? t("hub.stock", {
            time: new Date(status.doneAt).toLocaleTimeString(INTL_TAGS[locale], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          })
        : null;
  if (!text) return null;
  return (
    <Text style={status.error ? shared.error : shared.subtitle} testID="hub-stock">
      {text}
    </Text>
  );
}
