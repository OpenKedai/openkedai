import { View } from "react-native";
import { Button } from "../ui/components";
import { FadeIn } from "../ui/motion";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** Something the register should know about now, shown under the top bar until it's sorted. */
export type StatusNotice = {
  key: string;
  /** `warning` needs doing before selling or paying; `problem` is something broken. */
  tone: "info" | "warning" | "problem";
  text: string;
  /** A button that sorts it out, or else the whole row opens where it can be sorted. */
  action?: { label: string; onPress: () => void; testID?: string };
  onPress?: () => void;
  testID?: string;
};

const useTones = makeStyles((c) => ({
  info: { backgroundColor: c.surfaceMuted },
  warning: { backgroundColor: c.primarySoft },
  problem: { backgroundColor: c.dangerSoft },
}));

/** The register's warnings, each a thin row, so the top bar keeps only the way to other screens. */
export function StatusStrip({ notices }: { notices: StatusNotice[] }) {
  const styles = useStyles();
  const tones = useTones();
  if (notices.length === 0) return null;
  return (
    <View>
      {notices.map((notice) => {
        const content = (
          <>
            <Text style={[styles.text, notice.tone === "problem" && styles.problem]}>
              {notice.text}
            </Text>
            {notice.action ? (
              <Button
                label={notice.action.label}
                variant="secondary"
                size="small"
                onPress={notice.action.onPress}
                testID={notice.action.testID}
              />
            ) : notice.onPress ? (
              <Text style={styles.chevron}>›</Text>
            ) : null}
          </>
        );
        const style = [styles.row, tones[notice.tone]];
        // A warning that turns up while selling eases in rather than jolting the screen.
        const row =
          notice.onPress && !notice.action ? (
            <Tap
              accessibilityRole="button"
              onPress={notice.onPress}
              style={style}
              testID={notice.testID}
            >
              {content}
            </Tap>
          ) : (
            <View style={style} testID={notice.testID}>
              {content}
            </View>
          );
        return (
          <FadeIn key={notice.key} rise={-6}>
            {row}
          </FadeIn>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  text: { flex: 1, fontSize: font.body, color: c.text },
  problem: { color: c.danger, fontWeight: "600" },
  chevron: { fontSize: font.title, color: c.textMuted },
}));
