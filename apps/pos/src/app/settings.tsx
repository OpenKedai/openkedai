import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { hubHas } from "../pos/hub-features";
import { DisplayPanel } from "../settings/DisplayPanel";
import { HubPanel } from "../settings/HubPanel";
import { MenuPanel } from "../settings/MenuPanel";
import { OutletPanel } from "../settings/OutletPanel";
import { PaymentTypesPanel } from "../settings/PaymentTypesPanel";
import { PrintersPanel } from "../settings/PrintersPanel";
import { ScaleLabelSettings } from "../settings/ScaleLabelSettings";
import { ScannerSettings } from "../settings/ScannerSettings";
import { ShiftsPanel } from "../settings/ShiftsPanel";
import { StaffPanel } from "../settings/StaffPanel";
import { TablesPanel } from "../settings/TablesPanel";
import { usePos } from "../state/pos-provider";
import { Button, Chip, PageScrollView, Screen, Segmented, useShared } from "../ui/components";
import { LanguagePicker } from "../ui/LanguagePicker";
import { ThemePicker } from "../ui/ThemePicker";
import { Text } from "../ui/text";
import { font, space, WIDE_BREAKPOINT } from "../ui/theme";

type Section =
  | "outlet"
  | "menu"
  | "tables"
  | "payments"
  | "staff"
  | "printers"
  | "scanner"
  | "shifts"
  | "hub"
  | "display"
  | "language";

export default function SettingsRoute() {
  const shared = useShared();
  const pos = usePos();
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: Section }>();
  const [chosen, setSection] = useState<Section>(params.section ?? "outlet");
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  const { t } = pos;
  // Cashiers can look after printers (retry a failed ticket) but not change the shop.
  const sections: Section[] =
    pos.staff.role === "cashier"
      ? ["printers", "scanner", "hub", "language"]
      : [
          "outlet",
          "menu",
          "tables",
          "payments",
          "staff",
          "printers",
          "scanner",
          "shifts",
          "hub",
          // A customer display needs a hub that has it (ADR 0041); without a hub, it says so.
          ...(!pos.hub || hubHas(pos.hub, "customer-display") ? (["display"] as const) : []),
          "language",
        ];
  const section = sections.includes(chosen) ? chosen : "printers";

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("settings.title")}</Text>
        <Button label={t("settings.back")} variant="ghost" onPress={() => router.back()} />
      </View>
      <PageScrollView
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {sections.length > 1 && wide ? (
          <Segmented
            options={sections.map((value) => ({ value, label: t(`settings.${value}`) }))}
            value={section}
            onChange={setSection}
            fit="labels"
          />
        ) : null}
        {sections.length > 1 && !wide ? (
          // Too many sections for one row on a phone: scroll them sideways instead of shrinking.
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}
            testID="settings-sections"
          >
            {sections.map((value) => (
              <Chip
                key={value}
                label={t(`settings.${value}`)}
                selected={value === section}
                onPress={() => setSection(value)}
              />
            ))}
          </ScrollView>
        ) : null}
        {section === "outlet" ? <OutletPanel /> : null}
        {section === "menu" ? <MenuPanel /> : null}
        {section === "tables" ? <TablesPanel /> : null}
        {section === "payments" ? <PaymentTypesPanel /> : null}
        {section === "staff" ? <StaffPanel /> : null}
        {section === "printers" ? <PrintersPanel /> : null}
        {section === "display" ? <DisplayPanel /> : null}
        {section === "scanner" ? <ScannerSettings /> : null}
        {section === "scanner" && pos.staff.role !== "cashier" ? <ScaleLabelSettings /> : null}
        {section === "shifts" ? <ShiftsPanel /> : null}
        {section === "hub" ? <HubPanel /> : null}
        {section === "language" ? (
          <View style={styles.language}>
            <Text style={shared.muted}>{t("settings.language.intro")}</Text>
            <LanguagePicker />
            <Text style={[shared.title, styles.theme]}>{t("theme.label")}</Text>
            <Text style={shared.muted}>{t("theme.hintDevice")}</Text>
            <ThemePicker />
          </View>
        ) : null}
      </PageScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  language: { gap: space.md, alignItems: "flex-start" },
  theme: { marginTop: space.lg, fontSize: font.large },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
    paddingBottom: 0,
  },
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 720, alignSelf: "center" },
  tabs: { gap: space.sm },
});
