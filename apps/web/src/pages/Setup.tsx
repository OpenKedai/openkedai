import { parseRate } from "@openkedai/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError, post } from "../lib/api";
import { t } from "../lib/i18n";
import { type SessionView, sessionQuery } from "../lib/session";
import { Button, Checkbox, Field, Select, TextInput } from "../ui/controls";
import { ErrorNotice, Notice } from "../ui/layout";
import { Centered } from "../ui/Shell";

type Form = {
  setupCode: string;
  name: string;
  address: string;
  phone: string;
  sst: boolean;
  sstNumber: string;
  pricing: "exclusive" | "inclusive";
  serviceCharge: string;
  ownerName: string;
  pin: string;
  email: string;
  password: string;
  sampleMenu: boolean;
};

const STEPS = 4;

/** The first-run wizard: the hub's setup code, the shop, its owner, and a starting menu. */
export function Setup() {
  const session = useQuery(sessionQuery).data;
  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState<string>();
  const [form, setForm] = useState<Form>({
    setupCode: "",
    name: "",
    address: "",
    phone: "",
    sst: true,
    sstNumber: "",
    pricing: "exclusive",
    serviceCharge: "10",
    ownerName: session?.staff.name ?? "",
    pin: "",
    email: "",
    password: "",
    sampleMenu: true,
  });
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const check = useMutation({
    mutationFn: () => post("/api/setup/check", { setupCode: form.setupCode }),
    onSuccess: () => setStep(2),
  });
  const create = useMutation({
    mutationFn: () =>
      post<SessionView>("/api/setup", {
        setupCode: form.setupCode,
        shop: {
          name: form.name,
          address: form.address,
          phone: form.phone,
          taxRegistrationNumber: form.sst ? form.sstNumber : null,
          pricing: form.pricing,
          serviceChargeBasisPoints: parseRate(form.serviceCharge) ?? 0,
        },
        owner: {
          name: form.ownerName,
          pin: form.pin,
          ...(!session && { email: form.email, password: form.password }),
        },
        sampleMenu: form.sampleMenu,
      }),
    onSuccess: async (view) => {
      queryClient.setQueryData(sessionQuery.queryKey, view);
      await queryClient.invalidateQueries();
      await navigate({ to: "/devices", search: { pair: true } });
    },
  });

  const next = () => {
    setProblem(undefined);
    if (step === 2) {
      if (!form.name.trim())
        return setProblem(t("office.setup.error.required", { label: t("office.setup.shopName") }));
      if (form.sst && !form.sstNumber.trim()) return setProblem(t("office.setup.error.sst"));
      if (parseRate(form.serviceCharge) === null)
        return setProblem(t("office.setup.serviceCharge"));
    }
    if (step === 3) {
      if (!form.ownerName.trim())
        return setProblem(t("office.setup.error.required", { label: t("office.setup.ownerName") }));
      if (!/^\d{4,8}$/.test(form.pin)) return setProblem(t("office.setup.error.pin"));
      if (!session && form.password.length < 8) return setProblem(t("office.setup.error.password"));
    }
    if (step === 1) return check.mutate();
    if (step === STEPS) return create.mutate();
    setStep(step + 1);
  };
  const wrongCode = check.error instanceof ApiError && check.error.status === 401;

  return (
    <Centered title={t("office.setup.title")}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <p className="text-xs font-medium uppercase tracking-wider text-quiet">
          {t("office.setup.step", { step, count: STEPS })}
        </p>
        {step === 1 && (
          <>
            <h2 className="text-lg font-semibold">{t("office.setup.codeTitle")}</h2>
            <p className="text-sm text-muted">{t("office.setup.codeHint")}</p>
            <Field
              label={t("office.setup.code")}
              error={wrongCode ? t("office.setup.codeWrong") : undefined}
            >
              {(id) => (
                <TextInput
                  id={id}
                  required
                  autoFocus
                  autoCapitalize="characters"
                  className="font-mono tracking-widest"
                  value={form.setupCode}
                  onChange={(e) => set("setupCode", e.target.value.toUpperCase())}
                />
              )}
            </Field>
            {!wrongCode && <ErrorNotice error={check.error} />}
          </>
        )}
        {step === 2 && (
          <>
            <h2 className="text-lg font-semibold">{t("office.setup.shopTitle")}</h2>
            <Field label={t("office.setup.shopName")}>
              {(id) => (
                <TextInput
                  id={id}
                  required
                  autoFocus
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.optional", { label: t("office.setup.address") })}>
              {(id) => (
                <TextInput
                  id={id}
                  value={form.address}
                  onChange={(e) => set("address", e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.optional", { label: t("office.setup.phone") })}>
              {(id) => (
                <TextInput
                  id={id}
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                />
              )}
            </Field>
            <Checkbox
              label={t("office.setup.sst")}
              checked={form.sst}
              onChange={(on) => set("sst", on)}
            />
            {form.sst && (
              <Field label={t("office.setup.sstNumber")}>
                {(id) => (
                  <TextInput
                    id={id}
                    value={form.sstNumber}
                    onChange={(e) => set("sstNumber", e.target.value)}
                  />
                )}
              </Field>
            )}
            <Field label={t("office.setup.pricing")}>
              {(id) => (
                <Select
                  id={id}
                  value={form.pricing}
                  onChange={(e) => set("pricing", e.target.value as Form["pricing"])}
                >
                  <option value="exclusive">{t("office.setup.pricing.exclusive")}</option>
                  <option value="inclusive">{t("office.setup.pricing.inclusive")}</option>
                </Select>
              )}
            </Field>
            <Field label={t("office.setup.serviceCharge")}>
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  value={form.serviceCharge}
                  onChange={(e) => set("serviceCharge", e.target.value)}
                />
              )}
            </Field>
          </>
        )}
        {step === 3 && (
          <>
            <h2 className="text-lg font-semibold">{t("office.setup.ownerTitle")}</h2>
            <Field label={t("office.setup.ownerName")}>
              {(id) => (
                <TextInput
                  id={id}
                  required
                  autoFocus
                  value={form.ownerName}
                  onChange={(e) => set("ownerName", e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.setup.pin")} hint={t("office.setup.pinHint")}>
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="numeric"
                  type="password"
                  autoComplete="off"
                  value={form.pin}
                  onChange={(e) => set("pin", e.target.value.replace(/\D/g, ""))}
                />
              )}
            </Field>
            {session ? (
              <Notice>{t("office.setup.signInAs", { email: session.email })}</Notice>
            ) : (
              <>
                <Field label={t("office.signIn.email")}>
                  {(id) => (
                    <TextInput
                      id={id}
                      type="email"
                      autoComplete="username"
                      required
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                    />
                  )}
                </Field>
                <Field label={t("office.redeem.password")}>
                  {(id) => (
                    <TextInput
                      id={id}
                      type="password"
                      autoComplete="new-password"
                      required
                      value={form.password}
                      onChange={(e) => set("password", e.target.value)}
                    />
                  )}
                </Field>
              </>
            )}
          </>
        )}
        {step === 4 && (
          <>
            <h2 className="text-lg font-semibold">{t("office.setup.menuTitle")}</h2>
            <Checkbox
              label={t("office.setup.sampleMenu")}
              checked={form.sampleMenu}
              onChange={(on) => set("sampleMenu", on)}
            />
            <ErrorNotice error={create.error} />
          </>
        )}
        {problem && <Notice tone="error">{problem}</Notice>}
        <div className="flex gap-3 pt-2">
          {step > 1 && (
            <Button onClick={() => setStep(step - 1)} disabled={create.isPending}>
              {t("office.back")}
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            className="flex-1"
            disabled={check.isPending || create.isPending}
          >
            {step === STEPS ? t("office.setup.finish") : t("office.next")}
          </Button>
        </div>
      </form>
    </Centered>
  );
}
