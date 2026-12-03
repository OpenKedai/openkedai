import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { post } from "../lib/api";
import { t } from "../lib/i18n";
import { type SessionView, sessionQuery, useSession } from "../lib/session";
import { Button, Field, Select, TextInput } from "../ui/controls";
import { LanguageSelect } from "../ui/LanguageSelect";
import { Card, ErrorNotice, Notice, Page } from "../ui/layout";
import { ThemeSelect } from "../ui/ThemeSelect";

/** Who is signed in, switching shops, and changing the password. */
export function Account() {
  const session = useSession();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const switchShop = useMutation({
    mutationFn: (shopId: string) => post<SessionView>("/api/session/shop", { shopId }),
    onSuccess: async (view) => {
      queryClient.clear();
      queryClient.setQueryData(sessionQuery.queryKey, view);
    },
  });
  const change = useMutation({
    mutationFn: () => post<SessionView>("/api/account/password", { current, next }),
    onSuccess: (view) => {
      queryClient.setQueryData(sessionQuery.queryKey, view);
      setCurrent("");
      setNext("");
    },
  });

  return (
    <Page title={t("office.account.title")}>
      <Card>
        <p className="text-sm text-ink-soft">
          {t("office.account.signedInAs", {
            email: session.email,
            role: t(`office.staff.role.${session.staff.role}`),
            shop: session.shop.name,
          })}
        </p>
      </Card>
      <Card title={t("office.language")}>
        <div className="max-w-xs">
          <LanguageSelect hint />
        </div>
      </Card>
      <Card title={t("theme.label")}>
        <div className="max-w-xs">
          <ThemeSelect hint />
        </div>
      </Card>
      <Card title={t("office.nav.shop")}>
        <div className="flex flex-wrap items-end gap-3">
          {session.shops.length > 1 && (
            <Field label={t("office.account.switch")}>
              {(id) => (
                <Select
                  id={id}
                  value={session.shop.id}
                  onChange={(e) => switchShop.mutate(e.target.value)}
                >
                  {session.shops.map((shop) => (
                    <option key={shop.id} value={shop.id}>
                      {shop.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Link
            to="/setup"
            className="inline-flex min-h-10 items-center rounded-lg px-4 text-sm font-medium text-primary ring-1 ring-control hover:bg-hover"
          >
            {t("office.account.addShop")}
          </Link>
          <Link
            to="/code"
            className="inline-flex min-h-10 items-center rounded-lg px-4 text-sm font-medium text-primary ring-1 ring-control hover:bg-hover"
          >
            {t("office.signIn.haveCode")}
          </Link>
        </div>
        <ErrorNotice error={switchShop.error} />
      </Card>
      <Card title={t("office.account.password")}>
        <form
          className="max-w-sm space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate();
          }}
        >
          <Field label={t("office.account.current")}>
            {(id) => (
              <TextInput
                id={id}
                type="password"
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("office.account.new")}>
            {(id) => (
              <TextInput
                id={id}
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            )}
          </Field>
          <ErrorNotice error={change.error} />
          {change.isSuccess && <Notice tone="success">{t("office.account.changed")}</Notice>}
          <Button type="submit" variant="primary" disabled={change.isPending}>
            {t("office.account.password")}
          </Button>
        </form>
      </Card>
    </Page>
  );
}
