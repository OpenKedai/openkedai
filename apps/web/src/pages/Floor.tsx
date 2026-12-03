import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { del } from "../lib/api";
import { type Area, type DiningTable, floorQuery } from "../lib/floor";
import { t } from "../lib/i18n";
import { Button, RowButton } from "../ui/controls";
import { Card, Cell, ErrorNotice, Loading, Notice, Page, Table } from "../ui/layout";
import { AreaForm, TableForm } from "./floor/FloorForms";

type Editing =
  | { kind: "area"; area?: Area }
  | { kind: "table"; table?: DiningTable; areaId: string | null }
  | null;

/** The floor plan (ADR 0025): areas, and the tables in them that the POS shows. */
export function Floor() {
  const query = useQuery(floorQuery);
  const [editing, setEditing] = useState<Editing>(null);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: ({ path, id }: { path: "areas" | "tables"; id: string }) =>
      del(`/api/admin/${path}/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: floorQuery.queryKey }),
  });
  const confirmRemove = (path: "areas" | "tables", id: string, name: string) => {
    setEditing(null);
    if (window.confirm(t("office.confirm.delete", { name }))) remove.mutate({ path, id });
  };

  const data = query.data;
  const loose = data?.tables.filter((table) => table.areaId === null) ?? [];
  const empty = data && data.areas.length === 0 && data.tables.length === 0;

  return (
    <Page
      title={t("office.floor.title")}
      actions={
        <>
          <Button onClick={() => setEditing({ kind: "area" })} disabled={!data}>
            {t("office.floor.addArea")}
          </Button>
          <Button
            variant="primary"
            onClick={() => setEditing({ kind: "table", areaId: data?.areas[0]?.id ?? null })}
            disabled={!data}
          >
            {t("office.floor.addTable")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-quiet">{t("office.floor.hint")}</p>
      <ErrorNotice error={query.error ?? remove.error} />
      {!data ? (
        query.isLoading && <Loading />
      ) : empty ? (
        <Notice>{t("office.floor.empty")}</Notice>
      ) : (
        <>
          {data.areas.map((area) => (
            <Card
              key={area.id}
              title={area.name}
              actions={
                <div className="flex flex-wrap gap-1">
                  <Button
                    variant="ghost"
                    onClick={() => setEditing({ kind: "table", areaId: area.id })}
                  >
                    {t("office.floor.addTable")}
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing({ kind: "area", area })}>
                    {t("office.floor.renameArea")}
                  </Button>
                  <Button
                    variant="dangerGhost"
                    onClick={() => confirmRemove("areas", area.id, area.name)}
                  >
                    {t("office.delete")}
                  </Button>
                </div>
              }
            >
              <Tables
                tables={data.tables.filter((table) => table.areaId === area.id)}
                onEdit={(table) => setEditing({ kind: "table", table, areaId: table.areaId })}
                onDelete={(table) => confirmRemove("tables", table.id, table.name)}
              />
            </Card>
          ))}
          {loose.length > 0 && (
            <Card title={t("office.floor.noArea")}>
              <Tables
                tables={loose}
                onEdit={(table) => setEditing({ kind: "table", table, areaId: null })}
                onDelete={(table) => confirmRemove("tables", table.id, table.name)}
              />
            </Card>
          )}
        </>
      )}
      {editing?.kind === "area" && (
        <AreaForm
          area={editing.area}
          onClose={() => setEditing(null)}
          onDelete={
            editing.area &&
            (() => {
              const { area } = editing as { area: Area };
              confirmRemove("areas", area.id, area.name);
            })
          }
        />
      )}
      {data && editing?.kind === "table" && (
        <TableForm
          data={data}
          table={editing.table}
          areaId={editing.areaId}
          onClose={() => setEditing(null)}
          onDelete={
            editing.table &&
            (() => {
              const { table } = editing as { table: DiningTable };
              confirmRemove("tables", table.id, table.name);
            })
          }
        />
      )}
    </Page>
  );
}

function Tables({
  tables,
  onEdit,
  onDelete,
}: {
  tables: DiningTable[];
  onEdit: (table: DiningTable) => void;
  onDelete: (table: DiningTable) => void;
}) {
  if (tables.length === 0) {
    return <p className="text-sm text-quiet">{t("office.floor.areaEmpty")}</p>;
  }
  return (
    <Table
      head={[
        t("office.floor.tableName"),
        { label: t("office.floor.seats"), numeric: true },
        { label: "", wide: true },
      ]}
    >
      {tables.map((table) => (
        <tr key={table.id}>
          <Cell>
            <RowButton onClick={() => onEdit(table)}>{table.name}</RowButton>
          </Cell>
          <Cell numeric>{table.seats}</Cell>
          <Cell wide className="whitespace-nowrap text-right">
            <Button variant="ghost" onClick={() => onEdit(table)}>
              {t("office.edit")}
            </Button>
            <Button variant="dangerGhost" onClick={() => onDelete(table)}>
              {t("office.delete")}
            </Button>
          </Cell>
        </tr>
      ))}
    </Table>
  );
}
