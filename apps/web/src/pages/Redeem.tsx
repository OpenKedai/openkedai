import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { post } from "../lib/api";
import { t } from "../lib/i18n";
import { type SessionView, sessionQuery } from "../lib/session";
import { Button, Field, TextInput } from "../ui/controls";
import { ErrorNotice } from "../ui/layout";
import { Centered } from "../ui/Shell";

/** A one-time code from a POS device: first sign-in for a shop moved from a device, or a reset. */
export function Redeem() {
  const session = useQuery(sessionQuery).data;
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const redeem = useMutation({
    mutationFn: () =>
      post<SessionView>("/api/account/redeem", {
        code,
        ...(email && { email }),
        ...(password && { password }),
      }),
    onSuccess: async (view) => {
      queryClient.setQueryData(sessionQuery.queryKey, view);
      await queryClient.invalidateQueries();
      await navigate({ to: "/" });
    },
  });

  return (
    <Centered title={t("office.redeem.title")}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          redeem.mutate();
        }}
      >
        <p className="text-sm text-muted">{t("office.redeem.hint")}</p>
        <Field label={t("office.redeem.code")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoCapitalize="characters"
              autoComplete="one-time-code"
              placeholder="K7QM-2XPA" // i18n-ignore: a sample code
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="font-mono tracking-widest"
            />
          )}
        </Field>
        {!session && (
          <>
            <Field label={t("office.redeem.email")} hint={t("office.redeem.emailHint")}>
              {(id) => (
                <TextInput
                  id={id}
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("office.redeem.password")}>
              {(id) => (
                <TextInput
                  id={id}
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
          </>
        )}
        <ErrorNotice error={redeem.error} />
        <Button type="submit" variant="primary" className="w-full" disabled={redeem.isPending}>
          {t("office.redeem.submit")}
        </Button>
      </form>
    </Centered>
  );
}
