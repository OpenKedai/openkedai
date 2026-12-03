import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError, post } from "../../lib/api";
import { MYR } from "../../lib/format";
import { intlTag, t } from "../../lib/i18n";
import {
  canImport,
  changing,
  countsStockRefused,
  IMPORT_COLUMNS,
  type ImportOptions,
  type ImportPreview,
  type ImportResult,
  MAX_FILE_BYTES,
  toBase64,
} from "../../lib/import";
import { menuQuery } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { useMayManageStock } from "../../lib/stock-api";
import { Button } from "../../ui/controls";
import { Card, ErrorNotice, Notice, Page } from "../../ui/layout";
import { linkButton } from "../Menu";
import { FileProblems, ImportCounts, ImportRows } from "./ImportPreview";
import { ImportNotes, ImportSource } from "./ImportSource";

/** The chosen file, as base64, and how the owner asked for it to be read. */
type Picked = { name: string; file: string; options: Partial<ImportOptions> };

/**
 * Product import (ADR 0038): choose a file (CSV or Excel, OpenKedai's or another system's), say
 * where it's from and what its columns are, see what each row would do, import when nothing is
 * wrong. The hub reads the file; this page only shows its answer.
 */
export function ImportProducts() {
  const menu = useQuery(menuQuery);
  const currency = menu.data?.currency ?? MYR;
  const queryClient = useQueryClient();
  const mayManageStock = useMayManageStock(useSession().staff.role);
  const [file, setFile] = useState<Picked>();
  const [problem, setProblem] = useState<string>();

  // The last answer stays on screen while a changed mapping is checked again.
  const [data, setData] = useState<ImportPreview>();
  const preview = useMutation({
    mutationFn: (picked: Picked) =>
      post<ImportPreview>("/api/admin/products/import/preview", {
        file: picked.file,
        options: picked.options,
      }),
    onSuccess: setData,
  });
  const commit = useMutation({
    mutationFn: ({ file, options, fingerprint }: Picked & { fingerprint: string }) =>
      post<ImportResult>("/api/admin/products/import", { file, options, fingerprint }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: menuQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: ["stock"] }),
      ]),
  });

  const check = (picked: Picked) => {
    commit.reset();
    setProblem(undefined);
    setFile(picked);
    preview.mutate(picked);
  };
  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    commit.reset();
    preview.reset();
    setData(undefined);
    if (chosen.size > MAX_FILE_BYTES) {
      setFile(undefined);
      return setProblem(t("server.import.tooLarge"));
    }
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    check({ name: chosen.name, file: toBase64(bytes), options: {} });
  };
  // The menu changed (or the file did) between the preview and the import.
  const changed = commit.error instanceof ApiError && commit.error.status === 409;
  const count = data ? changing(data) : 0;

  return (
    <Page
      title={t("office.import.title")}
      actions={
        <Link to="/menu" className={linkButton}>
          {t("office.import.backToMenu")}
        </Link>
      }
    >
      <Card>
        <div className="space-y-3 text-sm text-ink-soft">
          <p>{t("office.import.intro")}</p>
          <p>
            <ColumnsLine />
          </p>
          <p>
            {t("office.import.exportFirst")}{" "}
            <a
              download
              href="/api/admin/products/export.csv"
              className="font-medium text-primary underline underline-offset-2 hover:text-primary-strong"
            >
              {t("office.export.products")}
            </a>
          </p>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {/* The browser's own file button looks out of place: a styled label opens it. */}
          <label
            className={`${linkButton} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus`}
          >
            {file ? t("office.import.another") : t("office.import.choose")}
            <input
              type="file"
              accept=".csv,.txt,.tsv,.xlsx,text/csv,text/plain,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              data-testid="import-file"
              onChange={(event) => {
                void choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
          {file && (
            <span className="min-w-0 text-sm break-all text-muted">
              {preview.isPending
                ? t("office.import.checking", { file: file.name })
                : t("office.import.file", { file: file.name })}
            </span>
          )}
        </div>
      </Card>

      {problem && <Notice tone="error">{problem}</Notice>}
      <ErrorNotice error={preview.error} />
      {data && file && !commit.data && (
        <ImportSource
          key={file.file.length + file.name}
          preview={data}
          busy={preview.isPending || commit.isPending}
          onChange={(options) => check({ ...file, options })}
        />
      )}

      {commit.data ? (
        <Card>
          <Notice tone="success">
            {t("office.import.done", {
              created: commit.data.created.toLocaleString(intlTag()),
              updated: commit.data.updated.toLocaleString(intlTag()),
              unchanged: commit.data.unchanged.toLocaleString(intlTag()),
            })}
            {commit.data.categoriesCreated > 0 &&
              ` ${t("office.import.doneCategories", { count: commit.data.categoriesCreated })}`}
            {(commit.data.stockCounted ?? 0) > 0 &&
              ` ${
                commit.data.stockCounted === 1
                  ? t("office.import.doneStockOne")
                  : t("office.import.doneStock", { count: commit.data.stockCounted ?? 0 })
              }`}
          </Notice>
          <div className="mt-4">
            <Link to="/menu" className={linkButton}>
              {t("office.import.backToMenu")}
            </Link>
          </div>
        </Card>
      ) : (
        data && (
          <Card>
            <div className="space-y-4">
              {data.fileErrors.length > 0 ? (
                <FileProblems preview={data} />
              ) : (
                <>
                  <ImportNotes preview={data} />
                  <ImportCounts preview={data} />
                  <ImportRows key={data.fingerprint} preview={data} currency={currency} />
                </>
              )}
              {changed && file ? (
                <Notice tone="error">
                  <p>{commit.error?.message}</p>
                  <Button
                    className="mt-2"
                    onClick={() => check({ ...file, options: data.options })}
                  >
                    {t("office.import.recheck")}
                  </Button>
                </Notice>
              ) : (
                <ErrorNotice error={commit.error} />
              )}
              {data.fileErrors.length === 0 && countsStockRefused(data, mayManageStock) && (
                <Notice tone="error">{t("office.import.stockOwnersOnly")}</Notice>
              )}
              {data.fileErrors.length === 0 &&
                (data.summary.error > 0 ? (
                  <p className="text-sm text-muted">{t("office.import.fixFirst")}</p>
                ) : (
                  count === 0 && <p className="text-sm text-muted">{t("office.import.nothing")}</p>
                ))}
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  disabled={
                    !canImport(data, mayManageStock) ||
                    preview.isPending ||
                    commit.isPending ||
                    changed
                  }
                  onClick={() =>
                    file &&
                    commit.mutate({
                      ...file,
                      options: data.options,
                      fingerprint: data.fingerprint,
                    })
                  }
                >
                  {commit.isPending
                    ? t("office.import.importing")
                    : count === 1
                      ? t("office.import.commitOne")
                      : t("office.import.commit", { count: count.toLocaleString(intlTag()) })}
                </Button>
              </div>
            </div>
          </Card>
        )
      )}
    </Page>
  );
}

/** "Columns: id, name, …" with the column names in monospace, as they're typed in the file. */
function ColumnsLine() {
  const text = t("office.import.columns", { columns: "\u0000" });
  const [before, after] = text.split("\u0000");
  return (
    <>
      {before}
      {IMPORT_COLUMNS.map((column, index) => (
        <span key={column}>
          {index > 0 && ", "}
          <code className="rounded bg-sunken px-1 font-mono text-[0.92em] text-ink">{column}</code>
        </span>
      ))}
      {after}
    </>
  );
}
