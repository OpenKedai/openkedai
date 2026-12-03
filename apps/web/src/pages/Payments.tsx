import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { del } from "../lib/api";
import { t } from "../lib/i18n";
import { type TenderType, tendersQuery } from "../lib/payments";
import { Button, RowButton } from "../ui/controls";
import { Card, Cell, ErrorNotice, Loading, Notice, Page, Table } from "../ui/layout";
import { TenderForm } from "./payments/TenderForm";

/** The owner's payment types (M12), and where integrated payments are set up (ADR 0027). */
export function Payments() {
  const query = useQuery(tendersQuery);
  const [editing, setEditing] = useState<{ tender?: TenderType } | null>(null);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => del(`/api/admin/tenders/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tendersQuery.queryKey }),
  });
  const confirmRemove = (tender: TenderType) => {
    setEditing(null);
    if (window.confirm(t("office.confirm.delete", { name: tender.name }))) {
      remove.mutate(tender.id);
    }
  };
  const tenders = query.data?.tenders;

  return (
    <Page
      title={t("office.payments.title")}
      actions={
        <Button variant="primary" onClick={() => setEditing({})}>
          {t("office.payments.add")}
        </Button>
      }
    >
      <p className="text-sm text-quiet">{t("office.payments.hint")}</p>
      <ErrorNotice error={query.error ?? remove.error} />
      {!tenders ? (
        query.isLoading && <Loading />
      ) : tenders.length === 0 ? (
        <Notice>{t("office.payments.empty")}</Notice>
      ) : (
        <Card>
          <Table
            head={[
              t("office.payments.name"),
              t("office.payments.method"),
              { label: "", wide: true },
            ]}
          >
            {tenders.map((tender) => (
              <tr key={tender.id} data-testid="tender-row">
                <Cell>
                  <RowButton onClick={() => setEditing({ tender })}>{tender.name}</RowButton>
                  <div className="text-xs text-quiet">
                    {t("office.payments.asks", {
                      reference: t(`office.payments.ask.${tender.reference}`),
                      last4: t(`office.payments.ask.${tender.last4}`),
                    })}
                  </div>
                </Cell>
                <Cell>{t(`payment.${tender.method}`)}</Cell>
                <Cell wide className="whitespace-nowrap text-right">
                  <Button variant="ghost" onClick={() => setEditing({ tender })}>
                    {t("office.edit")}
                  </Button>
                  <Button variant="dangerGhost" onClick={() => confirmRemove(tender)}>
                    {t("office.delete")}
                  </Button>
                </Cell>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <Card title={t("office.payments.integratedTitle")}>
        <p className="text-sm text-ink-soft">{t("office.payments.integratedSteps")}</p>
        <div className="mt-3">
          <Link to="/plugins" className="text-sm font-medium text-primary">
            {t("office.payments.plugins")}
          </Link>
        </div>
      </Card>
      {editing && (
        <TenderForm
          tender={editing.tender}
          onClose={() => setEditing(null)}
          onDelete={editing.tender && (() => confirmRemove(editing.tender as TenderType))}
        />
      )}
    </Page>
  );
}
