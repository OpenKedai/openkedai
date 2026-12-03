import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError, post } from "../lib/api";
import { t } from "../lib/i18n";
import { type SessionView, sessionQuery } from "../lib/session";
import { Button, Field, TextInput } from "../ui/controls";
import { ErrorNotice, Notice } from "../ui/layout";
import { Centered } from "../ui/Shell";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signIn = useMutation({
    mutationFn: () => post<SessionView>("/api/session", { email, password }),
    onSuccess: async (session) => {
      queryClient.setQueryData(sessionQuery.queryKey, session);
      await navigate({ to: "/" });
    },
  });
  const wrong = signIn.error instanceof ApiError && signIn.error.status === 401;

  return (
    <Centered title={t("office.signIn.title")}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          signIn.mutate();
        }}
      >
        <Field label={t("office.signIn.email")}>
          {(id) => (
            <TextInput
              id={id}
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("office.signIn.password")}>
          {(id) => (
            <TextInput
              id={id}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        {wrong ? (
          <Notice tone="error">{t("office.signIn.wrong")}</Notice>
        ) : (
          <ErrorNotice error={signIn.error} />
        )}
        <Button type="submit" variant="primary" className="w-full" disabled={signIn.isPending}>
          {t("office.signIn.submit")}
        </Button>
      </form>
      <div className="mt-6 space-y-3 border-t border-border pt-4 text-sm">
        <Link to="/code" className="block font-medium text-primary hover:underline">
          {t("office.signIn.haveCode")}
        </Link>
        <Link to="/setup" className="block font-medium text-primary hover:underline">
          {t("office.signIn.newShop")}
        </Link>
        <p className="text-quiet">{t("office.signIn.forgot")}</p>
      </div>
    </Centered>
  );
}
