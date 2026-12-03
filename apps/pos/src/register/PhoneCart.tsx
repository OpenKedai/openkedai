import { type Order, orderBill, splitUnitsOf, ZERO } from "@openkedai/core";
import type { ReactNode } from "react";
import { Modal, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useReadyPos } from "../state/pos-provider";
import { Button, Screen } from "../ui/components";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * The phone's way to the cart: a bar at the bottom with the count and total, and the cart itself
 * in a full-screen modal. `sheets` are the cart's own sheets, rendered inside the modal while it
 * is open (iOS can only present a modal from the top one).
 */
export function PhoneCart({
  wide,
  order,
  open,
  onOpen,
  onClose,
  bottomInset,
  cart,
  sheets,
}: {
  /** No bar on a wide screen: the cart is beside the products (the modal stays if still open). */
  wide: boolean;
  order: Order | null;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  bottomInset: number;
  cart: ReactNode;
  sheets: ReactNode;
}) {
  const styles = useStyles();
  const { t, money } = useReadyPos();
  const itemCount =
    order?.lines
      .filter((line) => !line.voided && !line.moved)
      // A line sold by weight counts as one item (ADR 0039), not 346 grams.
      .reduce((count, line) => count + splitUnitsOf(line), 0) ?? 0;
  return (
    <>
      {wide ? null : (
        <View style={[styles.bottomBar, { paddingBottom: space.md + bottomInset }]}>
          <Button
            label={t("register.viewCart", {
              count: itemCount,
              amount: money(order ? orderBill(order).total : ZERO),
            })}
            onPress={onOpen}
            disabled={!order}
            testID="view-cart"
          />
        </View>
      )}
      <Modal visible={open} animationType="slide" onRequestClose={onClose}>
        {/* A modal's views sit outside the app's own, so they need their own safe areas (the
            header went under the status bar without). */}
        <SafeAreaProvider>
          <Screen>
            <View style={styles.cartHeader}>
              {order ? (
                <Text style={styles.cartTitle} numberOfLines={1}>
                  {t(`channel.${order.channel}`)}
                  {order.tableNumber
                    ? ` · ${t("register.table", { number: order.tableNumber })}`
                    : ""}
                </Text>
              ) : null}
              <Button label={t("common.done")} variant="ghost" onPress={onClose} />
            </View>
            {cart}
          </Screen>
          {open ? sheets : null}
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  bottomBar: {
    padding: space.md,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  cartHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingLeft: space.lg,
    paddingRight: space.sm,
  },
  cartTitle: { flex: 1, fontSize: font.large, fontWeight: "700", color: c.text },
}));
