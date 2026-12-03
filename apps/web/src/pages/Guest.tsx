import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { post } from "../lib/api";
import { download, type GuestAdmin, type GuestSettings, guestQuery, qrCardSvg } from "../lib/guest";
import { t } from "../lib/i18n";
import { useSession } from "../lib/session";
import { Button, Checkbox } from "../ui/controls";
import { Card, ErrorNotice, Loading, Notice, Page, WithCode } from "../ui/layout";
import { QrCode } from "../ui/QrCode";
import { SaveBar, useDraft } from "../ui/SaveBar";

/** QR table ordering (ADR 0028): the switches, and each table's QR to print or download. */
export function Guest() {
  const query = useQuery(guestQuery);
  const session = useSession();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: ({ path, body = {} }: { path: string; body?: unknown }) =>
      post<GuestAdmin>(path, body),
    onSuccess: (data) => queryClient.setQueryData(guestQuery.queryKey, data),
  });
  const saveSettings = useMutation({
    mutationFn: (settings: GuestSettings) => post<GuestAdmin>("/api/admin/guest", settings),
    onSuccess: (data) => queryClient.setQueryData(guestQuery.queryKey, data),
  });
  // The switches save together with the save bar; the code buttons below act at once.
  const draft = useDraft(query.data?.settings);
  const data = query.data;
  if (!data || !draft.draft) {
    return (
      <Page title={t("office.guest.title")}>
        {query.isLoading ? <Loading /> : <ErrorNotice error={query.error} />}
      </Page>
    );
  }
  const { settings, publicUrl } = data;
  const edit = draft.draft;
  const set = (changes: Partial<GuestSettings>) => draft.change({ ...edit, ...changes });
  const owner = session.staff.role === "owner";
  const tables = data.tables.filter(
    (table) => table.url !== null,
  ) as (GuestAdmin["tables"][number] & {
    url: string;
  })[];
  const showCodes = settings.codes === "table" && publicUrl !== null;

  return (
    <Page
      title={t("office.guest.title")}
      actions={
        showCodes &&
        tables.length > 0 && (
          <Button variant="primary" onClick={() => window.print()}>
            {t("office.guest.print")}
          </Button>
        )
      }
    >
      <p className="text-sm text-quiet">{t("office.guest.hint")}</p>
      <ErrorNotice error={change.error} />
      {publicUrl === null ? (
        <Notice tone="error">{t("office.guest.needsHttps")}</Notice>
      ) : (
        <p className="text-sm text-muted">
          <WithCode text={t("office.guest.address", { url: publicUrl })} code={publicUrl} />
        </p>
      )}
      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          const sent = edit;
          saveSettings.mutate(sent, { onSuccess: () => draft.markSaved(sent) });
        }}
      >
        <Card>
          <div className="space-y-2">
            <Checkbox
              label={t("office.guest.enabled")}
              checked={edit.enabled}
              disabled={!owner || (publicUrl === null && !settings.enabled)}
              onChange={(enabled) => set({ enabled })}
            />
            <Checkbox
              label={t("office.guest.paused")}
              checked={edit.paused}
              onChange={(paused) => set({ paused })}
            />
            <Checkbox
              label={t("office.guest.autoAccept")}
              checked={edit.autoAccept}
              onChange={(autoAccept) => set({ autoAccept })}
            />
            <Checkbox
              label={t("office.guest.showBill")}
              checked={edit.showBill}
              onChange={(showBill) => set({ showBill })}
            />
          </div>
        </Card>
        <Card title={t("office.guest.codes")}>
          <fieldset className="space-y-3">
            {(["table", "sitting"] as const).map((codes) => (
              <label key={codes} className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="codes"
                  className="mt-1 size-4 accent-primary"
                  checked={edit.codes === codes}
                  onChange={() => set({ codes })}
                />
                <span>
                  <span className="font-medium text-ink">{t(`office.guest.codes.${codes}`)}</span>
                  <span className="block text-quiet">{t(`office.guest.codes.${codes}Hint`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {edit.codes === "table" && (
            <div className="mt-3 border-t border-border-soft pt-3">
              <Checkbox
                label={t("office.guest.openTablesOnly")}
                checked={edit.openTablesOnly}
                onChange={(openTablesOnly) => set({ openTablesOnly })}
              />
            </div>
          )}
        </Card>
        <SaveBar
          dirty={draft.dirty}
          justSaved={draft.justSaved}
          pending={saveSettings.isPending}
          problem={
            saveSettings.error
              ? t("office.error", { message: saveSettings.error.message })
              : undefined
          }
          onDiscard={() => {
            saveSettings.reset();
            draft.discard();
          }}
        />
      </form>
      {settings.codes === "sitting" ? (
        <Notice>{t("office.guest.sittingCodes")}</Notice>
      ) : (
        publicUrl !== null && (
          <Card
            title={t("office.guest.tables")}
            actions={
              tables.length > 0 && (
                <Button
                  variant="danger"
                  onClick={() =>
                    window.confirm(t("office.guest.confirmReplaceAll")) &&
                    change.mutate({ path: "/api/admin/guest/replace-all" })
                  }
                >
                  {t("office.guest.replaceAll")}
                </Button>
              )
            }
          >
            {tables.length === 0 ? (
              <p className="text-sm text-quiet">{t("office.guest.noTables")}</p>
            ) : (
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {tables.map((table) => (
                  <li
                    key={table.id}
                    data-testid="guest-table"
                    className="flex flex-col items-center gap-2 rounded-lg p-3 ring-1 ring-border"
                  >
                    <p className="text-lg font-semibold">
                      {t("guest.table", { name: table.name })}
                    </p>
                    <QrCode
                      value={table.url}
                      size={176}
                      label={t("guest.table", { name: table.name })}
                    />
                    <a
                      href={table.url}
                      target="_blank"
                      rel="noreferrer"
                      data-testid="guest-table-link"
                      className="sr-only"
                    >
                      {t("guest.table", { name: table.name })}
                    </a>
                    <div className="flex flex-wrap justify-center gap-1">
                      <Button
                        variant="ghost"
                        onClick={() =>
                          download(
                            `qr-${table.name.replace(/[^\w-]+/g, "_")}.svg`,
                            "image/svg+xml",
                            qrCardSvg(
                              table.url,
                              t("guest.table", { name: table.name }),
                              t("office.guest.scan"),
                            ),
                          )
                        }
                      >
                        {t("office.guest.download")}
                      </Button>
                      <Button
                        variant="dangerGhost"
                        onClick={() =>
                          window.confirm(t("office.guest.confirmReplace", { name: table.name })) &&
                          change.mutate({ path: `/api/admin/guest/tables/${table.id}/replace` })
                        }
                      >
                        {t("office.guest.replace")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )
      )}
      {showCodes && (
        <div className="qr-sheet hidden print:grid print:grid-cols-2 print:gap-8">
          {tables.map((table) => (
            <div key={table.id} className="flex break-inside-avoid flex-col items-center gap-2 p-4">
              <QrCode value={table.url} size={240} label={t("guest.table", { name: table.name })} />
              <p className="text-2xl font-bold">{t("guest.table", { name: table.name })}</p>
              <p className="text-lg">{t("office.guest.scan")}</p>
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}
