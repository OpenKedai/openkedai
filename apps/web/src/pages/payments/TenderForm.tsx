import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import { type Ask, type TenderType, tendersQuery } from "../../lib/payments";
import { Field, FormButtons, Select, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice } from "../../ui/layout";

const METHODS = ["card", "qr", "ewallet", "other"] as const;
const ASKS = ["none", "optional", "required"] as const;

export function TenderForm({
  tender,
  onClose,
  onDelete,
}: {
  tender: TenderType | undefined;
  onClose: () => void;
  onDelete?: (() => void) | undefined;
}) {
  const [name, setName] = useState(tender?.name ?? "");
  const [method, setMethod] = useState<TenderType["method"]>(tender?.method ?? "card");
  const [reference, setReference] = useState<Ask>(tender?.reference ?? "none");
  const [last4, setLast4] = useState<Ask>(tender?.last4 ?? "none");
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      post("/api/admin/tenders", {
        ...(tender && { id: tender.id, sortOrder: tender.sortOrder }),
        name,
        method,
        reference,
        last4,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: tendersQuery.queryKey });
      onClose();
    },
  });
  const ask = (value: Ask, set: (value: Ask) => void) => (id: string) => (
    <Select id={id} value={value} onChange={(e) => set(e.target.value as Ask)}>
      {ASKS.map((option) => (
        <option key={option} value={option}>
          {t(`office.payments.ask.${option}`)}
        </option>
      ))}
    </Select>
  );

  return (
    <Dialog title={tender ? tender.name : t("office.payments.add")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.payments.name")} hint={t("office.payments.nameHint")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("office.payments.method")}>
          {(id) => (
            <Select
              id={id}
              value={method}
              onChange={(e) => setMethod(e.target.value as TenderType["method"])}
            >
              {METHODS.map((option) => (
                <option key={option} value={option}>
                  {t(`payment.${option}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("office.payments.reference")}>{ask(reference, setReference)}</Field>
          <Field label={t("office.payments.last4")}>{ask(last4, setLast4)}</Field>
        </div>
        <ErrorNotice error={save.error} />
        <FormButtons pending={save.isPending} onCancel={onClose} onDelete={onDelete} />
      </form>
    </Dialog>
  );
}
