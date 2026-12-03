import type { ShiftReport } from "@openkedai/core";
import { type ShiftReportContext, shiftReportRows } from "@openkedai/escpos";
import { View } from "react-native";
import { Row } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** A shift report on screen, from the same rows as the printed one. */
export function ReportView({
  report,
  context,
}: {
  report: ShiftReport;
  context: ShiftReportContext;
}) {
  const styles = useStyles();
  return (
    <View style={styles.paper} testID={`report-${report.kind}`}>
      {shiftReportRows(report, context).map((row, index) => {
        const key = `${index}`;
        if (row.kind === "row")
          return <Row key={key} label={row.left} value={row.right} strong={row.strong} />;
        if (row.kind === "rule") return <View key={key} style={styles.rule} />;
        return (
          <Text key={key} style={styles[row.kind]}>
            {row.text}
          </Text>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  paper: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.xs,
  },
  title: { fontSize: font.title, fontWeight: "700", textAlign: "center", color: c.text },
  text: { fontSize: font.body, textAlign: "center", color: c.text },
  heading: {
    fontSize: font.small,
    fontWeight: "700",
    color: c.textMuted,
    marginTop: space.xs,
    letterSpacing: 0.5,
  },
  rule: { height: 1, backgroundColor: c.border, marginVertical: space.sm },
}));
