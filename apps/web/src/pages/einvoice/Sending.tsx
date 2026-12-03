import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ApiError, get, post } from "../../lib/api";
import { money, monthName } from "../../lib/format";
import { t } from "../../lib/i18n";
import { useCurrency, useSession } from "../../lib/session";
import { Button } from "../../ui/controls";
import { Card, Cell, ErrorNotice, Notice, Table } from "../../ui/layout";

type MonthState = "not sent" | "checking" | "valid" | "problem" | "empty";
type SentDocument = {
  codeNumber: string;
  status: "Submitted" | "Valid" | "Invalid" | "Rejected";
  problems: string[];
  payable: number;
  receipts: number;
};
type Status = {
  configured: boolean;
  environment: "production" | "sandbox";
  sendDay: number;
  due: { month: string; state: MonthState };
  months: { month: string; state: MonthState; documents: SentDocument[] }[];
  blocker: { reason: "profile" | "busy" | "error"; message?: string } | null;
};

const queryKey = ["myinvois-status"];
/** Answers 404 when the hub runs without the MyInvois plugin (`OPENKEDAI_MYINVOIS=off`). */
const load = () =>
  get<Status>("/api/ext/myinvois/status").catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });

/** What the myinvois plugin sent each month, and how MyInvois answered (ADR 0029). */
export function Sending() {
  const query = useQuery({ queryKey, queryFn: load, refetchInterval: 60_000 });
  const owner = useSession().staff.role === "owner";
  const currency = useCurrency();
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: (month: string) =>
      post<{ sent: number } | { blocked: unknown }>("/api/ext/myinvois/send", { month }),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const status = query.data;
  if (!status) return <ErrorNotice error={query.error} />;
  const { due, blocker } = status;
  const canSend = (state: MonthState) => owner && (state === "not sent" || state === "problem");
  const months = status.months.some((row) => row.month === due.month)
    ? status.months
    : [{ month: due.month, state: due.state, documents: [] }, ...status.months];

  return (
    <Card title={t("office.einvoice.send.title")}>
      <div className="space-y-3 text-sm">
        {!status.configured ? (
          <Notice>
            {t("office.einvoice.send.off")}{" "}
            <Link to="/plugins" className="font-medium underline">
              {t("office.einvoice.send.openPlugins")}
            </Link>
          </Notice>
        ) : (
          <>
            {status.environment === "sandbox" && (
              <Notice>{t("office.einvoice.send.sandbox")}</Notice>
            )}
            {blocker && (
              <Notice tone={blocker.reason === "busy" ? "info" : "error"}>
                {t(`office.einvoice.send.blocker.${blocker.reason}`, {
                  message: blocker.message ?? "",
                })}
              </Notice>
            )}
            <p className="text-muted">
              {t("office.einvoice.send.dueDay", { day: status.sendDay })}
            </p>
          </>
        )}
        {send.data && "sent" in send.data && (
          <Notice tone="success">
            {send.data.sent > 0
              ? t("office.einvoice.send.sent")
              : t("office.einvoice.send.nothing")}
          </Notice>
        )}
        <ErrorNotice error={send.error} />
        {status.configured && (
          <Table
            head={[
              t("office.einvoice.send.month"),
              t("office.einvoice.send.status"),
              { label: t("office.einvoice.send.receipts"), wide: true, numeric: true },
              { label: t("office.einvoice.send.total"), numeric: true },
              "",
            ]}
          >
            {months.map((row) => (
              <tr key={row.month} data-testid="einvoice-month">
                <Cell className="whitespace-nowrap">{monthName(row.month)}</Cell>
                <Cell>
                  {t(`office.einvoice.send.state.${row.state}`)}
                  {row.documents.map((document) =>
                    document.problems.map((problem) => (
                      <div
                        key={`${document.codeNumber}-${problem}`}
                        className="text-xs text-danger"
                      >
                        {t("office.einvoice.send.document", { number: document.codeNumber })}:{" "}
                        {problem}
                      </div>
                    )),
                  )}
                </Cell>
                <Cell wide numeric>
                  {row.documents.reduce((count, d) => count + d.receipts, 0) || ""}
                </Cell>
                <Cell numeric>
                  {row.documents.length > 0 &&
                    money(
                      row.documents.reduce((total, d) => total + d.payable, 0),
                      currency,
                    )}
                </Cell>
                <Cell className="text-right">
                  {canSend(row.state) && (
                    <Button
                      variant="ghost"
                      disabled={send.isPending}
                      onClick={() => send.mutate(row.month)}
                    >
                      {row.state === "problem"
                        ? t("office.einvoice.send.again")
                        : t("office.einvoice.send.now")}
                    </Button>
                  )}
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Card>
  );
}
