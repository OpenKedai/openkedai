import { type CodeProblem, normalizeCode } from "@openkedai/core";
import { useId, useState } from "react";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import { Button, TextInput } from "../../ui/controls";

/** A barcode problem in words: "4006381333932 isn't a valid barcode. The last digit…". */
export function barcodeProblem(code: string, reason: CodeProblem): string {
  return t("office.barcode.invalid", { code, reason: t(`office.barcode.reason.${reason}`) });
}

/**
 * The text in the field as a code to add: normalised as the hub will store it (a UPC-A gains its
 * leading zero), or the problem in words. The hub checks again when the item is saved.
 */
export function readBarcode(
  text: string,
  codes: readonly string[],
): { code: string } | { problem: string } | null {
  if (!text.trim()) return null;
  const normalized = normalizeCode(text);
  if (!normalized.ok) return { problem: barcodeProblem(text.trim(), normalized.reason) };
  if (codes.includes(normalized.code))
    return { problem: t("office.menu.barcodeAdded", { code: normalized.code }) };
  return { code: normalized.code };
}

/**
 * Barcodes as chips, with a field to add one. Enter adds, so a USB scanner (which types the code
 * and presses Enter) just works; Enter never submits the item's form from here.
 */
export function BarcodeField({
  codes,
  text,
  problem,
  taken,
  onText,
  onChange,
  onProblem,
}: {
  codes: string[];
  text: string;
  problem: string | undefined;
  /** A code the hub says another item has: its chip shows in red. */
  taken: string | undefined;
  onText: (text: string) => void;
  onChange: (codes: string[]) => void;
  onProblem: (problem: string | undefined) => void;
}) {
  const id = useId();
  const [generating, setGenerating] = useState(false);
  // A shop-made EAN-13 in the hub's own range (ADR 0042). Nothing is kept on the hub: saving
  // refuses the code if another item took it meanwhile, and Generate gives the next one.
  const generate = async () => {
    setGenerating(true);
    try {
      const { code } = await post<{ code: string }>("/api/admin/products/next-code");
      if (codes.includes(code)) onProblem(t("office.menu.barcodeAdded", { code }));
      else {
        onChange([...codes, code]);
        onProblem(undefined);
      }
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setGenerating(false);
    }
  };
  const add = () => {
    const read = readBarcode(text, codes);
    if (!read) return;
    if ("problem" in read) return onProblem(read.problem);
    onChange([...codes, read.code]);
    onText("");
    onProblem(undefined);
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-label">
        {t("office.menu.barcodes")}
      </label>
      {codes.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 pb-1" aria-label={t("office.menu.barcodes")}>
          {codes.map((code) => (
            <li
              key={code}
              className={`inline-flex items-center gap-1 rounded-full py-0.5 pr-0.5 pl-3 font-mono text-sm tabular-nums ring-1 ${
                code === taken
                  ? "bg-danger-soft text-danger-ink ring-danger-edge"
                  : "bg-sunken text-ink ring-border"
              }`}
            >
              {code}
              <button
                type="button"
                onClick={() => onChange(codes.filter((c) => c !== code))}
                aria-label={t("office.menu.removeBarcode", { code })}
                title={t("office.menu.removeBarcode", { code })}
                className="inline-flex size-7 items-center justify-center rounded-full text-quiet transition-colors hover:bg-chip hover:text-ink"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4" fill="none">
                  <path
                    d="M6 6l8 8M14 6l-8 8"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <TextInput
            id={id}
            value={text}
            autoComplete="off"
            spellCheck={false}
            inputMode="text"
            aria-invalid={problem ? true : undefined}
            className="font-mono"
            onChange={(event) => {
              onText(event.target.value);
              if (problem) onProblem(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              add();
            }}
          />
        </div>
        <Button onClick={add} disabled={!text.trim()}>
          {t("office.menu.addBarcode")}
        </Button>
        <Button onClick={() => void generate()} disabled={generating}>
          {t("product.barcode.generate")}
        </Button>
      </div>
      {problem ? (
        <p className="text-sm text-danger" role="alert">
          {problem}
        </p>
      ) : (
        <p className="text-sm text-quiet">{t("office.menu.barcodesHint")}</p>
      )}
    </div>
  );
}
