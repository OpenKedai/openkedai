import {
  type Area,
  archive,
  type DiningTable,
  saveArea,
  saveTable,
  schema,
  TableNameTakenError,
} from "@openkedai/db";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { scopeOf } from "../pos/context";
import { Stepper } from "../register/Stepper";
import { useReadyPos } from "../state/pos-provider";
import { Button, Chip, Field, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { Item, Section } from "./MenuPanel";

type Editing =
  | { kind: "area"; area: Area | null }
  | { kind: "table"; table: DiningTable | null }
  | null;

/**
 * The floor plan's areas and tables (ADR 0025). Saved on this device and, with a hub, sent
 * to it like menu changes; the back office edits the same rows.
 */
export function TablesPanel() {
  const shared = useShared();
  const { t, floor, reloadCatalog } = useReadyPos();
  const [editing, setEditing] = useState<Editing>(null);
  if (!floor) return null;
  const areaName = new Map(floor.areas.map((area) => [area.id, area.name]));
  const done = async () => {
    setEditing(null);
    await reloadCatalog();
  };

  return (
    <View style={styles.panel}>
      <Text style={shared.subtitle}>{t("tables.intro")}</Text>
      <Section
        title={t("tables.areas")}
        action={t("tables.addArea")}
        onAdd={() => setEditing({ kind: "area", area: null })}
        empty={t("tables.areasEmpty")}
      >
        {floor.areas.map((area) => (
          <Item
            key={area.id}
            title={area.name}
            onPress={() => setEditing({ kind: "area", area })}
          />
        ))}
      </Section>
      <Section
        title={t("tables.title")}
        action={t("tables.addTable")}
        onAdd={() => setEditing({ kind: "table", table: null })}
        empty={t("tables.tablesEmpty")}
      >
        {floor.tables.map((table) => (
          <Item
            key={table.id}
            title={table.name}
            detail={`${areaName.get(table.areaId ?? "") ?? t("tables.noArea")} · ${t("tables.seats", { count: table.seats })}`}
            onPress={() => setEditing({ kind: "table", table })}
          />
        ))}
      </Section>
      {editing?.kind === "area" ? (
        <AreaForm area={editing.area} onDone={done} onCancel={() => setEditing(null)} />
      ) : null}
      {editing?.kind === "table" ? (
        <TableForm table={editing.table} onDone={done} onCancel={() => setEditing(null)} />
      ) : null}
    </View>
  );
}

function AreaForm({
  area,
  onDone,
  onCancel,
}: {
  area: Area | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const shared = useShared();
  const { t, ctx, floor } = useReadyPos();
  const [name, setName] = useState(area?.name ?? "");
  const inUse = area ? (floor?.tables.some((table) => table.areaId === area.id) ?? false) : false;
  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{area ? area.name : t("tables.addArea")}</Text>
      <Field
        label={t("settings.name")}
        value={name}
        onChangeText={setName}
        autoFocus
        returnKeyType="done"
        testID="area-name"
      />
      {inUse ? <Text style={shared.subtitle}>{t("tables.areaInUse")}</Text> : null}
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
            await saveArea(ctx.db, scopeOf(ctx), {
              ...(area && { id: area.id }),
              name: name.trim(),
              sortOrder: area?.sortOrder ?? floor?.areas.length ?? 0,
            });
            onDone();
          }}
          style={styles.action}
          testID="area-save"
        />
      </View>
      {area ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          disabled={inUse}
          onPress={async () => {
            await archive(ctx.db, scopeOf(ctx), schema.areas, [area.id]);
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

function TableForm({
  table,
  onDone,
  onCancel,
}: {
  table: DiningTable | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const shared = useShared();
  const { t, ctx, floor } = useReadyPos();
  const [name, setName] = useState(table?.name ?? "");
  const [areaId, setAreaId] = useState<string | null>(table?.areaId ?? floor?.areas[0]?.id ?? null);
  const [seats, setSeats] = useState(table?.seats ?? 4);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>
        {table ? t("register.table", { number: table.name }) : t("tables.addTable")}
      </Text>
      <Field
        label={t("tables.name")}
        value={name}
        onChangeText={setName}
        maxLength={20}
        autoFocus
        returnKeyType="done"
        error={error}
        testID="table-name"
      />
      <Text style={shared.label}>{t("tables.area")}</Text>
      <SheetScrollView horizontal contentContainerStyle={styles.chips}>
        <Chip
          label={t("tables.noArea")}
          selected={areaId === null}
          onPress={() => setAreaId(null)}
        />
        {(floor?.areas ?? []).map((area) => (
          <Chip
            key={area.id}
            label={area.name}
            selected={areaId === area.id}
            onPress={() => setAreaId(area.id)}
          />
        ))}
      </SheetScrollView>
      <Text style={shared.label}>{t("tables.seatsLabel")}</Text>
      <Stepper value={seats} min={1} max={99} onChange={setSeats} />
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
              await saveTable(ctx.db, scopeOf(ctx), {
                ...(table && { id: table.id }),
                areaId,
                name: name.trim(),
                seats,
                sortOrder: table?.sortOrder ?? floor?.tables.length ?? 0,
              });
              onDone();
            } catch (caught) {
              if (caught instanceof TableNameTakenError) {
                setError(t("tables.nameTaken", { name: name.trim() }));
              } else throw caught;
            }
          }}
          style={styles.action}
          testID="table-save"
        />
      </View>
      {table ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          onPress={async () => {
            await archive(ctx.db, scopeOf(ctx), schema.diningTables, [table.id]);
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.xl },
  chips: { gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
