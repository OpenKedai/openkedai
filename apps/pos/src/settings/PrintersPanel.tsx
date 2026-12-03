import { deletePrinter, savePrinter } from "@openkedai/db";
import { type PrinterConfig, type PrintJob, printProblem } from "@openkedai/printer";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { nativePrinter } from "../../modules/openkedai-printer";
import { scopeOf } from "../pos/context";
import {
  autoPrintsReceipts,
  devicePrinters,
  printTestPage,
  setAutoPrintReceipts,
} from "../pos/printing";
import { receiptBarcodeOn, setReceiptBarcode } from "../pos/receipt-lookup";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, ToggleRow, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { Section } from "./MenuPanel";
import { PrinterForm } from "./PrinterForm";

/**
 * This device's printers, the auto-print and receipt barcode switches (ADR 0042), and recent print
 * jobs with retry.
 */
export function PrintersPanel() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, printing } = useReadyPos();
  const { value, reload } = useAsync(
    async () => ({
      printers: await devicePrinters(ctx),
      auto: await autoPrintsReceipts(ctx),
      barcode: await receiptBarcodeOn(ctx),
    }),
    [ctx],
  );
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [editing, setEditing] = useState<PrinterConfig | "new" | null>(null);

  useEffect(() => {
    const refresh = () => {
      void printing.queue.recentJobs(8).then(setJobs);
    };
    refresh();
    return printing.queue.subscribe(refresh);
  }, [printing]);

  if (!value) return null;
  const device = { ...scopeOf(ctx), deviceId: ctx.deviceId };

  return (
    <View style={styles.panel}>
      {!nativePrinter ? <Text style={shared.subtitle}>{t("printers.unavailable")}</Text> : null}
      <Section
        title={t("settings.printers")}
        action={t("printers.add")}
        onAdd={() => setEditing("new")}
        empty={t("printers.none")}
      >
        {value.printers.map((printer) => (
          // The row and its Test print button are siblings: iOS treats a button inside a
          // pressable as part of it, which hides it from VoiceOver.
          <View key={printer.id} style={styles.item}>
            <Tap
              accessibilityRole="button"
              accessibilityLabel={t("printers.edit", { name: printer.name })}
              onPress={() => setEditing(printer)}
              style={styles.itemMain}
              testID={`printer-${printer.name}`}
            >
              <Text style={styles.name}>{printer.name}</Text>
              <Text style={shared.subtitle}>
                {printer.connection.kind === "network"
                  ? `${printer.connection.host}:${printer.connection.port}`
                  : t("printers.type.sunmi")}
                {" · "}
                {printer.roles.map((role) => t(`printers.role.${role}`)).join(", ")}
                {" · "}
                {t("printers.paperWidth", { width: printer.profile.paperWidth })}
              </Text>
            </Tap>
            <Button
              label={t("printers.test")}
              variant="secondary"
              onPress={() => printTestPage(printing, printer)}
              testID={`printer-test-${printer.name}`}
            />
          </View>
        ))}
      </Section>
      <ToggleRow
        label={t("printers.autoReceipt")}
        value={value.auto}
        onChange={async (on) => {
          await setAutoPrintReceipts(ctx, on);
          await reload();
        }}
      />
      <View>
        <ToggleRow
          label={t("printers.receiptBarcode")}
          value={value.barcode}
          onChange={async (on) => {
            await setReceiptBarcode(ctx, on);
            await reload();
          }}
          testID="printer-receipt-barcode"
        />
        <Text style={shared.muted}>{t("printers.receiptBarcodeHint")}</Text>
      </View>

      {jobs.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("printers.jobs")}</Text>
          <View style={styles.list}>
            {jobs.map((job) => (
              <View key={job.id} style={styles.item}>
                <View style={styles.itemMain}>
                  <Text style={styles.name}>{job.label}</Text>
                  <JobStatus job={job} />
                </View>
                {job.status === "failed" ? (
                  <Button
                    label={t("printers.retry")}
                    variant="secondary"
                    onPress={() => printing.queue.retry(job.id)}
                    testID={`retry-${job.id}`}
                  />
                ) : null}
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {editing ? (
        <PrinterForm
          printer={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onSave={async (config) => {
            await savePrinter(ctx.db, device, config);
            setEditing(null);
            await reload();
          }}
          onDelete={async (id) => {
            await deletePrinter(ctx.db, id);
            setEditing(null);
            await reload();
          }}
        />
      ) : null}
    </View>
  );
}

/** A job's status; for problems, what to do about them, with the technical detail below. */
function JobStatus({ job }: { job: PrintJob }) {
  const styles = useStyles();
  const shared = useShared();
  const { t } = useReadyPos();
  const problem = job.status === "done" ? null : printProblem(job.lastError);
  return (
    <>
      <Text style={[shared.subtitle, job.status === "failed" && styles.failed]}>
        {t(`printers.job.${job.status}`)}
        {problem ? ` · ${t(`printers.problem.${problem}`)}` : ""}
      </Text>
      {problem && job.lastError ? (
        <Text style={styles.detail} numberOfLines={2}>
          {job.lastError}
        </Text>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.md },
  section: { gap: space.sm },
  sectionTitle: { fontSize: font.large, fontWeight: "700", color: c.text },
  list: { backgroundColor: c.surface, borderRadius: radius.md, overflow: "hidden" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  itemMain: { flex: 1, gap: 2 },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  failed: { color: c.danger },
  detail: { fontSize: font.small - 2, color: c.textMuted },
}));
