import { formatRate, parseRate } from "@openkedai/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ApiError, get, patch } from "../lib/api";
import { t } from "../lib/i18n";
import { useSession } from "../lib/session";
import { Button, Checkbox, Field, Select, TextArea, TextInput } from "../ui/controls";
import { Card, ErrorNotice, Loading, Notice, Page } from "../ui/layout";
import { SaveBar, useDraft } from "../ui/SaveBar";
import {
  CHANNELS,
  EDITABLE,
  type Outlet,
  type OutletData,
  PRICED_CHANNELS,
  type Pricing,
} from "./settings/outlet";
import { ReceiptLanguages } from "./settings/ReceiptLanguages";
import { RegisterSettings } from "./settings/RegisterSettings";
import { ScaleLabels, scaleProblemText } from "./settings/ScaleLabels";
import { StockSettings } from "./settings/StockSettings";

const MAX_QR_BYTES = 500_000;

/** Outlet settings every device sells with: SST, prices, service charge, cash rounding, receipt. */
export function Settings() {
  const session = useSession();
  const query = useQuery({
    queryKey: ["outlet"],
    queryFn: () => get<OutletData>("/api/admin/outlet"),
  });
  // The form as typed: the outlet, plus the SST tick, rate and rounding as their fields show them.
  const loaded = useMemo(() => {
    const outlet = query.data?.outlet;
    if (!outlet) return undefined;
    return {
      outlet: Object.fromEntries(EDITABLE.map((key) => [key, outlet[key]])) as Outlet,
      sst: outlet.taxRegistrationNumber !== null,
      rate: formatRate(outlet.serviceChargeBasisPoints).replace("%", ""),
      rounding: outlet.cashRoundingIncrement === null ? "" : String(outlet.cashRoundingIncrement),
    };
  }, [query.data]);
  const draft = useDraft(loaded);
  const [problem, setProblem] = useState<string>();
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: (outlet: Partial<Outlet>) => patch<OutletData>("/api/admin/outlet", outlet),
    onSuccess: (data) => {
      queryClient.setQueryData(["outlet"], (old: OutletData | undefined) => ({ ...old, ...data }));
      void queryClient.invalidateQueries({ queryKey: ["session"] });
    },
  });

  if (!draft.draft) {
    return (
      <Page title={t("office.settings.title")}>
        <ErrorNotice error={query.error} />
        {query.isLoading && <Loading />}
      </Page>
    );
  }
  const { outlet: form, sst, rate, rounding } = draft.draft;
  const edit = (changes: Partial<typeof draft.draft>) => {
    if (draft.draft) draft.change({ ...draft.draft, ...changes });
  };
  const set = <K extends keyof Outlet>(key: K, value: Outlet[K]) =>
    edit({ outlet: { ...form, [key]: value } });
  const setSst = (on: boolean) => edit({ sst: on });
  const setRate = (value: string) => edit({ rate: value });
  const setRounding = (value: string) => edit({ rounding: value });
  const submit = () => {
    setProblem(undefined);
    const basisPoints = parseRate(rate);
    if (basisPoints === null) return setProblem(t("office.settings.serviceChargeRate"));
    if (sst && !form.taxRegistrationNumber?.trim()) return setProblem(t("office.setup.error.sst"));
    const increment = rounding.trim() === "" ? null : Number.parseInt(rounding, 10);
    if (increment !== null && !(increment >= 1 && increment <= 100))
      return setProblem(t("office.settings.rounding"));
    const scaleProblem = scaleProblemText(form.scaleBarcodes);
    if (scaleProblem) return setProblem(scaleProblem);
    const sent = draft.draft;
    save.mutate(
      {
        ...form,
        taxRegistrationNumber: sst ? (form.taxRegistrationNumber ?? "").trim() : null,
        serviceChargeBasisPoints: basisPoints,
        cashRoundingIncrement: increment,
      },
      // What was sent is now saved, even if more was typed while it went.
      { onSuccess: () => draft.markSaved(sent) },
    );
  };
  const readQr = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_QR_BYTES) return setProblem(t("office.settings.duitNowHint"));
    const reader = new FileReader();
    reader.onload = () => set("duitNowQr", String(reader.result));
    reader.readAsDataURL(file);
  };

  return (
    <Page title={t("office.settings.title")}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Card title={t("office.settings.shop")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("office.setup.shopName")}>
              {(id) => (
                <TextInput
                  id={id}
                  required
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.settings.code")} hint={t("office.settings.codeHint")}>
              {(id) => (
                <TextInput
                  id={id}
                  required
                  pattern="[A-Z0-9]{1,6}"
                  value={form.code}
                  onChange={(e) => set("code", e.target.value.toUpperCase())}
                />
              )}
            </Field>
            <Field label={t("office.setup.address")}>
              {(id) => (
                <TextArea
                  id={id}
                  value={form.address}
                  onChange={(e) => set("address", e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.setup.phone")}>
              {(id) => (
                <TextInput
                  id={id}
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                />
              )}
            </Field>
          </div>
        </Card>
        <RegisterSettings
          value={form}
          onChange={(changes) => edit({ outlet: { ...form, ...changes } })}
        />
        <StockSettings
          value={form}
          owner={session.staff.role === "owner"}
          onChange={(changes) => edit({ outlet: { ...form, ...changes } })}
        />
        <ScaleLabels
          rules={form.scaleBarcodes}
          dirty={draft.dirty}
          onChange={(rules) => set("scaleBarcodes", rules)}
        />
        <Card title={t("office.settings.tax")}>
          <div className="space-y-4">
            <Checkbox label={t("office.setup.sst")} checked={sst} onChange={setSst} />
            {sst && (
              <Field label={t("office.setup.sstNumber")}>
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.taxRegistrationNumber ?? ""}
                    onChange={(e) => set("taxRegistrationNumber", e.target.value)}
                  />
                )}
              </Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("office.setup.pricing")}>
                {(id) => (
                  <Select
                    id={id}
                    value={form.pricing}
                    onChange={(e) => set("pricing", e.target.value as Pricing)}
                  >
                    <option value="exclusive">{t("office.setup.pricing.exclusive")}</option>
                    <option value="inclusive">{t("office.setup.pricing.inclusive")}</option>
                  </Select>
                )}
              </Field>
              {PRICED_CHANNELS.map((channel) => (
                <Field
                  key={channel}
                  label={t("office.settings.pricing.channel", {
                    channel: t(`office.channel.${channel}`),
                  })}
                >
                  {(id) => (
                    <Select
                      id={id}
                      value={form.channelPricing[channel] ?? ""}
                      onChange={(e) => {
                        const { [channel]: _, ...rest } = form.channelPricing;
                        set(
                          "channelPricing",
                          e.target.value ? { ...rest, [channel]: e.target.value as Pricing } : rest,
                        );
                      }}
                    >
                      <option value="">{t("office.settings.pricing.same")}</option>
                      <option value="exclusive">{t("office.setup.pricing.exclusive")}</option>
                      <option value="inclusive">{t("office.setup.pricing.inclusive")}</option>
                    </Select>
                  )}
                </Field>
              ))}
            </div>
          </div>
        </Card>
        <Card title={t("office.settings.serviceCharge")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("office.settings.serviceChargeRate")}>
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.settings.serviceChargeBase")}>
              {(id) => (
                <Select
                  id={id}
                  value={form.serviceChargeBase}
                  onChange={(e) =>
                    set("serviceChargeBase", e.target.value as Outlet["serviceChargeBase"])
                  }
                >
                  <option value="before_tax">{t("office.settings.base.before_tax")}</option>
                  <option value="after_tax">{t("office.settings.base.after_tax")}</option>
                </Select>
              )}
            </Field>
            <fieldset>
              <legend className="mb-1 text-sm font-medium">
                {t("office.settings.serviceChargeChannels")}
              </legend>
              {CHANNELS.map((channel) => (
                <Checkbox
                  key={channel}
                  label={t(`office.channel.${channel}`)}
                  checked={form.serviceChargeChannels.includes(channel)}
                  onChange={(on) =>
                    set(
                      "serviceChargeChannels",
                      on
                        ? [...form.serviceChargeChannels, channel]
                        : form.serviceChargeChannels.filter((c) => c !== channel),
                    )
                  }
                />
              ))}
            </fieldset>
          </div>
        </Card>
        <Card title={t("office.settings.cash")}>
          <div className="space-y-4">
            <Field
              label={t("office.settings.rounding")}
              hint={t("office.settings.roundingDefault", {
                sen: query.data?.defaults.cashRoundingIncrement ?? 5,
              })}
            >
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="numeric"
                  placeholder={String(query.data?.defaults.cashRoundingIncrement ?? 5)}
                  value={rounding}
                  onChange={(e) => setRounding(e.target.value.replace(/\D/g, ""))}
                  className="max-w-32"
                />
              )}
            </Field>
            <Checkbox
              label={t("office.settings.blindClose")}
              checked={form.shiftBlindClose}
              onChange={(on) => set("shiftBlindClose", on)}
            />
          </div>
        </Card>
        <Card title={t("office.settings.receipt")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("office.settings.header")}>
              {(id) => (
                <TextArea
                  id={id}
                  value={form.receiptHeader}
                  onChange={(e) => set("receiptHeader", e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.settings.footer")}>
              {(id) => (
                <TextArea
                  id={id}
                  value={form.receiptFooter}
                  onChange={(e) => set("receiptFooter", e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="mt-4">
            <ReceiptLanguages
              value={form}
              onChange={(changes) => edit({ outlet: { ...form, ...changes } })}
            />
          </div>
        </Card>
        <Card title={t("office.settings.duitNow")}>
          <p className="mb-3 text-sm text-muted">{t("office.settings.duitNowHint")}</p>
          <div className="flex flex-wrap items-center gap-4">
            {form.duitNowQr && (
              <img
                src={form.duitNowQr}
                alt={t("office.settings.duitNow")}
                className="size-32 rounded-lg object-contain ring-1 ring-border"
              />
            )}
            {/* The browser's own file button looks out of place: a styled label opens it. */}
            <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-raised px-4 text-sm font-medium text-ink ring-1 ring-control hover:bg-hover focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
              {t("office.settings.duitNowChoose")}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => readQr(e.target.files?.[0])}
                className="sr-only"
              />
            </label>
            {form.duitNowQr && (
              <Button variant="dangerGhost" onClick={() => set("duitNowQr", null)}>
                {t("office.settings.duitNowRemove")}
              </Button>
            )}
          </div>
        </Card>
        {/* A picture too big to use, with nothing else changed (the bar shows problems otherwise). */}
        {problem && !draft.dirty && <Notice tone="error">{problem}</Notice>}
        <SaveBar
          dirty={draft.dirty}
          justSaved={draft.justSaved}
          pending={save.isPending}
          problem={problem ?? (save.error ? saveErrorText(save.error) : undefined)}
          onDiscard={() => {
            setProblem(undefined);
            save.reset();
            draft.discard();
          }}
        />
      </form>
    </Page>
  );
}

/** The hub's refusal in words: a scale rule problem is a code the page words itself. */
function saveErrorText(error: Error): string {
  const problem = error instanceof ApiError ? error.details.problem : undefined;
  if (typeof problem === "string" && problem in SCALE_PROBLEMS) {
    return t("office.scale.error.title", {
      problem: t(`office.scale.error.${problem as keyof typeof SCALE_PROBLEMS}`),
    });
  }
  return t("office.error", { message: error.message });
}

const SCALE_PROBLEMS = {
  prefix: true,
  embedded: true,
  layout: true,
  decimals: true,
  duplicatePrefix: true,
} as const;
