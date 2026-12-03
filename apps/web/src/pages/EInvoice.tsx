import type { BusinessProfile } from "@openkedai/core";
import {
  checkBusinessProfile,
  emptyBusinessProfile,
  MYINVOIS_ID_TYPES,
  MYINVOIS_TAX_TYPES,
  malaysia,
  msicActivity,
  myInvois,
  type ProfileProblem,
  taxTypeFor,
} from "@openkedai/country-my";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { get, put } from "../lib/api";
import { t, taxName } from "../lib/i18n";
import { useSession } from "../lib/session";
import { Field, Select, TextInput } from "../ui/controls";
import { Card, ErrorNotice, Loading, Notice, Page } from "../ui/layout";
import { SaveBar, useDraft } from "../ui/SaveBar";
import { Sending } from "./einvoice/Sending";

type BusinessData = {
  profile: BusinessProfile | null;
  phone: string;
  taxRegistrationNumber: string | null;
  problems: ProfileProblem[] | null;
};
const queryKey = ["business"];

/**
 * The business details a MyInvois e-invoice names as the supplier. Saved only when MyInvois
 * would accept them; the hub checks again.
 */
export function EInvoice() {
  const query = useQuery({ queryKey, queryFn: () => get<BusinessData>("/api/admin/business") });
  const owner = useSession().staff.role === "owner";
  const loaded = useMemo(
    () => query.data && (query.data.profile ?? emptyBusinessProfile()),
    [query.data],
  );
  const draft = useDraft(loaded);
  // Once the owner has tried to save, problems show (and clear) as they type.
  const [checking, setChecking] = useState(false);
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: (profile: BusinessProfile) => put<BusinessData>("/api/admin/business", profile),
    onSuccess: (data) => queryClient.setQueryData(queryKey, data),
  });

  const data = query.data;
  const form = draft.draft;
  if (!form || !data) {
    return (
      <Page title={t("office.einvoice.title")}>
        <ErrorNotice error={query.error} />
        {query.isLoading && <Loading />}
      </Page>
    );
  }

  const set = <K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) =>
    draft.change({ ...form, [key]: value });
  const setAddress = (changes: Partial<BusinessProfile["address"]>) =>
    set("address", { ...form.address, ...changes });
  const setLine = (index: number, value: string) => {
    const lines = [...form.address.lines];
    lines[index] = value;
    setAddress({ lines });
  };
  const setActivityCode = (code: string) => {
    const known = msicActivity(code);
    draft.change({ ...form, activityCode: code, activity: known ?? form.activity });
  };
  const shown = checking ? checkBusinessProfile(form, data) : [];
  const errorFor = (field: ProfileProblem["field"]) => {
    const found = shown.find((problem) => problem.field === field);
    return found && t(`office.einvoice.problem.${found.problem}`);
  };
  // The phone and SST number may have changed in Shop settings since: the hub checks those.
  const blocking = shown.filter((problem) => problem.field !== "phone" && problem.field !== "sst");
  const submit = () => {
    setChecking(true);
    const problems = checkBusinessProfile(form, data);
    if (problems.every((problem) => problem.field === "phone" || problem.field === "sst")) {
      save.mutate(form, {
        onSuccess: (saved) => {
          setChecking(false);
          draft.markSaved(saved.profile ?? form);
        },
      });
    }
  };
  const outletProblems = (shown.length > 0 ? shown : (data.problems ?? [])).filter(
    (problem) => problem.field === "phone" || problem.field === "sst",
  );
  const lines = [0, 1, 2].map((index) => form.address.lines[index] ?? "");

  return (
    <Page title={t("office.einvoice.title")}>
      <p className="text-sm text-quiet">{t("office.einvoice.hint")}</p>
      {data.problems &&
        (data.problems.length === 0 ? (
          <Notice tone="success">{t("office.einvoice.ready")}</Notice>
        ) : (
          <Notice tone="error">{t("office.einvoice.notReady")}</Notice>
        ))}
      {!owner && <Notice>{t("office.einvoice.ownerOnly")}</Notice>}
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={!owner} className="space-y-4">
          <Card title={t("office.einvoice.business")}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("office.einvoice.legalName")}
                hint={t("office.einvoice.legalNameHint")}
                error={errorFor("legalName")}
              >
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.legalName}
                    onChange={(e) => set("legalName", e.target.value)}
                  />
                )}
              </Field>
              <Field
                label={t("office.einvoice.tin")}
                hint={t("office.einvoice.tinHint")}
                error={errorFor("tin")}
              >
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.tin}
                    onChange={(e) => set("tin", e.target.value.toUpperCase())}
                  />
                )}
              </Field>
              <Field label={t("office.einvoice.idType")}>
                {(id) => (
                  <Select
                    id={id}
                    value={form.idType}
                    onChange={(e) => set("idType", e.target.value)}
                  >
                    {MYINVOIS_ID_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {t(`office.einvoice.idType.${type}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t("office.einvoice.idNumber")} error={errorFor("idNumber")}>
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.idNumber}
                    onChange={(e) => set("idNumber", e.target.value)}
                  />
                )}
              </Field>
              <Field
                label={t("office.einvoice.activityCode")}
                hint={t("office.einvoice.activityCodeHint")}
                error={errorFor("activityCode")}
              >
                {(id) => (
                  <>
                    <TextInput
                      id={id}
                      inputMode="numeric"
                      maxLength={5}
                      list={`${id}-msic`}
                      value={form.activityCode}
                      onChange={(e) => setActivityCode(e.target.value.trim())}
                    />
                    <datalist id={`${id}-msic`}>
                      {myInvois.suggestedMsic.map((code) => (
                        <option key={code} value={code}>
                          {msicActivity(code)}
                        </option>
                      ))}
                    </datalist>
                  </>
                )}
              </Field>
              <Field label={t("office.einvoice.activity")} error={errorFor("activity")}>
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.activity}
                    onChange={(e) => set("activity", e.target.value)}
                  />
                )}
              </Field>
              <Field label={t("office.einvoice.email")} error={errorFor("email")}>
                {(id) => (
                  <TextInput
                    id={id}
                    type="email"
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                  />
                )}
              </Field>
            </div>
          </Card>

          <Card title={t("office.einvoice.address")}>
            <div className="grid gap-4 sm:grid-cols-2">
              {lines.map((line, index) => (
                <Field
                  // biome-ignore lint/suspicious/noArrayIndexKey: the three lines are fixed
                  key={index}
                  label={t("office.einvoice.addressLine", { n: index + 1 })}
                  error={index === 0 ? errorFor("addressLine") : undefined}
                >
                  {(id) => (
                    <TextInput
                      id={id}
                      value={line}
                      onChange={(e) => setLine(index, e.target.value)}
                    />
                  )}
                </Field>
              ))}
              <Field label={t("office.einvoice.city")} error={errorFor("city")}>
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.address.city}
                    onChange={(e) => setAddress({ city: e.target.value })}
                  />
                )}
              </Field>
              <Field label={t("office.einvoice.postcode")} error={errorFor("postcode")}>
                {(id) => (
                  <TextInput
                    id={id}
                    inputMode="numeric"
                    maxLength={5}
                    value={form.address.postcode}
                    onChange={(e) => setAddress({ postcode: e.target.value })}
                  />
                )}
              </Field>
              <Field label={t("office.einvoice.state")} error={errorFor("state")}>
                {(id) => (
                  <Select
                    id={id}
                    value={form.address.state}
                    onChange={(e) => setAddress({ state: e.target.value })}
                  >
                    <option value="">{t("office.einvoice.choose")}</option>
                    {myInvois.states.map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <div className="mt-4 space-y-2 text-sm text-muted">
              <p>
                {t("office.einvoice.fromSettings")}{" "}
                <Link to="/settings" className="font-medium text-primary underline">
                  {t("office.einvoice.openSettings")}
                </Link>
              </p>
              {outletProblems.map((problem) => (
                <p key={problem.field} className="text-danger">
                  {t(`office.einvoice.problem.${problem.field as "phone" | "sst"}`)}
                </p>
              ))}
            </div>
          </Card>

          <Card title={t("office.einvoice.taxTypes")}>
            <p className="mb-4 text-sm text-quiet">{t("office.einvoice.taxTypesHint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {malaysia.taxCodes.map((code) => {
                const base = taxTypeFor(code.code);
                return (
                  <Field key={code.code} label={`${code.code} · ${taxName(code)}`}>
                    {(id) => (
                      <Select
                        id={id}
                        value={form.taxTypes[code.code] ?? ""}
                        onChange={(e) =>
                          set("taxTypes", { ...form.taxTypes, [code.code]: e.target.value })
                        }
                      >
                        <option value="">
                          {t("office.einvoice.taxTypeDefault", {
                            name: base ? t(`office.einvoice.taxType.${base.type}`) : "",
                          })}
                        </option>
                        {MYINVOIS_TAX_TYPES.filter((type) => type !== base?.type).map((type) => (
                          <option key={type} value={type}>
                            {t(`office.einvoice.taxType.${type}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                );
              })}
            </div>
          </Card>
        </fieldset>
        {owner && (
          <SaveBar
            dirty={draft.dirty}
            justSaved={draft.justSaved}
            pending={save.isPending}
            problem={
              blocking.length > 0
                ? t("office.einvoice.notReady")
                : save.error
                  ? t("office.error", { message: save.error.message })
                  : undefined
            }
            onDiscard={() => {
              setChecking(false);
              save.reset();
              draft.discard();
            }}
          />
        )}
      </form>
      <Sending />
    </Page>
  );
}
