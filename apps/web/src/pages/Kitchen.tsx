import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { del } from "../lib/api";
import { t } from "../lib/i18n";
import { type Station, stationsQuery } from "../lib/kitchen";
import { menuQuery } from "../lib/menu";
import { Button, RowButton } from "../ui/controls";
import { Card, Cell, ErrorNotice, Loading, Notice, Page, Table, WithCode } from "../ui/layout";
import { StationForm } from "./kitchen/StationForm";

/** Kitchen display stations (ADR 0026), and how to set up a screen. */
export function Kitchen() {
  const query = useQuery(stationsQuery);
  const menu = useQuery(menuQuery);
  const [editing, setEditing] = useState<{ station?: Station } | null>(null);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => del(`/api/admin/stations/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: stationsQuery.queryKey }),
  });
  const confirmRemove = (station: Station) => {
    setEditing(null);
    if (window.confirm(t("office.confirm.delete", { name: station.name }))) {
      remove.mutate(station.id);
    }
  };
  const categoryNames = new Map(menu.data?.categories.map((c) => [c.id, c.name]));
  const stations = query.data?.stations;
  const url = `${window.location.origin}/kds`;

  return (
    <Page
      title={t("office.kitchen.title")}
      actions={
        <Button variant="primary" onClick={() => setEditing({})} disabled={!menu.data}>
          {t("office.kitchen.add")}
        </Button>
      }
    >
      <p className="text-sm text-quiet">{t("office.kitchen.hint")}</p>
      <ErrorNotice error={query.error ?? menu.error ?? remove.error} />
      {!stations ? (
        query.isLoading && <Loading />
      ) : stations.length === 0 ? (
        <Notice>{t("office.kitchen.empty")}</Notice>
      ) : (
        <Card>
          <Table
            head={[
              t("office.kitchen.name"),
              t("office.kitchen.categories"),
              { label: "", wide: true },
            ]}
          >
            {stations.map((station) => (
              <tr key={station.id}>
                <Cell>
                  <RowButton onClick={() => setEditing({ station })}>{station.name}</RowButton>
                  <div className="text-xs text-quiet">
                    {t("office.kitchen.times", {
                      warn: station.warnMinutes,
                      late: station.lateMinutes,
                    })}
                    {station.clearWhenPaid && ` · ${t("office.kitchen.clearsWhenPaid")}`}
                  </div>
                </Cell>
                <Cell>
                  {station.categoryIds.length === 0
                    ? t("office.kitchen.everything")
                    : station.categoryIds.map((id) => categoryNames.get(id) ?? "?").join(", ")}
                </Cell>
                <Cell wide className="whitespace-nowrap text-right">
                  <Button variant="ghost" onClick={() => setEditing({ station })}>
                    {t("office.edit")}
                  </Button>
                  <Button variant="dangerGhost" onClick={() => confirmRemove(station)}>
                    {t("office.delete")}
                  </Button>
                </Cell>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <Card title={t("office.kitchen.screenTitle")}>
        <p className="text-sm text-ink-soft">
          <WithCode text={t("office.kitchen.screenSteps", { url })} code={url} />
        </p>
        <div className="mt-3">
          <Link to="/devices" search={{ pair: true }} className="text-sm font-medium text-primary">
            {t("office.kitchen.pair")}
          </Link>
        </div>
      </Card>
      {editing && menu.data && (
        <StationForm
          station={editing.station}
          categories={menu.data.categories}
          onClose={() => setEditing(null)}
          onDelete={editing.station && (() => confirmRemove(editing.station as Station))}
        />
      )}
    </Page>
  );
}
