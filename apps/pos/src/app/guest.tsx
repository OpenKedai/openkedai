import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { RequestCard } from "../guest/RequestCard";
import { TableCodeSheet } from "../guest/TableCodeSheet";
import {
  acceptGuestRequest,
  guestPrintsHere,
  rejectGuestRequest,
  setGuestPrintsHere,
} from "../pos/guest";
import { usePos, useReadyPos } from "../state/pos-provider";
import { Button, PageScrollView, Screen, ToggleRow, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function GuestRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <GuestOrders />;
}

/**
 * QR orders (ADR 0028): guests' requests waiting for staff, oldest first, to accept (sent to the
 * kitchen at once) or reject; the pause switch; and printing a table's code for a new party.
 */
function GuestOrders() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, printing, staff, guest, guestApi, refreshGuest } = useReadyPos();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [printsHere, setPrintsHere] = useState(false);
  const [printingCode, setPrintingCode] = useState(false);
  const manages = staff.role !== "cashier";

  useEffect(() => {
    refreshGuest();
    void guestPrintsHere(ctx).then(setPrintsHere);
    // Minutes waiting move on by themselves.
    const timer = setInterval(refreshGuest, 30_000);
    return () => clearInterval(timer);
  }, [ctx, refreshGuest]);

  const act = async (work: () => Promise<unknown>, done?: string) => {
    setMessage(null);
    try {
      await work();
      if (done) setMessage(done);
    } catch (caught) {
      setMessage(
        t("common.error", { message: caught instanceof Error ? caught.message : String(caught) }),
      );
    } finally {
      refreshGuest();
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("qr.title")}</Text>
        <Button label={t("common.done")} variant="ghost" onPress={() => router.back()} />
      </View>
      <PageScrollView contentContainerStyle={styles.body} testID="qr-orders">
        {!guest?.available || !guestApi ? (
          <Text style={shared.subtitle}>{t("qr.unavailable")}</Text>
        ) : (
          <>
            {guest.paused ? (
              <View style={styles.paused}>
                <Text style={styles.pausedText}>{t("qr.paused")}</Text>
              </View>
            ) : null}
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {guest.waiting.length === 0 ? (
              <Text style={shared.subtitle}>{t("qr.none")}</Text>
            ) : (
              <View style={styles.cards}>
                {guest.waiting.map((request) => (
                  <RequestCard
                    key={request.id}
                    request={request}
                    onAccept={() =>
                      act(
                        () => acceptGuestRequest(ctx, printing, guestApi, request, staff.id),
                        t("qr.accepted"),
                      )
                    }
                    onReject={() => act(() => rejectGuestRequest(guestApi, request, staff.id))}
                  />
                ))}
              </View>
            )}
            {guest.autoAccepted.length > 0 ? (
              <>
                <Text style={styles.section}>{t("qr.recent")}</Text>
                <View style={styles.cards}>
                  {[...guest.autoAccepted].reverse().map((request) => (
                    <RequestCard key={request.id} request={request} />
                  ))}
                </View>
              </>
            ) : null}
            <View style={styles.settings}>
              {guest.codes === "sitting" ? (
                <Button
                  label={t("qr.printCode")}
                  variant="secondary"
                  onPress={() => setPrintingCode(true)}
                  testID="qr-print-code"
                />
              ) : null}
              {manages ? (
                <Button
                  label={guest.paused ? t("qr.resume") : t("qr.pause")}
                  variant="secondary"
                  onPress={() => act(() => guestApi.pauseGuest(!guest.paused))}
                  testID="qr-pause"
                />
              ) : null}
              {guest.autoAccept ? (
                <ToggleRow
                  label={t("qr.printHere")}
                  value={printsHere}
                  onChange={async (on) => {
                    await setGuestPrintsHere(ctx, on, guest);
                    setPrintsHere(on);
                  }}
                />
              ) : null}
            </View>
          </>
        )}
      </PageScrollView>
      <TableCodeSheet visible={printingCode} onClose={() => setPrintingCode(false)} />
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
    paddingBottom: space.sm,
  },
  body: { padding: space.lg, paddingTop: space.sm, gap: space.md },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  section: { fontSize: 16, fontWeight: "700", color: c.text, marginTop: space.md },
  paused: { backgroundColor: c.primarySoft, borderRadius: radius.md, padding: space.md },
  pausedText: { color: c.text },
  message: { color: c.textMuted },
  settings: { gap: space.md, marginTop: space.lg, maxWidth: 560 },
}));
