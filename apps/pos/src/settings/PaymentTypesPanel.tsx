import type { Ask } from "@openkedai/core";
import {
  archive,
  loadTenders,
  saveTender,
  schema,
  TenderNameTakenError,
  type TenderType,
} from "@openkedai/db";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { scopeOf } from "../pos/context";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Field, Segmented, Sheet, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { Item, Section } from "./MenuPanel";

const METHODS = ["card", "qr", "ewallet", "other"] as const;
const ASKS: readonly Ask[] = ["none", "optional", "required"];

/**
 * The owner's payment types (M12), e.g. "Maybank card". Saved on this device and, with a
 * hub, sent to it like menu changes; the back office edits the same rows. Integrated ones
 * (a Stripe reader, HitPay DuitNow) come from the hub's plugins and aren't listed here.
 */
export function PaymentTypesPanel() {
  const shared = useShared();
  const { t, ctx, reloadCatalog } = useReadyPos();
  const { value: tenders, reload } = useAsync(() => loadTenders(ctx.db, scopeOf(ctx)), [ctx]);
  const [editing, setEditing] = useState<{ tender: TenderType | null } | null>(null);
  const done = async () => {
    setEditing(null);
    await reload();
    await reloadCatalog();
  };

  return (
    <View style={styles.panel}>
      <Text style={shared.subtitle}>{t("settings.paymentTypesHint")}</Text>
      <Section
        title={t("settings.paymentTypes")}
        action={t("settings.paymentTypeAdd")}
        onAdd={() => setEditing({ tender: null })}
        empty={t("settings.paymentTypesEmpty")}
      >
        {(tenders ?? []).map((tender) => (
          <Item
            key={tender.id}
            title={tender.name}
            detail={t(`payment.${tender.method}`)}
            onPress={() => setEditing({ tender })}
          />
        ))}
      </Section>
      {editing ? (
        <TenderForm
          tender={editing.tender}
          count={tenders?.length ?? 0}
          onDone={done}
          onCancel={() => setEditing(null)}
        />
      ) : null}
    </View>
  );
}

function TenderForm({
  tender,
  count,
  onDone,
  onCancel,
}: {
  tender: TenderType | null;
  count: number;
  onDone: () => void;
  onCancel: () => void;
}) {
  const shared = useShared();
  const { t, ctx } = useReadyPos();
  const [name, setName] = useState(tender?.name ?? "");
  const [method, setMethod] = useState<TenderType["method"]>(tender?.method ?? "card");
  const [reference, setReference] = useState<Ask>(tender?.reference ?? "none");
  const [last4, setLast4] = useState<Ask>(tender?.last4 ?? "none");
  const [error, setError] = useState<string | null>(null);
  const asks = ASKS.map((value) => ({ value, label: t(`office.payments.ask.${value}`) }));
  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{tender ? tender.name : t("settings.paymentTypeAdd")}</Text>
      <Field
        label={t("settings.name")}
        value={name}
        onChangeText={setName}
        maxLength={60}
        autoFocus
        returnKeyType="done"
        error={error}
        testID="tender-name"
      />
      <Text style={shared.label}>{t("office.payments.method")}</Text>
      <Segmented
        options={METHODS.map((value) => ({ value, label: t(`payment.${value}`) }))}
        value={method}
        onChange={setMethod}
      />
      <Text style={shared.label}>{t("office.payments.reference")}</Text>
      <Segmented options={asks} value={reference} onChange={setReference} />
      <Text style={shared.label}>{t("office.payments.last4")}</Text>
      <Segmented options={asks} value={last4} onChange={setLast4} />
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onCancel}
          style={styles.action}
        />
        <Button
          label={t("settings.save")}
          disabled={!name.trim()}
          onPress={async () => {
            try {
              await saveTender(ctx.db, scopeOf(ctx), {
                ...(tender && { id: tender.id }),
                name,
                method,
                reference,
                last4,
                sortOrder: tender?.sortOrder ?? count,
              });
              onDone();
            } catch (caught) {
              if (caught instanceof TenderNameTakenError) {
                setError(t("server.tenders.nameTaken", { name: name.trim() }));
              } else throw caught;
            }
          }}
          style={styles.action}
          testID="tender-save"
        />
      </View>
      {tender ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          onPress={async () => {
            await archive(ctx.db, scopeOf(ctx), schema.tenders, [tender.id]);
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.xl },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
