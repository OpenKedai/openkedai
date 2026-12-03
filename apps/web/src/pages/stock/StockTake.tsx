import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { post } from "../../lib/api";
import { useHubFeature } from "../../lib/hub";
import { intlTag, t } from "../../lib/i18n";
import type { CountPreview } from "../../lib/stock";
import { Button, Field, TextArea } from "../../ui/controls";
import { Card, ErrorNotice, Loading, Notice, Page } from "../../ui/layout";
import { linkButton } from "../Menu";
import { CountRows, CountSummary, StaleDevices, TakeFileProblems } from "./CountPreview";
import { useStockSaved } from "./lines";

/** What the hub takes in one file: its CSV limit is three million characters. */
const MAX_FILE_BYTES = 3_000_000;
const EXAMPLE = "sku,name,counted\nMILO-1KG,Milo Tin 1kg,24\nGULA,Gula Kasar,12.500"; // i18n-ignore

/**
 * A stock take from a CSV file (ADR 0040): choose the file, see each item's expected count,
 * what was counted and the difference, errors first, and save when there are none. Each row
 * becomes a count with who saved it and the note.
 */
export function StockTake() {
  const enabled = useHubFeature("stock");
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [note, setNote] = useState("");
  const [tooBig, setTooBig] = useState(false);
  const saved = useStockSaved();
  const preview = useMutation({
    mutationFn: (csv: string) => post<CountPreview>("/api/admin/stock/count/preview", { csv }),
  });
  const commit = useMutation({
    mutationFn: (body: { csv: string; fingerprint: string; note?: string }) =>
      post<{ takeId: string; lines: number }>("/api/admin/stock/count", body),
    onSuccess: () => saved(),
  });
  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    commit.reset();
    setTooBig(chosen.size > MAX_FILE_BYTES);
    if (chosen.size > MAX_FILE_BYTES) return;
    const text = await chosen.text();
    setFile({ name: chosen.name, text });
    preview.mutate(text);
  };
  const data = preview.data;
  const ready = data && data.fileErrors.length === 0 && data.summary.error === 0;
  const lines = data ? data.summary.changes + data.summary.unchanged : 0;

  return (
    <Page title={t("office.stock.take.title")}>
      {enabled && (
        <>
          <Card>
            <div className="space-y-3 text-sm text-muted">
              <p>{t("office.stock.take.intro")}</p>
              <p>{t("office.stock.take.columns")}</p>
              <pre className="overflow-x-auto rounded-lg bg-sunken px-3 py-2 font-mono text-xs text-ink">
                {EXAMPLE}
              </pre>
              <p>
                {t("office.stock.take.template")}{" "}
                <a download href="/api/admin/stock/export.csv" className="text-primary underline">
                  {t("office.stock.export")}
                </a>
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <input
                ref={input}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                data-testid="take-file"
                onChange={(event) => {
                  void choose(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <Button
                variant={file ? "secondary" : "primary"}
                onClick={() => input.current?.click()}
              >
                {file ? t("office.stock.take.another") : t("office.stock.take.choose")}
              </Button>
              {file && <span className="text-sm text-muted break-all">{file.name}</span>}
            </div>
          </Card>
          {tooBig && <Notice tone="error">{t("office.stock.take.fileProblem")}</Notice>}
          <ErrorNotice error={preview.error} />
          {preview.isPending && file && (
            <p className="text-sm text-muted">
              {t("office.stock.take.checking", { file: file.name })}
            </p>
          )}
          {commit.data ? (
            <Card>
              <div className="space-y-4">
                <Notice tone="success">
                  {t("office.stock.take.done", {
                    count: commit.data.lines.toLocaleString(intlTag()),
                  })}
                </Notice>
                <Link to="/stock" className={linkButton}>
                  {t("office.stock.take.back")}
                </Link>
              </div>
            </Card>
          ) : (
            data &&
            !preview.isPending && (
              <Card>
                <div className="space-y-4">
                  {data.fileErrors.length > 0 ? (
                    <TakeFileProblems preview={data} />
                  ) : (
                    <>
                      <CountSummary preview={data} />
                      <StaleDevices preview={data} />
                      {data.summary.error > 0 && (
                        <Notice tone="error">{t("office.stock.take.fixFirst")}</Notice>
                      )}
                      <CountRows key={data.fingerprint} preview={data} />
                    </>
                  )}
                  {ready && lines > 0 && (
                    <form
                      className="space-y-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!file) return;
                        commit.mutate({
                          csv: file.text,
                          fingerprint: data.fingerprint,
                          ...(note.trim() && { note: note.trim() }),
                        });
                      }}
                    >
                      <Field
                        label={t("office.optional", { label: t("office.stock.note") })}
                        hint={t("office.stock.take.noteHint")}
                      >
                        {(id) => (
                          <TextArea
                            id={id}
                            rows={2}
                            maxLength={500}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                          />
                        )}
                      </Field>
                      <ErrorNotice error={commit.error} />
                      <div className="flex justify-end">
                        <Button type="submit" variant="primary" disabled={commit.isPending}>
                          {commit.isPending
                            ? t("office.stock.take.saving")
                            : lines === 1
                              ? t("office.stock.take.commitOne")
                              : t("office.stock.take.commit", {
                                  count: lines.toLocaleString(intlTag()),
                                })}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </Card>
            )
          )}
          {!data && preview.isPending && !file && <Loading />}
        </>
      )}
    </Page>
  );
}
